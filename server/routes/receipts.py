"""Receipt images from the Logistics page, hosted for the forum."""
from __future__ import annotations

import hashlib
import re

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from .. import db
from ..access import can_edit
from ..auth import require_member

router = APIRouter()
RECEIPT_TYPES = {"image/webp": (b"RIFF", "webp"), "image/png": (b"\x89PNG", "png")}
MAX_BYTES = 150_000


@router.post("/api/receipt")
async def upload_receipt(request: Request):
    me = await require_member(request)
    if not can_edit(me["roles"], "check", "receipt") or "receipt" in me["policy"]["deny"]:
        raise HTTPException(403, "Your post does not allow this")
    mime = request.headers.get("content-type", "").split(";")[0].strip()
    if mime not in RECEIPT_TYPES:
        raise HTTPException(415, "Use WebP or PNG")
    data = await request.body()
    if not 100 < len(data) <= MAX_BYTES or not data.startswith(RECEIPT_TYPES[mime][0]):
        raise HTTPException(400, "Not a valid receipt image")
    rid = hashlib.sha256(data).hexdigest()[:16]
    db.save_receipt(rid, mime, data, me["forum_uid"])
    return {"path": f"/r/{rid}.{RECEIPT_TYPES[mime][1]}"}


@router.get("/r/{rid}.{ext}")
async def get_receipt(rid: str, ext: str):
    """Public on purpose: the forum loads receipt images from here. Ids are unguessable hashes."""
    if not re.fullmatch(r"[0-9a-f]{16}", rid):
        raise HTTPException(404)
    row = db.receipt(rid)
    if not row or RECEIPT_TYPES[row[0]][1] != ext:
        raise HTTPException(404)
    return Response(row[1], media_type=row[0], headers={"Cache-Control": "public, max-age=31536000, immutable"})
