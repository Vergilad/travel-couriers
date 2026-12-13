import re
from fastapi import HTTPException
from db import get_conn, fetchone

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _table(name: str) -> str:
    """Reject non-identifiers (SQL injection guard)."""
    if not _IDENT.match(name or ""):
        raise HTTPException(400, "Invalid table or column name")
    return name


async def get_record_by_id(table: str, record_id: str, fields: str = "*"):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(f"SELECT {fields} FROM {_table(table)} WHERE id = %s", (record_id,))
        row = fetchone(cur)
    if not row:
        raise HTTPException(404, f"{table.rstrip('s').title()} not found")
    return row
