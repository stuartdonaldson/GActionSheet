"""argument parsing, cache resolution (D2), report + copy output.

`scripts/format_document.py` is a thin shim over `main()`, mirroring
document_export/cli.py's shim pattern.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys

from document_export.acquire import (
    AcquisitionError,
    acquire_docx_by_id,
    acquire_docx_from_file,
    acquire_docx_from_url,
)
from document_format.archive.transform import FormatError, format_document

CACHE_FILENAME = "source.docx"
OUTPUT_FILENAME = "formatted.docx"
REPORT_FILENAME = "report.json"

# A Google Docs share/edit URL carries a docId that should go through the
# shared-cookie-session download path (acquire_docx_by_id), same as a bare
# docId -- NOT a generic HTTP GET (acquire_docx_from_url), which has nothing
# to authenticate a Google Doc with.
_GOOGLE_DOC_URL_RE = re.compile(r"docs\.google\.com/document/d/([a-zA-Z0-9_-]+)")


def _build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="format_document.py",
        description="Produce a GC Procedure 02-01 formatting-corrected copy of a docx "
        "(knowledge-base/staging/gc-formatting.md).",
    )
    p.add_argument(
        "doc_id",
        metavar="DOC_ID",
        help="Google Drive file id, a Google Docs URL, a direct URL to a hosted .docx, "
        "or a local path to a .docx file.",
    )
    p.add_argument("--out-dir", default=None, help="Output directory (default ./document_format_out/<doc_id>/).")
    p.add_argument("--force", action="store_true", help="Re-download/re-read the source even if a cached copy exists.")
    p.add_argument("--report-only", action="store_true", help="Write report.json only; skip the formatted copy.")
    return p


def _fetch_by_kind(doc_id: str) -> bytes:
    """DOC_ID dispatch: a local .docx path is read directly; a Google Docs
    URL has its docId extracted and goes through the same authenticated path
    as a bare docId; any other http(s) URL is fetched directly (a hosted
    .docx link, no auth); anything else is treated as a bare Google Drive
    docId (original/default behavior)."""
    local_path = pathlib.Path(doc_id)
    if local_path.is_file():
        return acquire_docx_from_file(local_path)
    if doc_id.startswith("http://") or doc_id.startswith("https://"):
        m = _GOOGLE_DOC_URL_RE.search(doc_id)
        if m:
            return acquire_docx_by_id(m.group(1))
        return acquire_docx_from_url(doc_id)
    return acquire_docx_by_id(doc_id)


def _resolve_source(doc_id: str, out_dir: pathlib.Path, *, force: bool) -> bytes:
    """D2: the cache is resolved by whether *any* .docx already sits in
    out-dir, not by a title-derived filename — deriving a name from the title
    would require the same network call (fetch_doc_title) this cache exists
    to avoid. out-dir is already keyed by doc_id (see main()'s default), so
    "a .docx is present" is sufficient without also matching doc_id in the
    name.

    A local .docx path bypasses this cache entirely -- reading the file the
    caller pointed at is always cheap and always fresh, so there's no
    "avoid a redundant fetch" reason to prefer a stale out-dir copy over it
    (and --force is meaningless for a local path: re-reading it is what
    already happens). The read bytes are still written to cache_path so
    out-dir behaves the same regardless of input kind (a subsequent
    ID/URL-based run against the same out-dir, or --force, finds a normal
    cached .docx)."""
    local_path = pathlib.Path(doc_id)
    if local_path.is_file():
        docx_bytes = acquire_docx_from_file(local_path)
        (out_dir / CACHE_FILENAME).write_bytes(docx_bytes)
        return docx_bytes

    cache_path = out_dir / CACHE_FILENAME
    if not force:
        existing = sorted(out_dir.glob("*.docx"))
        if existing:
            return acquire_docx_from_file(existing[0])
    docx_bytes = _fetch_by_kind(doc_id)
    cache_path.write_bytes(docx_bytes)
    return docx_bytes


def _default_out_dir_name(doc_id: str) -> str:
    """A bare Google Drive docId is filesystem-safe as-is (the original/
    default case). A local path or a URL is not: pathlib silently discards
    the left side when joining with an absolute path (so an absolute local
    path would make out_dir *equal* to the input path itself, and
    out_dir.mkdir() would then collide with the source file), and a URL's
    "/" characters would otherwise be interpreted as nested directories."""
    local_path = pathlib.Path(doc_id)
    if local_path.is_file():
        return local_path.stem
    if doc_id.startswith("http://") or doc_id.startswith("https://"):
        m = _GOOGLE_DOC_URL_RE.search(doc_id)
        if m:
            return m.group(1)
        return re.sub(r"[^A-Za-z0-9_-]+", "_", doc_id).strip("_")[:100]
    return doc_id


def main(argv: list[str] | None = None) -> int:
    args = _build_arg_parser().parse_args(argv)

    out_dir = (
        pathlib.Path(args.out_dir)
        if args.out_dir
        else pathlib.Path("document_format_out") / _default_out_dir_name(args.doc_id)
    )
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        docx_bytes = _resolve_source(args.doc_id, out_dir, force=args.force)
    except AcquisitionError as exc:
        print(f"error: acquisition failed: {exc}", file=sys.stderr)
        return 1

    try:
        new_bytes, report = format_document(docx_bytes)
    except FormatError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    for finding in report["findings"]:
        print(f"warning: {finding}", file=sys.stderr)

    report_path = out_dir / REPORT_FILENAME
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"wrote {report_path}", file=sys.stderr)

    if not args.report_only:
        output_path = out_dir / OUTPUT_FILENAME
        output_path.write_bytes(new_bytes)
        print(f"wrote {output_path}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
