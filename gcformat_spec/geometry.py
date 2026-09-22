"""Tier A geometry: margins (rule 2) and footer pagination (rule 9).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Rule 7/8 (single-within / double-between paragraph spacing) is enforced via
the Normal style definition, not here — see styles.py and D4.
"""
from __future__ import annotations

from nuuts_docx.ooxml import FragmentNotFound, for_each_element, wtag

MARGIN_TOP_TWIPS = 1440  # 1 in
MARGIN_BOTTOM_TWIPS = 1440  # 1 in
MARGIN_LEFT_TWIPS = 1080  # 0.75 in
MARGIN_RIGHT_TWIPS = 1080  # 0.75 in


def apply_margins(document_xml: str) -> str:
    """Rule 2: force w:pgMar to 1"/1"/0.75"/0.75" on EVERY sectPr in the
    document (gts-atpv.44 -- replace_element only touched the first section,
    silently leaving later sections nonconformant). Only pgMar's own
    attributes are touched; header/footer/gutter distances and every other
    sectPr child are left as found. Returns truthy from the mutate callback
    only when a value actually changes, so a section already at spec is left
    byte-for-byte untouched (X3 idempotency)."""

    def _mutate(sect_pr):
        pg_mar = sect_pr.find(wtag("pgMar"))
        if pg_mar is None:
            raise FragmentNotFound("sectPr has no w:pgMar")
        changed = False
        for attr, value in (
            ("top", MARGIN_TOP_TWIPS),
            ("bottom", MARGIN_BOTTOM_TWIPS),
            ("left", MARGIN_LEFT_TWIPS),
            ("right", MARGIN_RIGHT_TWIPS),
        ):
            if pg_mar.get(wtag(attr)) != str(value):
                pg_mar.set(wtag(attr), str(value))
                changed = True
        return changed

    return for_each_element(document_xml, "sectPr", _mutate)


def _sectpr_footer_types(sect_pr) -> set[str]:
    return {fr.get(wtag("type")) for fr in sect_pr.findall(wtag("footerReference"))}


def apply_footer_pagination(document_xml: str, report: list[str]) -> str:
    """Rule 9: pagination appears in a footer beginning with page 2.

    Reasons per-section (gts-atpv.44 -- replace_element only ever looked at
    the first sectPr, so a later section's footer split was never activated
    and a later section with no split at all never generated its own report
    finding). w:footerReference lives inside its own w:sectPr, so each
    section's split status is independent of its siblings'.

    Google's export commonly already carries a first-page/default footer
    split (a blank "first" footer, a "default" footer with a PAGE field) but
    leaves it inactive because w:titlePg is absent -- w:titlePg is what tells
    Word/LibreOffice to actually use the "first" footer on page 1 instead of
    "default" everywhere. Where that split already exists on a section, this
    just turns it on (idempotent: a second run sees w:titlePg already present
    and no-ops).

    Where a section has no first/default footer split AND is not already
    active, this is a Tier A rule this transform cannot yet enforce
    unconditionally for that section -- fabricating new footer parts,
    relationships and content-type overrides with no fixture to prove the
    result actually paginates correctly would be an unverified write. That
    gap is recorded as a report finding rather than silently skipped or
    guessed at. A section that already carries w:titlePg with no footer
    split (nothing left to activate) is not reported -- there is nothing
    incomplete about it.
    """

    def _mutate(sect_pr):
        types = _sectpr_footer_types(sect_pr)
        has_split = "first" in types and "default" in types
        already_active = sect_pr.find(wtag("titlePg")) is not None
        if not has_split:
            if not already_active:
                report.append(
                    "footer pagination not enforced for one section: document "
                    "has no first/default footer split to activate (rule 9 "
                    "requires manual setup for this document)"
                )
            return False
        if already_active:
            return False  # already active (AC 12 idempotency)
        sect_pr.append(sect_pr.makeelement(wtag("titlePg"), {}))
        return True

    return for_each_element(document_xml, "sectPr", _mutate)
