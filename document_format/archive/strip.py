"""Property-scoped direct-formatting strip (D5), stage gc-strip (gts-uy6d).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Runs after paragraph style assignment (classify.apply_classification) and
after style *definitions* are normalized (styles.apply_style_definitions),
and before the bold lead-in is applied (classify.apply_leadin) -- see the
plan's Pipeline order section: "classify before strip" (the 13/14pt size
fallback in classify.classify_style reads direct w:sz that this module then
removes) and "strip before lead-ins" (otherwise the lead-in bold
classify.apply_leadin adds would itself be stripped by this module).

D5: the strip is property-scoped, not blanket. It removes exactly the
properties word/styles.xml's Normal/Heading3/Heading4 definitions (D4) now
own: font family (w:rFonts), size (w:sz/w:szCs), bold (w:b/w:bCs) at the run
level, and alignment (w:jc) / paragraph spacing (w:spacing) at the paragraph
level. Anything not named here is left alone by construction (no exclusion
list to keep in sync) -- notably w:i/w:iCs (italic) and w:vertAlign
(super/subscript), which AC9 requires to survive, and (as of 2026-09-21,
gts-atpv.49) w:color: manually-applied color is an editorial review
convention, not direct formatting the styles have taken ownership of --
see gcformat_spec/strip.py's module docstring.

Hyperlink exemption: gc-style-test.docx's <w:hyperlink> runs carry no
w:rStyle="Hyperlink" character style -- Google Docs' export represents
hyperlink appearance as direct w:color/w:u (and, for internal TOC anchors,
direct w:rFonts/w:color) on runs nested inside <w:hyperlink>. A blanket
strip of w:rFonts would delete that and break AC9 ("hyperlink ... styling
present in the source survive"). This module therefore never recurses into
<w:hyperlink> children -- any run inside one is left completely untouched.

Tracked-change insertions: <w:ins>'s runs ARE strip-governed the same as
direct runs (gc-harden finding, gts-0hbx) -- inserted text is live document
content. <w:del>'s runs are never strip-governed -- deleted content is
leaving the document, so its formatting is moot.

Heading1/Heading2 were originally excluded from this strip entirely (plan's
Scope section, AC13); owner review of real output (2026-09-11) reversed
that -- now that styles.py normalizes their style *definitions* too, their
runs are strip-governed like every other paragraph's so those definitions
actually take effect. Front matter (title page + TOC) is excluded instead
-- see the front_matter_end parameter on apply_direct_formatting_strip and
document_format.frontmatter.front_matter_end (owner decision 2026-09-11).
"""
from __future__ import annotations

from gcformat_spec.strip import PARA_PROPS_STYLE_OWNED, RUN_PROPS_STYLE_OWNED
from nuuts_docx.ooxml import for_each_element, wtag

# gts-atpv.33: the owned-property vocabulary itself now lives in
# gcformat_spec.strip (the oracle) -- these aliases keep this module's own
# code unchanged below.
_RUN_PROPS_TO_STRIP = RUN_PROPS_STYLE_OWNED
_PARA_PROPS_TO_STRIP = PARA_PROPS_STYLE_OWNED


def _strip_rpr(rpr) -> bool:
    changed = False
    for name in _RUN_PROPS_TO_STRIP:
        el = rpr.find(wtag(name))
        if el is not None:
            rpr.remove(el)
            changed = True
    return changed


def _run_text(run_el) -> str:
    t = run_el.find(wtag("t"))
    return (t.text or "") if t is not None and t.text else ""


def _paragraph_text(p_el) -> str:
    return "".join(_run_text(c) for c in p_el if c.tag == wtag("r"))


def _make_strip_paragraph(stripped_bold: list[str] | None):
    """Closure so apply_direct_formatting_strip can thread an optional
    OD1 audit-trail list through for_each_element's single-arg mutate(el)
    callback without changing that helper's signature."""

    def _strip_paragraph(p_el) -> bool:
        changed = False
        removed_bold = False

        ppr = p_el.find(wtag("pPr"))
        if ppr is not None:
            for name in _PARA_PROPS_TO_STRIP:
                el = ppr.find(wtag(name))
                if el is not None:
                    ppr.remove(el)
                    changed = True
            # The paragraph mark's own run properties (w:pPr/w:rPr) carry the
            # same class of properties (e.g. a direct size on the pilcrow) and
            # styles should own those too.
            para_rpr = ppr.find(wtag("rPr"))
            if para_rpr is not None:
                if para_rpr.find(wtag("b")) is not None:
                    removed_bold = True
                if _strip_rpr(para_rpr):
                    changed = True

        # Direct <w:r> children, plus <w:r> children one level inside any
        # <w:ins> child -- a tracked-change insertion's runs are live
        # document content and must be strip-governed the same as direct
        # runs (gc-harden finding, gts-0hbx: previously left untouched,
        # violating AC8 for directly-formatted inserted text). <w:del> is
        # deliberately never walked: its content is leaving the document, so
        # its formatting is moot. <w:hyperlink> is never walked either way
        # (D5/AC9: hyperlink character styling preserved wholesale).
        runs_to_strip = [c for c in list(p_el) if c.tag == wtag("r")]
        for child in list(p_el):
            if child.tag == wtag("ins"):
                runs_to_strip.extend(c for c in list(child) if c.tag == wtag("r"))

        for run_el in runs_to_strip:
            rpr = run_el.find(wtag("rPr"))
            if rpr is None:
                continue
            if rpr.find(wtag("b")) is not None:
                removed_bold = True
            if _strip_rpr(rpr):
                changed = True

        if removed_bold and stripped_bold is not None:
            text = _paragraph_text(p_el).strip()
            if text:
                stripped_bold.append(text[:80])

        return changed

    return _strip_paragraph


def apply_direct_formatting_strip(
    document_xml: str, stripped_bold: list[str] | None = None, front_matter_end: int = 0
) -> str:
    """Walk every paragraph and remove direct rPr/pPr properties that styles
    now own (D5), leaving italic, super/subscript, and hyperlink-wrapped
    runs untouched. Heading1/Heading2 are no longer excluded (owner decision
    2026-09-11, see module docstring); front_matter_end
    (document_format.frontmatter.front_matter_end), when non-zero, leaves
    every paragraph before that offset -- front matter/TOC -- untouched
    instead.

    stripped_bold, when given, is appended with the (truncated) text of
    every paragraph that had a direct w:b removed -- OD1's audit trail: "the
    report surfaces every removed property so a wrong default is visible and
    cheap to reverse"."""
    return for_each_element(
        document_xml,
        "p",
        _make_strip_paragraph(stripped_bold),
        skip_before=front_matter_end,
    )
