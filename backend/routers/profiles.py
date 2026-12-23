from fastapi import APIRouter, Depends, HTTPException
from db import get_conn, fetchone, fetchall
from models import ProfileUpdate
from availability import CURRENT_SQL
from routers.auth import get_current_user
from error_handlers import handle_db_errors


router = APIRouter()

PUBLIC_PROFILE_FIELDS = "id, display_name, avatar_url, bio, city, country, created_at"


def profile(user_id):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(f"SELECT {PUBLIC_PROFILE_FIELDS} FROM profiles WHERE id=%s AND NOT is_banned", (user_id,))
        row = fetchone(cur)
    if not row:
        raise HTTPException(404, "Profile unavailable")
    return row


@router.get("/me")
@handle_db_errors("fetch profile")
async def get_my_profile(user=Depends(get_current_user)):
    return profile(user.id)

@router.patch("/me")
@handle_db_errors("update profile")
async def update_my_profile(body: ProfileUpdate, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "No fields to update")
    assignments = ", ".join(f"{col} = %s" for col in updates)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"UPDATE profiles SET {assignments} WHERE id = %s RETURNING {PUBLIC_PROFILE_FIELDS}",
            (*updates.values(), user.id),
        )
        return fetchone(cur)

@router.get("/{user_id}")
@handle_db_errors("fetch profile")
async def get_public_profile(user_id: str):
    return profile(user_id)

@router.get("/{user_id}/listings")
@handle_db_errors("fetch listings")
async def get_profile_listings(user_id: str):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT id, kind, title, origin_city, dest_city, status, created_at, depart_date, arrive_date"
            f" FROM listings l WHERE owner_id = %s AND status = %s AND {CURRENT_SQL} AND NOT l.is_hidden"
            " AND EXISTS (SELECT 1 FROM profiles WHERE id=l.owner_id AND NOT is_banned)"
            " ORDER BY created_at DESC",
            (user_id, "open"),
        )
        return fetchall(cur)
