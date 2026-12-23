"""Exercise the public auth API against transaction-local PostgreSQL tables."""
import unittest
import io
from tempfile import TemporaryDirectory
from PIL import Image
import mailers
from contextlib import nullcontext
from unittest.mock import patch

from fastapi.testclient import TestClient

import rate_limit
from db import get_conn
from main import app
from routers import auth, files


class AuthTests(unittest.TestCase):
    def setUp(self):
        conn = self.enterContext(get_conn())
        self.enterContext(conn.transaction(force_rollback=True))
        self.enterContext(patch.object(auth, "get_conn", lambda: nullcontext(conn)))
        self.enterContext(patch.object(rate_limit, "_hits", {}))
        self.enterContext(patch.object(files, "get_conn", lambda: nullcontext(conn)))
        self.send = self.enterContext(patch.object(mailers, "send"))
        self.enterContext(patch.object(mailers, "configured", return_value=True))
        for table in ("users", "profiles", "user_roles", "refresh_tokens", "notification_log",
                      "delivery_confirmations", "messages", "threads", "thread_participants",
                      "completed_deals", "listings"):
            conn.execute(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL) ON COMMIT DROP")
        self.conn = conn
        self.client = self.enterContext(TestClient(app, base_url="https://testserver"))
        self.client.headers["X-Portami"] = "1"
        self.login = {"email": "Ada@example.org", "password": "sample-password"}

    def test_session_lifecycle(self):
        client = self.client
        result = client.post("/api/auth/signup", json={**self.login, "display_name": "Ada"})
        self.assertEqual(result.status_code, 201)
        self.assertEqual(set(result.json()), {"id", "email", "display_name", "avatar_url", "is_admin"})
        self.assertEqual(result.json()["email"], "ada@example.org")
        for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/api"):
            self.assertIn(flag, result.headers["set-cookie"])
        self.assertEqual(client.get("/api/auth/me").json(), result.json())
        self.assertEqual(client.get("/api/reports").status_code, 403)
        self.assertEqual(client.post("/api/auth/signup", json=self.login).status_code, 409)
        first = client.cookies[auth.COOKIE]
        client.cookies.clear()
        self.assertEqual(client.post("/api/auth/signin", json=self.login).status_code, 200)
        second = client.cookies[auth.COOKIE]
        change = {"old_password": self.login["password"], "new_password": "changed-password"}
        self.assertEqual(client.patch("/api/auth/password", json=change).status_code, 200)
        third = client.cookies[auth.COOKIE]
        self.assertNotIn(third, (first, second))
        self.assertEqual(client.get("/api/auth/me").status_code, 200)
        self.assertEqual(client.post("/api/auth/signout").status_code, 200)
        for raw in (first, second, third):
            client.cookies.clear()
            client.cookies.set(auth.COOKIE, raw, path="/api")
            self.assertEqual(client.get("/api/auth/me").status_code, 401)
        self.assertEqual(client.post("/api/auth/signin", json=self.login).status_code, 401)

    def test_legacy_password_upgrade_and_expiry(self):
        client = self.client
        client.post("/api/auth/signup", json=self.login)
        legacy = auth.pwd.handler("pbkdf2_sha256").using(rounds=29000).hash(self.login["password"])
        self.conn.execute("UPDATE users SET password_hash=%s", (legacy,))
        self.assertEqual(client.post("/api/auth/signin", json=self.login).status_code, 200)
        stored = self.conn.execute("SELECT password_hash FROM users").fetchone()["password_hash"]
        self.assertFalse(auth.pwd.needs_update(stored))
        self.conn.execute("UPDATE refresh_tokens SET expires_at=now()")
        self.assertEqual(client.get("/api/auth/me").status_code, 401)

    def test_validation_and_retired_routes(self):
        client = self.client
        self.assertEqual(client.get("/api/verification/status").status_code, 404)
        self.assertEqual(client.get("/files/verification/example.jpg").status_code, 404)
        self.assertEqual(client.post("/api/auth/refresh").status_code, 404)
        result = client.post("/api/auth/signup", json={**self.login, "password": "secret"})
        self.assertEqual(result.status_code, 422)
        self.assertNotIn("secret", result.text)
        del client.headers["X-Portami"]
        self.assertEqual(client.post("/api/auth/signup", json=self.login).status_code, 403)

    def test_reset(self):
        c = self.client
        c.post("/api/auth/signup", json=self.login)
        path = "/api/auth/forgot-password"
        unknown = c.post(path, json={"email": "other@example.org"})
        self.send.assert_not_called()
        for _ in range(2):
            result = c.post(path, json={"email": self.login["email"]})
            self.assertEqual(result.status_code, 202)
            self.assertEqual(result.json(), unknown.json())
        self.send.assert_called_once()
        token = self.send.call_args.args[-1].split("#")[1].splitlines()[0]
        body = {"token": token, "password": "changed-password"}
        reset = "/api/auth/reset-password"
        self.assertEqual(c.post(reset, json=body).status_code, 200)
        self.assertEqual(c.get("/api/auth/me").status_code, 401)
        self.assertEqual(c.post(reset, json=body).status_code, 400)
        self.assertEqual(c.post("/api/auth/signin", json=self.login).status_code, 401)
        c.post(path, json={"email": self.login["email"]})
        body["token"] = self.send.call_args.args[-1].split("#")[1].splitlines()[0]
        self.conn.execute("UPDATE refresh_tokens SET expires_at=now()")
        self.assertEqual(c.post(reset, json=body).status_code, 400)

    def test_settings_avatar_and_deletion(self):
        c = self.client
        c.post("/api/auth/signup", json=self.login)
        path = "/api/auth/notifications"
        self.assertFalse(c.get(path).json()["messages"])
        prefs = {"messages": True, "plans": False, "language": "ru"}
        self.assertEqual(c.put(path, json=prefs).status_code, 200)
        self.assertEqual(c.get(path).json(), dict(prefs, available=True))
        directory = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(files, "AVATAR_DIR", directory))
        def upload(data):
            return c.post("/api/files/avatars", files={"file": ("photo.png", data, "image/png")})
        self.assertEqual(upload(b"invalid").status_code, 400)
        image = io.BytesIO()
        Image.new("RGB", (600, 300)).save(image, "PNG")
        self.assertTrue(upload(image.getvalue()).json()["avatar_url"].endswith(".jpg"))
        with patch.object(auth.shutil, "rmtree") as cleanup:
            path = "/api/auth/account"
            self.assertEqual(c.request("DELETE", path, json={"password": "wrong"}).status_code, 400)
            cleanup.assert_not_called()
            self.assertEqual(c.request("DELETE", path, json={"password": self.login["password"]}).status_code, 200)
            self.assertEqual(c.get("/api/auth/me").status_code, 401)
