import os
import io
import secrets
from PIL import Image, ImageOps
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.staticfiles import StaticFiles

from db import get_conn
from rate_limit import check_bucket
from routers.auth import get_current_user

router = APIRouter()

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data")
AVATAR_DIR = os.path.join(DATA_DIR, "avatars")
os.makedirs(AVATAR_DIR, exist_ok=True)

MAX_BYTES = 2 * 1024 * 1024
ALLOWED_EXT = {"jpg", "jpeg", "png", "webp"}


def files_app():
    return StaticFiles(directory=AVATAR_DIR)


@router.post("/avatars")
def upload_avatar(file: UploadFile = File(...), user=Depends(get_current_user)):
    check_bucket('avatar:' + user.id, 20)
    ext = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_EXT or not (file.content_type or "").startswith("image/"):
        raise HTTPException(400, "Avatar must be a JPG, PNG or WebP image")
    data = file.file.read(MAX_BYTES + 1)
    if not data or len(data) > MAX_BYTES:
        raise HTTPException(400, "Avatar must be non-empty and under 2 MB")
    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as img:
            if img.width * img.height > 4_000_000:
                raise HTTPException(400, "Image too large")
            img.thumbnail((512, 512))
            photo = ImageOps.exif_transpose(img).convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(400, "Invalid image")
    user_dir = os.path.join(AVATAR_DIR, user.id)
    os.makedirs(user_dir, exist_ok=True)
    name = "avatar-" + secrets.token_hex(12) + ".jpg"
    path = os.path.join(user_dir, name)
    avatar_url = f"/files/avatars/{user.id}/{name}"
    try:
        photo.save(path, "JPEG", quality=85)
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT avatar_url FROM profiles WHERE id=%s FOR UPDATE", (user.id,))
            previous = cur.fetchone()["avatar_url"] or ""
            cur.execute("UPDATE profiles SET avatar_url=%s WHERE id=%s", (avatar_url, user.id))
    except Exception:
        if os.path.isfile(path):
            os.remove(path)
        raise
    old = os.path.basename(previous)
    if old.startswith(("avatar.", "avatar-")) and old != name:
        try:
            os.remove(os.path.join(user_dir, old))
        except OSError:
            pass
    return {"avatar_url": avatar_url}
