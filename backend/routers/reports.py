from fastapi import APIRouter, Depends, HTTPException
from db import get_conn, fetchone, fetchall
from models import ReportCreate, ReportStatusUpdate
from rate_limit import check_bucket
from routers.auth import get_current_user, require_admin

router = APIRouter()


@router.get("/blocks")
def blocks(user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT blocked_id FROM user_blocks WHERE blocker_id=%s", (user.id,))
        return [str(row["blocked_id"]) for row in cur.fetchall()]


@router.put("/blocks/{target}")
def block(target: str, user=Depends(get_current_user)):
    check_bucket("block:" + user.id, 60)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM profiles WHERE id=%s AND id<>%s", (target, user.id))
        if not cur.fetchone():
            raise HTTPException(400, "Invalid target")
        cur.execute("INSERT INTO user_blocks(blocker_id,blocked_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                    (user.id, target))
    return {"ok": True}


@router.delete("/blocks/{target}")
def unblock(target: str, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM user_blocks WHERE blocker_id=%s AND blocked_id=%s", (user.id, target))
    return {"ok": True}


@router.post("")
def create_report(body: ReportCreate, user=Depends(get_current_user)):
    check_bucket("report:" + user.id, 10)
    target = body.target_user_id
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM profiles WHERE id=%s AND id<>%s", (target, user.id))
        if not cur.fetchone() or not body.reason.strip():
            raise HTTPException(400, "Invalid report")
        if body.target_thread_id:
            cur.execute("SELECT 1 FROM thread_participants a JOIN thread_participants b ON a.thread_id=b.thread_id"
                        " WHERE a.user_id=%s AND b.user_id=%s AND a.thread_id=%s",
                        (user.id, target, body.target_thread_id))
            if not cur.fetchone() or body.target_listing_id:
                raise HTTPException(403, "Invalid conversation")
        if body.target_listing_id:
            cur.execute("SELECT 1 FROM listings WHERE id=%s AND owner_id=%s", (body.target_listing_id, target))
            if not cur.fetchone():
                raise HTTPException(400, "Invalid listing")
        cur.execute(
            "INSERT INTO reports (reporter_id,target_user_id,target_listing_id,target_thread_id,reason,details)"
            " VALUES (%s,%s,%s,%s,%s,%s) RETURNING id",
            (user.id, target, body.target_listing_id, body.target_thread_id, body.reason.strip(), body.details.strip()),
        )
        return fetchone(cur)


@router.get("")
def list_reports(user=Depends(require_admin)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("""
            SELECT r.*, a.display_name AS reporter_name, b.display_name AS target_name,
                   b.is_banned, l.title AS listing_title, l.is_hidden
            FROM reports r LEFT JOIN profiles a ON a.id=r.reporter_id
            LEFT JOIN profiles b ON b.id=r.target_user_id
            LEFT JOIN listings l ON l.id=r.target_listing_id
            ORDER BY r.created_at DESC
        """)
        return fetchall(cur)


@router.patch("/{report_id}")
def triage_report(report_id: str, body: ReportStatusUpdate, user=Depends(require_admin)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM reports WHERE id=%s FOR UPDATE", (report_id,))
        report = fetchone(cur)
        if not report:
            raise HTTPException(404, "Report not found")
        target = report["target_user_id"]
        if body.action in ("hide", "restore"):
            cur.execute("UPDATE listings SET is_hidden=%s WHERE id=%s AND owner_id=%s RETURNING id",
                        (body.action == "hide", report["target_listing_id"], target))
            if not cur.fetchone():
                raise HTTPException(409, "Listing unavailable")
        elif body.action in ("suspend", "reinstate"):
            cur.execute("SELECT id FROM users WHERE id=%s AND id<>%s AND NOT EXISTS"
                        " (SELECT 1 FROM user_roles WHERE user_id=%s AND role='admin') FOR UPDATE",
                        (target, user.id, target))
            if not cur.fetchone():
                raise HTTPException(403, "Account protected")
            cur.execute("UPDATE profiles SET is_banned=%s WHERE id=%s", (body.action == "suspend", target))
            if body.action == "suspend":
                cur.execute("DELETE FROM refresh_tokens WHERE user_id=%s", (target,))
        cur.execute("UPDATE reports SET status=%s WHERE id=%s RETURNING id",
                    ("reviewed" if body.action else body.status, report_id))
        return fetchone(cur)
