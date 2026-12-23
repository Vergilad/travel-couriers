from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from datetime import datetime, timezone
from mailers import notify
from rate_limit import check_bucket
from db import get_conn, fetchone
from error_handlers import handle_db_errors
from models import MessageCreate
from routers.auth import get_current_user
from moderation import contact_closed

router = APIRouter()


def _assert_participant(thread_id: str, user_id: str):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT user_id FROM thread_participants"
            " WHERE thread_id = %s AND user_id = %s",
            (thread_id, user_id),
        )
        if not fetchone(cur):
            raise HTTPException(403, "Not a participant in this thread")


@router.post("")
@handle_db_errors("send message")
async def send_message(body: MessageCreate, tasks: BackgroundTasks, user=Depends(get_current_user)):
    check_bucket("messages:" + user.id, 200)
    text = body.body.strip()
    if not text:
        raise HTTPException(400, "Message body cannot be empty")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT tp.user_id FROM thread_participants tp"
            " JOIN profiles p ON tp.user_id=p.id WHERE thread_id=%s AND NOT p.is_banned"
            " AND EXISTS (SELECT 1 FROM thread_participants WHERE thread_id=%s AND user_id=%s)",
            (body.thread_id, body.thread_id, user.id),
        )
        ids = [str(row["user_id"]) for row in cur.fetchall()]
        if len(ids) != 2 or contact_closed(cur, *ids):
            raise HTTPException(403, "Conversation unavailable")
        cur.execute("SELECT 1 FROM delivery_confirmations WHERE thread_id=%s AND received_at IS NOT NULL",
                    (body.thread_id,))
        if cur.fetchone():
            raise HTTPException(409, "Conversation archived")
        cur.execute(
            "INSERT INTO messages (thread_id, sender_id, body, is_system)"
            " VALUES (%s, %s, %s, FALSE) RETURNING *",
            (body.thread_id, user.id, text),
        )
        tasks.add_task(notify, body.thread_id, user.id, "message")
        return fetchone(cur)


@router.patch("/thread/{thread_id}/read")
@handle_db_errors("mark as read")
async def mark_thread_read(thread_id: str, user=Depends(get_current_user)):
    _assert_participant(thread_id, user.id)
    now = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE messages SET read_at = %s WHERE thread_id = %s"
            " AND sender_id <> %s AND read_at IS NULL",
            (now, thread_id, user.id),
        )
    return {"ok": True}
