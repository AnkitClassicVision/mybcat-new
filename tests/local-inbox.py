"""Offline QA consumer. Delivers only synthetic Twenty fixtures to loopback Mailpit.

Exercise twice for the same saved note. The inbox is the test ledger here, not
a production queue or a concurrency guarantee. No external relay is used.
"""
import hashlib
import http.client
import json
import re
import smtplib
import sys
import time
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from pathlib import Path
from contextlib import closing

BASE = Path(__file__).resolve().parent.parent
DECK = BASE / "public/presentations/ai-in-optometry-idoc-connections-2026.pdf"
BOOK = BASE / "files/idoc/IDOC-Connections-Practice-Workbook.xlsx"


def read_inbox(path):
    with closing(http.client.HTTPConnection("127.0.0.1", 4329, timeout=5)) as client:
        client.request("GET", "/api/v1/" + path)
        response = client.getresponse()
        if response.status != 200:
            raise RuntimeError("Mailpit unavailable")
        return response.read()


def matches(key):
    messages = json.loads(read_inbox("messages?limit=200"))["messages"]
    return [m["ID"] for m in messages if m["MessageID"].strip("<>") == key]


def deliver(key, recipient, subject, body, attachments=()):
    message = EmailMessage()
    message["Message-ID"] = f"<{key}>"
    message["From"] = "staging@example.test"
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    expected = {}
    for file, subtype in attachments:
        raw = file.read_bytes()
        message.add_attachment(raw, maintype="application", subtype=subtype, filename=file.name)
        expected[file.name] = hashlib.sha256(raw).digest()
    if not matches(key):
        with smtplib.SMTP("127.0.0.1", 4330, timeout=10) as transport:
            if transport.send_message(message):
                raise RuntimeError("Rejected recipient")
    for _ in range(30):
        found = matches(key)
        if found:
            break
        time.sleep(0.1)
    if len(found) != 1:
        raise RuntimeError("Incorrect receipt count")
    saved = BytesParser(policy=policy.default).parsebytes(read_inbox(f"message/{found[0]}/raw"))
    parts = list(saved.iter_attachments())
    actual = {p.get_filename(): hashlib.sha256(p.get_payload(decode=True)).digest() for p in parts}
    if (saved["To"] != recipient or saved["Subject"] != subject
            or saved.get_body().get_content().strip() != body or len(parts) != len(expected)
            or actual != expected):
        raise RuntimeError("Incorrect message or attachment")


def check(data):
    campaign = data["campaign"]
    email = data["email"]
    if not re.fullmatch(r"synthetic-[a-f0-9]{8}-[a-z-]+-(390|1366)@example\.org", email):
        raise ValueError("Only local test recipients allowed")
    if not re.fullmatch(r"[a-z-]+", campaign) or f"-{campaign}-" not in email:
        raise ValueError("Campaign mismatch")
    key = hashlib.sha256(data["noteId"].encode()).hexdigest()[:24]
    deliver(f"sales-{key}@example.test", "sales@example.test",
            f"[QA] Website follow-up · {campaign}", "Review the assigned task in the isolated Twenty workspace.")
    if campaign in ("idoc-qr", "idoc-booth", "idoc-followup"):
        deliver(f"kit-{key}@example.test", email, "[QA] IDOC Connections practice kit",
                "The session slides and review workbook are attached. Start with the Snapshot tab.",
                [(DECK, "pdf"), (BOOK, "vnd.openxmlformats-officedocument.spreadsheetml.sheet")])


if __name__ == "__main__":
    check(json.load(sys.stdin))
