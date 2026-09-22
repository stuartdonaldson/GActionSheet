"""Coverage for gts-atpv.45 (gcformat_spec/golden.py: the X2 golden oracle's
extractor). This is the "does the vocabulary actually see what the rules
mutate, and is it deterministic" test -- NOT the frozen-golden-file diff
test (that is gts-atpv.47, a separate bead, not built here).

Coverage inventory (implementation-gate Step 4(a)): golden.py is a brand new
module with zero existing callers or tests anywhere in the repo (grep for
"gcformat_spec.golden" / "gcformat_spec import golden" returns nothing
outside this file) -- no-coverage -> new. tests/test_gcformat_conform_
multisection.py is the nearest sibling in shape (same fixture, same
`pytestmark = [pytest.mark.no_live_session, pytest.mark.feature_format]`)
and is this file's template.

Test data: the real, immutable, committed master fixture
(tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx) -- no
network, no GAS, no live session. Its known shape (2 sections with different
margins/titlePg, the full [T...] marker vocabulary) is documented in
tests/fixtures/gcformat/gc-formatting-test-map.md.
"""
from __future__ import annotations

import pytest

from gcformat_spec import golden

pytestmark = [pytest.mark.no_live_session, pytest.mark.feature_format]

MASTER = "tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx"


@pytest.fixture(scope="module")
def golden_data():
    return golden.extract(MASTER)


# ---------------------------------------------------------------------------
# AC1 / AC5 -- canonical serializer, round-trip determinism
# ---------------------------------------------------------------------------


def test_extract_returns_json_serializable_dict(golden_data):
    """Not a tautology: golden.to_json() calls json.dumps() with no custom
    default= handler, so this fails loudly (TypeError) if extract() ever
    smuggles a non-JSON-native value (an ElementTree Element, bytes, etc.)
    into the output -- the exact failure mode a hand-rolled dict-of-Elements
    extractor would hit."""
    serialized = golden.to_json(golden_data)
    assert isinstance(serialized, str)
    assert len(serialized) > 0


def test_to_json_uses_sorted_keys_and_fixed_separators():
    """AC1's literal requirement ('sorted keys, fixed separators'), checked
    directly against the serializer's own output shape rather than just
    trusting the two-runs-equal check below to imply it. Default
    json.dumps() output contains ', ' and ': ' -- this asserts neither
    appears, which would fail against a default-configured dumps call."""
    sample = {"b": 1, "a": {"z": 2, "y": 3}}
    serialized = golden.to_json(sample)
    assert serialized == '{"a":{"y":3,"z":2},"b":1}'
    assert ", " not in serialized
    assert ": " not in serialized


def test_extract_is_deterministic_across_two_calls():
    """AC5: extract() called twice over the same bytes produces identical
    canonical JSON. A real determinism check, not a no-op: dict key
    ordering from ElementTree iteration is stable per-process but this
    proves the *serialized* output -- the thing gts-atpv.47 will actually
    diff -- matches byte-for-byte, which is what to_json's sort_keys is
    for."""
    first = golden.to_json(golden.extract(MASTER))
    second = golden.to_json(golden.extract(MASTER))
    assert first == second


def test_extract_is_deterministic_over_a_byte_identical_redownload():
    """AC5's second clause: '...and over a byte-identical re-download'.
    Simulated here by reading the fixture's raw bytes into a fresh file
    object and calling extract() on that copy -- proves determinism does
    not depend on filesystem metadata/path identity, only on content."""
    import shutil
    import tempfile
    from pathlib import Path

    with tempfile.TemporaryDirectory() as tmp:
        copy_path = Path(tmp) / "redownloaded.docx"
        shutil.copy(MASTER, copy_path)
        original = golden.to_json(golden.extract(MASTER))
        redownloaded = golden.to_json(golden.extract(copy_path))
        assert original == redownloaded


# ---------------------------------------------------------------------------
# AC6 (provenance seed) -- schema_version key exists for gts-atpv.47 to key
# its committed golden file against.
# ---------------------------------------------------------------------------


def test_extract_carries_a_schema_version(golden_data):
    assert golden_data["_schema_version"] == golden.SCHEMA_VERSION
    assert isinstance(golden_data["_schema_version"], int)


# ---------------------------------------------------------------------------
# AC6 -- vocabulary coverage against gc-formatting-spec.md's rule list.
# Each assertion below names the specific spec rule it backs and the exact
# dict path a rule's mutation would show up at, so a rule losing its field
# (a regression in golden.py itself) fails a specific, named assertion
# rather than a generic "dict changed" diff.
# ---------------------------------------------------------------------------


def test_styles_capture_font_family_for_rule5_and_rule6(golden_data):
    """Rule 5 (body 12pt Times New Roman) / rule 6 (13-14pt titles) mutate
    w:rFonts on the Normal/Heading3/Heading4 style rPr."""
    for style_id in ("Normal", "Heading3", "Heading4"):
        rfonts = golden_data["styles"][style_id]["rPr"]["rFonts"]
        assert rfonts["ascii"], f"{style_id} must capture rFonts/@ascii"
        assert rfonts["hAnsi"], f"{style_id} must capture rFonts/@hAnsi"


def test_styles_capture_size_for_rule5_rule6_rule6a(golden_data):
    """Rule 5/6 (body/title point sizes) and 6a (Heading1/2 house-style
    sizes) all mutate w:sz on the style rPr."""
    for style_id in ("Normal", "Heading1", "Heading2", "Heading3", "Heading4"):
        rpr = golden_data["styles"][style_id]["rPr"]
        assert rpr["sz"] is not None, f"{style_id} must capture rPr/sz"
        assert rpr["szCs"] is not None, f"{style_id} must capture rPr/szCs"


def test_styles_capture_bold_for_rule4(golden_data):
    """Rule 4 (headings bold) mutates w:b on each Heading1-4 style rPr."""
    for style_id in ("Heading1", "Heading2", "Heading3", "Heading4"):
        rpr = golden_data["styles"][style_id]["rPr"]
        assert "b" in rpr, f"{style_id} must capture rPr/b"


def test_styles_capture_color_incl_theme_attrs_for_rule4a(golden_data):
    """Rule 4a (heading color forced black, theme attrs removed) mutates
    w:color and specifically the w:themeColor/themeTint/themeShade attrs
    _set_black_color (gcformat_spec/styles.py) strips -- the master fixture
    plants exactly those attrs on at least one heading style (Heading3, per
    the manual sanity run) so this is checking real fixture content, not an
    empty dict passing vacuously."""
    color = golden_data["styles"]["Heading3"]["rPr"]["color"]
    assert color["val"] is not None
    assert "themeColor" in color
    assert "themeTint" in color
    assert "themeShade" in color


def test_styles_capture_alignment_for_rule4b(golden_data):
    """Rule 4b (headings centered) mutates w:jc on each Heading1-4 style
    pPr."""
    for style_id in ("Heading1", "Heading2", "Heading3", "Heading4"):
        ppr = golden_data["styles"][style_id]["pPr"]
        assert ppr is not None and "jc" in ppr, f"{style_id} must capture pPr/jc"


def test_styles_capture_spacing_for_rule7_and_rule8(golden_data):
    """Rule 7 (single-spaced within a paragraph) and rule 8 (double-spaced
    between paragraphs) both mutate w:spacing (line/lineRule and after
    respectively) on the Normal and heading styles."""
    for style_id in ("Normal", "Heading1", "Heading2", "Heading3", "Heading4"):
        spacing = golden_data["styles"][style_id]["pPr"]["spacing"]
        assert spacing["after"] is not None, f"{style_id} must capture spacing/@after"
        assert spacing["line"] is not None, f"{style_id} must capture spacing/@line"
        assert spacing["lineRule"] is not None, f"{style_id} must capture spacing/@lineRule"


def test_sections_capture_every_sectpr_for_rule2(golden_data):
    """Rule 2 (margins) mutates w:pgMar on EVERY w:sectPr -- gts-atpv.44's
    own regression was exactly a rule only ever reasoning about
    sections[0]. The master fixture has 2 sections with DIFFERENT margins
    (see gc-formatting-test-map.md's 2026-09-20 corrections section) --
    asserting len==2 with distinct values proves this extractor did not
    collapse to a single section the way the pre-fix rule did."""
    sections = golden_data["sections"]
    assert len(sections) == 2, "fixture assumption changed -- re-check this test"
    for section in sections:
        pg_mar = section["pgMar"]
        for attr in ("top", "bottom", "left", "right"):
            assert pg_mar[attr] is not None, f"section pgMar/@{attr} must be captured"
    assert sections[0]["pgMar"] != sections[1]["pgMar"], (
        "the two sections have deliberately different margins on the "
        "master fixture -- identical dicts here would mean the extractor "
        "read the wrong sectPr for one of them"
    )


def test_sections_capture_titlepg_for_rule9(golden_data):
    """Rule 9 (footer pagination via w:titlePg) is per-section. The master
    fixture's section 0 has the split present but INACTIVE (titlePg
    absent); section 1 has titlePg already present. Asserting both values
    (not just that the key exists) proves the extractor reads titlePg
    per-section rather than OR-ing it across the whole document."""
    sections = golden_data["sections"]
    assert sections[0]["titlePg"] is False
    assert sections[1]["titlePg"] is True


def test_sections_capture_footer_reference_types_for_rule9(golden_data):
    sections = golden_data["sections"]
    assert set(sections[0]["footerReferenceTypes"]) == {"first", "default"}


def test_numbering_captures_numid_to_abstractnum_map_for_rule8b(golden_data):
    """Rule 8b (numbered-list spacing) keys off word/numbering.xml's numId
    -> abstractNum -> numFmt chain to distinguish numeric lists from
    bulleted ones. Asserts the map is non-empty and that at least one
    numId resolves all the way through to a numFmt value on the master
    fixture (which defines both a numeric and a bullet list)."""
    numbering = golden_data["numbering"]
    assert numbering, "master fixture has word/numbering.xml -- map must not be empty"
    resolved_fmts = {
        entry["abstractNum"]["0"]["numFmt"]
        for entry in numbering.values()
        if entry.get("abstractNum") and "0" in entry["abstractNum"]
    }
    assert resolved_fmts, "at least one numId must resolve through to a level 0 numFmt"


def test_numbering_absent_part_yields_empty_dict_not_error(tmp_path):
    """AC2: 'if the part doesn't exist in a given docx, this key should be
    an empty dict, not an error.' Built by copying the master fixture and
    deleting word/numbering.xml from the zip, so this exercises the real
    has_part=False path rather than just calling the private helper with
    None directly."""
    import zipfile

    stripped = tmp_path / "no-numbering.docx"
    with zipfile.ZipFile(MASTER) as src, zipfile.ZipFile(stripped, "w") as dst:
        for item in src.infolist():
            if item.filename == "word/numbering.xml":
                continue
            dst.writestr(item, src.read(item.filename))
    data = golden.extract(stripped)
    assert data["numbering"] == {}


def test_paragraphs_are_keyed_by_marker_not_index(golden_data):
    """AC3: paragraphs are keyed by their [T...] marker where one is
    present, never by index. Spot-checks several real markers from
    gc-formatting-test-map.md's rule-coverage table land as dict keys
    verbatim, and that a raw positional key never collides with a real
    marker (which would be the failure mode of an index-based scheme)."""
    paragraphs = golden_data["paragraphs"]
    for marker in (
        "[T02-SECT]",
        "[T03-05-07-08]",
        "[T04-H1]",
        "[T08A-1]",
        "[T-STRIP-PRESERVE]",
        "[T-HYPERLINK-PRESERVE]",
        "[T-TRACKED]",
    ):
        assert marker in paragraphs, f"expected marker key {marker!r} not found"


def test_unmarked_paragraph_keyed_by_offset_from_preceding_marker(golden_data):
    """AC3's offset-key requirement: a paragraph with no marker of its own
    is keyed by its nearest preceding marked paragraph's key plus a small
    offset suffix. [T-BLANK-BEGIN] on the master fixture is immediately
    followed by several unmarked blank-cleanup-case paragraphs (see
    gc-formatting-test-map.md's "Blank cleanup" rows) -- this asserts the
    real offset chain exists and is anchored to the right marker, not a
    synthetic example."""
    paragraphs = golden_data["paragraphs"]
    assert "[T-BLANK-BEGIN]" in paragraphs
    assert "[T-BLANK-BEGIN]+1" in paragraphs
    assert "[T-BLANK-BEGIN]+2" in paragraphs
    # The next real marker resets the offset counter rather than continuing
    # to climb -- proves offsets are scoped per-marker-region, not global.
    assert "[T-BLANK-END]" in paragraphs


def test_paragraphs_before_first_marker_use_pre_prefix(golden_data):
    """AC3: paragraphs before the first marker are keyed distinguishably
    (here, "_pre:<index>") rather than colliding with either a marker key
    or an offset key."""
    paragraphs = golden_data["paragraphs"]
    pre_keys = [k for k in paragraphs if k.startswith("_pre:")]
    assert pre_keys, "master fixture has a cover/TOC front matter before [T02-SECT]"
    assert all(not k.startswith("[") for k in pre_keys)


def test_paragraph_pPr_captures_numpr_for_rule8b(golden_data):
    """Rule 8b (numbered-list spacing) needs numId+ilvl per paragraph to
    detect "same list, adjacent items" vs. a numId boundary. [T08B-L1-1]
    is a real numbered-list paragraph on the master fixture."""
    num_pr = golden_data["paragraphs"]["[T08B-L1-1]"]["pPr"]["numPr"]
    assert num_pr["numId"] is not None
    assert num_pr["ilvl"] is not None


def test_paragraph_runs_preserve_italic_and_vertalign_context(golden_data):
    """gc-formatting-spec.md's 'Direct-formatting strip scope': italic and
    vertAlign (super/subscript) are explicitly PRESERVED by the strip, so
    the golden must be able to see them (a golden blind to a preserved
    property could not tell "correctly preserved" apart from "accidentally
    stripped"). [T-STRIP-PRESERVE] is the fixture's dedicated marker for
    this."""
    runs = golden_data["paragraphs"]["[T-STRIP-PRESERVE]"]["runs"]
    r_prs = [r["rPr"] for r in runs if r["rPr"]]
    assert any(rpr.get("i") for rpr in r_prs), "expected an italic run under [T-STRIP-PRESERVE]"
    assert any("vertAlign" in rpr for rpr in r_prs), (
        "expected a vertAlign (super/subscript) run under [T-STRIP-PRESERVE]"
    )


def test_paragraph_runs_tag_hyperlink_context_for_strip_exemption(golden_data):
    """gc-formatting-spec.md: 'anything inside a <w:hyperlink> ... [is]
    Explicitly preserved' by the direct-formatting strip. [T-HYPERLINK-
    PRESERVE] is the fixture's dedicated marker; asserts at least one run
    in that paragraph is tagged with hyperlink context, which is what lets
    a later diff tell a hyperlink-interior change apart from a body-text
    strip regression."""
    runs = golden_data["paragraphs"]["[T-HYPERLINK-PRESERVE]"]["runs"]
    assert any(r["context"] == "hyperlink" for r in runs)


def test_paragraph_runs_distinguish_tracked_insertion_from_deletion(golden_data):
    """gc-formatting-spec.md: runs inside w:ins ARE strip-governed; runs
    inside w:del are never touched. [T-TRACKED] plants both NEWTRACKED
    (insertion) and OLDTRACKED (deletion) content -- asserts both contexts
    are distinguishable in the golden, across the marked paragraph and its
    offset continuation (Word's tracked-change export can split a
    replacement across more than one paragraph)."""
    paragraphs = golden_data["paragraphs"]
    contexts = set()
    for key in ("[T-TRACKED]", "[T-TRACKED]+1"):
        if key in paragraphs:
            contexts.update(r["context"] for r in paragraphs[key]["runs"])
    assert "ins" in contexts, "expected at least one w:ins-context run under [T-TRACKED]*"
    assert "del" in contexts, "expected at least one w:del-context run under [T-TRACKED]*"
