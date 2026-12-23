"""A block stops contact in both directions. Existing delivery steps stay accessible."""


def contact_closed(cur, a, b):
    cur.execute(
        "SELECT 1 FROM user_blocks WHERE (blocker_id=%s AND blocked_id=%s)"
        " OR (blocker_id=%s AND blocked_id=%s)"
        " UNION ALL SELECT 1 FROM profiles WHERE id IN (%s,%s) AND is_banned LIMIT 1",
        (a, b, b, a, a, b),
    )
    return bool(cur.fetchone())
