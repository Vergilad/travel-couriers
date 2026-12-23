"""Listing visibility is calculated at read time. History is never purged by date."""
from datetime import date, datetime, timedelta, timezone
from models import FLEXIBILITY_DAYS

FLEX_SQL = ("CASE l.date_flexibility"
            f" WHEN 'week' THEN {FLEXIBILITY_DAYS['week']}"
            f" WHEN 'month' THEN {FLEXIBILITY_DAYS['month']} ELSE 0 END")
# LEAST in Postgres ignores NULL values. No dates means open-ended.
END_SQL = f"""LEAST(l.depart_date + ({FLEX_SQL}),
    CASE WHEN l.kind='need' OR l.depart_date IS NULL THEN l.arrive_date END)"""
CURRENT_SQL = f"(({END_SQL}) IS NULL OR ({END_SQL}) >= (now() AT TIME ZONE 'UTC')::date)"


def window(row):
    def day(field):
        value = row.get(field)
        return date.fromisoformat(value) if isinstance(value, str) else value
    departure, arrival = day("depart_date"), day("arrive_date")
    flex = timedelta(days=FLEXIBILITY_DAYS.get(row.get("date_flexibility"), 0))
    start = departure - flex if departure else date.min
    end = departure + flex if departure else date.max
    if arrival and (row["kind"] == "need" or not departure):
        end = min(end, arrival)
    return start, end


def expired(row):
    return window(row)[1] < datetime.now(timezone.utc).date()
