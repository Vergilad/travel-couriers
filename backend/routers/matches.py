"""The listing row serializes agreement changes across competing conversations."""
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from mailers import notify
from rate_limit import check_bucket
from db import get_conn, fetchone, fetchall
from models import HandoverCodeSubmit
from availability import expired
from routers.auth import get_current_user
from moderation import contact_closed

router = APIRouter()
MAX_CODE_ATTEMPTS = 5


class Plan(BaseModel):
    text: str = Field(min_length=1, max_length=500)


def _event(cur, thread_id, actor, body):
    # Only server actions create system messages. The proposal message ID
    # identifies the exact text the second person accepts.
    cur.execute(
        "INSERT INTO messages (thread_id, sender_id, body, is_system, created_at)"
        " VALUES (%s, %s, %s, TRUE, clock_timestamp()) RETURNING id",
        (thread_id, actor, body),
    )
    return str(cur.fetchone()["id"])


def _context(cur, thread_id, actor, lock=True):
    cur.execute(
        "SELECT l.* FROM listings l JOIN threads t ON t.listing_id=l.id"
        " JOIN thread_participants p ON p.thread_id=t.id"
        " WHERE t.id=%s AND p.user_id=%s" + (" FOR UPDATE OF l" if lock else ""),
        (thread_id, actor),
    )
    listing = fetchone(cur)
    if not listing:
        raise HTTPException(403, "Conversation unavailable")
    cur.execute("SELECT user_id FROM thread_participants WHERE thread_id=%s", (thread_id,))
    ids = [p["user_id"] for p in fetchall(cur)]
    cur.execute("SELECT user_id FROM match_confirmations WHERE thread_id=%s", (thread_id,))
    confirmed = {c["user_id"] for c in fetchall(cur)}
    cur.execute("SELECT * FROM delivery_confirmations WHERE thread_id=%s", (thread_id,))
    delivery = fetchone(cur)
    proposal = None
    if confirmed:
        cur.execute(
            "SELECT id, body FROM messages WHERE thread_id=%s AND is_system"
            " AND left(body, 5)='plan:' ORDER BY created_at DESC LIMIT 1", (thread_id,),
        )
        proposal = fetchone(cur)
    owner = listing["owner_id"]
    other = next((uid for uid in ids if uid != owner), None)
    courier, sender = (owner, other) if listing["kind"] == "carry" else (other, owner)
    available = len(ids) == 2 and owner in ids
    blocked = not available or contact_closed(cur, *ids)
    if delivery and delivery["received_at"]:
        stage = "completed"
    elif not available:
        stage = "closed"
    elif delivery:
        stage = "handed_over" if delivery["handed_over_at"] else "in_transit"
    elif blocked or listing["is_hidden"] or listing["status"] != "open" or expired(listing):
        stage = "closed"
    elif confirmed:
        stage = "waiting" if actor in confirmed else "proposed"
    else:
        stage = "none"
    state = {
        "stage": stage, "blocked": blocked, "both_confirmed": bool(delivery),
        "me_confirmed": actor in confirmed, "other_confirmed": bool(confirmed - {actor}),
        "listing_kind": listing["kind"], "listing_status": listing["status"],
        "is_me_courier": actor == courier, "is_me_needer": actor == sender,
        "plan": proposal["body"][5:] if proposal else None,
        "plan_id": proposal["id"] if proposal else None,
        "handover_code": delivery["handover_code"] if stage == "handed_over" and actor == sender else None,
        "code_locked": bool(delivery and delivery["code_attempts"] >= MAX_CODE_ATTEMPTS),
    }
    return state, listing, [courier, sender], delivery


def _require(state, *stages):
    if state["stage"] not in stages:
        raise HTTPException(409, "Plan changed. Refresh this conversation.")


def _same_plan(state, plan_id):
    if state["plan_id"] != plan_id:
        raise HTTPException(409, "Plan changed. Review the latest proposal.")


@router.post("/propose")
def propose(tasks: BackgroundTasks, thread_id: str, body: Plan, user=Depends(get_current_user)):
    check_bucket("proposals:" + user.id, 20)
    text = body.text.strip()
    if not text:
        raise HTTPException(422, "Describe the plan")
    with get_conn() as conn, conn.cursor() as cur:
        state, *_ = _context(cur, thread_id, user.id)
        _require(state, "none")
        cur.execute("INSERT INTO match_confirmations (thread_id,user_id) VALUES (%s,%s)",
                    (thread_id, user.id))
        tasks.add_task(notify, thread_id, user.id, "proposal")
        return {"plan_id": _event(cur, thread_id, user.id, "plan:" + text)}


@router.post("/confirm")
def confirm_match(tasks: BackgroundTasks, thread_id: str, plan_id: str | None = None, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        state, listing, parties, _ = _context(cur, thread_id, user.id)
        _require(state, "proposed")
        _same_plan(state, plan_id)
        if listing["kind"] == "need":
            cur.execute(
                "SELECT 1 FROM threads t JOIN delivery_confirmations d ON t.id=d.thread_id"
                " WHERE t.listing_id=%s AND d.received_at IS NULL", (listing["id"],),
            )
            if cur.fetchone():
                raise HTTPException(409, "Request already taken")
            cur.execute("UPDATE listings SET status='matched' WHERE id=%s", (listing["id"],))
        cur.execute("INSERT INTO match_confirmations (thread_id,user_id) VALUES (%s,%s)",
                    (thread_id, user.id))
        cur.execute(
            "INSERT INTO delivery_confirmations (thread_id,courier_id,recipient_id)"
            " VALUES (%s,%s,%s)", (thread_id, *parties),
        )
        _event(cur, thread_id, user.id, "accepted")
        tasks.add_task(notify, thread_id, user.id, "accepted")
    return {"both_confirmed": True}


@router.post("/cancel")
def cancel(tasks: BackgroundTasks, thread_id: str, stage: str, plan_id: str | None = None, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        state, listing, _, _ = _context(cur, thread_id, user.id)
        _require(state, "waiting", "proposed", "in_transit")
        _require(state, stage)
        _same_plan(state, plan_id)
        if stage == "in_transit":
            cur.execute("DELETE FROM delivery_confirmations WHERE thread_id=%s", (thread_id,))
            if listing["kind"] == "need" and listing["status"] == "matched":
                cur.execute("UPDATE listings SET status='open' WHERE id=%s", (listing["id"],))
        cur.execute("DELETE FROM match_confirmations WHERE thread_id=%s", (thread_id,))
        _event(cur, thread_id, user.id, "cancelled" if stage == "in_transit" else "withdrawn")
        tasks.add_task(notify, thread_id, user.id, "cancelled" if stage == "in_transit" else "withdrawn")
    return {"ok": True}


def _new_code(cur, thread_id):
    code = f"{secrets.randbelow(1_000_000):06d}"
    cur.execute(
        "UPDATE delivery_confirmations SET handover_code=%s, code_attempts=0 WHERE thread_id=%s",
        (code, thread_id),
    )
    return code


@router.post("/handover")
def mark_handover(tasks: BackgroundTasks, thread_id: str, plan_id: str | None = None, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        state, _, _, delivery = _context(cur, thread_id, user.id)
        _require(state, "in_transit")
        _same_plan(state, plan_id)
        if delivery["courier_id"] != user.id:
            raise HTTPException(403, "Only the traveler can mark handoff")
        cur.execute("UPDATE delivery_confirmations SET handed_over_at=now() WHERE thread_id=%s",
                    (thread_id,))
        _new_code(cur, thread_id)
        _event(cur, thread_id, user.id, "handed")
        tasks.add_task(notify, thread_id, user.id, "handed")
    return {"handed_over": True}


@router.post("/regenerate-code")
def regenerate_code(thread_id: str, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        state, _, _, delivery = _context(cur, thread_id, user.id)
        _require(state, "handed_over")
        if delivery["recipient_id"] != user.id:
            raise HTTPException(403, "Sender only")
        return {"handover_code": _new_code(cur, thread_id)}


@router.post("/complete-with-code")
def complete_with_code(tasks: BackgroundTasks, payload: HandoverCodeSubmit, user=Depends(get_current_user)):
    thread_id = payload.thread_id
    with get_conn() as conn, conn.cursor() as cur:
        state, listing, parties, delivery = _context(cur, thread_id, user.id)
        _require(state, "handed_over")
        if delivery["courier_id"] != user.id or state["code_locked"]:
            raise HTTPException(403, "Code unavailable")
        if payload.code == delivery["handover_code"]:
            _archive_completion(cur, thread_id, listing, parties)
            _event(cur, thread_id, user.id, "delivered")
            tasks.add_task(notify, thread_id, user.id, "delivered")
            return {"completed": True}
        cur.execute("UPDATE delivery_confirmations SET code_attempts=code_attempts+1 WHERE thread_id=%s",
                    (thread_id,))
    # Commit the failed attempt before reporting it.
    raise HTTPException(400, "Wrong code")


def _archive_completion(cur, thread_id, listing, participant_ids):
    now = datetime.now(timezone.utc).isoformat()
    cur.execute(
        "UPDATE delivery_confirmations SET received_at = %s,"
        " handover_code = NULL, code_attempts = 0"
        " WHERE thread_id = %s",
        (now, thread_id),
    )

    cur.execute(
        "SELECT id, display_name, avatar_url FROM profiles"
        " WHERE id IN (%s, %s)",
        tuple(participant_ids),
    )
    prof_map = {p["id"]: p for p in fetchall(cur)}
    user_a_id = participant_ids[0]
    user_b_id = participant_ids[1]
    a = prof_map.get(user_a_id, {})
    b = prof_map.get(user_b_id, {})

    cur.execute(
        "INSERT INTO completed_deals (listing_id, kind, origin_city,"
        " origin_country, dest_city, dest_country, depart_date,"
        " arrive_date, user_a, user_b, user_a_name, user_a_avatar,"
        " user_b_name, user_b_avatar)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (
            listing.get("id"), listing.get("kind"),
            listing.get("origin_city"), listing.get("origin_country"),
            listing.get("dest_city"), listing.get("dest_country"),
            listing.get("depart_date"), listing.get("arrive_date"),
            user_a_id, user_b_id,
            a.get("display_name"), a.get("avatar_url"),
            b.get("display_name"), b.get("avatar_url"),
        ),
    )

    kind = listing.get("kind")
    if kind != "carry":
        cur.execute(
            "UPDATE listings SET status = 'completed' WHERE id = %s",
            (listing["id"],),
        )
