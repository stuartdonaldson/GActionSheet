#!/usr/bin/env python3
"""import_gc_fixture.py — materialize the GC Format fixture Doc with no human step.

Replaces the manual "upload gc-master.docx to Drive, open it, let it convert"
procedure gts-atpv.35 documented in docs/OPERATIONS.md (gts-atpv.41). Reads a
committed .docx fixture, base64-encodes it, and POSTs it to the GAS WebApp's
import_fixture_docx route (src/WebApp.js) via scripts/call_webapp.py's
call_action() — the same sanctioned entry point every other manual WebApp
call in this repo uses, so this script carries none of its own auth/URL
handling.

The route converts server-side via Drive v3 and self-verifies the result is
a native Google Doc (mimeType application/vnd.google-apps.document) before
returning — see _handleImportFixtureDocx's docstring in src/WebApp.js for why
that check lives in the route rather than in a twin test (gts-atpv.43, closed
by owner decision). Re-running this script (e.g. after a corpus.py change)
replaces the previous Doc of the same name in the same folder rather than
leaving Drive orphans (AC5) — the route trashes any existing file of that
name in the target folder before creating the new one.

Usage:
    python scripts/import_gc_fixture.py                       # gc-master.docx -> Drive root
    python scripts/import_gc_fixture.py --file tests/fixtures/gcformat/gc-degenerate.docx
    python scripts/import_gc_fixture.py --folder-id <driveFolderId>

gcFixtureDocId (docs/OPERATIONS.md) is an optional cache, not a required
dependency (AC6): a fresh clone with no gcFixtureDocId in local.settings.json
runs this script to produce one. It is not auto-written back to
local.settings.json here -- keeping this script to the one job of importing
and printing the result.
"""
import argparse
import base64
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from call_webapp import call_action  # noqa: E402

_DEFAULT_FIXTURE = pathlib.Path(__file__).parent.parent / "tests" / "fixtures" / "gcformat" / "gc-master.docx"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", default=str(_DEFAULT_FIXTURE), help="Path to the .docx to import")
    parser.add_argument("--name", default=None, help="Target Doc name (default: the file's stem)")
    parser.add_argument("--folder-id", default=None, help="Target Drive folder id (default: Drive root)")
    parser.add_argument("--env", choices=["test", "prod", "dev"], default="test")
    args = parser.parse_args()

    path = pathlib.Path(args.file)
    if not path.exists():
        print(f"ERROR: {path} does not exist", file=sys.stderr)
        return 1

    name = args.name or path.stem
    docx_b64 = base64.b64encode(path.read_bytes()).decode("ascii")

    extra = {"name": name, "docxBase64": docx_b64}
    if args.folder_id:
        extra["folderId"] = args.folder_id

    try:
        result = call_action("import_fixture_docx", extra, env=args.env)
    except (RuntimeError, FileNotFoundError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if result.get("error"):
        print(f"ERROR from WebApp: {result['error']}", file=sys.stderr)
        return 1

    print(f"docId:    {result['docId']}")
    print(f"mimeType: {result['mimeType']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
