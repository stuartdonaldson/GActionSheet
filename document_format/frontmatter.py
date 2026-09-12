"""Front-matter (title page + table of contents) boundary detection.

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Owner review of real transform output (2026-09-11) found page 1 and the TOC
were being reformatted along with the body -- title pages and TOCs are
hand-laid-out and use their own typography (dot leaders, Arial nav text,
etc.), not the GC body-formatting rules this transform enforces. Everything
from the start of the document through the end of the TOC field is now
excluded from paragraph-level processing (classification, strip, bold
lead-in, blank-paragraph cleanup, Tier C scanning). Margins and footer
pagination (geometry.py) are section-level, not paragraph-level, and stay
whole-document as before -- the owner's ask was specifically about "text
formatting and scanning".

Detection method (owner's choice): the TOC is an OOXML complex field --
<w:fldChar fldCharType="begin"/>, a <w:instrText> containing "TOC ...", a
<w:fldChar fldCharType="separate"/>, cached display content (the entries a
reader sees), then <w:fldChar fldCharType="end"/>. Front matter is
everything up to and including the paragraph containing that field's `end`.
Field depth is tracked (begin +1, end -1) starting from the paragraph that
carries the TOC instrText, so a nested field inside a TOC entry (e.g. a
PAGEREF field supplying a live page number, common in Word-authored TOCs
though absent from this project's Google-Docs-exported sample) doesn't
prematurely end the scan on its own inner `end` marker.

Documents with no TOC field have no front matter to exclude -- the whole
document is in scope, matching this module's contract of returning 0 (never
raising) when no TOC is found.

Style bleed-through (owner-reported bug, 2026-09-11): excluding front
matter from *paragraph* mutation is not the same as protecting it from
*rendering* changes. A front-matter paragraph that has no direct w:spacing
override (e.g. a TOC entry with only w:before set, no w:after) still
inherits whatever the Normal/HeadingN style now says for w:after, because
style definitions are global -- our own styles.py changes reach every
paragraph using that style, front matter included, regardless of the
paragraph-level skip_before exclusion elsewhere in this pipeline. Observed
concretely: TOC entries picked up the body's 12pt after-spacing because
their own pPr never set w:after at all in the source. freeze_front_matter_
formatting closes this gap by capturing each style's ORIGINAL (pre-mutation)
spacing/centering and writing it as an explicit direct override onto every
front-matter paragraph that doesn't already have its own -- freezing that
paragraph's rendering at its original value regardless of what the style
becomes. This must run against the ORIGINAL styles_xml, captured before
styles.apply_style_definitions mutates it (see transform.py's call order).
"""
from __future__ import annotations

import re

from document_format.ooxml import for_each_element, wtag

_P_RE = re.compile(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", re.S)
_INSTR_TOC_RE = re.compile(r"<w:instrText\b[^>]*>\s*TOC\b")
_FLDCHAR_RE = re.compile(r'<w:fldChar\b[^>]*\bw:fldCharType="(begin|separate|end)"')

_STYLE_RE_TMPL = r'<w:style\b[^>]*\bw:styleId="{style_id}"[^>]*>.*?</w:style>'
_SPACING_ATTR_RE = re.compile(r'<w:spacing\b([^>]*)/>')
_JC_RE = re.compile(r'<w:jc\b[^>]*\bw:val="([^"]+)"')
_ATTR_VAL_RE_TMPL = r'\bw:{attr}="([^"]*)"'

# OOXML's own default when an attribute/element is absent entirely -- freezing
# a paragraph to these values reproduces the SAME rendering "absent" already
# meant, for any attribute the original style didn't set.
_SPACING_DEFAULTS = {"after": "0", "before": "0", "line": "240", "lineRule": "auto"}

_FROZEN_STYLES = ("Normal", "Heading1", "Heading2", "Heading3", "Heading4")


def _capture_original_paragraph_formatting(styles_xml: str) -> dict[str, dict]:
    """{styleId: {"spacing": {attr: val, ...}, "jc": val_or_None}} for each
    of _FROZEN_STYLES, read from styles_xml BEFORE styles.py mutates it. A
    style with no <w:spacing>/<w:jc> of its own maps to an empty spacing
    dict / jc=None -- _freeze_paragraph below fills in _SPACING_DEFAULTS for
    any attribute missing here, and simply never adds a w:jc at all when jc
    is None (no centering originally means no direct override is needed to
    prevent newly-added centering from applying -- see _freeze_paragraph)."""
    captured = {}
    for style_id in _FROZEN_STYLES:
        m = re.search(_STYLE_RE_TMPL.format(style_id=style_id), styles_xml, re.S)
        if m is None:
            continue
        frag = m.group(0)
        spacing_attrs = {}
        sp = _SPACING_ATTR_RE.search(frag)
        if sp is not None:
            for attr in _SPACING_DEFAULTS:
                v = re.search(_ATTR_VAL_RE_TMPL.format(attr=attr), sp.group(1))
                if v is not None:
                    spacing_attrs[attr] = v.group(1)
        jc = _JC_RE.search(frag)
        captured[style_id] = {"spacing": spacing_attrs, "jc": jc.group(1) if jc else None}
    return captured


def _paragraph_style_id(ppr) -> str:
    if ppr is not None:
        pstyle = ppr.find(wtag("pStyle"))
        if pstyle is not None:
            val = pstyle.get(wtag("val"))
            if val:
                return val
    return "Normal"


def _make_freeze_paragraph(original: dict[str, dict]):
    def _freeze_paragraph(p_el) -> bool:
        ppr = p_el.find(wtag("pPr"))
        style_id = _paragraph_style_id(ppr)
        original_for_style = original.get(style_id, {"spacing": {}, "jc": None})

        if ppr is None:
            ppr = p_el.makeelement(wtag("pPr"), {})
            p_el.insert(0, ppr)
        changed = False

        spacing = ppr.find(wtag("spacing"))
        if spacing is None:
            spacing = ppr.makeelement(wtag("spacing"), {})
            ppr.insert(0, spacing)
        original_spacing = original_for_style["spacing"]
        for attr, default in _SPACING_DEFAULTS.items():
            if spacing.get(wtag(attr)) is None:
                spacing.set(wtag(attr), original_spacing.get(attr, default))
                changed = True

        # jc (centering): only add a direct override when the paragraph has
        # none of its own AND the original style didn't centre it either --
        # a style that later gains centering (Heading1-4, owner decision
        # 2026-09-11) would otherwise bleed through the same way spacing did.
        # If the original style WAS already centered, no override is needed
        # -- the mutated style still centers it, same as before.
        if ppr.find(wtag("jc")) is None and original_for_style["jc"] is None:
            jc = ppr.makeelement(wtag("jc"), {})
            jc.set(wtag("val"), "left")
            ppr.append(jc)
            changed = True

        return changed

    return _freeze_paragraph


def freeze_front_matter_formatting(
    document_xml: str, original_styles_xml: str, front_matter_end: int
) -> str:
    """Insulate front matter (title page + TOC) from style-level bleed-
    through (see module docstring). No-op when front_matter_end is 0 (no
    TOC, nothing to freeze). Must be called with original_styles_xml
    captured BEFORE styles.apply_style_definitions mutates it, and its
    result only ever touches paragraphs strictly before front_matter_end --
    it operates on the document_xml[:front_matter_end] slice, which is safe
    for ooxml.for_each_element's namespace-wrapper scan since that slice
    always starts at the true document root (offset 0), not a truncated
    mid-document window."""
    if front_matter_end == 0:
        return document_xml
    original = _capture_original_paragraph_formatting(original_styles_xml)
    front_matter_xml = document_xml[:front_matter_end]
    body_xml = document_xml[front_matter_end:]
    frozen = for_each_element(front_matter_xml, "p", _make_freeze_paragraph(original))
    return frozen + body_xml


def front_matter_end(document_xml: str) -> int:
    """Character offset in document_xml just past the closing </w:p> of the
    paragraph containing the TOC field's closing fldChar. Returns 0 (no
    front matter) if no TOC field is found."""
    in_toc_field = False
    depth = 0
    for m in _P_RE.finditer(document_xml):
        fragment = m.group(0)
        if not in_toc_field:
            if not _INSTR_TOC_RE.search(fragment):
                continue
            in_toc_field = True
        for fm in _FLDCHAR_RE.finditer(fragment):
            kind = fm.group(1)
            if kind == "begin":
                depth += 1
            elif kind == "end":
                depth -= 1
                if depth <= 0:
                    return m.end()
    return 0
