"""The pure docx-bytes-in, docx-bytes-out transform (gts-qwj5 stage gc-slice,
gts-2sw4 stage gc-classify, gts-uy6d stage gc-strip, gts-jra7 stage
gc-cleanup, gts-lx1h stage gc-report).

Stage 1 (gc-slice): Tier A geometry (margins, footer pagination) and the
word/styles.xml definition pass (D4). Stage 2 (gc-classify): heading
classification (D3), applied to word/document.xml before the
style-definition pass. Stage 3 (gc-strip): property-scoped direct-formatting
strip (D5), and the bold lead-in (D8) — sequenced strip-then-leadin per the
plan's Pipeline order ("strip before lead-ins"). Stage 4 (gc-cleanup):
guarded blank-paragraph removal (D7), after lead-ins and before margins/
footer per the plan's Pipeline order. Stage 5 (gc-report): Tier C detection
(rule 10 bibliography order, rule 11 footnotes — document_format.report,
appended to the returned report's "findings" alongside the footer
can't-enforce warning) plus the change-log backing OD1 ("reclassified_headings"
/ "leadins_applied" / "stripped_bold_runs" / "paragraphs_removed").

Front matter (title page + TOC) exclusion (owner decision 2026-09-11,
document_format.frontmatter): front_matter_end is computed from
document_xml and threaded as a skip-before offset into
classify/strip/cleanup/report's Tier C scan. It stays valid across every
one of THOSE stages because each leaves content before the boundary
byte-identical by construction (skip_before), so the prefix's length never
changes from that point on. Margins/footer (geometry.py) are section-level,
not paragraph-level, and stay whole-document per the owner's "text
formatting and scanning" framing.

Style bleed-through into front matter (owner-reported bug, 2026-09-11):
excluding front-matter paragraphs from mutation doesn't stop them from
inheriting a CHANGED style definition for a property they never directly
overrode (e.g. a TOC entry with no direct w:after inheriting the body's new
12pt Normal spacing). frontmatter.freeze_front_matter_formatting runs
first, against the ORIGINAL (pre-mutation) styles_xml, and writes an
explicit direct override onto every front-matter paragraph for any
spacing/centering attribute it doesn't already set itself -- freezing its
rendering regardless of what styles.apply_style_definitions (which runs
right after) changes those styles to. This is the ONE stage that changes
front matter's byte length (the whole point: it adds the protective
overrides), which is why front_matter_end is computed a SECOND time, after
freezing, before any skip_before consumer uses it -- the first (pre-freeze)
value is only used to tell freeze_front_matter_formatting where front
matter currently ends; it would be stale for everything after that.

Pipeline order (plan's §Pipeline order, as implemented here): classify
(assign styles) -> normalize styles.xml -> strip direct formatting -> apply
bold lead-ins -> remove blank-paragraph artifacts -> numbered-list spacing
-> apply margins and footer -> Tier C detection -> report. Numbered-list
spacing (owner decision 2026-09-11, document_format.lists, not a GC 02-01
rule) must run after strip -- strip would otherwise erase its direct
w:spacing overrides -- and after cleanup -- removing a blank paragraph can
turn what wasn't a list's last item into one, changing which items should
get zero vs. standard spacing. Two ordering constraints are
load-bearing and drove a reorder at gts-uy6d: gts-2sw4 originally applied
classification and lead-in together, ahead of the style-definition pass,
because strip did not exist yet to sequence against. That combined step is
now split (classify.apply_classification / classify.apply_leadin) so
strip.apply_direct_formatting_strip can run between them — otherwise strip
would remove the lead-in bold classify had just added.

f(f(x)) == f(x) (AC 12) still falls out of idempotence, now by
re-derivation rather than by strip leaving prior lead-in bold alone: on a
second full run, strip removes the lead-in bold the first run's apply_leadin
added, and that same run's apply_leadin immediately re-derives and re-adds
the identical bold span from the (unchanged) paragraph text, so the net
document_xml is unchanged. apply_margins always sets the same four
attributes regardless of their prior value, apply_footer_pagination checks
for w:titlePg before adding it, apply_style_definitions always rewrites the
same three style blocks to the same target shape, and
cleanup.apply_blank_paragraph_cleanup finds nothing left to remove on a
second pass since every guard-clear blank paragraph was already removed by
the first. This holds for document_xml/styles_xml (the actual output bytes),
NOT for the returned report's change-log fields (reclassified_headings/
leadins_applied/stripped_bold_runs/paragraphs_removed) — those legitimately
go empty/zero on a second run because there is nothing left to change; only
the "findings" key (Tier C + footer) is idempotent, since Tier C detection
reads already-unmutated content both times.
"""
from __future__ import annotations

import re

from document_format.archive import cleanup, frontmatter, lists, strip
from document_format.archive.writer import rebuild_docx
from gcformat_spec import classify, geometry, styles
from gcformat_spec import report as report_mod
from nuuts_docx.package import DocxPackage, PackageError

_P_COUNT_RE = re.compile(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", re.S)


class FormatError(Exception):
    pass


def _count_paragraphs(document_xml: str) -> int:
    return len(_P_COUNT_RE.findall(document_xml))


def format_document(docx_bytes: bytes) -> tuple[bytes, dict]:
    """Returns (new_docx_bytes, report). report["findings"] lists anything
    this stage could not enforce or must not mutate: footer pagination when
    the document has no first/default footer split to activate (see
    geometry.apply_footer_pagination), and Tier C rule 10/11 violations
    (bibliography order, footnote usage — see document_format.report;
    report-only by design, never mutated). report also carries a change-log,
    OD1's audit trail: reclassified_headings, leadins_applied,
    stripped_bold_runs (every direct bold run the strip removed — "the
    report surfaces every removed property so a wrong default is visible and
    cheap to reverse"), and paragraphs_removed (D7 cleanup count)."""
    try:
        package = DocxPackage(docx_bytes)
    except PackageError as exc:
        raise FormatError(str(exc)) from exc

    document_xml = package.read_part("word/document.xml").decode("utf-8")
    styles_xml = package.read_part("word/styles.xml")
    if styles_xml is None:
        raise FormatError("word/styles.xml is missing — cannot normalize style definitions")
    styles_xml = styles_xml.decode("utf-8")
    numbering_part = package.read_part("word/numbering.xml")
    numbering_xml = numbering_part.decode("utf-8") if numbering_part is not None else None

    findings: list[str] = []
    reclassified_headings: list[dict] = []
    leadins_applied: list[str] = []
    stripped_bold_runs: list[str] = []

    boundary = frontmatter.front_matter_end(document_xml)
    document_xml = frontmatter.freeze_front_matter_formatting(document_xml, styles_xml, boundary)
    # freeze_front_matter_formatting adds bytes to front matter (the frozen
    # spacing/jc overrides) -- the boundary offset computed above is now
    # stale for document_xml's new length. Recompute fresh on the frozen
    # doc before every downstream skip_before consumer (classify/strip/
    # leadin/cleanup/report) uses it, or they'd all skip too little / scan
    # into what is still structurally front matter.
    boundary = frontmatter.front_matter_end(document_xml)

    document_xml = classify.apply_classification(
        document_xml, reclassified=reclassified_headings, front_matter_end=boundary
    )
    styles_xml = styles.apply_style_definitions(styles_xml)
    document_xml = strip.apply_direct_formatting_strip(
        document_xml, stripped_bold=stripped_bold_runs, front_matter_end=boundary
    )
    document_xml = classify.apply_leadin(
        document_xml, leadins_applied=leadins_applied, front_matter_end=boundary
    )

    paragraphs_before = _count_paragraphs(document_xml)
    document_xml = cleanup.apply_blank_paragraph_cleanup(document_xml, front_matter_end=boundary)
    paragraphs_removed = paragraphs_before - _count_paragraphs(document_xml)

    document_xml = lists.apply_numbered_list_spacing(document_xml, numbering_xml, front_matter_end=boundary)

    document_xml = geometry.apply_margins(document_xml)
    document_xml = geometry.apply_footer_pagination(document_xml, findings)

    findings.extend(report_mod.footnote_usage_findings(document_xml, front_matter_end=boundary))
    findings.extend(report_mod.bibliography_order_findings(document_xml, front_matter_end=boundary))
    findings.extend(report_mod.broken_internal_link_findings(document_xml, front_matter_end=boundary))

    new_bytes = rebuild_docx(
        docx_bytes,
        {
            "word/document.xml": document_xml.encode("utf-8"),
            "word/styles.xml": styles_xml.encode("utf-8"),
        },
    )
    result_report = {
        "findings": findings,
        "reclassified_headings": reclassified_headings,
        "leadins_applied": leadins_applied,
        "stripped_bold_runs": stripped_bold_runs,
        "paragraphs_removed": paragraphs_removed,
    }
    return new_bytes, result_report
