"""Numbered-list spacing (owner decision 2026-09-11, widened 2026-09-21; not in
GC 02-01): no space before OR after any item of a numbered list, except the
last item of a list still gets zero before but standard after-spacing (rule
8, styles.BETWEEN_PARAGRAPH_TWIPS -- "a single line of space") before the
next paragraph.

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

from gcformat_spec.lists import P_RE as _P_RE
from gcformat_spec.lists import numbered_numeric_num_ids as _numbered_numeric_num_ids
from gcformat_spec.lists import paragraph_num_id as _paragraph_num_id
from gcformat_spec.styles import BETWEEN_PARAGRAPH_TWIPS, LINE_SPACING
from nuuts_docx.ooxml import for_each_element, wtag

# gts-atpv.33: numbered-list membership detection (numeric_level_map,
# num_id_to_abstract_id, numbered_numeric_num_ids, paragraph_num_id, and the
# regexes/P_RE they use) now lives in gcformat_spec.lists (the oracle) --
# this module imports it rather than redefining it, so detection and
# mutation cannot drift apart.


def _set_spacing(ppr, after: str) -> None:
    """Zero `before` always (no space above any list item); `after` per
    caller (0 between consecutive items of the same list, standard
    after-spacing on a list's last item)."""
    spacing = ppr.find(wtag("spacing"))
    if spacing is None:
        spacing = ppr.makeelement(wtag("spacing"), {})
        ppr.insert(0, spacing)
    spacing.set(wtag("before"), "0")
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
        _set_spacing(ppr, "0" if next_is_same_list else BETWEEN_PARAGRAPH_TWIPS)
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
