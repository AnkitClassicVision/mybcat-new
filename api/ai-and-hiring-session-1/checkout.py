"""Production BILL checkout for AI and Hiring Session 1.

Vercel Python function. Credentials come from BILLCOM_* env vars.
This file refuses any gateway that is not production BILL.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request
import uuid
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler

PROD = "https://gateway.prod.bill.com/connect/v3"
OFFERS = {
    "individual": ("AI and Hiring Session 1: Individual", Decimal("97.00"), 1),
    "company5": ("AI and Hiring Session 1: Company (up to 5)", Decimal("397.00"), 5),
}


def money(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def bill(method: str, path: str, body: dict | None, session: str | None) -> dict:
    base = os.environ.get("BILLCOM_BASE_URL") or PROD
    if "gateway.prod.bill.com" not in base or "stage" in base:
        raise RuntimeError("production_base_required")
    if (os.environ.get("BILLCOM_ENV") or "production").lower() != "production":
        raise RuntimeError("production_env_required")
    data = json.dumps(body).encode() if body is not None else None
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "devKey": os.environ["BILLCOM_DEV_KEY"],
    }
    if session:
        headers["sessionId"] = session
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=25) as response:
        raw = response.read()
        return json.loads(raw.decode()) if raw else {}


def login() -> str:
    result = bill("POST", "/login", {
        "username": os.environ["BILLCOM_USERNAME"],
        "password": os.environ["BILLCOM_PASSWORD"],
        "organizationId": os.environ["BILLCOM_ORG_ID"],
        "devKey": os.environ["BILLCOM_DEV_KEY"],
    }, None)
    session = result.get("sessionId")
    if not session:
        raise RuntimeError("login_failed")
    return session


def checkout(payload: dict) -> dict:
    offer_id = str(payload.get("offer") or "")
    if offer_id not in OFFERS:
        raise ValueError("Choose the individual seat or the company pass.")
    name, amount, seats = OFFERS[offer_id]
    first = str(payload.get("first_name") or "").strip()
    last = str(payload.get("last_name") or "").strip()
    email = str(payload.get("email") or "").strip()
    company = str(payload.get("company") or "").strip()
    if not first or not last:
        raise ValueError("Enter first and last name.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ValueError("Enter a valid billing email.")
    if offer_id == "company5" and not company:
        raise ValueError("Enter the company name for the five-person pass.")
    customer_name = f"{first} {last}" if offer_id == "individual" else company
    order_id = f"AIH1-{uuid.uuid4().hex[:10]}"
    session = login()
    customer = bill("POST", "/customers", {"name": customer_name, "email": email}, session)
    invoice = bill("POST", "/invoices", {
        "customer": {"id": customer["id"]},
        "invoiceLineItems": [{
            "quantity": 1,
            "description": name,
            "price": money(amount),
        }],
        "invoiceNumber": f"MB-{uuid.uuid4().hex[:18]}",
        "processingOptions": {"sendEmail": False},
        "enableCardPayment": True,
        "convenienceFee": {"percentage": 0.0},
    }, session)
    link = bill("POST", f"/invoices/{invoice['id']}/payment-link", {
        "customerId": customer["id"],
        "email": email,
    }, session)
    url = link.get("paymentLink") or link.get("url")
    if not url or "bill.com" not in url:
        raise RuntimeError("missing_payment_link")
    return {
        "ok": True,
        "order_id": order_id,
        "amount_display": f"${money(amount)}",
        "seats": seats,
        "payment_url": url,
        "message": f"BILL invoice created for {name}. Open the private payment link to finish.",
    }


class handler(BaseHTTPRequestHandler):
    def _send(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Robots-Tag", "noindex")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            result = checkout(json.loads(raw.decode() or "{}"))
            self._send(200, result)
        except ValueError as exc:
            self._send(400, {"ok": False, "error": str(exc)})
        except Exception:
            self._send(500, {"ok": False, "error": "checkout_failed"})

    def do_GET(self) -> None:  # noqa: N802
        self._send(405, {"ok": False, "error": "method"})

    def log_message(self, format: str, *args) -> None:  # noqa: A003
        return
