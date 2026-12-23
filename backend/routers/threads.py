from fastapi import APIRouter, Depends, HTTPException
from db import get_conn, fetchone, fetchall
from routers.auth import get_current_user
from moderation import contact_closed
from availability import expired
from routers.matches import _context

router = APIRouter()


def _anon_profile(other_id: str | None) -> dict:
    return {"id": other_id, "display_name": None, "avatar_url": None}


@router.post("")
def create_or_get_thread(listing_id: str, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT l.* FROM listings l JOIN profiles p ON l.owner_id=p.id WHERE l.id=%s AND NOT p.is_banned FOR UPDATE OF l", (listing_id,))
        listing = fetchone(cur)
        if not listing:
            raise HTTPException(404, "Listing not found")
        owner_id = listing["owner_id"]
        if owner_id == user.id:
            raise HTTPException(400, "Cannot contact your own listing")

        cur.execute(
            "SELECT t.* FROM threads t"
            " JOIN thread_participants p1 ON p1.thread_id = t.id AND p1.user_id = %s"
            " JOIN thread_participants p2 ON p2.thread_id = t.id AND p2.user_id = %s"
            " WHERE t.listing_id = %s LIMIT 1",
            (user.id, owner_id, listing_id),
        )
        existing = fetchone(cur)
        if existing:
            return existing
        if listing["is_hidden"] or contact_closed(cur, user.id, owner_id) or listing["status"] != "open" or expired(listing):
            raise HTTPException(409, "Listing unavailable")

        cur.execute(
            "INSERT INTO threads (listing_id) VALUES (%s) RETURNING *",
            (listing_id,),
        )
        thread = fetchone(cur)
        cur.execute(
            "INSERT INTO thread_participants (thread_id, user_id) VALUES (%s, %s), (%s, %s)",
            (thread["id"], user.id, thread["id"], owner_id),
        )
        return thread


@router.get("")
def list_threads(user=Depends(get_current_user)):
    # Only the last message and count are needed for the inbox. An empty
    # draft stays private until someone sends a message or proposes a plan.
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("""
            SELECT t.id, t.listing_id, t.created_at, l.title AS listing_title,
                   l.origin_city, l.dest_city, p.id AS partner_id,
                   p.display_name, p.avatar_url, m.id AS message_id, m.sender_id,
                   m.body, m.is_system, m.created_at AS sent_at,
                   (SELECT count(*) FROM messages u WHERE u.thread_id=t.id
                    AND u.sender_id<>me.user_id AND u.read_at IS NULL) AS unread_count
            FROM thread_participants me JOIN threads t ON t.id=me.thread_id
            JOIN listings l ON l.id=t.listing_id
            LEFT JOIN thread_participants other ON other.thread_id=t.id AND other.user_id<>me.user_id
            LEFT JOIN profiles p ON p.id=other.user_id
            JOIN messages m ON m.id=(SELECT id FROM messages WHERE thread_id=t.id
                                     ORDER BY created_at DESC, id DESC LIMIT 1)
            WHERE me.user_id=%s ORDER BY m.created_at DESC, t.id
        """, (user.id,))
        rows = fetchall(cur)
    for row in rows:
        row["other_participant"] = dict(id=row.pop("partner_id"), display_name=row.pop("display_name"),
                                        avatar_url=row.pop("avatar_url"))
        row["last_message"] = dict(id=row.pop("message_id"), body=row.pop("body"),
                                   sender_id=row.pop("sender_id"), created_at=row.pop("sent_at"),
                                   is_system=row.pop("is_system"))
    return rows


@router.get("/unread/count")
def unread_count(user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) AS unread_count FROM messages m"
            " JOIN thread_participants p ON p.thread_id=m.thread_id"
            " WHERE p.user_id=%s AND m.sender_id<>p.user_id AND m.read_at IS NULL",
            (user.id,),
        )
        return cur.fetchone()


@router.get("/{thread_id}")
def get_thread(thread_id: str, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        state, listing, _, _ = _context(cur, thread_id, user.id, lock=False)
        cur.execute(
            "SELECT p.id, p.display_name, p.avatar_url FROM profiles p"
            " JOIN thread_participants tp ON tp.user_id=p.id"
            " WHERE tp.thread_id=%s AND tp.user_id<>%s", (thread_id, user.id),
        )
        profile = fetchone(cur)
        cur.execute("SELECT * FROM messages WHERE thread_id=%s ORDER BY created_at, id", (thread_id,))
        messages = fetchall(cur)
    return {"id": thread_id, "listing": listing, "match": state,
            "other_participant": profile or _anon_profile(None), "messages": messages}
