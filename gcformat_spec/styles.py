"""word/styles.xml definition pass (D4): Normal 12pt TNR; Heading 1 16pt TNR
bold centered; Heading 2 15pt TNR bold centered; Heading 3 14pt TNR bold
centered; Heading 4 13pt TNR bold centered; paragraph spacing per rules 7/8.

Concise current-state spec (values, not history):
knowledge-base/references/gc-formatting-spec.md — update that file when a
value here changes; don't duplicate the rationale in this docstring.

Stage 1 (gc-slice) scope: style *definitions* only. Direct formatting on
individual runs/paragraphs is untouched here -- stripping it so these
definitions actually govern is stage 3 (gc-strip, D5).

Heading1/Heading2 sizing history: owner review 2026-09-11 first reversed the
original Heading1/2 exclusion (plan's Scope section) with sizes preserved
from each source document, reasoning GC rule 6 only forces a size on
Heading3/4 ("titles"). A follow-up owner decision the same day overrode that
preservation with explicit forced sizes (16pt/15pt) instead -- rule 6's
silence on Heading1/2 doesn't preclude the owner choosing a house style for
them; forced values are simpler to reason about than "whatever the source
happened to have" and match how Heading3/4 already work. All four heading
levels are also now centered (owner decision 2026-09-11) -- GC rule 4 only
says "headings are bold", but the owner wants centered headings as house
style on top of that.
"""
from __future__ import annotations

from nuuts_docx.ooxml import FragmentNotFound, replace_element, wtag

FONT = "Times New Roman"
NORMAL_SIZE_HALF_PT = 24  # 12pt
HEADING1_SIZE_HALF_PT = 32  # 16pt
HEADING2_SIZE_HALF_PT = 30  # 15pt
HEADING3_SIZE_HALF_PT = 28  # 14pt
HEADING4_SIZE_HALF_PT = 26  # 13pt

# Whole-point equivalents (gts-atpv.33: named constants for docx.shared.Pt()
# comparisons in tests/test_format_document.py -- previously hardcoded as
# e.g. Pt(16), the exact anti-pattern this split exists to stop propagating).
NORMAL_SIZE_PT = NORMAL_SIZE_HALF_PT // 2
HEADING1_SIZE_PT = HEADING1_SIZE_HALF_PT // 2
HEADING2_SIZE_PT = HEADING2_SIZE_HALF_PT // 2
HEADING3_SIZE_PT = HEADING3_SIZE_HALF_PT // 2
HEADING4_SIZE_PT = HEADING4_SIZE_HALF_PT // 2

# Rule 7 (single-spaced within a paragraph) + rule 8 (double-spaced between
# paragraphs/headed sections), expressed as style-level w:spacing rather than
# blank lines (D1 of this module, mirroring the plan's D7 blank-paragraph
# stance): w:line="240" w:lineRule="auto" is single line spacing; w:after
# is the between-paragraph gap. Set to 240 twips (12pt, one extra line's
# worth) -- briefly bumped to 480 twips (24pt) on 2026-09-11 after review of
# a small test fixture found 12pt too subtle, then reverted the same day
# after review of a real production document showed 12pt was in fact
# correct/sufficient there.
LINE_SPACING = {"line": "240", "lineRule": "auto"}
BETWEEN_PARAGRAPH_TWIPS = "240"


def _set_run_fonts(rpr, *, bold: bool) -> None:
    for stale in ("rFonts", "sz", "szCs", "b"):
        el = rpr.find(wtag(stale))
        if el is not None:
            rpr.remove(el)
    r_fonts = rpr.makeelement(
        wtag("rFonts"), {wtag("ascii"): FONT, wtag("hAnsi"): FONT, wtag("cs"): FONT}
    )
    rpr.insert(0, r_fonts)
    if bold:
        # CT_RPr sequence: rFonts, b, ..., color, ..., sz, szCs — b must sit
        # right after rFonts, ahead of any color/theme children left in
        # place (e.g. Heading3's accent color), or Word treats the run
        # properties as schema-invalid.
        rpr.insert(1, rpr.makeelement(wtag("b"), {}))


def _set_size(rpr, half_points: int) -> None:
    sz = rpr.makeelement(wtag("sz"), {wtag("val"): str(half_points)})
    sz_cs = rpr.makeelement(wtag("szCs"), {wtag("val"): str(half_points)})
    rpr.append(sz)
    rpr.append(sz_cs)


def _set_spacing(ppr, *, after: str) -> None:
    spacing = ppr.find(wtag("spacing"))
    if spacing is None:
        spacing = ppr.makeelement(wtag("spacing"), {})
        ppr.insert(0, spacing)
    spacing.set(wtag("after"), after)
    spacing.set(wtag("line"), LINE_SPACING["line"])
    spacing.set(wtag("lineRule"), LINE_SPACING["lineRule"])


def _set_black_color(rpr) -> None:
    """Force plain black, removing any theme reference. OOXML color
    resolution (like font resolution -- see _set_run_fonts/the Heading1Char
    fix) prefers w:themeColor over w:val when both are present, so a source
    heading's `<w:color w:val="2f5496" w:themeColor="accent1" .../>` (the
    default Word "accent1" blue) would keep rendering as the theme's accent
    color in any app that resolves themes even after we set val="000000" --
    the theme attributes must be removed outright, not just out-prioritized
    (owner decision 2026-09-11: all headings should be black text)."""
    color = rpr.find(wtag("color"))
    if color is None:
        color = rpr.makeelement(wtag("color"), {})
        rpr.append(color)
    for theme_attr in ("themeColor", "themeTint", "themeShade"):
        color.attrib.pop(wtag(theme_attr), None)
    color.set(wtag("val"), "000000")


def _set_centered(ppr) -> None:
    jc = ppr.find(wtag("jc"))
    if jc is None:
        jc = ppr.makeelement(wtag("jc"), {})
        ppr.append(jc)
    jc.set(wtag("val"), "center")


def _get_or_make_ppr(style_el):
    """CT_Style sequence is ...next/link/..., pPr, rPr, tblPr... — a new pPr
    must land immediately before rPr (or at the end if there is no rPr yet),
    never at index 0 ahead of w:name/w:basedOn/etc."""
    ppr = style_el.find(wtag("pPr"))
    if ppr is not None:
        return ppr
    ppr = style_el.makeelement(wtag("pPr"), {})
    rpr = style_el.find(wtag("rPr"))
    if rpr is not None:
        style_el.insert(list(style_el).index(rpr), ppr)
    else:
        style_el.append(ppr)
    return ppr


def _get_or_make_rpr(style_el):
    rpr = style_el.find(wtag("rPr"))
    if rpr is None:
        rpr = style_el.makeelement(wtag("rPr"), {})
        style_el.append(rpr)
    return rpr


def _normalize_normal(style_el) -> None:
    ppr = _get_or_make_ppr(style_el)
    _set_spacing(ppr, after=BETWEEN_PARAGRAPH_TWIPS)
    rpr = _get_or_make_rpr(style_el)
    _set_run_fonts(rpr, bold=False)
    _set_size(rpr, NORMAL_SIZE_HALF_PT)


def _normalize_heading(style_el, size_half_pt: int) -> None:
    """Every heading level (1-4) gets the same forced treatment: TNR, bold,
    centered, and a forced size. Heading1/2 sizing history: owner review
    2026-09-11 first preserved each source document's own Heading1/2 size
    (GC rule 6 only mandates 13/14pt for Heading3/4's "titles"); a same-day
    follow-up decision overrode that with explicit forced sizes (16pt/15pt)
    instead -- see module docstring. Centering (all four levels) is a
    same-day owner decision layered on top of GC rule 4 ("headings are
    bold"), not itself a GC rule."""
    ppr = _get_or_make_ppr(style_el)
    _set_spacing(ppr, after=BETWEEN_PARAGRAPH_TWIPS)
    _set_centered(ppr)
    rpr = _get_or_make_rpr(style_el)
    _set_run_fonts(rpr, bold=True)
    _set_black_color(rpr)
    _set_size(rpr, size_half_pt)


def _normalize_heading_char(style_el, size_half_pt: int) -> None:
    """Word links each HeadingN paragraph style to a HeadingNChar *character*
    style (`w:type="character"`, `<w:link w:val="HeadingN"/>`) that carries
    its own independent `rPr` -- Google Docs' export leaves these on the
    original theme font (`asciiTheme="majorHAnsi"`), untouched by
    `_normalize_heading` since that only ever edited the paragraph styles.
    Character styles have no `pPr`, so only font/bold/size are normalized
    here -- centering and spacing are paragraph-level concerns already
    handled by the linked HeadingN paragraph style itself. No run in either
    fixture (gc-style-test.docx, gc-synthetic-test.docx) explicitly carries
    `w:rStyle="HeadingNChar"`, so ordinary heading text already renders from
    the (already-fixed) paragraph style's own rPr regardless of this fix --
    this normalizes a real but Word-UI-chrome-scoped inconsistency (style
    gallery preview / linked-style display), not a fix for body text that
    was rendering wrong. Also forced black (see _set_black_color) -- these
    char styles carry the same accent-color theme reference as their linked
    paragraph style."""
    rpr = _get_or_make_rpr(style_el)
    _set_run_fonts(rpr, bold=True)
    _set_black_color(rpr)
    _set_size(rpr, size_half_pt)


def _normalize_heading_char_if_present(styles_xml: str, style_id: str, size_half_pt: int) -> str:
    try:
        return replace_element(
            styles_xml,
            "style",
            lambda el: _normalize_heading_char(el, size_half_pt),
            match_attr=("styleId", style_id),
        )
    except FragmentNotFound:
        # Not every document defines a HeadingNChar linked style (e.g. this
        # project's own gc-style-test.docx fixture has no Heading4Char) --
        # absence is not an error, there's simply nothing to normalize.
        return styles_xml


def apply_style_definitions(styles_xml: str) -> str:
    """Rewrite the Normal / Heading1 / Heading2 / Heading3 / Heading4
    <w:style> blocks in place. Heading1/Heading2 were originally excluded
    entirely (plan's Scope section); owner review of real output
    (2026-09-11) reversed that -- all four heading levels now get the same
    TNR+bold+centered+forced-size+spacing normalization (see
    _normalize_heading). Each HeadingN's linked HeadingNChar character style
    (if present) is normalized too, see _normalize_heading_char."""
    styles_xml = replace_element(
        styles_xml, "style", _normalize_normal, match_attr=("styleId", "Normal")
    )
    styles_xml = replace_element(
        styles_xml,
        "style",
        lambda el: _normalize_heading(el, HEADING1_SIZE_HALF_PT),
        match_attr=("styleId", "Heading1"),
    )
    styles_xml = replace_element(
        styles_xml,
        "style",
        lambda el: _normalize_heading(el, HEADING2_SIZE_HALF_PT),
        match_attr=("styleId", "Heading2"),
    )
    styles_xml = replace_element(
        styles_xml,
        "style",
        lambda el: _normalize_heading(el, HEADING3_SIZE_HALF_PT),
        match_attr=("styleId", "Heading3"),
    )
    styles_xml = replace_element(
        styles_xml,
        "style",
        lambda el: _normalize_heading(el, HEADING4_SIZE_HALF_PT),
        match_attr=("styleId", "Heading4"),
    )
    styles_xml = _normalize_heading_char_if_present(styles_xml, "Heading1Char", HEADING1_SIZE_HALF_PT)
    styles_xml = _normalize_heading_char_if_present(styles_xml, "Heading2Char", HEADING2_SIZE_HALF_PT)
    styles_xml = _normalize_heading_char_if_present(styles_xml, "Heading3Char", HEADING3_SIZE_HALF_PT)
    styles_xml = _normalize_heading_char_if_present(styles_xml, "Heading4Char", HEADING4_SIZE_HALF_PT)
    return styles_xml
