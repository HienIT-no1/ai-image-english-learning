import hashlib
import hmac
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.core.config import settings
from app.services import payment_service
from tests.test_admin_flow import admin
from tests.test_session_collection import api, register
from tests.test_topic_flow import isolated_db


VIETNAM = timezone(timedelta(hours=7))
MERCHANT = "TEST9999"
SECRET = "test-only-vnpay-secret"


@pytest.fixture()
def sandbox(monkeypatch):
    monkeypatch.setattr(settings, "VNPAY_TMN_CODE", MERCHANT)
    monkeypatch.setattr(settings, "VNPAY_HASH_SECRET", SECRET)
    monkeypatch.setattr(settings, "VNPAY_RETURN_URL", "https://lenslearn.example/payments/vnpay/return")
    monkeypatch.setattr(settings, "VNPAY_WEB_RESULT_URL", "https://lenslearn.example/chu-de")
    monkeypatch.setattr(settings, "VNPAY_SANDBOX_CONFIRM_RETURN", False)
    monkeypatch.setattr(payment_service, "request_query", lambda payload: {"vnp_ResponseCode": "91"})


def make_topic(client, admin_headers, slug, price=0):
    response = client.post("/admin/topics", headers=admin_headers, json={
        "name": slug, "slug": slug, "symbol": "VIP", "is_paid": price > 0, "price_vnd": price,
    })
    assert response.status_code == 201, response.text
    return response.json()["topic_id"]


def new_checkout(topic):
    return {"topic_id": topic, "client_order_id": str(uuid4())}


def digest(params):
    encoded = urlencode(sorted(params.items())).replace("~", "%7E")
    return hmac.new(SECRET.encode(), encoded.encode(), hashlib.sha512).hexdigest()


def callback(order, **overrides):
    fields = {
        "vnp_TmnCode": MERCHANT, "vnp_Amount": str(order["amount_vnd"] * 100),
        "vnp_TxnRef": order["order_ref"], "vnp_ResponseCode": "00", "vnp_TransactionStatus": "00",
        "vnp_PayDate": datetime.now(VIETNAM).strftime("%Y%m%d%H%M%S"),
        "vnp_TransactionNo": "38102106", "vnp_OrderInfo": "Thanh toan chu de LensLearn",
    } | overrides
    return fields | {"vnp_SecureHash": digest(fields)}


def test_checkout_ipn_unlocks_once_and_reports_revenue(api, sandbox):
    client, engine, _ = api
    _, buyer = register(client, "vip_buyer")
    _, other = register(client, "vip_other")
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, "vip-classroom", 45000)
    free = make_topic(client, admin_headers, "free-classroom")
    words_url = f"/topics/{topic}/vocabularies"
    checkout = new_checkout(topic)

    assert client.post("/payments/orders", json=checkout).status_code == 401
    assert client.get("/admin/payments/revenue", headers=buyer).status_code == 403
    assert client.post("/payments/orders", headers=buyer, json=new_checkout(free)).status_code == 409
    assert client.get(words_url, headers=buyer).status_code == 403

    with ThreadPoolExecutor(max_workers=3) as pool:
        requests = [checkout, checkout, new_checkout(topic)]
        orders = list(pool.map(lambda body: client.post("/payments/orders", headers=buyer, json=body), requests))
    assert all(response.status_code == 200 for response in orders)
    order = orders[0].json()
    assert all(response.json()["order_ref"] == order["order_ref"] for response in orders)
    assert order["status"] == "PENDING"
    checkout_url = urlsplit(order["payment_url"])
    assert (checkout_url.scheme, checkout_url.hostname, checkout_url.path) == (
        "https", "sandbox.vnpayment.vn", "/paymentv2/vpcpay.html",
    )
    query = dict(parse_qsl(checkout_url.query))
    signature = query.pop("vnp_SecureHash")
    assert signature == digest(query)
    assert query["vnp_Version"] == "2.1.0"
    assert query["vnp_Amount"] == "4500000"
    assert query["vnp_ReturnUrl"] == settings.VNPAY_RETURN_URL
    assert query["vnp_TxnRef"] == order["order_ref"]
    assert client.post("/payments/orders", headers=buyer, json=checkout | {"topic_id": free}).status_code == 409

    updated = client.put(f"/admin/topics/{topic}", headers=admin_headers, json={
        "name": "vip-classroom", "slug": "vip-classroom", "symbol": "VIP", "is_paid": True, "price_vnd": 59000,
    })
    assert updated.status_code == 200
    order_url = f"/payments/orders/{order['order_ref']}"
    assert client.get(order_url, headers=other).status_code == 404
    assert client.get(order_url, headers=buyer).json()["amount_vnd"] == 45000
    signed = callback(order)
    returned = client.get("/payments/vnpay/return", params=signed, follow_redirects=False)
    assert returned.status_code == 303
    assert returned.headers["location"] == f"{settings.VNPAY_WEB_RESULT_URL}?payment_order={order['order_ref']}"
    assert client.get(order_url, headers=buyer).json()["status"] == "PENDING"
    assert client.get(words_url, headers=buyer).status_code == 403
    assert client.get("/admin/payments/revenue", headers=admin_headers).json()["total_revenue_vnd"] == 0

    ipn = "/payments/vnpay/ipn"
    assert client.get(ipn, params=callback(order, vnp_TmnCode="OTHER")).json()["RspCode"] == "97"
    assert client.get(ipn, params=signed | {"vnp_SecureHash": "0" * 128}).json()["RspCode"] == "97"
    assert client.get(ipn, params=list(signed.items()) + [("vnp_Amount", signed["vnp_Amount"])]).json()["RspCode"] == "97"
    assert client.get(ipn, params=callback(order, vnp_Amount="5900000")).json()["RspCode"] == "04"
    assert client.get(ipn, params=callback(order, vnp_TxnRef=uuid4().hex)).json()["RspCode"] == "01"

    with ThreadPoolExecutor(max_workers=2) as pool:
        confirmations = list(pool.map(lambda _: client.get(ipn, params=signed).json()["RspCode"], range(2)))
    assert sorted(confirmations) == ["00", "02"]
    settled = client.get(order_url, headers=buyer).json()
    assert settled["status"] == "PAID" and settled["payment_url"] is None and settled["paid_at"]
    assert client.get(words_url, headers=buyer).status_code == 200
    assert client.get(words_url, headers=other).status_code == 403
    assert client.post("/payments/orders", headers=buyer, json=new_checkout(topic)).json()["status"] == "PAID"
    with engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM payment_orders")).scalar_one() == 1
        assert connection.execute(text("SELECT count(*) FROM topic_purchases")).scalar_one() == 1
    report = client.get("/admin/payments/revenue?days=1", headers=admin_headers).json()
    assert report["total_revenue_vnd"] == 45000 and report["paid_orders"] == 1
    paid_day = datetime.strptime(signed["vnp_PayDate"], "%Y%m%d%H%M%S").date().isoformat()
    assert report["daily"] == [{"date": paid_day, "revenue_vnd": 45000, "paid_orders": 1}]
    assert report["topics"] == [{"topic_id": topic, "topic_name": "vip-classroom", "revenue_vnd": 45000, "paid_orders": 1}]


def test_cancelled_and_expired_orders_do_not_unlock_topics(api, sandbox, monkeypatch):
    client, engine, _ = api
    _, buyer = register(client, "vip_retry")
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, "vip-weather", 5000)
    route = "/payments/orders"
    ipn = "/payments/vnpay/ipn"
    with monkeypatch.context() as config:
        config.setattr(settings, "VNPAY_HASH_SECRET", None)
        assert client.post(route, headers=buyer, json=new_checkout(topic)).status_code == 503
    cancelled = client.post(route, headers=buyer, json=new_checkout(topic)).json()
    signed = callback(cancelled, vnp_ResponseCode="24", vnp_TransactionStatus="02", vnp_TransactionNo="0")
    assert client.get(ipn, params=signed).json()["RspCode"] == "00"
    assert client.get(f"{route}/{cancelled['order_ref']}", headers=buyer).json()["status"] == "FAILED"
    expired = client.post(route, headers=buyer, json=new_checkout(topic)).json()
    with engine.begin() as connection:
        connection.execute(text("""
            UPDATE payment_orders SET expires_at = now() - interval '5 seconds'
            WHERE order_ref = :ref
        """), {"ref": expired["order_ref"]})
    waiting = client.post(route, headers=buyer, json=new_checkout(topic))
    assert waiting.status_code == 200
    assert waiting.json()["order_ref"] == expired["order_ref"]
    assert waiting.json()["status"] == "EXPIRED"
    assert waiting.json()["retry_after"] and waiting.json()["payment_url"] is None
    with engine.begin() as connection:
        connection.execute(text("""
            UPDATE payment_orders SET created_at = now() - interval '20 minutes', expires_at = now() - interval '5 minutes'
            WHERE order_ref = :ref
        """), {"ref": expired["order_ref"]})
    state = client.get(f"{route}/{expired['order_ref']}", headers=buyer).json()
    assert state["status"] == "EXPIRED" and state["retry_after"] is None
    assert client.get(f"/topics/{topic}/vocabularies", headers=buyer).status_code == 403
    assert client.get("/admin/payments/revenue", headers=admin_headers).json()["paid_orders"] == 0
    replacement = client.post(route, headers=buyer, json=new_checkout(topic)).json()
    assert replacement["order_ref"] != expired["order_ref"] and replacement["status"] == "PENDING"


def test_query_status_verifies_provider_and_recovers_order_without_ipn(api, sandbox, monkeypatch):
    client, engine, _ = api
    _, buyer = register(client, "query_buyer")
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, "vip-query", 10000)
    order = client.post("/payments/orders", headers=buyer, json=new_checkout(topic)).json()
    order_url = f"/payments/orders/{order['order_ref']}"
    signed_url = dict(parse_qsl(urlsplit(order["payment_url"]).query))
    response = {
        "vnp_ResponseId": "123", "vnp_Command": "querydr", "vnp_ResponseCode": "00", "vnp_Message": "Success",
        "vnp_TmnCode": MERCHANT, "vnp_TxnRef": order["order_ref"], "vnp_Amount": 1000000, "vnp_BankCode": "NCB",
        "vnp_PayDate": datetime.now(VIETNAM).strftime("%Y%m%d%H%M%S"), "vnp_TransactionNo": "38102106",
        "vnp_TransactionType": "01", "vnp_TransactionStatus": "00", "vnp_OrderInfo": "Tra cuu don LensLearn",
    }
    requests = []

    def provider(payload):
        requests.append(payload)
        assert payload["vnp_TransactionDate"] == signed_url["vnp_CreateDate"]
        expected = "|".join(payload[key] for key in (
            "vnp_RequestId", "vnp_Version", "vnp_Command", "vnp_TmnCode", "vnp_TxnRef", "vnp_TransactionDate",
            "vnp_CreateDate", "vnp_IpAddr", "vnp_OrderInfo",
        ))
        assert payload["vnp_SecureHash"] == hmac.new(SECRET.encode(), expected.encode(), hashlib.sha512).hexdigest()
        encoded = "|".join(map(str, response.values())) + "||"
        signature = hmac.new(SECRET.encode(), encoded.encode(), hashlib.sha512).hexdigest()
        return response | {"vnp_SecureHash": signature if len(requests) > 1 else "0" * 128}

    monkeypatch.setattr(payment_service, "request_query", provider)
    assert client.get(order_url, headers=buyer).json()["status"] == "PENDING"
    assert client.get(order_url, headers=buyer).json()["status"] == "PENDING"
    assert len(requests) == 1
    with engine.begin() as connection:
        connection.execute(text("UPDATE payment_orders SET last_query_at = NULL"))
    assert client.get(order_url, headers=buyer).json()["status"] == "PAID"
    assert client.get(f"/topics/{topic}/vocabularies", headers=buyer).status_code == 200
    assert client.get("/payments/vnpay/ipn", params=callback(order)).json()["RspCode"] == "02"
    report = client.get("/admin/payments/revenue", headers=admin_headers).json()
    assert report["total_revenue_vnd"] == 10000 and report["paid_orders"] == 1


def test_local_signed_return_unlocks_and_updates_revenue_before_redirect(api, sandbox, monkeypatch):
    client, engine, _ = api
    _, buyer = register(client, "return_buyer")
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, "vip-local-return", 10000)
    order = client.post("/payments/orders", headers=buyer, json=new_checkout(topic)).json()
    order_url = f"/payments/orders/{order['order_ref']}"
    route = "/payments/vnpay/return"
    signed = callback(order)
    monkeypatch.setattr(settings, "VNPAY_SANDBOX_CONFIRM_RETURN", True)
    # Sandbox demo confirmation supports a phone reaching the laptop over Wi-Fi.
    monkeypatch.setattr(settings, "VNPAY_RETURN_URL", "http://192.168.1.10:8000/payments/vnpay/return")
    client.get(route, params=callback(order, vnp_Amount="2000000"), follow_redirects=False)
    client.get(route, params=signed | {"vnp_SecureHash": "0" * 128}, follow_redirects=False)
    client.get(route, params=callback(order, vnp_TransactionStatus="01"), follow_redirects=False)
    assert client.get(order_url, headers=buyer).json()["status"] == "PENDING"
    for _ in range(2):
        assert client.get(route, params=signed, follow_redirects=False).status_code == 303
    assert client.get(order_url, headers=buyer).json()["status"] == "PAID"
    assert client.get(f"/topics/{topic}/vocabularies", headers=buyer).status_code == 200
    report = client.get("/admin/payments/revenue", headers=admin_headers).json()
    assert report["total_revenue_vnd"] == 10000 and report["paid_orders"] == 1


def test_android_checkout_shows_browser_confirmation_without_redirect(api, sandbox, monkeypatch):
    client, engine, _ = api
    _, buyer = register(client, "android_buyer")
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, "vip-android", 10000)
    monkeypatch.setattr(settings, "VNPAY_SANDBOX_CONFIRM_RETURN", True)
    monkeypatch.setattr(settings, "VNPAY_RETURN_URL", "http://127.0.0.1:8000/payments/vnpay/return")
    order = client.post("/payments/orders", headers=buyer, json=new_checkout(topic) | {"channel": "android"}).json()
    query = dict(parse_qsl(urlsplit(order["payment_url"]).query))
    assert query.pop("vnp_SecureHash") == digest(query)
    assert query["vnp_ReturnUrl"] == f"{settings.VNPAY_RETURN_URL}/android"
    path = urlsplit(query["vnp_ReturnUrl"]).path
    signed = callback(order)
    bad = client.get(path, params=signed | {"vnp_SecureHash": "0" * 128}, follow_redirects=False)
    assert "Chưa xác minh được kết quả thanh toán" in bad.text
    result = client.get(path, params=signed, follow_redirects=False)
    assert result.status_code == 200 and "location" not in result.headers
    assert "Thanh toán thành công" in result.text and "quay lại ứng dụng LensLearn" in result.text
    assert client.get(f"/payments/orders/{order['order_ref']}", headers=buyer).json()["status"] == "PAID"
    assert client.get(f"/topics/{topic}/vocabularies", headers=buyer).status_code == 200


@pytest.mark.parametrize('host', ['127.0.0.1', '192.168.1.10', 'pay.lenslearn.example'])
def test_signed_cancel_return_demo_finalizes_and_allows_retry(api, sandbox, monkeypatch, host):
    client, engine, _ = api
    _, buyer = register(client, 'cancel_return_buyer')
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, 'vip-cancel-return', 10000)
    order = client.post('/payments/orders', headers=buyer, json=new_checkout(topic)).json()
    signed = callback(order, vnp_ResponseCode='24', vnp_TransactionStatus='02', vnp_TransactionNo='0')
    path = f"/payments/orders/{order['order_ref']}"
    # Default integration still relies on IPN/QueryDR, not browser navigation.
    client.get('/payments/vnpay/return', params=signed, follow_redirects=False)
    assert client.get(path, headers=buyer).json()['status'] == 'PENDING'
    monkeypatch.setattr(settings, 'VNPAY_SANDBOX_CONFIRM_RETURN', True)
    monkeypatch.setattr(settings, 'VNPAY_RETURN_URL', f'http://{host}:8000/payments/vnpay/return')
    bad = signed | {'vnp_SecureHash': '0' * 128}
    client.get('/payments/vnpay/return/android', params=bad)
    assert client.get(path, headers=buyer).json()['status'] == 'PENDING'
    result = client.get('/payments/vnpay/return/android', params=signed)
    assert 'Thanh toán chưa thành công' in result.text
    assert client.get(path, headers=buyer).json()['status'] == 'FAILED'
    assert client.get(f'/topics/{topic}/vocabularies', headers=buyer).status_code == 403
    assert client.get('/admin/payments/revenue', headers=admin_headers).json()['total_revenue_vnd'] == 0
    assert client.get('/payments/vnpay/ipn', params=signed).json()['RspCode'] == '02'
    retry = client.post('/payments/orders', headers=buyer, json=new_checkout(topic)).json()
    assert retry['status'] == 'PENDING' and retry['order_ref'] != order['order_ref']


def test_unfinished_gateway_result_is_not_failed_or_unlocked(api, sandbox):
    client, engine, _ = api
    _, buyer = register(client, 'pending_gateway_buyer')
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, 'vip-unfinished', 10000)
    order = client.post('/payments/orders', headers=buyer, json=new_checkout(topic)).json()
    unfinished = callback(order, vnp_TransactionStatus='01')
    assert client.get('/payments/vnpay/ipn', params=unfinished).json()['RspCode'] == '99'
    assert client.get(f"/payments/orders/{order['order_ref']}", headers=buyer).json()['status'] == 'PENDING'
    assert client.get(f'/topics/{topic}/vocabularies', headers=buyer).status_code == 403
    assert client.get('/payments/vnpay/ipn', params=callback(order)).json()['RspCode'] == '00'


def test_signed_query_failed_transaction_finalizes_without_ipn(api, sandbox, monkeypatch):
    client, engine, _ = api
    _, buyer = register(client, 'query_failed_buyer')
    _, admin_headers = admin(client, engine)
    topic = make_topic(client, admin_headers, 'vip-query-failed', 10000)
    order = client.post('/payments/orders', headers=buyer, json=new_checkout(topic)).json()
    response = {
        'vnp_ResponseId': '456', 'vnp_Command': 'querydr', 'vnp_ResponseCode': '00',
        'vnp_Message': 'Success', 'vnp_TmnCode': MERCHANT, 'vnp_TxnRef': order['order_ref'],
        'vnp_Amount': 1000000, 'vnp_BankCode': 'NCB', 'vnp_TransactionNo': '0',
        'vnp_TransactionType': '01', 'vnp_TransactionStatus': '01',
    }
    def provider(payload):
        encoded = '|'.join(str(response.get(key, '')) for key in payment_service.QUERY_RESULT_FIELDS)
        signature = hmac.new(SECRET.encode(), encoded.encode(), hashlib.sha512).hexdigest()
        return response | {'vnp_SecureHash': signature}
    monkeypatch.setattr(payment_service, 'request_query', provider)
    path = f"/payments/orders/{order['order_ref']}"
    assert client.get(path, headers=buyer).json()['status'] == 'PENDING'
    response['vnp_TransactionStatus'] = '02'
    with engine.begin() as c:
        c.execute(text('UPDATE payment_orders SET last_query_at = NULL'))
    assert client.get(path, headers=buyer).json()['status'] == 'FAILED'
    assert client.get(f'/topics/{topic}/vocabularies', headers=buyer).status_code == 403
    assert client.get('/admin/payments/revenue', headers=admin_headers).json()['total_revenue_vnd'] == 0
