#!/usr/bin/env python3
"""
format_document.py — thin shim over document_format.cli:main
(knowledge-base/staging/gc-formatting.md).

Produces a GC Procedure 02-01 formatting-corrected copy of a Google Doc as a
.docx, alongside a change report. Not a flag on export_document.py — that
tool's frozen contract produces JSON for LLM ingestion; this is a docx-to-docx
transform, a different output class.

Usage:
    python scripts/format_document.py DOC_ID [--out-dir DIR] [--force] [--report-only]
"""
import pathlib
import sys

# scripts/ is not the project root -- see export_document.py's identical guard.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from document_format.archive.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
