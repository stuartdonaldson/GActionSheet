"""Rebuild a .docx zip with a subset of parts replaced (gts-qwj5).

Every part not named in `parts` is copied byte-for-byte from the original
archive, including its original ZipInfo (compression type, timestamp) — only
the named parts change.
"""
from __future__ import annotations

import io
import zipfile


def rebuild_docx(original_bytes: bytes, parts: dict[str, bytes]) -> bytes:
    src = zipfile.ZipFile(io.BytesIO(original_bytes))
    buf = io.BytesIO()
    written = set()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as out:
        for item in src.infolist():
            data = parts.get(item.filename, src.read(item.filename))
            out.writestr(item, data)
            written.add(item.filename)
        for name, data in parts.items():
            if name not in written:
                out.writestr(name, data)
    return buf.getvalue()
