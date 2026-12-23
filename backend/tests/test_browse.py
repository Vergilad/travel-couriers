"""Run with python -m unittest discover -s tests in the configured backend."""
import unittest
from contextlib import nullcontext
from datetime import date
from unittest.mock import patch

from db import get_conn
from routers import listings


class BrowseTests(unittest.TestCase):
    def setUp(self):
        conn = self.enterContext(get_conn())
        self.enterContext(conn.transaction(force_rollback=True))
        self.enterContext(patch.object(listings, "get_conn", lambda: nullcontext(conn)))
        self.conn = conn
        conn.execute("CREATE TEMP TABLE listings (LIKE public.listings INCLUDING DEFAULTS) ON COMMIT DROP")
        conn.execute("CREATE TEMP TABLE profiles (LIKE public.profiles INCLUDING DEFAULTS) ON COMMIT DROP")
        conn.execute("""
            INSERT INTO pg_temp.profiles (id, display_name, is_banned)
            VALUES (gen_random_uuid(), 'Ada', false), (gen_random_uuid(), 'Ben', true)
        """)

    def add(self, title, depart=None, flex="exact", deadline=None, status="open", owner="Ada"):
        self.conn.execute("""
            INSERT INTO pg_temp.listings
                (owner_id, kind, origin_city, origin_country, dest_city, dest_country,
                 title, depart_date, date_flexibility, arrive_date, status, price)
            SELECT id, %s, 'Berlin', 'Germany', 'Rome', 'Italy', %s, %s, %s, %s, %s, 0
            FROM pg_temp.profiles WHERE display_name = %s
        """, ("need" if deadline else "carry", title, depart, flex, deadline, status, owner))

    def test_filters_before_paging(self):
        self.add("older", "2030-05-01")
        self.conn.execute("""
            INSERT INTO pg_temp.listings
                (owner_id, kind, origin_city, origin_country, dest_city, dest_country,
                 title, depart_date, created_at)
            SELECT id, 'carry', 'Berlin', 'Germany', 'Rome', 'Italy', n::text,
                   '2030-05-02', now() + interval '1 day'
            FROM pg_temp.profiles CROSS JOIN generate_series(1, 230) n WHERE NOT is_banned
        """)
        day = date(2030, 5, 1)
        rows = listings.browse_listings(depart_from=day, depart_to=day, limit=1)
        self.assertEqual([r["title"] for r in rows], ["older"])
        first = listings.browse_listings(limit=20)
        second = listings.browse_listings(limit=20, offset=20)
        self.assertEqual(first + second, listings.browse_listings(limit=40))
        self.assertEqual(len({r["id"] for r in first + second}), 40)
        self.assertEqual(listings.browse_listings(order_by="depart_date", limit=1), rows)

    def test_windows_and_deadlines(self):
        self.add("flexible")
        self.add("week", "2030-05-08", "week")
        self.add("month", "2030-04-01", "month")
        self.add("outside", "2030-05-09", "week")
        self.add("due", deadline="2030-05-01")
        self.add("late", deadline="2030-04-30")
        day = date(2030, 5, 1)
        rows = listings.browse_listings(depart_from=day, depart_to=day)
        self.assertCountEqual([r["title"] for r in rows], ["flexible", "week", "month", "due"])

    def test_public_route(self):
        self.add("visible")
        self.add("hidden", owner="Ben")
        self.add("closed", status="cancelled")
        rows = listings.browse_listings(kind="carry", origin_city=" BER ", dest_city="rom", price_max=0)
        self.assertEqual([r["title"] for r in rows], ["visible"])
        self.assertEqual(rows[0]["owner_display_name"], "Ada")
        self.assertNotIn("owner", rows[0])
        for term in ["%", "_", "!", "Rome"]:
            self.assertEqual(listings.browse_listings(origin_city=term), [])


if __name__ == "__main__":
    unittest.main()
