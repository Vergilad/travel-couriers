"""Optional transactional mail. Never include chat contents or handoff codes."""
import json
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import urlsplit

from db import get_conn
from moderation import contact_closed

log = logging.getLogger(__name__)


def origin():
    return os.getenv("FRONTEND_URL", "").rstrip("/")


def configured():
    url = urlsplit(origin())
    return bool(url.scheme == "https" and url.hostname and not url.path and not url.query
                and not url.fragment and not url.username and os.getenv("SMTP_HOST")
                and os.getenv("SMTP_FROM"))


def send(address, subject, text):
    try:
        msg = EmailMessage()
        msg["From"] = os.environ["SMTP_FROM"]
        msg["To"] = address
        if len(msg["To"].addresses) != 1 or msg["To"].addresses[0].addr_spec != address:
            raise ValueError("Invalid mail recipient")
        msg["Subject"] = subject
        msg.set_content(text)
        host = os.environ["SMTP_HOST"]
        port = int(os.getenv("SMTP_PORT", "465"))
        tls = ssl.create_default_context()
        with (smtplib.SMTP_SSL(host, port, timeout=10, context=tls) if port == 465
              else smtplib.SMTP(host, port, timeout=10)) as smtp:
            if port != 465:
                smtp.starttls(context=tls)
            if os.getenv("SMTP_USER"):
                smtp.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            smtp.send_message(msg, to_addrs=[address])
    except Exception as exc:
        log.warning("Mail delivery failed (%s)", type(exc).__name__)


def preferences(cur, uid):
    cur.execute(
        "SELECT payload FROM notification_log WHERE user_id=%s AND kind='preferences'"
        " ORDER BY sent_at DESC LIMIT 1", (uid,),
    )
    row = cur.fetchone()
    if not row:
        return {"messages": False, "plans": False, "language": "en"}
    return json.loads(row["payload"]) if isinstance(row["payload"], str) else row["payload"]


SUBJECTS = {
    "message": ("New message", "Новое сообщение"),
    "proposal": ("New proposal", "Новое предложение"),
    "accepted": ("Plan confirmed", "План подтверждён"),
    "cancelled": ("Plan cancelled", "План отменён"),
    "withdrawn": ("Proposal closed", "Предложение снято"),
    "handed": ("Parcel handed over", "Посылка передана"),
    "delivered": ("Delivery confirmed", "Доставка подтверждена"),
}


def notify(thread_id, actor, event):
    if not configured():
        return
    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT u.id,u.email FROM thread_participants tp JOIN users u ON u.id=tp.user_id"
                " JOIN profiles p ON p.id=u.id WHERE tp.thread_id=%s AND u.id<>%s"
                " AND NOT p.is_banned FOR UPDATE OF u", (thread_id, actor),
            )
            user = cur.fetchone()
            if not user or contact_closed(cur, actor, user["id"]):
                return
            uid = user["id"]
            prefs = preferences(cur, uid)
            if not prefs["messages" if event == "message" else "plans"]:
                return
            # One message reminder per thread per ten minutes. Plan changes are separate.
            if event == "message":
                cur.execute(
                    "SELECT 1 FROM notification_log WHERE user_id=%s AND kind='message'"
                    " AND payload->>'thread'=%s AND sent_at>now()-interval '10 minutes'",
                    (uid, thread_id),
                )
                if cur.fetchone():
                    return
            cur.execute(
                "INSERT INTO notification_log (user_id,kind,payload) VALUES (%s,%s,%s)",
                (uid, event, json.dumps({"thread": thread_id})),
            )
        ru = prefs["language"] == "ru"
        subject = SUBJECTS[event][int(ru)] + " · Portami"
        settings = "Настройки уведомлений" if ru else "Change email preferences"
        send(user["email"], subject, f"{subject}\n{origin()}/messages/{thread_id}\n\n{settings}\n{origin()}/settings")
    except Exception as exc:
        log.warning("Notification failed (%s)", type(exc).__name__)

