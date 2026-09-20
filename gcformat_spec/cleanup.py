"""D7 guarded blank-paragraph removal -- the DETECTION half only (gts-atpv.33
split).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

This module holds the pure, read-only predicates that decide whether a
paragraph fragment is a "guard-clear blank paragraph" under D7: no visible
text, and none of the structural markers (comment range, bookmark, drawing,
sectPr, field code) that make an empty-looking paragraph load-bearing anyway.
No OOXML mutation happens here -- these predicates are the oracle a
conformant document can be checked against (gcformat_spec.conform: "no
guard-clear blank paragraph remains"), and they are also what the archived
POC's document_format.archive.cleanup imports to perform the actual removal,
so detection and removal cannot drift apart.

See document_format/archive/cleanup.py for the full history/rationale
(field-code guard discovery, Heading1/2 scope reversal, front-matter
exclusion) -- none of that changes here, only which module owns the
predicate logic.
"""
from __future__ import annotations

import re

_T_RE = re.compile(r"<w:t\b[^>]*>(.*?)</w:t>", re.S)

GUARD_MARKERS = (
    "<w:commentRangeStart",
    "<w:commentRangeEnd",
    "<w:commentReference",
    "<w:bookmarkStart",
    "<w:bookmarkEnd",
    "<w:drawing",
    "<w:pict",
    "<w:object",
    "<w:sectPr",
    "<w:fldChar",
    "<w:instrText",
)


def is_blank(fragment: str) -> bool:
    visible_text = "".join(_T_RE.findall(fragment))
    return visible_text.strip() == ""


def has_guard_marker(fragment: str) -> bool:
    return any(marker in fragment for marker in GUARD_MARKERS)


def should_remove(fragment: str, is_last: bool) -> bool:
    if is_last:
        return False
    if not is_blank(fragment):
        return False
    return not has_guard_marker(fragment)
