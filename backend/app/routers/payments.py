from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.core.auth import get_current_admin, get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.schemas.payment import CheckoutOrder, CheckoutRequest, RevenueReport
from app.services import payment_service

router = APIRouter(prefix="/payments", tags=["Payments"])
admin_router = APIRouter(prefix="/admin/payments", tags=["Admin"], dependencies=[Depends(get_current_admin)])
NO_CACHE = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}


@router.post("/orders", response_model=CheckoutOrder)
def create_order(data: CheckoutRequest, request: Request, response: Response,
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    response.headers.update(NO_CACHE)
    return payment_service.create_order(db, user, data, request.client.host if request.client else "127.0.0.1")


@router.get("/orders/{order_ref}", response_model=CheckoutOrder)
def order_status(request: Request, response: Response, order_ref: str = Path(pattern=r"^[0-9a-f]{32}$"),
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    response.headers.update(NO_CACHE)
    return payment_service.order_for_user(db, user.user_id, order_ref, request.client.host if request.client else "127.0.0.1")


@router.get("/vnpay/ipn")
def ipn(request: Request, db: Session = Depends(get_db)):
    code, message = payment_service.confirm_ipn(db, request.query_params.multi_items())
    return JSONResponse({"RspCode": code, "Message": message}, headers=NO_CACHE)


@router.get("/vnpay/return", response_class=HTMLResponse)
def browser_return(request: Request, db: Session = Depends(get_db)):
    result = payment_service.browser_result(db, request.query_params.multi_items())
    if result is not None:
        ref, _ = result
        target = settings.VNPAY_WEB_RESULT_URL
        try:
            url = urlsplit(target)
            if url.scheme in {"http", "https"} and url.hostname and not url.username:
                params = [(k, v) for k, v in parse_qsl(url.query) if k != "payment_order"]
                params.append(("payment_order", ref))
                destination = urlunsplit(url._replace(query=urlencode(params), fragment=""))
                return RedirectResponse(destination, status_code=303, headers=NO_CACHE)
        except ValueError:
            pass
    message = (
        "Hãy trở lại LensLearn để kiểm tra trạng thái đơn thanh toán."
        if result is not None else "Chưa xác minh được thông tin trả về. Hãy kiểm tra trạng thái đơn trong LensLearn."
    )
    return result_page("VNPay Sandbox", message)


@router.get("/vnpay/return/android", response_class=HTMLResponse)
def android_return(request: Request, db: Session = Depends(get_db)):
    result = payment_service.browser_result(db, request.query_params.multi_items())
    heading = {
        "PAID": "Thanh toán thành công",
        "FAILED": "Thanh toán chưa thành công",
        "PENDING": "Đang chờ xác nhận thanh toán",
    }.get(result[1] if result else "", "Chưa xác minh được kết quả thanh toán")
    return result_page(heading, "Bạn có thể đóng trang này và quay lại ứng dụng LensLearn để kiểm tra đơn.")


def result_page(heading: str, message: str) -> HTMLResponse:
    return HTMLResponse(
        f'<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        '<title>LensLearn · VNPay Sandbox</title><style>body{font:1rem/1.6 system-ui;background:#f5f6fa;color:#182238;margin:0;padding:2rem 1rem}'
        'main{max-width:30rem;margin:8vh auto;padding:1.5rem;background:white;border-radius:1rem}h1{line-height:1.25}</style>'
        f'<main><p>LensLearn · VNPay Sandbox</p><h1>{heading}</h1><p>{message}</p></main></html>',
        headers=NO_CACHE,
    )


@admin_router.get("/revenue", response_model=RevenueReport)
def revenue(response: Response, days: int = Query(30, ge=1, le=90), db: Session = Depends(get_db)):
    response.headers.update(NO_CACHE)
    return payment_service.revenue(db, days)
