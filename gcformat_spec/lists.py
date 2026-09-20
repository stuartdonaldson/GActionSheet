"""Numbered-list membership detection -- the READ-ONLY half only (gts-atpv.33
split).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

This module holds the pure, read-only logic that resolves which
(numId, ilvl) pairs in a document's word/numbering.xml are NUMBERED (not
bulleted) list levels, and which numId a given paragraph fragment belongs to
if any. No OOXML mutation happens here -- this is the oracle's vocabulary for
"is this paragraph part of a numbered list", reusable by
gcformat_spec.conform and by the archived POC's document_format.archive.lists
(which imports these functions to decide what to mutate), so the two cannot
drift apart.

See document_format/archive/lists.py for the full history/rationale (scope:
numbered lists only, ordering constraints against strip/cleanup) -- none of
that changes here, only which module owns the detection logic.
"""
from __future__ import annotations

import re

_NUM_RE = re.compile(r'<w:num\b[^>]*\bw:numId="([^"]+)"[^>]*>.*?</w:num>', re.S)
_ABSTRACT_NUM_ID_RE = re.compile(r'<w:abstractNumId\b[^>]*\bw:val="([^"]+)"')
_ABSTRACT_NUM_RE = re.compile(r'<w:abstractNum\b[^>]*\bw:abstractNumId="([^"]+)"[^>]*>.*?</w:abstractNum>', re.S)
_LVL_RE = re.compile(r'<w:lvl\b[^>]*\bw:ilvl="([^"]+)"[^>]*>.*?</w:lvl>', re.S)
_NUM_FMT_RE = re.compile(r'<w:numFmt\b[^>]*\bw:val="([^"]+)"')

NUMERIC_FORMATS = {
    "decimal",
    "decimalZero",
    "lowerRoman",
    "upperRoman",
    "lowerLetter",
    "upperLetter",
    "ordinal",
    "ordinalText",
    "cardinalText",
}

_NUM_PR_RE = re.compile(r"<w:numPr\b.*?</w:numPr>", re.S)
_NUM_ID_RE = re.compile(r'<w:numId\b[^>]*\bw:val="([^"]+)"')
_ILVL_RE = re.compile(r'<w:ilvl\b[^>]*\bw:val="([^"]+)"')
# Same pattern (and same lazy `[^>]*?`, see nuuts_docx/ooxml.py's fix) the
# archived transform's for_each_element uses internally -- this module's own
# precomputed num_ids list is matched up to for_each_element's visit order
# strictly by position, so the two MUST segment paragraphs identically or
# indices drift out of sync.
P_RE = re.compile(r"<w:p\b[^>]*?(?:/>|>.*?</w:p>)", re.S)


def numeric_level_map(numbering_xml: str) -> dict[str, set[str]]:
    """{abstractNumId: {ilvl, ...}} for every level whose numFmt is one of
    NUMERIC_FORMATS -- i.e. "this abstractNum's level N is a numbered (not
    bulleted) level"."""
    result: dict[str, set[str]] = {}
    for am in _ABSTRACT_NUM_RE.finditer(numbering_xml):
        abstract_id = am.group(1)
        frag = am.group(0)
        levels = set()
        for lvl in _LVL_RE.finditer(frag):
            fmt = _NUM_FMT_RE.search(lvl.group(0))
            if fmt is not None and fmt.group(1) in NUMERIC_FORMATS:
                levels.add(lvl.group(1))
        result[abstract_id] = levels
    return result


def num_id_to_abstract_id(numbering_xml: str) -> dict[str, str]:
    result = {}
    for m in _NUM_RE.finditer(numbering_xml):
        num_id = m.group(1)
        abstract = _ABSTRACT_NUM_ID_RE.search(m.group(0))
        if abstract is not None:
            result[num_id] = abstract.group(1)
    return result


def numbered_numeric_num_ids(numbering_xml: str) -> set[tuple[str, str]]:
    """{(numId, ilvl), ...} for every (numId, ilvl) pair that resolves to a
    numeric (not bulleted) list level."""
    num_to_abstract = num_id_to_abstract_id(numbering_xml)
    numeric_levels = numeric_level_map(numbering_xml)
    result = set()
    for num_id, abstract_id in num_to_abstract.items():
        for ilvl in numeric_levels.get(abstract_id, ()):
            result.add((num_id, ilvl))
    return result


def paragraph_num_id(fragment: str, numeric_pairs: set[tuple[str, str]]) -> str | None:
    """The paragraph's own numId if it carries a <w:numPr> whose (numId,
    ilvl) resolves to a numeric (not bulleted) level; None otherwise (not a
    list item at all, or a bulleted one -- out of scope)."""
    m = _NUM_PR_RE.search(fragment)
    if m is None:
        return None
    num_id_m = _NUM_ID_RE.search(m.group(0))
    if num_id_m is None:
        return None
    num_id = num_id_m.group(1)
    ilvl_m = _ILVL_RE.search(m.group(0))
    ilvl = ilvl_m.group(1) if ilvl_m else "0"
    if (num_id, ilvl) not in numeric_pairs:
        return None
    return num_id
