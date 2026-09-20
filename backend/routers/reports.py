from fastapi import APIRouter, Depends, HTTPException
from typing import Optional
from db import get_conn, fetchone, fetchall
from error_handlers import public_error
from models import ReportCreate, ReportStatusUpdate
from routers.auth import get_current_user, require_admin

router = APIRouter()

REPORT_FIELDS = (
    "id, reporter_id, target_user_id, target_listing_id,"
    " reason, details, status, created_at"
)
REPORT_STATUSES = ("open", "reviewed", "dismissed")


@router.post("")
async def create_report(body: ReportCreate, user=Depends(get_current_user)):
    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO reports (reporter_id, target_user_id,"
                " target_listing_id, reason, details, status)"
                " VALUES (%s, %s, %s, %s, %s, 'open') RETURNING *",
                (
                    user.id, body.target_user_id, body.target_listing_id,
                    body.reason, body.details,
                ),
            )
            return fetchone(cur)
    except Exception as e:
        raise public_error("create report", e)


@router.get("")
async def list_reports(
    status: Optional[str] = None, user=Depends(require_admin),
):
    """Admin queue: reports newest-first with reporter/target names merged
    server-side. Unlike verification, reports name names: an accusation the
    admin cannot attribute is unactionable."""
    if status is not None and status not in REPORT_STATUSES:
        raise HTTPException(400, "Unknown status filter")
    try:
        with get_conn() as conn, conn.cursor() as cur:
            if status:
                cur.execute(
                    f"SELECT {REPORT_FIELDS} FROM reports WHERE status = %s"
                    " ORDER BY created_at DESC",
                    (status,),
                )
            else:
                cur.execute(
                    f"SELECT {REPORT_FIELDS} FROM reports"
                    " ORDER BY created_at DESC",
                )
            rows = fetchall(cur)
            if not rows:
                return []

            ids = {r["reporter_id"] for r in rows}
            ids |= {r["target_user_id"] for r in rows if r.get("target_user_id")}
            names: dict[str, str] = {}
            if ids:
                cur.execute(
                    "SELECT id, display_name FROM profiles WHERE id = ANY(%s)",
                    (list(ids),),
                )
                for p in fetchall(cur):
                    names[p["id"]] = p.get("display_name") or "Traveler"

            listing_ids = [r["target_listing_id"] for r in rows if r.get("target_listing_id")]
            titles: dict[str, str] = {}
            if listing_ids:
                cur.execute(
                    "SELECT id, title FROM listings WHERE id = ANY(%s)",
                    (listing_ids,),
                )
                for row in fetchall(cur):
                    titles[row["id"]] = row.get("title") or "Untitled"

            return [
                {
                    **r,
                    "reporter_name": names.get(r["reporter_id"], "Traveler"),
                    "target_name": names.get(r["target_user_id"], None) if r.get("target_user_id") else None,
                    "listing_title": titles.get(r["target_listing_id"], None) if r.get("target_listing_id") else None,
                }
                for r in rows
            ]
    except HTTPException:
        raise
    except Exception as e:
        raise public_error("fetch reports", e)


@router.patch("/{report_id}")
async def triage_report(
    report_id: str, body: ReportStatusUpdate, user=Depends(require_admin),
):
    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE reports SET status = %s WHERE id = %s RETURNING *",
                (body.status, report_id),
            )
            row = fetchone(cur)
        if not row:
            raise HTTPException(404, "Report not found")
        return row
    except HTTPException:
        raise
    except Exception as e:
        raise public_error("triage report", e)
