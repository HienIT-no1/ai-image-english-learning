"""VNPAY Sandbox checkout, confirmation and purchase grants."""
import hashlib
import hmac
import json
import logging
import re
from datetime import date, datetime, time, timedelta, timezone
from ipaddress import ip_address
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import Date, cast, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.payment import PaymentOrder, TopicPurchase
from app.models.topic import Topic
from app.models.user import User
from app.repositories.learning_repository import LOCAL_TZ
from app.schemas.payment import CheckoutOrder, CheckoutRequest, RevenueReport

logger = logging.getLogger(__name__)
SANDBOX_URL = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html"
QUERY_URL = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"
REFERENCE = re.compile(r"[0-9a-f]{32}\Z")
CHECKOUT_WINDOW = timedelta(minutes=15)
CALLBACK_GRACE = timedelta(minutes=2)
QUERY_INTERVAL = timedelta(seconds=3)
QUERY_REQUEST_FIELDS = (
    "vnp_RequestId", "vnp_Version", "vnp_Command", "vnp_TmnCode", "vnp_TxnRef", "vnp_TransactionDate",
    "vnp_CreateDate", "vnp_IpAddr", "vnp_OrderInfo",
)
QUERY_RESULT_FIELDS = (
    "vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef",
    "vnp_Amount", "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType",
    "vnp_TransactionStatus", "vnp_OrderInfo", "vnp_PromotionCode", "vnp_PromotionAmount",
)


def checkout_ready() -> bool:
    if not settings.VNPAY_TMN_CODE or not settings.VNPAY_HASH_SECRET:
        return False
    try:
        url = urlsplit(settings.VNPAY_RETURN_URL)
        return bool(url.hostname and url.scheme in {"http", "https"} and not url.username and not url.fragment)
    except ValueError:
        return False


def encode_params(params: dict[str, str]) -> str:
    # Match VNPAY's URL-encoded key order and form encoding, including spaces as +.
    return urlencode(sorted(params.items())).replace("~", "%7E")


def sign(encoded: str) -> str:
    secret = settings.VNPAY_HASH_SECRET
    if not secret:
        raise RuntimeError("VNPAY secret is not configured")
    return hmac.new(secret.encode(), encoded.encode(), hashlib.sha512).hexdigest()


def vnpay_time(value: datetime) -> str:
    return value.astimezone(LOCAL_TZ).strftime("%Y%m%d%H%M%S")


def checkout_url(order: PaymentOrder, ip: str, channel: str = "web") -> str:
    try:
        client_ip = ip_address(ip)
    except ValueError:
        client_ip = ip_address("127.0.0.1")
    if client_ip.is_loopback:
        client_ip = ip_address("127.0.0.1")
    return_url = settings.VNPAY_RETURN_URL
    if channel == "android":
        url = urlsplit(return_url)
        return_url = url._replace(path=f"{url.path.rstrip('/')}/android").geturl()
    query = encode_params({
        "vnp_Version": "2.1.0",
        "vnp_Command": "pay",
        "vnp_TmnCode": settings.VNPAY_TMN_CODE or "",
        "vnp_Amount": str(order.amount_vnd * 100),
        "vnp_CurrCode": "VND",
        "vnp_TxnRef": order.order_ref,
        "vnp_OrderInfo": f"Thanh toan chu de LensLearn {order.topic_id}",
        "vnp_OrderType": "other",
        "vnp_Locale": "vn",
        "vnp_ReturnUrl": return_url,
        "vnp_IpAddr": str(client_ip),
        "vnp_CreateDate": vnpay_time(order.created_at),
        "vnp_ExpireDate": vnpay_time(order.expires_at),
    })
    return f"{SANDBOX_URL}?{query}&vnp_SecureHash={sign(query)}"


def checkout_view(order: PaymentOrder, ip: str, channel: str = "web") -> CheckoutOrder:
    now = datetime.now(timezone.utc)
    expired = order.status == "PENDING" and order.expires_at <= now
    status = "EXPIRED" if expired else order.status
    url = checkout_url(order, ip, channel) if status == "PENDING" and checkout_ready() else None
    retry_after = order.expires_at + CALLBACK_GRACE if expired else None
    return CheckoutOrder(
        order_ref=order.order_ref, topic_id=order.topic_id, amount_vnd=order.amount_vnd,
        status=status, payment_url=url, paid_at=order.paid_at,
        retry_after=retry_after if retry_after is not None and retry_after > now else None,
    )


def create_order(db: Session, user: User, data: CheckoutRequest, ip: str) -> CheckoutOrder:
    # Lock the account before touching orders in both checkout and confirmation.
    account = db.scalar(select(User).where(User.user_id == user.user_id)
                        .with_for_update(key_share=True).execution_options(populate_existing=True))
    if account is None or account.is_locked:
        raise HTTPException(401, "Could not validate credentials")
    if account.role != "USER":
        raise HTTPException(409, "Chỉ tài khoản người học mới có thể mua chủ đề.")

    request_match = db.scalar(select(PaymentOrder).where(
        PaymentOrder.user_id == user.user_id, PaymentOrder.client_order_id == data.client_order_id,
    ).with_for_update())
    if request_match is not None:
        if request_match.topic_id != data.topic_id:
            raise HTTPException(409, "Mã yêu cầu đã được dùng cho chủ đề khác.")
        return checkout_view(request_match, ip, data.channel)

    topic = db.scalar(select(Topic).where(Topic.topic_id == data.topic_id).with_for_update(read=True))
    if topic is None:
        raise HTTPException(404, "Topic not found")
    previous = db.scalar(select(PaymentOrder).where(
        PaymentOrder.user_id == user.user_id, PaymentOrder.topic_id == topic.topic_id,
        PaymentOrder.status == "PENDING", PaymentOrder.expires_at > datetime.now(timezone.utc) - CALLBACK_GRACE,
    ).order_by(PaymentOrder.id.desc()).limit(1).with_for_update())
    purchase = db.get(TopicPurchase, (user.user_id, topic.topic_id))
    if purchase is not None:
        return checkout_view(db.get(PaymentOrder, purchase.order_id), ip)
    if not topic.is_paid:
        raise HTTPException(409, "Chủ đề này đang miễn phí.")
    if previous is not None and previous.status == "PENDING":
        if previous.expires_at <= datetime.now(timezone.utc):
            user_id, order_ref = user.user_id, previous.order_ref
            db.commit()
            return order_for_user(db, user_id, order_ref, ip)
        return checkout_view(previous, ip, data.channel)
    if not checkout_ready():
        raise HTTPException(503, "VNPay Sandbox chưa được cấu hình.")

    now = datetime.now(timezone.utc).replace(microsecond=0)
    order = PaymentOrder(
        order_ref=uuid4().hex, client_order_id=data.client_order_id, user_id=user.user_id,
        topic_id=topic.topic_id, topic_name=topic.name, amount_vnd=topic.price_vnd,
        status="PENDING", created_at=now, expires_at=now + CHECKOUT_WINDOW,
    )
    result = checkout_view(order, ip, data.channel)
    db.add(order)
    db.commit()
    return result


def order_for_user(db: Session, user_id: int, order_ref: str, ip: str) -> CheckoutOrder:
    owned_order = select(PaymentOrder).where(PaymentOrder.order_ref == order_ref, PaymentOrder.user_id == user_id)
    order = db.scalar(owned_order)
    if order is None:
        raise HTTPException(404, "Không tìm thấy đơn thanh toán.")
    if order.status == "PENDING" and settings.VNPAY_TMN_CODE and settings.VNPAY_HASH_SECRET:
        now = datetime.now(timezone.utc)
        reservation = db.execute(update(PaymentOrder).where(
            PaymentOrder.id == order.id, PaymentOrder.user_id == user_id, PaymentOrder.status == "PENDING",
            or_(PaymentOrder.last_query_at.is_(None), PaymentOrder.last_query_at <= now - QUERY_INTERVAL),
        ).values(last_query_at=now).returning(PaymentOrder.created_at)).scalar_one_or_none()
        # Release transaction locks before contacting VNPAY so IPN can confirm in parallel.
        db.commit()
        if reservation is not None:
            result = query_paid_order(order_ref, reservation)
            if result is not None:
                confirm_order(db, result)
        order = db.scalar(owned_order.execution_options(populate_existing=True))
        if order is None:
            raise HTTPException(404, "Không tìm thấy đơn thanh toán.")
    return checkout_view(order, ip)


def request_query(payload: dict[str, str]) -> object:
    request = Request(QUERY_URL, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=4) as response:
        return json.loads(response.read(65536))


def query_paid_order(ref: str, created_at: datetime) -> dict[str, str] | None:
    payload = {
        "vnp_RequestId": uuid4().hex, "vnp_Version": "2.1.0", "vnp_Command": "querydr",
        "vnp_TmnCode": settings.VNPAY_TMN_CODE or "", "vnp_TxnRef": ref,
        "vnp_TransactionDate": vnpay_time(created_at), "vnp_CreateDate": vnpay_time(datetime.now(timezone.utc)),
        "vnp_IpAddr": "127.0.0.1", "vnp_OrderInfo": f"Tra cuu don LensLearn {ref}",
    }
    payload["vnp_SecureHash"] = sign("|".join(payload[key] for key in QUERY_REQUEST_FIELDS))
    try:
        result = request_query(payload)
    except (OSError, ValueError):
        logger.warning("VNPAY order status lookup unavailable for %s", ref)
        return None
    if not isinstance(result, dict):
        return None
    fields = {}
    for key in QUERY_RESULT_FIELDS:
        value = result.get(key)
        if value is not None and type(value) not in {int, str}:
            return None
        fields[key] = "" if value is None else str(value)
    signature = result.get("vnp_SecureHash")
    if (
        fields["vnp_ResponseId"] and fields["vnp_Command"] in {"", "querydr"}
        and fields["vnp_TmnCode"] == payload["vnp_TmnCode"] and fields["vnp_TxnRef"] == ref
        and fields["vnp_ResponseCode"] == "00" and fields["vnp_TransactionStatus"] in {"00", "02"}
        and fields["vnp_TransactionType"] == "01"
        and isinstance(signature, str) and re.fullmatch(r"[0-9a-fA-F]{128}", signature)
        and hmac.compare_digest(sign("|".join(fields.values())), signature.lower())
    ):
        return fields
    return None


def verified_params(items: list[tuple[str, str]]) -> dict[str, str] | None:
    params = {}
    for key, value in items:
        if not key.startswith("vnp_"):
            continue
        if key in params:
            return None
        params[key] = value
    received_hash = params.pop("vnp_SecureHash", "")
    params.pop("vnp_SecureHashType", None)
    if not (
        settings.VNPAY_TMN_CODE and settings.VNPAY_HASH_SECRET
        and params.get("vnp_TmnCode") == settings.VNPAY_TMN_CODE
        and re.fullmatch(r"[0-9a-fA-F]{128}", received_hash)
        and hmac.compare_digest(sign(encode_params(params)), received_hash.lower())
    ):
        return None
    return params


def callback_order(db: Session, params: dict[str, str], lock: bool = False) -> PaymentOrder | None:
    ref = params.get("vnp_TxnRef", "")
    if not REFERENCE.fullmatch(ref):
        return None
    query = select(PaymentOrder).where(PaymentOrder.order_ref == ref)
    return db.scalar(query.with_for_update().execution_options(populate_existing=True) if lock else query)


def amount_matches(order: PaymentOrder, params: dict[str, str]) -> bool:
    amount = params.get("vnp_Amount", "")
    return bool(re.fullmatch(r"[0-9]{1,12}", amount) and int(amount) == order.amount_vnd * 100)


def confirm_ipn(db: Session, items: list[tuple[str, str]]) -> tuple[str, str]:
    params = verified_params(items)
    if params is None:
        return "97", "Invalid Signature"
    return confirm_order(db, params)


def confirm_order(db: Session, params: dict[str, str]) -> tuple[str, str]:
    try:
        ref = params.get("vnp_TxnRef", "")
        if not REFERENCE.fullmatch(ref):
            return "01", "Order not found"
        user_id = db.scalar(select(PaymentOrder.user_id).where(PaymentOrder.order_ref == ref))
        if user_id is not None:
            # Account deletion also starts with the user row and clears the order's owner.
            db.scalar(select(User.user_id).where(User.user_id == user_id).with_for_update(key_share=True))
        order = callback_order(db, params, lock=True)
        if order is None:
            return "01", "Order not found"
        if not amount_matches(order, params):
            return "04", "Invalid Amount"
        if order.status != "PENDING":
            return "02", "Order already confirmed"
        code = params.get("vnp_ResponseCode", "")
        state = params.get("vnp_TransactionStatus", "")
        if not re.fullmatch(r"[0-9]{2}", code) or not re.fullmatch(r"[0-9]{2}", state):
            return "99", "Invalid transaction result"
        # An unfinished transaction must remain pending, not become a failed purchase.
        if state != "02" and not (code == "00" and state == "00"):
            return "99", "Transaction not finalized"
        order.response_code = code
        if code == "00" and state == "00":
            transaction = params.get("vnp_TransactionNo", "")
            date_text = params.get("vnp_PayDate", "")
            if not re.fullmatch(r"[0-9]{1,32}", transaction) or int(transaction) == 0 or not re.fullmatch(r"[0-9]{14}", date_text):
                return "99", "Invalid transaction details"
            try:
                paid_at = datetime.strptime(date_text, "%Y%m%d%H%M%S").replace(tzinfo=LOCAL_TZ)
            except ValueError:
                return "99", "Invalid payment date"
            order.status = "PAID"
            order.paid_at = paid_at
            order.provider_transaction = transaction
            db.flush()  # Enforce provider transaction uniqueness before granting access.
            if order.user_id is not None:
                db.execute(insert(TopicPurchase).values(
                    user_id=order.user_id, topic_id=order.topic_id, order_id=order.id,
                ).on_conflict_do_nothing(index_elements=[TopicPurchase.user_id, TopicPurchase.topic_id]))
        else:
            order.status = "FAILED"
        db.commit()
        return "00", "Confirm Success"
    except SQLAlchemyError:
        db.rollback()
        logger.warning("VNPAY confirmation could not update order %s", params.get("vnp_TxnRef", "")[:32])
        return "99", "Unknown error"


def browser_result(db: Session, items: list[tuple[str, str]]) -> tuple[str, str] | None:
    params = verified_params(items)
    if params is None:
        return None
    order = callback_order(db, params)
    if order is None or not amount_matches(order, params):
        return None
    ref = order.order_ref
    if (
        settings.VNPAY_SANDBOX_CONFIRM_RETURN and checkout_ready()
    ):
        # Explicit Sandbox demo mode also supports LAN/tunnel return URLs.
        # Both success and cancellation still require the merchant signature and exact amount.
        confirm_order(db, params)
    # Use the stored status after verification, including an IPN that arrived in parallel.
    status = db.scalar(select(PaymentOrder.status).where(PaymentOrder.order_ref == ref))
    return (ref, status) if status is not None else None


def revenue(db: Session, days: int) -> RevenueReport:
    today = datetime.now(LOCAL_TZ).date()
    first = today - timedelta(days=days - 1)
    start = datetime.combine(first, time.min, LOCAL_TZ)
    stop = datetime.combine(today + timedelta(days=1), time.min, LOCAL_TZ)
    day = cast(func.timezone("Asia/Ho_Chi_Minh", PaymentOrder.paid_at), Date).label("date")
    filters = (PaymentOrder.status == "PAID", PaymentOrder.paid_at >= start, PaymentOrder.paid_at < stop)
    by_day: dict[date, tuple[int, int]] = {
        day_key: (amount, orders)
        for day_key, amount, orders in db.execute(
            select(day, func.sum(PaymentOrder.amount_vnd), func.count()).where(*filters).group_by(day)
        )
    }
    amount = func.sum(PaymentOrder.amount_vnd).label("revenue_vnd")
    by_topic = db.execute(select(
        PaymentOrder.topic_id, Topic.name.label("topic_name"), amount, func.count().label("paid_orders"),
    ).join(Topic, Topic.topic_id == PaymentOrder.topic_id).where(*filters)
        .group_by(PaymentOrder.topic_id, Topic.name).order_by(amount.desc(), PaymentOrder.topic_id)).mappings().all()
    daily = []
    for index in range(days):
        day_key = first + timedelta(days=index)
        amount_vnd, orders = by_day.get(day_key, (0, 0))
        daily.append({"date": day_key, "revenue_vnd": amount_vnd, "paid_orders": orders})
    return RevenueReport(
        days=days, daily=daily, topics=by_topic,
        total_revenue_vnd=sum(row["revenue_vnd"] for row in daily),
        paid_orders=sum(row["paid_orders"] for row in daily),
    )
