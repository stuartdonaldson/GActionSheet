"""Numbered-list spacing (owner decision 2026-09-11, not in GC 02-01): no
after-spacing between consecutive items of the same numbered list; standard
paragraph after-spacing (rule 8, styles.BETWEEN_PARAGRAPH_TWIPS) on the last
item of a list, same as any other paragraph followed by the next one.

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Scope: numbered lists only (decimal/lowerLetter/lowerRoman/upperLetter/
upperRoman/ordinal-style numFmt), not bulleted lists -- the owner asked
specifically about "numbered lists". A paragraph's list membership and
level come from its own <w:numPr><w:numId>/<w:ilvl></w:numPr>; whether that
level is numbered or bulleted is a property of the LEVEL DEFINITION
(<w:abstractNum>'s per-ilvl <w:numFmt>), resolved via
word/numbering.xml's <w:num numId> -> <w:abstractNumId> -> <w:abstractNum
w:abstractNumId>'s matching <w:lvl w:ilvl> -> <w:numFmt w:val>. A document
with no numbering.xml part has no numbered lists to touch (no-op, same
contract as frontmatter.front_matter_end's "nothing found" case).

"Same list" = same numId on adjacent paragraphs (front-matter-excluded,
guard-marker-blank paragraphs from D7 aside -- see apply_numbered_list_
spacing's docstring for why this must run after cleanup). A run of two
different numbered lists sitting back-to-back with nothing between them
still gets standard spacing at the boundary -- the numId changing is a real
semantic break between two lists, not a continuation of one.

Must run after strip (D5) -- strip unconditionally removes any direct
w:spacing a paragraph carries, which would erase this rule's own direct
overrides if it ran first -- and after cleanup (D7) -- removing a blank
paragraph can turn what was "not the list's last item" into "now is",
changing which paragraphs should get standard vs. zero spacing. See
transform.py's pipeline order.
"""
from __future__ import annotations

import re

from document_format.ooxml import for_each_element, wtag
from document_format.styles import BETWEEN_PARAGRAPH_TWIPS, LINE_SPACING

_NUM_RE = re.compile(r'<w:num\b[^>]*\bw:numId="([^"]+)"[^>]*>.*?</w:num>', re.S)
_ABSTRACT_NUM_ID_RE = re.compile(r'<w:abstractNumId\b[^>]*\bw:val="([^"]+)"')
_ABSTRACT_NUM_RE = re.compile(r'<w:abstractNum\b[^>]*\bw:abstractNumId="([^"]+)"[^>]*>.*?</w:abstractNum>', re.S)
_LVL_RE = re.compile(r'<w:lvl\b[^>]*\bw:ilvl="([^"]+)"[^>]*>.*?</w:lvl>', re.S)
_NUM_FMT_RE = re.compile(r'<w:numFmt\b[^>]*\bw:val="([^"]+)"')

_NUMERIC_FORMATS = {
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
# Same pattern (and same lazy `[^>]*?`, see ooxml.py's fix) for_each_element
# uses internally -- this module's own precomputed num_ids list is matched
# up to for_each_element's visit order strictly by position, so the two
# MUST segment paragraphs identically or indices drift out of sync.
_P_RE = re.compile(r"<w:p\b[^>]*?(?:/>|>.*?</w:p>)", re.S)


def _numeric_level_map(numbering_xml: str) -> dict[str, set[str]]:
    """{abstractNumId: {ilvl, ...}} for every level whose numFmt is one of
    _NUMERIC_FORMATS -- i.e. "this abstractNum's level N is a numbered
    (not bulleted) level"."""
    result: dict[str, set[str]] = {}
    for am in _ABSTRACT_NUM_RE.finditer(numbering_xml):
        abstract_id = am.group(1)
        frag = am.group(0)
        levels = set()
        for lvl in _LVL_RE.finditer(frag):
            fmt = _NUM_FMT_RE.search(lvl.group(0))
            if fmt is not None and fmt.group(1) in _NUMERIC_FORMATS:
                levels.add(lvl.group(1))
        result[abstract_id] = levels
    return result


def _num_id_to_abstract_id(numbering_xml: str) -> dict[str, str]:
    result = {}
    for m in _NUM_RE.finditer(numbering_xml):
        num_id = m.group(1)
        abstract = _ABSTRACT_NUM_ID_RE.search(m.group(0))
        if abstract is not None:
            result[num_id] = abstract.group(1)
    return result


def _numbered_numeric_num_ids(numbering_xml: str) -> set[tuple[str, str]]:
    """{(numId, ilvl), ...} for every (numId, ilvl) pair that resolves to a
    numeric (not bulleted) list level -- the set apply_numbered_list_spacing
    checks a paragraph's own <w:numPr> against."""
    num_to_abstract = _num_id_to_abstract_id(numbering_xml)
    numeric_levels = _numeric_level_map(numbering_xml)
    result = set()
    for num_id, abstract_id in num_to_abstract.items():
        for ilvl in numeric_levels.get(abstract_id, ()):
            result.add((num_id, ilvl))
    return result


def _paragraph_num_id(fragment: str, numeric_pairs: set[tuple[str, str]]) -> str | None:
    """The paragraph's own numId if it carries a <w:numPr> whose (numId,
    ilvl) resolves to a numeric (not bulleted) level; None otherwise (not a
    list item at all, or a bulleted one -- out of scope, see module
    docstring)."""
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


def _set_spacing_after(ppr, after: str) -> None:
    spacing = ppr.find(wtag("spacing"))
    if spacing is None:
        spacing = ppr.makeelement(wtag("spacing"), {})
        ppr.insert(0, spacing)
    spacing.set(wtag("after"), after)
    spacing.set(wtag("line"), LINE_SPACING["line"])
    spacing.set(wtag("lineRule"), LINE_SPACING["lineRule"])


def _make_mutator(num_ids: list[str | None]):
    """Closure carrying a running index so each for_each_element visit can
    be matched back to its precomputed num_ids[i] -- for_each_element visits
    paragraphs in the same document order _P_RE.finditer produced num_ids
    in, so a simple counter is sufficient (no need to re-derive numId from
    the parsed element itself)."""
    index = [0]

    def _mutate(p_el) -> bool:
        i = index[0]
        index[0] += 1
        current = num_ids[i]
        if current is None:
            return False
        next_is_same_list = i + 1 < len(num_ids) and num_ids[i + 1] == current
        ppr = p_el.find(wtag("pPr"))
        if ppr is None:
            ppr = p_el.makeelement(wtag("pPr"), {})
            p_el.insert(0, ppr)
        _set_spacing_after(ppr, "0" if next_is_same_list else BETWEEN_PARAGRAPH_TWIPS)
        return True

    return _mutate


def apply_numbered_list_spacing(
    document_xml: str, numbering_xml: str | None, front_matter_end: int = 0
) -> str:
    """No after-spacing between consecutive items of the same numbered list;
    standard paragraph after-spacing (styles.BETWEEN_PARAGRAPH_TWIPS) on a
    list's last item. Must run after strip (D5) and cleanup (D7) -- see
    module docstring. No-op (returns document_xml unchanged) when
    numbering_xml is None (no word/numbering.xml part) or defines no
    numeric list levels at all."""
    if numbering_xml is None:
        return document_xml
    numeric_pairs = _numbered_numeric_num_ids(numbering_xml)
    if not numeric_pairs:
        return document_xml

    num_ids = [
        _paragraph_num_id(m.group(0), numeric_pairs) if m.start() >= front_matter_end else None
        for m in _P_RE.finditer(document_xml)
    ]
    return for_each_element(document_xml, "p", _make_mutator(num_ids))
