"""Tier A geometry: margins (rule 2) and footer pagination (rule 9).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Rule 7/8 (single-within / double-between paragraph spacing) is enforced via
the Normal style definition, not here — see styles.py and D4.
"""
from __future__ import annotations

from document_format.ooxml import FragmentNotFound, replace_element, wtag

MARGIN_TOP_TWIPS = 1440  # 1 in
MARGIN_BOTTOM_TWIPS = 1440  # 1 in
MARGIN_LEFT_TWIPS = 1080  # 0.75 in
MARGIN_RIGHT_TWIPS = 1080  # 0.75 in


def apply_margins(document_xml: str) -> str:
    """Rule 2: force w:pgMar to 1"/1"/0.75"/0.75" on the document's sectPr.
    Only pgMar's own attributes are touched; header/footer/gutter distances
    and every other sectPr child are left as found."""

    def _mutate(sect_pr):
        pg_mar = sect_pr.find(wtag("pgMar"))
        if pg_mar is None:
            raise FragmentNotFound("sectPr has no w:pgMar")
        pg_mar.set(wtag("top"), str(MARGIN_TOP_TWIPS))
        pg_mar.set(wtag("bottom"), str(MARGIN_BOTTOM_TWIPS))
        pg_mar.set(wtag("left"), str(MARGIN_LEFT_TWIPS))
        pg_mar.set(wtag("right"), str(MARGIN_RIGHT_TWIPS))

    return replace_element(document_xml, "sectPr", _mutate)


def apply_footer_pagination(document_xml: str, report: list[str]) -> str:
    """Rule 9: pagination appears in a footer beginning with page 2.

    Google's export commonly already carries a first-page/default footer
    split (a blank "first" footer, a "default" footer with a PAGE field) but
    leaves it inactive because w:titlePg is absent -- w:titlePg is what tells
    Word/LibreOffice to actually use the "first" footer on page 1 instead of
    "default" everywhere. Where that split already exists, this just turns it
    on (idempotent: a second run sees w:titlePg already present and no-ops).

    Where no first/default footer split exists at all, this is a Tier A rule
    this transform cannot yet enforce unconditionally -- fabricating new
    footer parts, relationships and content-type overrides with no fixture to
    prove the result actually paginates correctly would be an unverified
    write. That gap is recorded as a report finding rather than silently
    skipped or guessed at.
    """
    has_first = '<w:footerReference w:type="first"' in document_xml
    has_default = '<w:footerReference w:type="default"' in document_xml

    if not (has_first and has_default):
        report.append(
            "footer pagination not enforced: document has no first/default "
            "footer split to activate (rule 9 requires manual setup for this document)"
        )
        return document_xml

    def _mutate(sect_pr):
        if sect_pr.find(wtag("titlePg")) is not None:
            return  # already active (AC 12 idempotency)
        sect_pr.append(sect_pr.makeelement(wtag("titlePg"), {}))

    return replace_element(document_xml, "sectPr", _mutate)
