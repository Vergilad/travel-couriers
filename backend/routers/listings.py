from fastapi import APIRouter, Depends, HTTPException, Query
from db import get_conn, fetchone, fetchall
from pydantic import ValidationError
from rate_limit import check_bucket
from models import ListingCreate
from availability import CURRENT_SQL, FLEX_SQL, expired, window
from routers.auth import get_current_user
from typing import Annotated, Literal, Optional
from datetime import date

router = APIRouter()


@router.get("/matches")
def get_matches(user=Depends(get_current_user)):
    # Suggestions are not connections. Compare both countries and both cities
    # literally, then overlap the trip window with the request deadline.
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"SELECT l.* FROM listings l WHERE owner_id=%s AND status='open' AND NOT l.is_hidden AND {CURRENT_SQL}",
            (user.id,),
        )
        mine = {row["id"]: row for row in fetchall(cur)}
        if not mine:
            return []
        # Match all active routes in one round trip, regardless of the owner's post count.
        cur.execute(
            f"""SELECT m.id AS source_id, l.*, p.display_name AS owner_display_name
                FROM listings m JOIN listings l ON l.kind<>m.kind AND l.owner_id<>m.owner_id
                    AND lower(l.origin_city)=lower(m.origin_city)
                    AND lower(l.dest_city)=lower(m.dest_city)
                    AND lower(l.origin_country)=lower(m.origin_country)
                    AND lower(l.dest_country)=lower(m.dest_country)
                JOIN profiles p ON p.id=l.owner_id
                WHERE m.owner_id=%s AND m.status='open' AND l.status='open'
                    AND {CURRENT_SQL} AND NOT p.is_banned AND NOT l.is_hidden
                    AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
                      (b.blocker_id=m.owner_id AND b.blocked_id=l.owner_id)
                      OR (b.blocker_id=l.owner_id AND b.blocked_id=m.owner_id))
                ORDER BY l.created_at DESC""",
            (user.id,),
        )
        candidates = fetchall(cur)
    groups = {}
    windows = {key: window(row) for key, row in mine.items()}
    for candidate in candidates:
        key = candidate.pop("source_id")
        if key not in mine:
            continue
        row = mine[key]
        start, end = windows[key]
        first, last = window(candidate)
        trip, request = (row, candidate) if row["kind"] == "carry" else (candidate, row)
        if trip["arrive_date"] and request["arrive_date"] and trip["arrive_date"] > request["arrive_date"]:
            continue
        if start <= last and first <= end:
            groups.setdefault(key, []).append(candidate)
    return [{"listing": mine[key], "matches": matches} for key, matches in groups.items()]


@router.get("/mine")
async def my_listings(user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM listings WHERE owner_id = %s ORDER BY created_at DESC",
            (user.id,),
        )
        return fetchall(cur)


@router.get("")
def browse_listings(
    kind: Optional[Literal["carry", "need"]] = None,
    origin_city: Optional[str] = None,
    dest_city: Optional[str] = None,
    status: Literal["open"] = "open",
    price_min: Optional[float] = None,
    price_max: Optional[float] = None,
    depart_from: Optional[date] = None,
    depart_to: Optional[date] = None,
    order_by: Literal["created_at", "depart_date", "price"] = "created_at",
    limit: Annotated[int, Query(ge=1, le=100)] = 40,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """Filter before paging. Sync psycopg runs in FastAPI's worker pool."""
    if depart_from and depart_to and depart_from > depart_to:
        raise HTTPException(422, "Invalid date range")
    where = [CURRENT_SQL, "NOT l.is_hidden", "l.status = %s", "p.is_banned IS NOT TRUE"]
    params = [status]
    if kind:
        where.append("l.kind = %s")
        params.append(kind)
    for column, value in (("origin_city", origin_city), ("dest_city", dest_city)):
        if value and value.strip():
            # Treat wildcard characters in user input as literal text.
            term = value.strip().replace("!", "!!").replace("%", "!%").replace("_", "!_")
            where.append(f"l.{column} ILIKE %s ESCAPE '!'")
            params.append(f"%{term}%")
    if price_min is not None:
        where.append("l.price >= %s")
        params.append(price_min)
    if price_max is not None:
        where.append("l.price <= %s")
        params.append(price_max)

    # Requests created in the UI have a deadline (arrive_date) rather
    # than a departure. A trip before that deadline can still work.
    if depart_from:
        where.append(f"(l.depart_date IS NULL OR l.depart_date + ({FLEX_SQL}) >= %s)")
        params.append(depart_from)
        where.append("(l.kind <> 'need' OR l.arrive_date IS NULL OR l.arrive_date >= %s)")
        params.append(depart_from)
    if depart_to:
        where.append(f"(l.depart_date IS NULL OR l.depart_date - ({FLEX_SQL}) <= %s)")
        params.append(depart_to)

    order = {
        "created_at": "l.created_at DESC",
        "depart_date": "COALESCE(l.depart_date, l.arrive_date) ASC NULLS LAST, l.created_at DESC",
        "price": "l.price ASC NULLS LAST, l.created_at DESC",
    }[order_by]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"""SELECT l.*, p.display_name AS owner_display_name
                FROM listings l LEFT JOIN profiles p ON p.id = l.owner_id
                WHERE {' AND '.join(where)}
                ORDER BY {order}, l.id
                LIMIT %s OFFSET %s""",
            (*params, limit, offset),
        )
        return fetchall(cur)


@router.get("/{listing_id}")
def get_listing(listing_id: str):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT l.*, p.display_name AS owner_display_name, p.avatar_url AS owner_avatar_url"
                    " FROM listings l JOIN profiles p ON p.id=l.owner_id"
                    " WHERE l.id=%s AND NOT l.is_hidden AND NOT p.is_banned", (listing_id,))
        row = fetchone(cur)
    if not row:
        raise HTTPException(404, "Listing not found")

    row["owner"] = dict(id=row["owner_id"], display_name=row["owner_display_name"], avatar_url=row["owner_avatar_url"])
    return row


@router.post("")
async def create_listing(body: ListingCreate, user=Depends(get_current_user)):
    check_bucket("posts:" + user.id, 15)
    data = body.model_dump(exclude_none=True)
    data["owner_id"] = user.id
    data["status"] = "open"
    if data.get("kind") == "carry":
        data["needs_purchase"] = False

    if expired(data):
        raise HTTPException(422, "Choose a current or future date")
    data.pop("accepts_multiple", None)

    cols = ", ".join(data.keys())
    placeholders = ", ".join(["%s"] * len(data))
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"INSERT INTO listings ({cols}) VALUES ({placeholders}) RETURNING *",
            tuple(data.values()),
        )
        return fetchone(cur)


PATCHABLE = {
    "kind", "origin_city", "origin_country", "dest_city", "dest_country",
    "title", "description", "price", "currency",
    "depart_date", "arrive_date", "date_flexibility", "status",
    "needs_purchase",
}


@router.patch("/{listing_id}")
async def update_listing(listing_id: str, body: dict, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.items() if k in PATCHABLE}
    if not updates:
        raise HTTPException(400, "No fields to update")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM listings WHERE id = %s FOR UPDATE", (listing_id,))
        existing = fetchone(cur)
        if not existing or existing["owner_id"] != user.id:
            raise HTTPException(403, "Not your listing")
        if existing["is_hidden"] or existing["status"] != "open" or ("status" in updates and updates != {"status": "cancelled"}):
            raise HTTPException(409, "Listing unavailable")
        if set(updates) != {"status"}:
            if updates.get("kind", existing["kind"]) != existing["kind"]:
                raise HTTPException(422, "Cannot change listing type")
            try:
                valid = ListingCreate.model_validate({**existing, **updates}).model_dump(exclude={"accepts_multiple"})
            except ValidationError:
                raise HTTPException(422, "Check listing details")
            if expired(valid):
                raise HTTPException(422, "Choose a current or future date")
            if valid["kind"] == "carry":
                valid["needs_purchase"] = False
            updates = valid
            cur.execute(
                "SELECT 1 FROM match_confirmations m JOIN threads t ON t.id=m.thread_id"
                " WHERE t.listing_id=%s", (listing_id,),
            )
            if cur.fetchone():
                raise HTTPException(409, "Listing has an existing plan")
        assignments = ", ".join(f"{col} = %s" for col in updates)
        cur.execute(
            f"UPDATE listings SET {assignments} WHERE id = %s RETURNING *",
            (*updates.values(), listing_id),
        )
        return fetchone(cur)


@router.delete("/{listing_id}")
async def delete_listing(listing_id: str, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM listings WHERE id = %s FOR UPDATE", (listing_id,))
        existing = fetchone(cur)
        if not existing or existing["owner_id"] != user.id:
            raise HTTPException(403, "Not your listing")
        cur.execute(
            "SELECT 1 FROM delivery_confirmations d JOIN threads t ON t.id=d.thread_id"
            " WHERE t.listing_id=%s AND d.received_at IS NULL", (listing_id,),
        )
        if cur.fetchone():
            raise HTTPException(409, "Finish or cancel the active plan first")
        cur.execute("DELETE FROM listings WHERE id = %s", (listing_id,))
    return {"deleted": True}
