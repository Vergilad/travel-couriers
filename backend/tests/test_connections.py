"""API workflow tests. All writes target temporary tables in a rolled-back transaction."""
import unittest
import mailers
from contextlib import nullcontext
from datetime import datetime, timezone, timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from availability import expired
from db import get_conn
from main import app
from routers import listings, matches, threads, messages, reviews, reports, profiles
from routers.auth import get_current_user


class Dates(unittest.TestCase):
    def test_end_inclusive(self):
        today = datetime.now(timezone.utc).date()
        week = today - timedelta(days=7)
        self.assertFalse(expired(dict(kind="carry", depart_date=week, date_flexibility="week")))
        self.assertTrue(expired(dict(kind="carry", depart_date=week - timedelta(days=1), date_flexibility="week")))
        self.assertTrue(expired(dict(kind="need", arrive_date=week)))
        self.assertFalse(expired(dict(kind="need", arrive_date=today)))
        self.assertFalse(expired(dict(kind="carry")))


class Connections(unittest.TestCase):
    def setUp(self):
        conn = self.enterContext(get_conn())
        self.enterContext(conn.transaction(force_rollback=True))
        self.send = self.enterContext(patch.object(mailers, "send"))
        self.enterContext(patch.object(mailers, "configured", return_value=False))
        for mod in (mailers, listings, matches, threads, messages, reviews, reports, profiles):
            self.enterContext(patch.object(mod, "get_conn", lambda: nullcontext(conn)))
        for table in ("users", "notification_log", "user_blocks", "reports", "user_roles", "refresh_tokens", "profiles", "listings", "threads", "thread_participants", "messages",
                      "match_confirmations", "delivery_confirmations", "completed_deals", "reviews"):
            conn.execute(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL) ON COMMIT DROP")
        self.conn = conn
        self.owner, self.guest, self.third = (str(uuid4()) for _ in range(3))
        for uid in (self.owner, self.guest, self.third):
            conn.execute("INSERT INTO profiles (id) VALUES (%s)", (uid,))
        self.enterContext(patch.dict(app.dependency_overrides, {
            get_current_user: lambda: SimpleNamespace(id=self.actor, is_admin=self.actor == self.third)
        }))
        self.client = self.enterContext(TestClient(app))
        self.client.headers["X-Portami"] = "1"

    def api(self, actor, path, body=None, expected=200, method="POST"):
        self.actor = actor
        res = self.client.request(method, "/api/" + path, json=body)
        self.assertEqual(res.status_code, expected, res.text)
        return res.json()

    def listing(self, kind):
        return self.api(self.owner, "listings", dict(kind=kind, title="Scarf", origin_city="Rome",
                        dest_city="Paris", origin_country="Italy", dest_country="France"))["id"]

    def test_suggestions_and_history(self):
        trip = self.listing("carry")
        request = self.api(self.guest, "listings", dict(
            kind="need", title="Scarf", origin_city="Rome", dest_city="Paris",
            origin_country="Italy", dest_country="France", arrive_date="2090-01-12",
        ))["id"]
        self.assertEqual(self.api(self.owner, "listings/matches", method="GET")[0]["matches"][0]["id"], request)
        other = self.listing("carry")
        groups = self.api(self.owner, "listings/matches", method="GET")
        self.assertEqual({group["listing"]["id"] for group in groups}, {trip, other})
        self.api(self.owner, "listings/" + other, {"status": "cancelled"}, method="PATCH")
        self.assertEqual(self.api(self.guest, "threads", method="GET"), [])
        self.conn.execute("UPDATE listings SET arrive_date='2090-01-13' WHERE id=%s", (trip,))
        self.assertEqual(self.api(self.guest, "listings/matches", method="GET"), [])
        conversation = self.api(self.guest, "threads?listing_id=" + trip)["id"]
        self.api(self.owner, "messages", {"thread_id": conversation, "body": "Hello"})
        self.conn.execute("UPDATE listings SET depart_date='2001-01-01' WHERE id=%s", (trip,))
        self.assertEqual(self.api(self.guest, f"profiles/{self.owner}/listings", method="GET"), [])
        self.assertIn(trip, [item["id"] for item in self.api(self.owner, "listings/mine", method="GET")])
        self.assertEqual(self.api(self.guest, "threads/" + conversation, method="GET")["messages"][0]["body"], "Hello")
        self.api(self.guest, "messages", {"thread_id": conversation, "body": "Still here"})
        self.api(self.owner, "matches/propose?thread_id=" + conversation, {"text": "Expired"}, 409)

    def test_competing_requests_and_withdrawal(self):
        listing = self.listing("need")
        url = "threads?listing_id=" + listing
        a = self.api(self.guest, url)["id"]
        b = self.api(self.third, url)["id"]
        self.assertEqual(a, self.api(self.guest, url)["id"])
        self.api(self.owner, url, expected=400)
        self.api(self.third, "threads/" + a, method="GET", expected=403)
        self.assertEqual(self.api(self.owner, "threads", method="GET"), [])
        first = self.api(self.guest, "matches/propose?thread_id=" + a, {"text": "First"})["plan_id"]
        self.api(self.guest, f"matches/cancel?thread_id={a}&plan_id={first}&stage=waiting")
        second = self.api(self.guest, "matches/propose?thread_id=" + a, {"text": "New"})["plan_id"]
        other = self.api(self.third, "matches/propose?thread_id=" + b, {"text": "Other"})["plan_id"]
        self.api(self.owner, f"matches/confirm?thread_id={a}&plan_id={first}", expected=409)
        self.api(self.owner, f"matches/confirm?thread_id={a}&plan_id={second}")
        self.api(self.owner, f"matches/confirm?thread_id={b}&plan_id={other}", expected=409)
        self.api(self.owner, "listings/" + listing, method="DELETE", expected=409)
        self.api(self.owner, f"matches/cancel?thread_id={a}&plan_id={second}&stage=in_transit")
        self.api(self.owner, f"matches/confirm?thread_id={b}&plan_id={other}")
        self.assertTrue(self.api(self.third, "threads/" + b, method="GET")["match"]["is_me_courier"])

    def test_delivery_and_expiration(self):
        listing = self.listing("carry")
        tid = self.api(self.guest, "threads?listing_id=" + listing)["id"]
        self.api(self.guest, "messages", {"thread_id": tid, "body": "Hello"})
        self.assertEqual(self.api(self.owner, "threads", method="GET")[0]["unread_count"], 1)
        plan = self.api(self.owner, "matches/propose?thread_id=" + tid, {"text": "Station"})["plan_id"]
        params = f"?thread_id={tid}&plan_id={plan}"
        self.api(self.owner, "matches/confirm" + params, expected=409)
        self.api(self.guest, "matches/confirm" + params)
        self.conn.execute("UPDATE listings SET depart_date='2001-01-01' WHERE id=%s", (listing,))
        self.api(self.third, "threads?listing_id=" + listing, expected=409)
        self.assertEqual(self.api(self.owner, "listings", method="GET"), [])
        state = lambda uid: self.api(uid, "threads/" + tid, method="GET")["match"]
        self.assertIsNone(state(self.guest)["handover_code"])
        finish = "matches/complete-with-code"
        self.api(self.owner, finish, dict(thread_id=tid, code="123456"), 409)
        self.api(self.guest, "matches/handover" + params, expected=403)
        self.api(self.owner, "matches/handover" + params)
        self.assertIsNone(state(self.owner)["handover_code"])
        code = state(self.guest)["handover_code"]
        wrong = str((int(code)+1) % 1000000).zfill(6)
        for _ in range(5):
            self.api(self.owner, finish, dict(thread_id=tid, code=wrong), 400)
        self.api(self.owner, finish, dict(thread_id=tid, code=code), 403)
        fresh = self.api(self.guest, "matches/regenerate-code" + params)["handover_code"]
        self.api(self.owner, finish, dict(thread_id=tid, code=fresh))
        self.api(self.owner, finish, dict(thread_id=tid, code=fresh), 409)
        self.assertEqual(state(self.guest)["stage"], "completed")
        self.assertIsNone(state(self.guest)["handover_code"])
        self.assertEqual(self.conn.execute("SELECT count(*) AS n FROM completed_deals").fetchone()["n"], 1)
        self.api(self.guest, "messages", dict(thread_id=tid, body="Late"), 409)


    def test_edit_and_alerts(self):
        listing = self.listing("carry")
        path = "listings/" + listing
        self.api(self.guest, path, {"title": "Mine"}, 403, "PATCH")
        self.api(self.owner, path, {"kind": "need"}, 422, "PATCH")
        self.api(self.owner, path, {"depart_date": "2000-01-01"}, 422, "PATCH")
        self.assertEqual(self.api(self.owner, path, {"price": 0}, method="PATCH")["price"], 0)
        tid = self.api(self.guest, "threads?listing_id=" + listing)["id"]
        mailers.configured.return_value = True
        self.conn.execute("INSERT INTO users(id,email,password_hash) VALUES (%s,'guest@example.org','unused')",
                          (self.guest,))
        msg = {"thread_id": tid, "body": "Private text"}
        self.api(self.owner, "messages", msg)
        self.send.assert_not_called()
        self.conn.execute("INSERT INTO notification_log(user_id,kind,payload) VALUES (%s,'preferences',%s)",
                          (self.guest, '{"messages":true,"plans":true,"language":"en"}'))
        for _ in range(2):
            self.api(self.owner, "messages", msg)
        self.send.assert_called_once()
        self.assertEqual(self.send.call_args.args[0], "guest@example.org")
        self.assertNotIn("Private text", self.send.call_args.args[-1])
        self.api(self.owner, "matches/propose?thread_id=" + tid, {"text": "Station"})
        self.assertEqual(self.send.call_count, 2)
        self.api(self.owner, path, {"price": 20}, 409, "PATCH")

    def test_moderation(self):
        listing = self.listing("carry")
        path = "listings/" + listing
        tid = self.api(self.guest, "threads?listing_id=" + listing)["id"]
        msg = dict(thread_id=tid, body="Hello")
        self.api(self.guest, "messages", msg)
        report = dict(target_user_id=self.owner, reason="Other", details="Check this")
        self.api(self.owner, "reports", report, 400)
        self.api(self.third, "reports", dict(report, target_thread_id=tid), 403)
        self.api(self.guest, "reports", dict(report, target_thread_id=tid))
        case = self.api(self.guest, "reports", dict(report, target_listing_id=listing))["id"]
        self.api(self.guest, "reports", method="GET", expected=403)
        self.assertEqual(len(self.api(self.third, "reports", method="GET")), 2)
        change = dict(status="reviewed", action="hide")
        self.api(self.guest, "reports/" + case, change, 403, "PATCH")
        self.api(self.third, "reports/" + case, change, method="PATCH")
        self.api(self.guest, path, method="GET", expected=404)
        self.assertEqual(self.api(self.guest, "listings", method="GET"), [])
        self.api(self.third, "reports/" + case, dict(change, action="restore"), method="PATCH")
        self.api(self.guest, path, method="GET")
        self.conn.execute("INSERT INTO users(id,email,password_hash) VALUES (%s,'owner@example.org','unused')",
                          (self.owner,))
        self.api(self.third, "reports/" + case, dict(change, action="suspend"), method="PATCH")
        self.api(self.guest, path, method="GET", expected=404)
        self.api(self.third, "reports/" + case, dict(change, action="reinstate"), method="PATCH")
        self.api(self.guest, path, method="GET")

    def test_block_and_delivery(self):
        listing = self.listing("carry")
        tid = self.api(self.guest, "threads?listing_id=" + listing)["id"]
        block = "reports/blocks/" + self.owner
        msg = dict(thread_id=tid, body="Hello")
        self.api(self.owner, "messages", msg)
        self.api(self.guest, block, method="PUT")
        self.api(self.guest, "threads?listing_id=" + self.listing("carry"), expected=409)
        for uid in (self.guest, self.owner):
            self.api(uid, "messages", msg, 403)
            self.api(uid, "matches/propose?thread_id=" + tid, {"text": "Station"}, 409)
            history = self.api(uid, "threads/" + tid, method="GET")
            self.assertTrue(history["match"]["blocked"])
            self.assertEqual(history["messages"][0]["body"], "Hello")
        self.api(self.guest, block, method="DELETE")
        plan = self.api(self.guest, "matches/propose?thread_id=" + tid, {"text": "Station"})["plan_id"]
        params = f"?thread_id={tid}&plan_id={plan}"
        self.api(self.owner, "matches/confirm" + params)
        self.api(self.guest, block, method="PUT")
        self.api(self.owner, "matches/handover" + params)
        code = self.api(self.guest, "threads/" + tid, method="GET")["match"]["handover_code"]
        self.api(self.owner, "matches/complete-with-code", dict(thread_id=tid, code=code))
