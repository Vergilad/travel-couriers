from fastapi import APIRouter, Depends, HTTPException
from db import get_conn, fetchone, fetchall
from models import ProfileUpdate
from routers.auth import get_current_user
from error_handlers import handle_db_errors
from query_helpers import get_record_by_id

router = APIRouter()

PUBLIC_PROFILE_FIELDS = (
    "id, display_name, avatar_url, bio, city, country,"
    " created_at, identity_verified"
)
MY_PROFILE_FIELDS = PUBLIC_PROFILE_FIELDS

@router.get("/me")
@handle_db_errors("fetch profile")
async def get_my_profile(user=Depends(get_current_user)):
    return await get_record_by_id("profiles", user.id, MY_PROFILE_FIELDS)

@router.patch("/me")
@handle_db_errors("update profile")
async def update_my_profile(body: ProfileUpdate, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "No fields to update")
    assignments = ", ".join(f"{col} = %s" for col in updates)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"UPDATE profiles SET {assignments} WHERE id = %s RETURNING *",
            (*updates.values(), user.id),
        )
        return fetchone(cur)

@router.get("/{user_id}")
@handle_db_errors("fetch profile")
async def get_public_profile(user_id: str):
    return await get_record_by_id("profiles", user_id, PUBLIC_PROFILE_FIELDS)

@router.get("/{user_id}/listings")
@handle_db_errors("fetch listings")
async def get_profile_listings(user_id: str):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT id, kind, origin_city, dest_city, status, created_at"
            " FROM listings WHERE owner_id = %s AND status = %s"
            " ORDER BY created_at DESC",
            (user_id, "open"),
        )
        return fetchall(cur)
