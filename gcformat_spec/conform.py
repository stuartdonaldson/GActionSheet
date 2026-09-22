"""The executable checker for the GC Procedure 02-01 formatting spec
(knowledge-base/references/gc-formatting-spec.md), gts-atpv.33.

REFACTOR, not new logic (gts-atpv.33 AC3/design question 2): the checks below
are lifted from tests/test_format_document.py's private assertion helpers
(_assert_no_stray_direct_formatting, most of the D4 style-definition block,
the AC7 margin block, and report.py's Tier C finding calls) -- converted from
`assert`-raising helpers taking a live python-docx `doc` into pure functions
that collect structured Violation objects, so a Python caller (this test
file) and any other implementation (the GAS one, gts-atpv.13's own
Deliverable 1) can assert through the identical checker object rather than
each keeping a private, driftable copy.

Signature (recorded on gts-atpv.33): `check_document(docx_path) ->
list[Violation]`, one Violation per rule violation found (not one call per
rule) -- a conformant document returns []. `Violation` is a frozen dataclass
with `.rule` (a short stable rule id, e.g. "AC8-stray-bold") and `.message`
(a human-readable detail).

Deliberately NOT generalized into a document-wide check here: AC6's bold
lead-in POSITIVE requirement (the lead-in span *is* bold) stayed a
per-prefix spot-check (`assert_leadin_bold`) rather than a document-wide
Violation-producing rule, because source content can legitimately carry
lead-in-shaped text this transform's own leadin pass has not (yet, or ever,
for the archived POC) touched -- see document_format/archive's strip.py
module docstring for concrete examples ("Coordination:", "Board roles:").
Turning that into an unconditional whole-document rule would produce false
positives the original test explicitly avoided by hand-picking fixture
prefixes. AC8's NEGATIVE constraint (no stray bold OUTSIDE the lead-in span)
has no such hazard and is document-wide below.
"""
from __future__ import annotations

import zipfile
from dataclasses import dataclass
from pathlib import Path

import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, Twips

from gcformat_spec import classify, geometry, styles
from gcformat_spec import report as report_mod
from gcformat_spec.frontmatter import front_matter_end
from nuuts_docx.ooxml import for_each_element, wtag


@dataclass(frozen=True)
class Violation:
    rule: str
    message: str


# ---------------------------------------------------------------------------
# Shared helpers, lifted from tests/test_format_document.py
# ---------------------------------------------------------------------------


def front_matter_paragraph_count(doc: docx.document.Document) -> int:
    """Number of doc.paragraphs entries that precede the document's first
    <w:sdt> (the TOC's structured document tag wrapper) -- lifted from
    tests/test_format_document.py's _front_matter_paragraph_count. See that
    function's original docstring (git history) for why this is counted by
    index rather than tracked by element identity.

    gts-atpv.40: a document with no <w:sdt> at all has no TOC, and per
    gc-formatting-spec.md a document with no TOC field has no front matter to
    exclude -- mirroring front_matter_end's own 0-if-no-TOC behavior. Without
    this guard every paragraph in a TOC-less document silently counted as
    front matter, and check_no_stray_direct_formatting's default slice
    (doc.paragraphs[front_matter_count:]) then scanned nothing, so AC8 never
    fired on any TOC-less document."""
    count = 0
    seen_sdt = False
    for child in doc.element.body:
        local_tag = child.tag.rsplit("}", 1)[-1]
        if local_tag == "sdt":
            seen_sdt = True
            continue
        if local_tag == "p" and not seen_sdt:
            count += 1
    return count if seen_sdt else 0


def heading_blocks(document_xml: str, style_id: str) -> list[str]:
    """Every <w:p>...</w:p> block whose pPr carries pStyle val=style_id --
    lifted from tests/test_format_document.py's _heading_blocks."""
    import re

    blocks = re.findall(r"<w:p\b.*?</w:p>", document_xml, re.S)
    return [b for b in blocks if f'<w:pStyle w:val="{style_id}"' in b]


def assert_leadin_bold(doc: docx.document.Document, prefix: str) -> None:
    """AC6 spot-check: the paragraph starting with `prefix`'s leading tokens
    + colon must be bold; nothing after it may be. Lifted verbatim from
    tests/test_format_document.py's _assert_leadin_bold -- kept as an
    assertion (not a Violation-producer) since it is a targeted, per-prefix
    proof a caller chooses to run, not a whole-document rule (see module
    docstring)."""
    p = None
    for candidate in doc.paragraphs:
        if candidate.text.startswith(prefix):
            p = candidate
            break
    if p is None:
        raise AssertionError(f"no paragraph found starting with {prefix!r}")
    n = len(prefix)
    pos = 0
    for r in p.runs:
        run_len = len(r.text)
        if run_len == 0:
            continue
        start, end = pos, pos + run_len
        pos = end
        if end <= n:
            assert r.font.bold, f"{prefix!r}: expected bold run in lead-in span, got {r.text!r}"
        elif start >= n:
            assert not r.font.bold, f"{prefix!r}: expected non-bold run after lead-in span, got {r.text!r}"
        else:
            raise AssertionError(f"{prefix!r}: run {r.text!r} straddles the lead-in boundary unexpectedly")
    assert pos >= n, f"{prefix!r}: paragraph shorter than the expected lead-in"


# ---------------------------------------------------------------------------
# Rule checks -- each returns a list[Violation], aggregated by check_document
# ---------------------------------------------------------------------------

_STYLE_DEFINITIONS = (
    # (docx style name, size_pt constant, expect_bold, expect_centered)
    ("Normal", styles.NORMAL_SIZE_PT, False, False),
    ("Heading 1", styles.HEADING1_SIZE_PT, True, True),
    ("Heading 2", styles.HEADING2_SIZE_PT, True, True),
    ("Heading 3", styles.HEADING3_SIZE_PT, True, True),
    ("Heading 4", styles.HEADING4_SIZE_PT, True, True),
)


def check_margins(doc: docx.document.Document) -> list[Violation]:
    """Rule 2 -- margins exactly 1"/1"/0.75"/0.75" (geometry.py's twips
    constants), on EVERY section. Lifted from tests/test_format_document.py's
    AC7 block; gts-atpv.44 widened it from doc.sections[0] only -- a
    multi-section document (Google's export commonly splits at a page-setup
    change) could carry a nonconformant later section that this check never
    saw."""
    violations = []
    for idx, section in enumerate(doc.sections):
        expected = (
            ("top", geometry.MARGIN_TOP_TWIPS, section.top_margin),
            ("bottom", geometry.MARGIN_BOTTOM_TWIPS, section.bottom_margin),
            ("left", geometry.MARGIN_LEFT_TWIPS, section.left_margin),
            ("right", geometry.MARGIN_RIGHT_TWIPS, section.right_margin),
        )
        for side, expected_twips, actual in expected:
            if actual != Twips(expected_twips):
                violations.append(
                    Violation(
                        "rule2-margins",
                        f"section {idx}: {side} margin {actual!r} != {expected_twips} twips",
                    )
                )
    return violations


def check_style_definitions(doc: docx.document.Document) -> list[Violation]:
    """D4 -- Normal/Heading1-4 font/size/bold/centering. Lifted from
    tests/test_format_document.py's D4 assertion blocks."""
    violations = []
    for name, size_pt, expect_bold, expect_centered in _STYLE_DEFINITIONS:
        style = doc.styles[name]
        if style.font.name != styles.FONT:
            violations.append(Violation("D4-style-font", f"{name}: font {style.font.name!r} != {styles.FONT!r}"))
        if style.font.size != Pt(size_pt):
            violations.append(Violation("D4-style-size", f"{name}: size {style.font.size!r} != {size_pt}pt"))
        if bool(style.font.bold) != expect_bold:
            violations.append(Violation("D4-style-bold", f"{name}: bold {style.font.bold!r} != {expect_bold}"))
        if expect_centered and style.paragraph_format.alignment != WD_ALIGN_PARAGRAPH.CENTER:
            violations.append(
                Violation(
                    "D4-style-alignment",
                    f"{name}: alignment {style.paragraph_format.alignment!r} != CENTER",
                )
            )
    normal_after = doc.styles["Normal"].paragraph_format.space_after
    expected_after_pt = int(styles.BETWEEN_PARAGRAPH_TWIPS) // 20
    if normal_after != Pt(expected_after_pt):
        violations.append(
            Violation("rule8-paragraph-spacing", f"Normal space_after {normal_after!r} != {expected_after_pt}pt")
        )
    return violations


def check_no_stray_direct_formatting(doc: docx.document.Document, front_matter_count: int | None = None) -> list[Violation]:
    """AC8, document-wide: no run (outside front matter and outside a
    hyperlink, which python-docx's paragraph.runs already excludes) carries
    direct w:rFonts/w:sz, and any direct w:b present falls exactly within the
    bold lead-in span classify.leadin_bold_length computes for that
    paragraph's own text. Lifted verbatim from
    tests/test_format_document.py's _assert_no_stray_direct_formatting."""
    if front_matter_count is None:
        front_matter_count = front_matter_paragraph_count(doc)
    violations = []
    for p in doc.paragraphs[front_matter_count:]:
        n = classify.leadin_bold_length(p.text)
        pos = 0
        for r in p.runs:
            if r.font.name is not None:
                violations.append(
                    Violation("AC8-stray-font", f"stray direct font on {r.text!r} in {p.text[:40]!r}")
                )
            if r.font.size is not None:
                violations.append(
                    Violation("AC8-stray-size", f"stray direct size on {r.text!r} in {p.text[:40]!r}")
                )
            run_len = len(r.text)
            start, end = pos, pos + run_len
            pos = end
            if r.font.bold:
                if n is None or end > n:
                    violations.append(
                        Violation(
                            "AC8-stray-bold",
                            f"stray direct bold on {r.text!r} in {p.text[:40]!r} outside the "
                            f"computed lead-in span (n={n})",
                        )
                    )
    return violations


def check_footer_pagination(document_xml: str) -> list[Violation]:
    """Rule 9 -- pagination begins at page 2, activated via w:titlePg once a
    first/default footer split exists. Reasons per-section (gts-atpv.44 --
    a whole-document substring check couldn't tell which section had the
    split, so a conformant section 1 could mask a nonconformant section 2 or
    vice versa; footerReference/titlePg both live inside their own w:sectPr).
    Mirrors geometry.apply_footer_pagination's own can/cannot-enforce
    distinction: a section with no first/default split at all is not itself
    a violation (it's a can't-enforce report finding on the *transform*
    side), only an existing split left inactive on a section is."""
    violations: list[Violation] = []
    idx = 0

    def _check(sect_pr):
        nonlocal idx
        types = geometry._sectpr_footer_types(sect_pr)
        has_split = "first" in types and "default" in types
        active = sect_pr.find(wtag("titlePg")) is not None
        if has_split and not active:
            violations.append(
                Violation(
                    "rule9-footer-pagination",
                    f"section {idx}: first/default footer split present but w:titlePg is not active",
                )
            )
        idx += 1
        return False  # read-only: never mutate

    for_each_element(document_xml, "sectPr", _check)
    return violations


def check_tier_c_findings(document_xml: str, front_matter_offset: int = 0) -> list[Violation]:
    """Rule 10 (bibliography order), rule 11 (footnote usage), and broken
    internal links -- report-only Tier C detections, reusing report.py's
    pure scanners unchanged."""
    violations = []
    for finding in report_mod.bibliography_order_findings(document_xml, front_matter_end=front_matter_offset):
        violations.append(Violation("rule10-bibliography-order", finding))
    for finding in report_mod.footnote_usage_findings(document_xml, front_matter_end=front_matter_offset):
        violations.append(Violation("rule11-footnote-usage", finding))
    for finding in report_mod.broken_internal_link_findings(document_xml, front_matter_end=front_matter_offset):
        violations.append(Violation("broken-internal-link", finding))
    return violations


def check_document(docx_path: str | Path) -> list[Violation]:
    """Signature per gts-atpv.33 AC3: takes a .docx path, returns a list of
    structured Violation objects, one per rule violation found in the
    document (a conformant document returns []). Composes the individual
    rule checks above -- margins (rule 2), style definitions (D4), stray
    direct formatting (AC8), footer pagination (rule 9), and the Tier C
    report-only findings (rules 10/11, broken internal links)."""
    docx_path = str(docx_path)
    doc = docx.Document(docx_path)
    with zipfile.ZipFile(docx_path) as z:
        document_xml = z.read("word/document.xml").decode("utf-8")

    boundary = front_matter_end(document_xml)
    front_matter_count = front_matter_paragraph_count(doc)

    violations: list[Violation] = []
    violations.extend(check_margins(doc))
    violations.extend(check_style_definitions(doc))
    violations.extend(check_no_stray_direct_formatting(doc, front_matter_count))
    violations.extend(check_footer_pagination(document_xml))
    violations.extend(check_tier_c_findings(document_xml, boundary))
    return violations
