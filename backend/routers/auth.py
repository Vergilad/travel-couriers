import hashlib
import json
from typing import Literal
import mailers
import os
import re
import secrets
import shutil
from types import SimpleNamespace

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from passlib.context import CryptContext
from pydantic import BaseModel, Field, field_validator

from db import get_conn
from rate_limit import check_rate_limit, check_bucket

router = APIRouter()
COOKIE = "portami_session"
SESSION_SECONDS = 30 * 86400
MIN_PASSWORD = 8

pwd = CryptContext(schemes=["pbkdf2_sha256"], pbkdf2_sha256__rounds=600_000,
                   pbkdf2_sha256__min_rounds=600_000)
_DUMMY = pwd.hash(secrets.token_urlsafe())
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_FIELDS = """
    u.id, u.email, p.display_name, p.avatar_url,
    EXISTS (SELECT 1 FROM user_roles WHERE user_id=u.id AND role='admin') AS is_admin
"""


def _digest(raw: str):
    # Separate new sessions from legacy refresh tokens in the same table.
    return hashlib.sha256(("session:" + raw).encode()).hexdigest()


def _start(cur, request, response, user_id):
    cur.execute("DELETE FROM refresh_tokens WHERE user_id=%s AND expires_at<=now()", (user_id,))
    previous = request.cookies.get(COOKIE)
    if previous:
        cur.execute("DELETE FROM refresh_tokens WHERE token_sha256=%s", (_digest(previous),))
    raw = secrets.token_urlsafe(48)
    cur.execute(
        "INSERT INTO refresh_tokens (token_sha256, user_id, expires_at)"
        " VALUES (%s, %s, now() + %s * interval '1 second')",
        (_digest(raw), user_id, SESSION_SECONDS),
    )
    local = request.url.hostname in {"localhost", "127.0.0.1", "::1"}
    response.set_cookie(COOKIE, raw, max_age=SESSION_SECONDS, path="/api",
                        secure=not local or request.url.scheme == "https",
                        httponly=True, samesite="lax")


def get_current_user(request: Request):
    raw = request.cookies.get(COOKIE)
    if not raw:
        raise HTTPException(401, "Sign in required")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"SELECT {_FIELDS} FROM refresh_tokens s JOIN users u ON u.id=s.user_id"
            " JOIN profiles p ON p.id=u.id WHERE s.token_sha256=%s"
            " AND s.expires_at > now() AND NOT p.is_banned",
            (_digest(raw),),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(401, "Session expired")
    row["id"] = str(row["id"])
    return SimpleNamespace(**row)


def require_admin(user=Depends(get_current_user)):
    if not user.is_admin:
        raise HTTPException(403, "Admin only")
    return user


class SignupIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)
    display_name: str | None = Field(default=None, max_length=40)

    @field_validator("email")
    @classmethod
    def valid_email(cls, v):
        v = (v or "").strip().lower()
        if not _EMAIL.match(v):
            raise ValueError("Invalid email address")
        return v

    @field_validator("password")
    @classmethod
    def strong_enough(cls, v):
        if len(v or "") < MIN_PASSWORD:
            raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")
        return v


class SigninIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)


class PasswordIn(BaseModel):
    old_password: str = Field(max_length=1024)
    new_password: str = Field(max_length=1024)

    @field_validator("new_password")
    @classmethod
    def strong_enough(cls, v):
        if len(v or "") < MIN_PASSWORD:
            raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")
        return v



@router.post("/signup", status_code=201)
def signup(body: SignupIn, request: Request, response: Response):
    check_rate_limit(request, "signup")
    hashed = pwd.hash(body.password)
    display = (body.display_name or "").strip() or "Traveler"
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO users (email, password_hash) VALUES (%s, %s)"
            " ON CONFLICT (email) DO NOTHING RETURNING id, email",
            (body.email, hashed),
        )
        user = cur.fetchone()
        if not user:
            raise HTTPException(409, "Email already registered")
        cur.execute("INSERT INTO profiles (id, display_name) VALUES (%s, %s)",
                    (user["id"], display))
        _start(cur, request, response, user["id"])
    return dict(user, display_name=display, avatar_url=None, is_admin=False)


@router.post("/signin")
def signin(body: SigninIn, request: Request, response: Response):
    check_rate_limit(request, "signin")
    check_bucket("login:" + hashlib.sha256(body.email.lower().strip().encode()).hexdigest(), 30)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"SELECT {_FIELDS}, u.password_hash FROM users u JOIN profiles p ON p.id=u.id"
            " WHERE u.email=%s AND NOT p.is_banned", (body.email.strip().lower(),),
        )
        user = cur.fetchone()
    stored = user.pop("password_hash") if user else _DUMMY
    valid, upgraded = pwd.verify_and_update(body.password, stored)
    if not valid or not user:
        raise HTTPException(401, "Invalid email or password")
    with get_conn() as conn, conn.cursor() as cur:
        # Serialize session creation against concurrent password changes.
        cur.execute("SELECT id FROM users WHERE id=%s AND password_hash=%s FOR UPDATE",
                    (user["id"], stored))
        if not cur.fetchone():
            raise HTTPException(401, "Invalid email or password")
        if upgraded:
            cur.execute("UPDATE users SET password_hash=%s WHERE id=%s", (upgraded, user["id"]))
        _start(cur, request, response, user["id"])
    return user


@router.post("/signout")
def signout(request: Request, response: Response):
    raw = request.cookies.get(COOKIE)
    if raw:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("DELETE FROM refresh_tokens WHERE token_sha256=%s", (_digest(raw),))
    response.delete_cookie(COOKIE, path="/api")
    return {"ok": True}


@router.get("/me")
def me(user=Depends(get_current_user)):
    return vars(user)


@router.patch("/password")
def change_password(body: PasswordIn, request: Request, response: Response,
                    user=Depends(get_current_user)):
    check_rate_limit(request, "password")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT password_hash FROM users WHERE id=%s", (user.id,))
        row = cur.fetchone()
    if not row or not pwd.verify(body.old_password, row["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    hashed = pwd.hash(body.new_password)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("UPDATE users SET password_hash=%s WHERE id=%s AND password_hash=%s",
                    (hashed, user.id, row["password_hash"]))
        if not cur.rowcount:
            raise HTTPException(409, "Password already changed")
        cur.execute("DELETE FROM refresh_tokens WHERE user_id=%s", (user.id,))
        _start(cur, request, response, user.id)
    return {"ok": True}


class Preferences(BaseModel):
    messages: bool
    plans: bool
    language: Literal["en", "ru"]


@router.get("/notifications")
def notifications(user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        return {**mailers.preferences(cur, user.id), "available": mailers.configured()}


@router.put("/notifications")
def set_notifications(body: Preferences, user=Depends(get_current_user)):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM users WHERE id=%s FOR UPDATE", (user.id,))
        cur.execute("DELETE FROM notification_log WHERE user_id=%s AND kind='preferences'", (user.id,))
        cur.execute("INSERT INTO notification_log (user_id,kind,payload) VALUES (%s,'preferences',%s)",
                    (user.id, json.dumps(body.model_dump())))
    return {"ok": True}


class Forgot(BaseModel):
    email: str = Field(max_length=254)
    language: Literal["en", "ru"] = "en"


class Reset(BaseModel):
    token: str = Field(min_length=40, max_length=128)
    password: str = Field(min_length=MIN_PASSWORD, max_length=1024)


def _reset_digest(raw):
    # The prefix prevents confusion with login sessions, even with a leaked reset URL.
    return "reset:" + hashlib.sha256(raw.encode()).hexdigest()


def _request_link(address, language):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id,email FROM users WHERE email=%s FOR UPDATE", (address,))
        row = cur.fetchone()
        if not row:
            return
        cur.execute("SELECT 1 FROM refresh_tokens WHERE user_id=%s AND left(token_sha256,6)='reset:'"
                    " AND expires_at > now() + interval '19 minutes'", (row["id"],))
        if cur.fetchone():
            return
        raw = secrets.token_urlsafe(32)
        cur.execute("INSERT INTO refresh_tokens (token_sha256,user_id,expires_at)"
                    " VALUES (%s,%s,now()+interval '20 minutes')", (_reset_digest(raw), row["id"]))
    ru = language == "ru"
    title = "Смена пароля Portami" if ru else "Reset your Portami password"
    hint = ("Ссылка действует 20 минут. Если вы не запрашивали смену пароля, проигнорируйте письмо."
            if ru else "This link expires in 20 minutes. If you didn’t request it, ignore this email.")
    mailers.send(row["email"], title, f"{title}\n{mailers.origin()}/reset-password#{raw}\n\n{hint}")


@router.post("/forgot-password", status_code=202)
def forgot(body: Forgot, request: Request, tasks: BackgroundTasks):
    check_rate_limit(request, "forgot", max_hits=5)
    if not mailers.configured():
        raise HTTPException(503, "Mail unavailable")
    tasks.add_task(_request_link, body.email.strip().lower(), body.language)
    return {"ok": True}


@router.post("/reset-password")
def reset(body: Reset, request: Request, tasks: BackgroundTasks):
    check_rate_limit(request, "reset")
    digest = _reset_digest(body.token)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT user_id FROM refresh_tokens WHERE token_sha256=%s AND expires_at>now()", (digest,))
        candidate = cur.fetchone()
    if not candidate:
        raise HTTPException(400, "Link expired")
    hashed = pwd.hash(body.password)
    uid = candidate["user_id"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT email FROM users WHERE id=%s FOR UPDATE", (uid,))
        row = cur.fetchone()
        cur.execute("DELETE FROM refresh_tokens WHERE token_sha256=%s AND expires_at>now() RETURNING user_id",
                    (digest,))
        if not row or not cur.fetchone():
            raise HTTPException(400, "Link expired")
        cur.execute("UPDATE users SET password_hash=%s WHERE id=%s", (hashed, uid))
        cur.execute("DELETE FROM refresh_tokens WHERE user_id=%s", (uid,))
    tasks.add_task(mailers.send, row["email"], "Portami",
                   "Your password was reset. All sessions were signed out. / Пароль изменён. Все сеансы завершены.")
    return {"ok": True}


class DeleteAccount(BaseModel):
    password: str = Field(max_length=1024)


@router.delete("/account")
def delete_account(body: DeleteAccount, request: Request, response: Response, user=Depends(get_current_user)):
    check_rate_limit(request, "delete")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT password_hash FROM users WHERE id=%s", (user.id,))
        account = cur.fetchone()
    if not account or not pwd.verify(body.password, account["password_hash"]):
        raise HTTPException(400, "Incorrect password")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM users WHERE id=%s AND password_hash=%s FOR UPDATE",
                    (user.id, account["password_hash"]))
        if not cur.fetchone():
            raise HTTPException(409, "Account changed")
        cur.execute("SELECT 1 FROM delivery_confirmations WHERE received_at IS NULL"
                    " AND (courier_id=%s OR recipient_id=%s)", (user.id, user.id))
        if cur.fetchone():
            raise HTTPException(409, "An agreement is still active")
        cur.execute("DELETE FROM notification_log WHERE user_id=%s", (user.id,))
        cur.execute("DELETE FROM messages WHERE sender_id=%s", (user.id,))
        cur.execute("DELETE FROM threads WHERE id IN (SELECT thread_id FROM thread_participants WHERE user_id=%s)",
                    (user.id,))
        cur.execute(
            "DELETE FROM completed_deals WHERE user_a = %s OR user_b = %s",
            (user.id, user.id),
        )
        cur.execute(
            "DELETE FROM delivery_confirmations"
            " WHERE courier_id = %s OR recipient_id = %s",
            (user.id, user.id),
        )
        cur.execute("DELETE FROM listings WHERE owner_id = %s", (user.id,))
        cur.execute("DELETE FROM users WHERE id = %s", (user.id,))

    data_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data")
    response.delete_cookie(COOKIE, path="/api")
    # Also honor erasure for pre-retirement uploads.
    for folder in ("avatars", "verification"):
        try:
            shutil.rmtree(os.path.join(data_dir, folder, user.id), ignore_errors=True)
        except Exception:
            pass
    return {"ok": True}
