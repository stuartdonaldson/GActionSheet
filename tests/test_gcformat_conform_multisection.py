"""Regression coverage for gts-atpv.44 (multi-section margin/footer bugs) and
gts-atpv.40 (no-TOC front-matter bug), both found by gts-atpv.35's owner-
supplied master fixture (tests/fixtures/gcformat/gc-master-formatting-test-
fixture.docx).

Coverage inventory (implementation-gate Step 4(a)): no existing test exercises
gcformat_spec.conform's check_margins/check_footer_pagination/
front_matter_paragraph_count in isolation, or geometry.apply_margins/
apply_footer_pagination against a multi-section document -- no-coverage ->
new. Deliberately separate from tests/test_format_document.py's "one growing
acceptance test" (that test exercises the archived POC transform end to end;
this one is a targeted regression guard for two specific checker/mutator
defects, offline, against the committed master fixture bytes -- no GAS, no
network, no live session).
"""
import zipfile

import docx
import pytest

from gcformat_spec import conform, geometry

pytestmark = [pytest.mark.no_live_session, pytest.mark.feature_format]

MASTER = "tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx"


def _document_xml(path):
    with zipfile.ZipFile(path) as z:
        return z.read("word/document.xml").decode("utf-8")


# ---------------------------------------------------------------------------
# gts-atpv.44 -- margins/footer pagination must reason over every section
# ---------------------------------------------------------------------------


def test_check_margins_flags_nonconformant_second_section():
    """PROVEN TO FAIL: before the fix, check_margins only read
    doc.sections[0] (conformant on the master), so rule2-margins never fired
    even though section 1 is off-spec. Guard against the regression by
    asserting the violation names section 1 explicitly."""
    doc = docx.Document(MASTER)
    assert len(doc.sections) == 2, "fixture assumption changed -- re-check this test"
    violations = conform.check_margins(doc)
    rule2 = [v for v in violations if v.rule == "rule2-margins"]
    assert rule2, "rule2-margins must fire for the master's nonconformant second section"
    assert all("section 1" in v.message for v in rule2)
    # section 0 is conformant on the master -- must not also be flagged.
    assert not any("section 0" in v.message for v in rule2)


def test_check_footer_pagination_flags_inactive_first_section():
    """PROVEN TO FAIL: before the fix, a whole-document substring check
    could not distinguish which section held the footer split. On the
    master, section 0 carries the split with w:titlePg absent (violation);
    section 1 has no split at all but already carries w:titlePg (no
    violation, nothing to enforce)."""
    xml = _document_xml(MASTER)
    violations = conform.check_footer_pagination(xml)
    rule9 = [v for v in violations if v.rule == "rule9-footer-pagination"]
    assert rule9, "rule9-footer-pagination must fire for the master's section 0"
    assert all("section 0" in v.message for v in rule9)
    assert not any("section 1" in v.message for v in rule9)


def test_apply_margins_mutates_every_section():
    """PROVEN TO FAIL: before the fix, apply_margins (via replace_element)
    returned inside the loop on the first sectPr match, leaving section 1's
    pgMar untouched."""
    xml = _document_xml(MASTER)
    mutated = geometry.apply_margins(xml)
    # Re-check via the checker so this test doesn't duplicate the checker's
    # own margin-comparison logic.
    with zipfile.ZipFile(MASTER) as z:
        names = z.namelist()
        parts = {n: z.read(n) for n in names}
    parts["word/document.xml"] = mutated.encode("utf-8")
    import io

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zout:
        for n in names:
            zout.writestr(n, parts[n])
    buf.seek(0)
    doc = docx.Document(buf)
    assert conform.check_margins(doc) == []


def test_apply_margins_is_idempotent_on_the_master():
    xml = _document_xml(MASTER)
    once = geometry.apply_margins(xml)
    twice = geometry.apply_margins(once)
    assert once == twice, "a converged section must not be reserialized on a second pass"


def test_apply_footer_pagination_is_idempotent_on_the_master():
    xml = geometry.apply_margins(_document_xml(MASTER))
    report_a: list[str] = []
    once = geometry.apply_footer_pagination(xml, report_a)
    report_b: list[str] = []
    twice = geometry.apply_footer_pagination(once, report_b)
    assert once == twice, "an already-active section must not be reserialized on a second pass"
    assert report_b == [], "nothing should be reported as unenforceable on the second pass"


# ---------------------------------------------------------------------------
# gts-atpv.40 -- a document with no <w:sdt> (no TOC) has zero front matter
# ---------------------------------------------------------------------------


def test_front_matter_paragraph_count_is_zero_with_no_toc():
    """PROVEN TO FAIL: before the fix, a document with zero <w:sdt> elements
    never flipped seen_sdt, so every paragraph counted as front matter --
    silencing check_no_stray_direct_formatting (AC8) on the whole document.
    The master fixture has no TOC field (its ToC is a Google-native complex
    field, not a <w:sdt> wrapper -- see gts-atpv.40's own measurement)."""
    doc = docx.Document(MASTER)
    assert conform.front_matter_paragraph_count(doc) == 0


def test_check_document_reports_ac8_violations_on_the_toc_less_master():
    """PROVEN TO FAIL: before the fix, check_document() on the master
    returned zero AC8-stray-* violations regardless of the direct formatting
    actually present, because front_matter_paragraph_count silenced the
    entire document. The master demonstrably carries direct formatting
    (e.g. the [T03-05-07-08] body paragraph) so AC8 must fire."""
    violations = conform.check_document(MASTER)
    ac8 = [v for v in violations if v.rule.startswith("AC8-stray")]
    assert ac8, "AC8-stray-* must fire on the master's TOC-less document"
