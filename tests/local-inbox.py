"""Offline QA. Deliver only synthetic Twenty fixtures to loopback Mailpit.

REST mode relays the application's exact MIME bytes and independently verifies
each saved task's mail. The older GraphQL test uses a separate fixture consumer.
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
from email.utils import parseaddr
from pathlib import Path
from contextlib import closing

BASE = Path(__file__).resolve().parent.parent
DECK = BASE / "public/presentations/ai-in-optometry-idoc-connections-2026.pdf"
BOOK = BASE / "files/idoc/IDOC-Connections-Practice-Workbook.xlsx"
INBOX = "qa-website@mybcat.com"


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


def parse_application_mail(raw):
    message = BytesParser(policy=policy.default).parsebytes(raw)
    if (len(message.get_all("To", [])) != 1 or message["To"] != INBOX
            or len(message.get_all("From", [])) != 1 or parseaddr(message["From"])[1] != INBOX
            or "Cc" in message or "Bcc" in message or "Reply-To" in message
            or not re.fullmatch(r"\[QA\] (Website follow-up - [a-z-]+|IDOC Connections practice kit)"
                                r" \[[a-f\d]{8}-[a-f\d]{4}\]", message["Subject"] or "")):
        raise ValueError("Unexpected QA mail headers")
    return message


def receive(raw):
    # Every Gmail API call is delivered. A second call must fail the count check.
    parse_application_mail(raw)
    with smtplib.SMTP("127.0.0.1", 4330, timeout=5) as smtp:
        if smtp.sendmail(INBOX, [INBOX], raw):
            raise RuntimeError("Mailpit rejected the message")


def verify(data):
    ref = data["ref"]
    campaign = data["campaign"]
    if not re.fullmatch(r"[a-f\d]{8}-[a-f\d]{4}", ref) or not re.fullmatch(r"[a-z-]+", campaign):
        raise ValueError("Invalid QA reference")
    suffix = f" [{ref}]"
    expected = {f"[QA] Website follow-up - {campaign}" + suffix:
                (f"A website inquiry is ready in Twenty. Open the assigned task with reference {ref}.", [])}
    if campaign in ("idoc-qr", "idoc-booth", "idoc-followup"):
        expected["[QA] IDOC Connections practice kit" + suffix] = (
            "Your IDOC Connections slides and practice workbook are attached.\n"
            "Start with Snapshot for missed calls, then open Pilot for the 30-day plan.\n\nMyBCAT",
            [DECK, BOOK])
    for _ in range(25):
        page = json.loads(read_inbox("messages?limit=200"))
        messages = page["messages"]
        if page["total"] != len(messages):
            raise RuntimeError("Incomplete mailbox search")
        found = [m for m in messages if m["Subject"].endswith(suffix)]
        if len(found) >= len(expected):
            break
        time.sleep(0.1)
    if sorted(m["Subject"] for m in found) != sorted(expected):
        raise RuntimeError("Missing or duplicate application mail")
    for item in found:
        msg = parse_application_mail(read_inbox(f"message/{item['ID']}/raw"))
        body, files = expected[msg["Subject"]]
        parts = list(msg.iter_attachments())
        if (msg.get_body().get_content().replace("\r\n", "\n").strip() != body or len(parts) != len(files)):
            raise RuntimeError("Incorrect body or attachment count")
        for part, file in zip(parts, files):
            if (part.get_filename() != file.name
                    or hashlib.sha256(part.get_payload(decode=True)).digest() != hashlib.sha256(file.read_bytes()).digest()):
                raise RuntimeError("Incorrect attachment")
    return [{"id": item["ID"], "subject": item["Subject"], "verified": True} for item in found]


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
    if sys.argv[1:] == ["--receive"]:
        receive(sys.stdin.buffer.read())
    elif sys.argv[1:] == ["--verify"]:
        json.dump(verify(json.load(sys.stdin)), sys.stdout)
    elif len(sys.argv) == 1:
        check(json.load(sys.stdin))
    else:
        raise ValueError("Unknown test mode")
