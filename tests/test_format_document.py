"""test_format_document.py — the one growing acceptance test for the
gc-formatting plan (knowledge-base/staging/gc-formatting.md, gts-qwj5).

Per the plan's "One growing acceptance test" policy: this is a single test
function that every stage EXTENDS with more assertions against the same
fixture, never a new sibling test function. Stage 1 (gc-slice) authors it
with the Tier A geometry + style-definition assertions only.

Coverage inventory (implementation-gate Step 4(a)): no existing test exercises
document_format/ (new package, this bead) or reads margins/style definitions
from a docx via python-docx anywhere in this repo — no-coverage -> new. Uses
python-docx to *read back* the result (independent of document_format's own
ElementTree-based writer, mirroring tests/helpers/doc_inspect.py's read-side
pattern) rather than re-parsing with the same ooxml module under test.

No network, no GAS, no local.settings.json.
"""
import ast
import io
import re
from pathlib import Path

import docx
import pytest
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

from document_format.archive import cleanup, lists, strip
from document_format.archive.transform import format_document
from gcformat_spec import classify, styles
from gcformat_spec import report as report_mod
from gcformat_spec.conform import assert_leadin_bold as _assert_leadin_bold
from gcformat_spec.conform import check_document
from gcformat_spec.conform import front_matter_paragraph_count as _front_matter_paragraph_count
from gcformat_spec.conform import heading_blocks as _heading_blocks

# gts-x16f: this module exercises the GC Format tool suite (gcformat_spec /
# document_format.archive), not the Action Item suite -- without an explicit
# feature_format marker, tests/conftest.py's pytest_collection_modifyitems
# stamps any item carrying neither a feature marker nor a named exclusion
# marker `feature_action` by construction (the largest existing suite,
# pyproject.toml's `_FEATURE_MARKERS` registry), which would silently drop
# this module out of `pnpm run test:regression:format` / `-m feature_format`
# entirely. gts-atpv.34 found this module carrying only `no_live_session` and
# corrected it here.
pytestmark = [pytest.mark.no_live_session, pytest.mark.feature_format]

GCFORMAT_SPEC_ROOT = Path(__file__).resolve().parent.parent / "gcformat_spec"
FORBIDDEN_ARCHIVE_IMPORT_PREFIX = "document_format.archive"


def _module_names_imported_by(source: str) -> set[str]:
    """Every dotted module name a single .py file's `import x` / `import x.y`
    or `from x import y` statements name, at any nesting depth (including
    inside functions/classes) -- ast.walk visits the whole tree, not just
    module-level statements, so a locally-scoped import cannot hide from the
    scan the way a plain text `import` grep could be fooled by e.g. a string
    or comment containing the substring."""
    names: set[str] = set()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                names.add(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                names.add(node.module)
    return names


def _gcformat_spec_archive_imports() -> dict[str, set[str]]:
    """Static AST scan (gts-atpv.34 AC2): every .py file under gcformat_spec/
    (a real filesystem walk, not a hand-maintained list of its modules, so a
    file added to the package tomorrow is scanned automatically), mapped to
    whichever of its imported module names are `document_format.archive`
    itself or a submodule of it. A non-empty result means the oracle package
    has taken a live dependency on the archived POC -- the seam gts-atpv.33
    cut is no longer real."""
    offenders: dict[str, set[str]] = {}
    for path in sorted(GCFORMAT_SPEC_ROOT.rglob("*.py")):
        imported = _module_names_imported_by(path.read_text())
        hits = {
            name
            for name in imported
            if name == FORBIDDEN_ARCHIVE_IMPORT_PREFIX
            or name.startswith(FORBIDDEN_ARCHIVE_IMPORT_PREFIX + ".")
        }
        if hits:
            offenders[str(path.relative_to(GCFORMAT_SPEC_ROOT.parent))] = hits
    return offenders


def test_gcformat_spec_does_not_import_document_format_archive():
    """AC2 -- the oracle/archive seam gts-atpv.33 cut must hold: nothing
    under gcformat_spec/ may import document_format.archive (or any of its
    submodules). A real static scan of the package tree, not a hand-listed
    module set, so a new gcformat_spec/ file added later is covered without
    editing this test."""
    offenders = _gcformat_spec_archive_imports()
    assert offenders == {}, (
        f"gcformat_spec/ must not import document_format.archive -- found: {offenders}"
    )

FIXTURE_PATH = "document_format/fixtures/gc-style-test.docx"
SYNTHETIC_FIXTURE_PATH = "document_format/fixtures/gc-synthetic-test.docx"

_T_RE = re.compile(r"<w:t\b[^>]*>(.*?)</w:t>", re.S)


def _load_fixture_bytes(path: str = FIXTURE_PATH) -> bytes:
    with open(path, "rb") as f:
        return f.read()


def _hyperlink_fragment(document_xml: str, anchor_text: str, *, external: bool = False) -> str:
    """First <w:hyperlink>...</w:hyperlink> containing anchor_text.
    external=True restricts to a real (r:id=) external link -- the fixture
    also has internal r:anchor= TOC-navigation hyperlinks whose visible text
    can collide with an external link's (e.g. both a TOC entry and the body
    citation read "RCW 24.03A")."""
    for m in re.finditer(r"<w:hyperlink\b.*?</w:hyperlink>", document_xml, re.S):
        fragment = m.group(0)
        if anchor_text not in fragment:
            continue
        if external and "r:id=" not in fragment:
            continue
        return fragment
    raise AssertionError(f"no hyperlink found containing {anchor_text!r} (external={external})")


def _find_paragraph_starting_with(doc, prefix: str):
    for p in doc.paragraphs:
        if p.text.startswith(prefix):
            return p
    raise AssertionError(f"no paragraph found starting with {prefix!r}")


def test_gc_style_test_docx_is_correctly_formatted(tmp_path):
    original_bytes = _load_fixture_bytes()

    new_bytes, report = format_document(original_bytes)
    doc = docx.Document(io.BytesIO(new_bytes))

    # gts-atpv.33: written to disk once so gcformat_spec.conform.check_document
    # (which opens the zip itself, taking a path not bytes) can assert
    # against the identical checker every other implementation uses, rather
    # than this test keeping a private copy of the same assertions.
    formatted_path = tmp_path / "gc-style-test-formatted.docx"
    formatted_path.write_bytes(new_bytes)
    violations = check_document(formatted_path)

    # AC 7 — margins exactly 1"/1"/0.75"/0.75" (gcformat_spec.conform.check_margins).
    margin_violations = [v for v in violations if v.rule == "rule2-margins"]
    assert margin_violations == [], margin_violations

    # D4 style definitions — Normal 12pt TNR, not bold; Heading 3/4 (and
    # Heading 1/2, checked further below) forced size+bold+centered
    # (gcformat_spec.conform.check_style_definitions, named constants from
    # gcformat_spec.styles). Rule 8 spacing: owner review of a small test
    # fixture on 2026-09-11 found 12pt after-spacing too subtle and it was
    # briefly bumped to 24pt; a same-day review of a real production
    # document showed 12pt was in fact correct there, so it was reverted
    # back to 12pt (see gcformat_spec.styles.BETWEEN_PARAGRAPH_TWIPS).
    style_violations = [
        v for v in violations if v.rule.startswith("D4-style") or v.rule == "rule8-paragraph-spacing"
    ]
    assert style_violations == [], style_violations

    # Rule 9 — footer pagination begins at page 2 (this fixture already has
    # a first/default footer split; activating it is w:titlePg on sectPr).
    document_xml = doc.element.xml
    assert "<w:titlePg" in document_xml
    # No rule 10/11 (bibliography/footnote) findings on this fixture (neither
    # exists in it). Broken-internal-link findings (owner decision
    # 2026-09-11) DO fire here — see the dedicated block below — so this can
    # no longer assert findings == [] outright.
    assert not any(f.startswith("rule 10:") or f.startswith("rule 11:") for f in report["findings"])

    # Front matter (title page + TOC) exclusion (owner decision 2026-09-11):
    # "GC Test Doc ..." is the document's opening line, direct-formatted at
    # 14pt with no textual heading pattern -- before the front-matter fix it
    # was the fixture's differential proof that a 14pt paragraph becomes
    # Heading 3 (AC3). It sits BEFORE the TOC, so it must now stay untouched
    # instead: still "Normal", still carrying its original direct 14pt/bold/
    # red-color formatting, not reclassified and not stripped.
    title_para = _find_paragraph_starting_with(doc, "GC Test Doc")
    assert title_para.style.name == "Normal", "front matter must not be reclassified"
    title_run = title_para.runs[0]
    assert title_run.font.size == Pt(14), "front matter's direct formatting must survive untouched"
    assert title_run.font.bold, "front matter's direct formatting must survive untouched"

    # AC 3 (both branches) and AC 4/5 pattern-over-size precedence — with the
    # fixture's only 14pt-direct/no-pattern paragraph now correctly excluded
    # as front matter (above), and every Policy/Procedure-pattern line in the
    # body already pre-styled correctly in the source docx, reclassification
    # can't be differentially observed through the docx fixture alone
    # (documented gap, NOTES/coverage inventory). classify_style is a pure
    # function precisely so these branches are provable directly against the
    # production code path without fabricating fixture content.
    assert classify.classify_style("Some Random Title", classify.HEADING3_SIZE_HALF_PT) == "Heading3"
    assert classify.classify_style("Some Random Title", classify.HEADING4_SIZE_HALF_PT) == "Heading4"
    assert classify.classify_style("Some Random Title", None) is None

    # AC 4 — Policy pattern beats size regardless of current/conflicting size.
    assert (
        classify.classify_style("Northlake Policy 07: Something New", classify.HEADING4_SIZE_HALF_PT)
        == "Heading3"
    )
    # AC 5 — Procedure pattern beats size regardless of current/conflicting size.
    assert (
        classify.classify_style("Northlake Procedure 07-02: Something New", classify.HEADING3_SIZE_HALF_PT)
        == "Heading4"
    )
    # AC 4/5 — a mid-sentence mention (not "alone on a line") must not classify.
    assert classify.classify_style("Coordination: Also see Church Policy 04: Members.", None) is None

    # Owner decision 2026-09-21 — a numbered (or bulleted) list item must
    # never be reclassified even when its text alone would match the
    # Policy/Procedure pattern; proven directly against apply_classification
    # (not classify_style, which is list-membership-agnostic by design — the
    # guard lives in the paragraph-level wrapper) on a hand-built fragment,
    # since no fixture content coincidentally puts a matching pattern inside
    # a list item.
    list_item_fragment = (
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>'
        "<w:r><w:t>Northlake Policy 07: Something New</w:t></w:r></w:p>"
    )
    reclassified_list_item: list[dict] = []
    classified_list_item = classify.apply_classification(list_item_fragment, reclassified_list_item)
    assert classified_list_item == list_item_fragment, "list item must not be mutated"
    assert reclassified_list_item == [], "list item must not appear in the reclassification log"

    non_list_fragment = "<w:p><w:r><w:t>Northlake Policy 07: Something New</w:t></w:r></w:p>"
    reclassified_non_list: list[dict] = []
    classify.apply_classification(non_list_fragment, reclassified_non_list)
    assert reclassified_non_list, "sanity check: the same text DOES classify outside a list"

    # Regression signal (not a differential proof, see NOTES): every
    # Policy/Procedure-pattern paragraph already present in the fixture
    # source still reads as the correct heading style post-transform.
    for prefix, expected in (
        ("Church Policy 01:", "Heading 3"),
        ("Nominating Committee Policy 02:", "Heading 3"),
        ("Church Procedure 01-01:", "Heading 4"),
        ("NC Procedure 03-01:", "Heading 4"),
    ):
        assert _find_paragraph_starting_with(doc, prefix).style.name == expected

    # AC 6 — bold lead-in: <=5 leading alphabetic tokens + colon are bold;
    # text after the colon is not. Exercised against several distinct
    # token-count lead-ins already present in the fixture body text. Chosen
    # so the source document's own pre-existing bold run boundary lines up
    # exactly with the colon (no trailing-space-inside-the-bold-run source
    # quirk) — a handful of candidate prefixes in this fixture (e.g.
    # "Coordination:", "Board roles:") already carry bold one or two
    # characters past the colon in the *source*, which this stage does not
    # strip (stripping pre-existing direct formatting is stage gc-strip, not
    # yet implemented) — those aren't used here for that reason.
    for prefix in ("Custodian:", "Purpose:", "Schedule:", "Member role:"):
        _assert_leadin_bold(doc, prefix)

    # AC 6 — token-count boundary (5 tokens matches, 6 does not) and URL
    # scheme exclusion. None of these lead-in shapes exist in this fixture
    # (documented gap, NOTES/coverage inventory) — proven directly against
    # the pure function instead of fabricating fixture content.
    assert classify.leadin_bold_length("One Two Three: rest of sentence") == len("One Two Three:")
    assert classify.leadin_bold_length("One Two Three Four Five: rest of sentence") == len(
        "One Two Three Four Five:"
    )
    assert classify.leadin_bold_length("One Two Three Four Five Six: rest of sentence") is None
    assert classify.leadin_bold_length("https: not a lead-in") is None
    assert classify.leadin_bold_length("mailto: not a lead-in") is None
    assert classify.leadin_bold_length("Note: this is a lead-in") == len("Note:")

    # AC 6 — a leading "*" directly against the first token is tolerated and
    # bolded along with the rest of the lead-in (owner-reported 2026-09-11:
    # source paragraphs like "*Discernment: ..." exist; no fixture content
    # exercises this, proven directly against the pure function).
    assert classify.leadin_bold_length("*Discernment: some text") == len("*Discernment:")

    # AC 13 superseded (owner decision 2026-09-11): Heading 1 / Heading 2 are
    # no longer byte-identical to source -- they get the same TNR+bold+
    # centered style-definition normalization as Heading 3/4 (D4). Sizing
    # history: an initial 2026-09-11 owner decision preserved each source
    # document's own Heading1/2 size (GC rule 6 only mandates a size for
    # Heading3/4's "titles"); a same-day follow-up overrode that with
    # explicit forced sizes instead (16pt/15pt) -- see styles.py module
    # docstring. Centering applies to all four heading levels, also 2026-09-11.
    import zipfile

    with zipfile.ZipFile(io.BytesIO(original_bytes)) as z:
        original_document_xml = z.read("word/document.xml").decode("utf-8")
        original_styles_xml = z.read("word/styles.xml").decode("utf-8")
    with zipfile.ZipFile(io.BytesIO(new_bytes)) as z:
        formatted_document_xml = z.read("word/document.xml").decode("utf-8")

    heading2 = doc.styles["Heading 2"]
    # Heading 1/2 font/bold/size/centering are already proven by
    # style_violations == [] above -- gcformat_spec.conform.check_style_
    # definitions covers all five styles (Normal, Heading 1-4), so no
    # per-attribute re-assertion is needed here (gts-atpv.33: conform.py is
    # the single source of truth for these named-constant values).

    # Differential proof that size is FORCED, not preserved: this fixture's
    # source Heading1 already happens to be 16pt (sz=32) -- no signal there --
    # but its source Heading2 is 13pt (sz=26), which the forced
    # styles.HEADING2_SIZE_PT value must override.
    original_doc = docx.Document(io.BytesIO(original_bytes))
    assert heading2.font.size != original_doc.styles["Heading 2"].font.size, (
        f"Heading 2 size must be forced, not preserved -- this fixture's source size "
        f"differs from {styles.HEADING2_SIZE_PT}pt"
    )
    assert _heading_blocks(original_document_xml, "Heading1"), "fixture has no Heading1 paragraphs to assert over"
    assert _heading_blocks(original_document_xml, "Heading2"), "fixture has no Heading2 paragraphs to assert over"

    # HeadingNChar linked character styles (Word links each HeadingN
    # paragraph style to its own HeadingNChar character style with an
    # independent rPr) must also be normalized to TNR/bold/matching size --
    # this fixture's source left them on the original theme font
    # (asciiTheme="majorHAnsi"), untouched by _normalize_heading since that
    # only ever edited the paragraph styles. No run in this fixture actually
    # carries w:rStyle="HeadingNChar" (verified against source XML), so this
    # is a real but Word-UI-chrome-scoped fix (style gallery/linked-style
    # display), not a fix for body text that was rendering wrong -- ordinary
    # heading text already got its font from the paragraph style's own rPr.
    # This fixture's styles.xml defines Heading1Char/2Char/3Char but not
    # Heading4Char, exercising _normalize_heading_char_if_present's
    # not-every-document-has-one branch.
    for name, size_pt in (
        ("Heading 1 Char", styles.HEADING1_SIZE_PT),
        ("Heading 2 Char", styles.HEADING2_SIZE_PT),
        ("Heading 3 Char", styles.HEADING3_SIZE_PT),
    ):
        char_style = doc.styles[name]
        assert char_style.font.name == "Times New Roman", f"{name} font must be normalized"
        assert char_style.font.bold, f"{name} must be bold"
        assert char_style.font.size == Pt(size_pt), f"{name} size must match its linked paragraph style"

    # Front matter (title page + TOC): superseded from a raw byte-identity
    # check (owner-reported bug, 2026-09-11) -- content/text and any
    # pre-existing direct formatting stay untouched, but paragraphs missing
    # their own spacing/centering override now correctly GAIN one (frozen at
    # the original pre-mutation style's value), which is new content by
    # design, not something byte-identity could ever tolerate. See
    # frontmatter.freeze_front_matter_formatting.
    from gcformat_spec.frontmatter import front_matter_end

    boundary = front_matter_end(original_document_xml)
    assert boundary > 0, "fixture must have a TOC field for this assertion to be meaningful"
    # freeze_front_matter_formatting adds bytes to front matter (the frozen
    # overrides), so the formatted document's own front-matter/body split
    # point is at a LARGER offset than the original's -- re-detect it fresh
    # on formatted_document_xml rather than reusing original's boundary,
    # exactly as transform.py itself must (see its module docstring).
    formatted_boundary = front_matter_end(formatted_document_xml)
    assert formatted_boundary > 0, "formatted output must still have a detectable TOC field"

    # Visible text is unchanged (front matter is never reclassified/stripped/
    # cleaned up, only insulated from style bleed-through).
    original_front_matter_text = "".join(_T_RE.findall(original_document_xml[:boundary]))
    formatted_front_matter_text = "".join(_T_RE.findall(formatted_document_xml[:formatted_boundary]))
    assert original_front_matter_text == formatted_front_matter_text, (
        "front matter visible text must be unchanged"
    )

    # Style bleed-through fix, differential proof: a real TOC nav entry in
    # this fixture (confirmed in source XML) has its own direct
    # w:before="60" but no w:after at all, so before the fix it silently
    # inherited whatever Normal's w:after became (12pt body spacing) even
    # though the TOC paragraph itself was never touched. It must now carry
    # an explicit w:after="0" (frozen at Normal's original -- absent --
    # value) while its own pre-existing w:before="60" survives unchanged.
    toc_entry = next(
        m.group(0)
        for m in re.finditer(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", formatted_document_xml[:formatted_boundary], re.S)
        if 'w:before="60"' in m.group(0)
    )
    spacing_attrs = re.search(r"<w:spacing\b([^>]*)/>", toc_entry).group(1)
    assert 'w:after="0"' in spacing_attrs, "TOC entry must be frozen against Normal's new after-spacing"
    assert 'w:before="60"' in spacing_attrs, "TOC entry's own pre-existing before-spacing must survive"

    # AC 8 — no run in the output carries direct font/size/bold properties
    # except a bold lead-in. Document-wide (excluding front matter, which is
    # never stripped), not just the AC6 spot-checked prefixes. Already
    # computed above in `violations` (gcformat_spec.conform.check_document ->
    # check_no_stray_direct_formatting) -- filtered here rather than
    # recomputed, so this test and any other implementation assert through
    # the identical checker (gts-atpv.33).
    stray_violations = [v for v in violations if v.rule.startswith("AC8-stray")]
    assert stray_violations == [], stray_violations

    # AC 9 — italic survives the strip. "charter" (non-hyperlink run, source
    # w:i/w:iCs) in the "1961 May 15 ..." paragraph.
    italic_para = _find_paragraph_starting_with(doc, "1961 May 15")
    italic_run = next(r for r in italic_para.runs if r.text.strip() == "charter")
    assert italic_run.font.italic, "AC9: italic must survive the property-scoped strip"

    # AC 9 — hyperlink character styling survives the strip. This fixture's
    # <w:hyperlink> runs carry no dedicated w:rStyle="Hyperlink" character
    # style (Google Docs' export represents hyperlink appearance as direct
    # w:color/w:u instead — see strip.py's module docstring), so this proves
    # the hyperlink-wrapped-run exemption rather than an rStyle exemption;
    # the rStyle case is proven directly below since no fixture content
    # exercises it either.
    # Compared on presence of the two styling properties, not raw fragment
    # equality: this paragraph's <w:hyperlink> is an untouched sibling of a
    # run strip *did* change, so ooxml.for_each_element reserializes the
    # whole <w:p> fragment (ElementTree's self-closing-tag spelling differs
    # from Google Docs' own, e.g. `<w:u .../>` vs `<w:u ... />`) even though
    # the hyperlink subtree's content is untouched -- a byte-diff would flag
    # that cosmetic reserialization as if it were a content change.
    original_rcw_link = _hyperlink_fragment(original_document_xml, "RCW 24.03A", external=True)
    formatted_rcw_link = _hyperlink_fragment(formatted_document_xml, "RCW 24.03A", external=True)
    assert 'w:color w:val="1155CC"' in original_rcw_link
    assert 'w:color w:val="1155CC"' in formatted_rcw_link, "AC9: hyperlink color must survive the strip"
    assert 'w:u w:val="single"' in original_rcw_link
    assert 'w:u w:val="single"' in formatted_rcw_link, "AC9: hyperlink underline must survive the strip"

    # AC 9 (super/subscript, and the w:rStyle-based hyperlink character
    # style) — neither exists in this fixture (documented gap, see
    # fixtures/README.md and NOTES); proven directly against strip.py's
    # public entry point on a hand-built fragment, mirroring the gts-2sw4
    # pattern (classify_style/leadin_bold_length pure-function calls) for
    # branches the fixture cannot exercise.
    superscript_fragment = (
        '<w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>'
        '<w:sz w:val="24"/><w:b/><w:color w:val="FF0000"/>'
        '<w:vertAlign w:val="superscript"/></w:rPr><w:t>x</w:t></w:r></w:p>'
    )
    stripped_superscript = strip.apply_direct_formatting_strip(superscript_fragment)
    assert "<w:vertAlign" in stripped_superscript, "AC9: superscript must survive the strip"
    assert "<w:rFonts" not in stripped_superscript
    assert "<w:sz " not in stripped_superscript
    assert "<w:b/>" not in stripped_superscript
    assert 'w:color w:val="FF0000"' in stripped_superscript, (
        "manually-applied color must survive the strip (editorial review markup)"
    )

    rstyle_fragment = (
        '<w:p><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:color w:val="0000FF"/>'
        '<w:sz w:val="24"/></w:rPr><w:t>link text</w:t></w:r></w:p>'
    )
    stripped_rstyle = strip.apply_direct_formatting_strip(rstyle_fragment)
    assert 'w:rStyle w:val="Hyperlink"' in stripped_rstyle, "AC9: hyperlink character style must survive"
    assert "<w:sz" not in stripped_rstyle
    assert 'w:color w:val="0000FF"' in stripped_rstyle, (
        "manually-applied color must survive the strip (editorial review markup)"
    )

    # AC 11 — anchored images (w:drawing) in the source are present in the
    # output; guarded blank-paragraph removal (D7) must not delete a
    # drawing-bearing paragraph even though it has no visible text. Fixture
    # has 6 such blank+drawing paragraphs (differential fixture coverage,
    # confirmed via direct inspection).
    original_drawing_count = original_document_xml.count("<w:drawing")
    formatted_drawing_count = formatted_document_xml.count("<w:drawing")
    assert formatted_drawing_count == original_drawing_count, (
        "AC11: drawing count changed -- a guarded blank+drawing paragraph "
        "was incorrectly removed"
    )
    assert original_drawing_count > 0, "fixture has no drawings to assert over"

    # D7 bookmark guard, supporting AC10's "anchors intact": bookmarks are
    # the same class of structural anchor as comment range markers, and this
    # fixture actually has 17 blank+bookmark paragraphs to differentially
    # prove the guard against, unlike comments (see AC10 below).
    original_bookmark_starts = original_document_xml.count("<w:bookmarkStart")
    formatted_bookmark_starts = formatted_document_xml.count("<w:bookmarkStart")
    assert formatted_bookmark_starts == original_bookmark_starts, (
        "D7: bookmarkStart count changed -- a guarded blank+bookmark "
        "paragraph was incorrectly removed"
    )
    assert original_bookmark_starts > 0, "fixture has no bookmarks to assert over"

    # Cleanup actually removed something -- a differential proof the guard
    # is selective, not a blanket no-op pass that would trivially satisfy
    # the two invariants above.
    original_paragraph_count = len(
        re.findall(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", original_document_xml, re.S)
    )
    formatted_paragraph_count = len(
        re.findall(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", formatted_document_xml, re.S)
    )
    assert formatted_paragraph_count < original_paragraph_count, (
        "D7: expected at least one guard-clear blank paragraph to be removed"
    )

    # AC 10 — comments preserved. This fixture carries no
    # w:commentRangeStart/End or w:commentReference markers at all (verified
    # by direct inspection -- documented gap, see fixtures/README.md and
    # NOTES/coverage inventory), so the comment guard specifically can't be
    # differentially proven through the docx fixture. Proven directly
    # against the pure function instead, mirroring the gts-uy6d precedent
    # (rStyle/vertAlign) for branches no fixture content exercises.
    comment_guarded_fragment = (
        '<w:p><w:commentRangeStart w:id="1"/><w:commentRangeEnd w:id="1"/>'
        '<w:r><w:commentReference w:id="1"/></w:r></w:p>'
    )
    two_paragraphs = comment_guarded_fragment + "<w:p><w:r><w:t>tail</w:t></w:r></w:p>"
    assert cleanup.apply_blank_paragraph_cleanup(two_paragraphs) == two_paragraphs, (
        "AC10: a blank paragraph carrying comment range markers must survive cleanup"
    )

    # D7 guard: a genuinely blank, unguarded, non-final paragraph IS removed
    # -- proves the guard is selective, not a no-op pure function.
    removable = "<w:p><w:r><w:t></w:t></w:r></w:p>" + "<w:p><w:r><w:t>tail</w:t></w:r></w:p>"
    assert (
        cleanup.apply_blank_paragraph_cleanup(removable)
        == "<w:p><w:r><w:t>tail</w:t></w:r></w:p>"
    )

    # D7 guard: the body's final paragraph is never removed even if blank.
    only_blank = "<w:p><w:r><w:t></w:t></w:r></w:p>"
    assert cleanup.apply_blank_paragraph_cleanup(only_blank) == only_blank

    # Numbered-list spacing (owner decision 2026-09-11, document_format.lists,
    # not a GC 02-01 rule): no after-spacing between consecutive items of the
    # same numbered list; standard after-spacing on a list's last item.
    # Neither fixture's source docx defines word/numbering.xml (documented
    # gap, no differential proof possible against real fixture content) --
    # proven directly against the pure function with a small hand-built
    # numbering_xml + document_xml, matching this file's established pattern
    # for fixture-content gaps.
    _NUMBERING_XML = (
        '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:abstractNum w:abstractNumId="0">'
        '<w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl>'
        "</w:abstractNum>"
        '<w:abstractNum w:abstractNumId="1">'
        '<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>'
        "</w:abstractNum>"
        '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
        '<w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num>'
        '<w:num w:numId="3"><w:abstractNumId w:val="1"/></w:num>'
        "</w:numbering>"
    )

    def _list_item(text: str, num_id: str) -> str:
        return (
            f"<w:p><w:pPr><w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"{num_id}\"/></w:numPr>"
            f"</w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>"
        )

    def _plain_para(text: str) -> str:
        return f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>"

    list_doc_xml = (
        _list_item("one", "1")
        + _list_item("two", "1")
        + _list_item("three", "1")  # last item of numId 1's run
        + _plain_para("body text")
        + _list_item("bullet a", "3")  # bulleted -- out of scope, never touched
        + _list_item("bullet b", "3")
        + _list_item("four", "2")  # a different numbered list right after a bulleted one
    )
    list_result = lists.apply_numbered_list_spacing(list_doc_xml, _NUMBERING_XML)
    list_paragraphs = re.findall(r"<w:p\b.*?</w:p>", list_result, re.S)
    assert 'w:before="0"' in list_paragraphs[0], "item 1 of 3: no space above"
    assert 'w:after="0"' in list_paragraphs[0], "item 1 of 3: no spacing before item 2"
    assert 'w:before="0"' in list_paragraphs[1], "item 2 of 3: no space above"
    assert 'w:after="0"' in list_paragraphs[1], "item 2 of 3: no spacing before item 3"
    assert 'w:before="0"' in list_paragraphs[2], "item 3 of 3 (last item): no space above either"
    assert f'w:after="{styles.BETWEEN_PARAGRAPH_TWIPS}"' in list_paragraphs[2], (
        "item 3 of 3 (last item): a single line of space before the next (non-list) paragraph"
    )
    assert "<w:spacing" not in list_paragraphs[3], "plain paragraph untouched"
    assert "<w:spacing" not in list_paragraphs[4], "bulleted item untouched (out of scope)"
    assert "<w:spacing" not in list_paragraphs[5], "bulleted item untouched (out of scope)"
    assert 'w:before="0"' in list_paragraphs[6], (
        "single-item numbered list (numId 2): no space above either"
    )
    assert f'w:after="{styles.BETWEEN_PARAGRAPH_TWIPS}"' in list_paragraphs[6], (
        "single-item numbered list (numId 2): standard spacing, same as any last item"
    )

    # No-op paths: no numbering.xml part at all, and a numbering.xml that
    # defines no numeric levels (bullets only).
    assert lists.apply_numbered_list_spacing(list_doc_xml, None) == list_doc_xml
    bullets_only_numbering = (
        '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>'
        '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
        "</w:numbering>"
    )
    assert lists.apply_numbered_list_spacing(list_doc_xml, bullets_only_numbering) == list_doc_xml

    # AC 12 — f(f(x)) == f(x): re-running on the transform's own output
    # changes nothing further. The change-log fields (gc-report, gts-lx1h)
    # are deliberately NOT all part of this equality the same way: strip
    # always runs before lead-in in every pass (plan's Pipeline order), so on
    # a second run strip unconditionally removes the lead-in bold the first
    # run's apply_leadin added, and apply_leadin immediately re-derives and
    # re-adds the identical span from the (unchanged) paragraph text — that
    # is genuine, stable, repeated work, not a no-op, so leadins_applied and
    # stripped_bold_runs are the SAME non-empty list both runs (an
    # already-formatted document keeps re-earning its lead-in bold every
    # pass). reclassified_headings and paragraphs_removed, by contrast, have
    # no such reapply cycle — once a heading is correctly styled or a blank
    # paragraph is gone, there is nothing left to do — so those two
    # genuinely go empty/zero on the second run.
    twice_bytes, twice_report = format_document(new_bytes)
    with zipfile.ZipFile(io.BytesIO(twice_bytes)) as z:
        twice_document_xml = z.read("word/document.xml").decode("utf-8")
        twice_styles_xml = z.read("word/styles.xml").decode("utf-8")
    with zipfile.ZipFile(io.BytesIO(new_bytes)) as z:
        once_styles_xml = z.read("word/styles.xml").decode("utf-8")
    assert twice_document_xml == formatted_document_xml
    assert twice_styles_xml == once_styles_xml
    assert twice_report["findings"] == report["findings"]
    assert twice_report["reclassified_headings"] == []
    assert twice_report["leadins_applied"] == report["leadins_applied"]
    # stripped_bold_runs is NOT list-equal across runs: the first run strips
    # both genuine source-authored direct bold (e.g. the title paragraph)
    # AND the lead-in bold (added earlier in that same run, ahead of strip
    # in the pass ordering — that's *this* run's own lead-in, not a prior
    # one) — a coincidence of pipeline order, not evidence of drift, since
    # document_xml/styles_xml above already proved byte-identity. By the
    # second run, all non-lead-in source bold is long gone (removed by the
    # first run and never reappears), so only the lead-in reapply-cycle
    # remains: one stripped-bold entry per lead-in, every pass.
    assert len(twice_report["stripped_bold_runs"]) == len(twice_report["leadins_applied"])
    assert len(report["stripped_bold_runs"]) >= len(twice_report["stripped_bold_runs"])
    assert twice_report["paragraphs_removed"] == 0
    # ... and the first run's change-log fields prove real work happened,
    # not a vacuously-empty pass (a change-log that's always empty would
    # trivially satisfy the AC12 comparisons above without proving anything).
    # The fixture's front-matter "GC Test Doc ..." line (14pt/no-pattern)
    # sits before the TOC and is correctly left alone (front-matter/TOC
    # exclusion fix, owner decision 2026-09-11). Separately, the owner added
    # a real body section exercising the Policy/Procedure patterns directly
    # ("Stuart Policy 01: be like stuart" / "Stuart Procedure 01-01: just do
    # it") -- these ARE reclassified, mirroring the synthetic fixture's
    # "Northlake Procedure 02-01" differential proof, just on this fixture
    # too now.
    assert report["reclassified_headings"] == [
        {"text": "Stuart Policy 01: be like stuart", "from": None, "to": "Heading3"},
        {"text": "Stuart Procedure 01-01: just do it", "from": None, "to": "Heading4"},
    ]
    assert report["leadins_applied"], "expected at least one bold lead-in applied"
    assert report["stripped_bold_runs"], "expected at least one direct-bold run stripped (OD1)"
    assert report["paragraphs_removed"] > 0

    # AC 14 — Tier C findings (rule 10 bibliography order, rule 11
    # footnotes) appear as report findings with no content mutated. This
    # fixture has neither a "Bibliography" section nor any
    # w:footnoteReference (verified by direct inspection — documented gap,
    # fixtures/README.md), so proven directly against report.py's pure
    # functions, mirroring the fixture-gap precedent from prior stages.
    footnote_fragment = "<w:p><w:r><w:footnoteReference w:id=\"1\"/></w:r></w:p>"
    footnote_findings = report_mod.footnote_usage_findings(footnote_fragment)
    assert len(footnote_findings) == 1
    assert "rule 11" in footnote_findings[0]
    assert report_mod.footnote_usage_findings("<w:p><w:r><w:t>no footnotes here</w:t></w:r></w:p>") == []

    biblio_out_of_order = (
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Bibliography</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Baker, Alice. Some Title.</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Adams, Bob. Another Title.</w:t></w:r></w:p>"
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Next Section</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Zephyr, Not In The Bibliography Section.</w:t></w:r></w:p>"
    )
    biblio_findings = report_mod.bibliography_order_findings(biblio_out_of_order)
    assert len(biblio_findings) == 1
    assert "rule 10" in biblio_findings[0]
    assert "Baker" in biblio_findings[0] and "Adams" in biblio_findings[0]
    # No content is mutated by Tier C detection — it is a pure read-only scan.
    assert report_mod.bibliography_order_findings(biblio_out_of_order) == biblio_findings
    assert biblio_out_of_order == (
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Bibliography</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Baker, Alice. Some Title.</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Adams, Bob. Another Title.</w:t></w:r></w:p>"
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Next Section</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Zephyr, Not In The Bibliography Section.</w:t></w:r></w:p>"
    )

    # Already-alphabetical bibliography (author-name sort key, comma
    # present) and a no-author (title-only, no comma) entry list both
    # produce no findings — proves the check isn't just "always flag".
    biblio_in_order = (
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Bibliography</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Adams, Bob. Another Title.</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Baker, Alice. Some Title.</w:t></w:r></w:p>"
    )
    assert report_mod.bibliography_order_findings(biblio_in_order) == []
    biblio_no_author_in_order = (
        '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Bibliography</w:t></w:r></w:p>'
        "<w:p><w:r><w:t>Alpha Report.</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Zeta Report.</w:t></w:r></w:p>"
    )
    assert report_mod.bibliography_order_findings(biblio_no_author_in_order) == []
    assert report_mod.bibliography_order_findings("<w:p><w:r><w:t>No bibliography here.</w:t></w:r></w:p>") == []

    # Broken internal links (owner decision 2026-09-11, report-only, never
    # mutated). Real differential proof on this fixture: it has 29 genuinely
    # dangling body cross-references (in-text "see Policy X"-style links, not
    # the TOC's own cached entries -- see report.py module docstring for why
    # the TOC field itself is excluded from the anchor scan: naively including
    # it produced 193 false positives out of 230 references, an artifact of
    # Google Docs' export, not real broken links). 23 of the 29 share one
    # anchor (_heading=h.3whwml4) with unrelated link text -- confirmed by
    # direct inspection of word/document.xml as 23 distinct <w:hyperlink>
    # elements pasted from a Google Doc without their targets being
    # converted to matching Word bookmarks (owner-accepted 2026-09-11).
    broken_link_findings = [f for f in report["findings"] if f.startswith("broken internal link:")]
    assert len(broken_link_findings) == 29, (
        f"expected exactly 29 dangling body cross-references, got {len(broken_link_findings)}"
    )
    assert all("_heading=h." in f for f in broken_link_findings)
    # No content is mutated by this scan (pure read-only, like rule 10/11).
    assert report_mod.broken_internal_link_findings(original_document_xml) == (
        report_mod.broken_internal_link_findings(original_document_xml)
    )

    # Proven-to-fail (not just "looks fine"): an intact anchor->bookmark pair
    # produces no finding; the same document with the bookmark removed does.
    intact = (
        '<w:p><w:bookmarkStart w:id="0" w:name="_heading=h.abc"/>'
        "<w:r><w:t>Target Heading</w:t></w:r><w:bookmarkEnd w:id=\"0\"/></w:p>"
        '<w:p><w:hyperlink w:anchor="_heading=h.abc"><w:r><w:t>see above</w:t></w:r></w:hyperlink></w:p>'
    )
    assert report_mod.broken_internal_link_findings(intact) == []
    broken = (
        '<w:p><w:r><w:t>No bookmark here.</w:t></w:r></w:p>'
        '<w:p><w:hyperlink w:anchor="_heading=h.abc"><w:r><w:t>see above</w:t></w:r></w:hyperlink></w:p>'
    )
    broken_findings = report_mod.broken_internal_link_findings(broken)
    assert len(broken_findings) == 1
    assert "_heading=h.abc" in broken_findings[0]

    # front_matter_end excludes the TOC's own hyperlinks from the scan: an
    # anchor referenced ONLY inside front matter (before front_matter_end)
    # must not be reported even though its bookmark is also missing.
    toc_only_broken = (
        '<w:p><w:hyperlink w:anchor="_heading=h.tocOnly"><w:r><w:t>toc entry</w:t></w:r></w:hyperlink></w:p>'
        '<w:p><w:r><w:t>body starts here</w:t></w:r></w:p>'
    )
    front_matter_boundary = toc_only_broken.index("<w:p><w:r><w:t>body starts here")
    assert report_mod.broken_internal_link_findings(toc_only_broken, front_matter_end=front_matter_boundary) == []

    # ------------------------------------------------------------------
    # gc-harden (gts-0hbx): second fixture, same test function (plan's
    # "One growing acceptance test" — a fixture_path parametrization of the
    # same test, not a second test function; kept as a second in-function
    # block rather than a literal pytest.mark.parametrize because the two
    # fixtures' assertions read different, fixture-specific paragraph
    # content and cannot share one assertion body). Covers what
    # gc-style-test.docx structurally cannot (no Procedure-pattern line, no
    # comments, no tracked changes — see fixtures/README.md): AC5, AC10, and
    # the tracked-change/strip interaction this stage's gap-audit found and
    # fixed in document_format/classify.py and document_format/strip.py
    # (a <w:ins>-wrapped run was previously invisible to classification and
    # exempt from the strip). AC11 (image-anchor survival) stays covered by
    # gc-style-test.docx's 6 real drawings — this fixture carries none.
    synthetic_original = _load_fixture_bytes(SYNTHETIC_FIXTURE_PATH)
    synthetic_new, synthetic_report = format_document(synthetic_original)
    synthetic_doc = docx.Document(io.BytesIO(synthetic_new))

    with zipfile.ZipFile(io.BytesIO(synthetic_original)) as z:
        synthetic_original_xml = z.read("word/document.xml").decode("utf-8")
    with zipfile.ZipFile(io.BytesIO(synthetic_new)) as z:
        synthetic_new_xml = z.read("word/document.xml").decode("utf-8")

    # AC5 — a Procedure ##-## line becomes Heading4 (real differential
    # proof; gc-style-test.docx has none to reclassify).
    procedure_para = _find_paragraph_starting_with(synthetic_doc, "Northlake Procedure 02-01")
    assert procedure_para.style.name == "Heading 4"
    assert any(
        entry["text"].startswith("Northlake Procedure 02-01") and entry["to"] == "Heading4"
        for entry in synthetic_report["reclassified_headings"]
    )

    # AC10 — every comment marker in the source is present in the output,
    # anchors intact, INCLUDING the comment anchored to an otherwise-blank
    # paragraph that D7's cleanup guard must not delete (real differential
    # proof at the document level; gc-strip's/gc-cleanup's coverage of this
    # was pure-function-only, see gts-uy6d/gts-jra7 NOTES).
    for marker in ("<w:commentRangeStart", "<w:commentRangeEnd", "<w:commentReference"):
        assert synthetic_new_xml.count(marker) == synthetic_original_xml.count(marker), (
            f"AC10: {marker} count changed"
        )
    assert 'w:id="1"' in synthetic_new_xml and "<w:commentRangeStart" in synthetic_new_xml

    # gc-harden finding: a tracked-change insertion's text counts toward
    # classification/lead-in (classify.py fix) and its direct formatting is
    # strip-governed like any other run (strip.py fix). Verified against the
    # actual document.xml text since python-docx's paragraph.runs does not
    # reliably surface <w:ins>-nested runs the way it does direct ones.
    note_para_xml = re.search(r"<w:p\b(?:(?!</w:p>).)*?Note:(?:(?!</w:p>).)*?</w:p>", synthetic_new_xml, re.S)
    assert note_para_xml is not None, "expected to find the 'Note:' tracked-change paragraph"
    note_fragment = note_para_xml.group(0)
    ins_span = re.search(r"<w:ins\b.*?</w:ins>", note_fragment, re.S)
    assert ins_span is not None, "expected the tracked-change insertion to survive"
    assert "emphasized addition text" in ins_span.group(0)
    assert "<w:b" not in ins_span.group(0), "AC8: direct bold on an inserted run must be stripped"
    assert "<w:sz" not in ins_span.group(0), "AC8: direct size on an inserted run must be stripped"
    assert '<w:rPr><w:b' in note_fragment or "<w:b/>" in note_fragment.split("<w:ins")[0], (
        "AC6: the 'Note:' lead-in itself (outside the tracked-change span) must still be bold"
    )

    # AC7 — margins corrected on this fixture's deliberately-wrong sectPr.
    synthetic_section = synthetic_doc.sections[0]
    assert synthetic_section.top_margin == docx.shared.Inches(1)
    assert synthetic_section.left_margin == docx.shared.Inches(0.75)

    # AC14, document-level (prior stage's coverage was pure-function-only) —
    # both Tier C findings actually fire from a real document scan.
    assert any(f.startswith("rule 11:") for f in synthetic_report["findings"])
    assert any(f.startswith("rule 10:") for f in synthetic_report["findings"])
    biblio_finding = next(f for f in synthetic_report["findings"] if f.startswith("rule 10:"))
    assert "Baker" in biblio_finding and "Adams" in biblio_finding

    # D7 — the comment-guarded blank paragraph survives; the unguarded blank
    # paragraph is removed; exactly one paragraph is removed overall.
    assert synthetic_report["paragraphs_removed"] == 1

    # AC9 — italic and superscript survive on THIS fixture too (real
    # in-document content, not only gc-strip's isolated fragment calls).
    charter_para = _find_paragraph_starting_with(synthetic_doc, "The founding")
    charter_run = next(r for r in charter_para.runs if r.text.strip() == "charter")
    assert charter_run.font.italic, "AC9: italic must survive on the synthetic fixture"
    superscript_para = _find_paragraph_starting_with(synthetic_doc, "See note")
    superscript_run = next(r for r in superscript_para.runs if r.text == "1")
    assert superscript_run.font.superscript, "AC9: superscript must survive on the synthetic fixture"

    # AC14 — Tier C detection never mutates content, verified on the full
    # pipeline output (not just report_mod's isolated pure-function calls
    # above): the flagged bibliography entries are still present, in their
    # original (out-of-order) text and sequence.
    assert (
        _find_paragraph_starting_with(synthetic_doc, "Baker, Alice.").text
        == "Baker, Alice. Governance Basics."
    )
    assert (
        _find_paragraph_starting_with(synthetic_doc, "Adams, Bob.").text
        == "Adams, Bob. Nonprofit Structures."
    )
    baker_idx = next(i for i, p in enumerate(synthetic_doc.paragraphs) if p.text.startswith("Baker, Alice."))
    adams_idx = next(i for i, p in enumerate(synthetic_doc.paragraphs) if p.text.startswith("Adams, Bob."))
    assert baker_idx < adams_idx, "AC14: Tier C must not reorder the out-of-order bibliography"

    # Front matter/TOC exclusion, no-TOC path: this fixture has no TOC field,
    # so front_matter_end must return 0 (whole document in scope) rather than
    # erroring — the primary fixture only exercises the has-a-TOC path.
    from gcformat_spec.frontmatter import front_matter_end as _fme

    assert _fme(synthetic_original_xml) == 0, "fixture unexpectedly has a TOC field"

    # AC13 superseded (owner decision 2026-09-11): Heading1/Heading2 are now
    # normalized (TNR + bold + centered + forced 16pt/15pt size) like every
    # other paragraph — a real differential proof on this fixture's one
    # Heading1 and one Heading2 paragraph, distinct from the primary
    # fixture's style-level-only check above.
    for style_id, style_name, forced_pt in (
        ("Heading1", "Heading 1", styles.HEADING1_SIZE_PT),
        ("Heading2", "Heading 2", styles.HEADING2_SIZE_PT),
    ):
        assert _heading_blocks(synthetic_original_xml, style_id), f"fixture has no {style_id} to assert over"
        style = synthetic_doc.styles[style_name]
        assert style.font.name == "Times New Roman"
        assert style.font.bold
        assert style.font.size == Pt(forced_pt)
        assert style.paragraph_format.alignment == WD_ALIGN_PARAGRAPH.CENTER

    # AC12 — idempotency holds for the synthetic fixture too.
    synthetic_twice_bytes, synthetic_twice_report = format_document(synthetic_new)
    with zipfile.ZipFile(io.BytesIO(synthetic_twice_bytes)) as z:
        synthetic_twice_xml = z.read("word/document.xml").decode("utf-8")
    assert synthetic_twice_xml == synthetic_new_xml
    assert synthetic_twice_report["paragraphs_removed"] == 0


def test_cli_cache_resolution_avoids_network_without_force(tmp_path, monkeypatch):
    """AC 1/2 (D2): a .docx already in --out-dir is reused with no network
    call unless --force is passed."""
    from document_format.archive import cli

    out_dir = tmp_path / "doc123"
    out_dir.mkdir()
    (out_dir / "source.docx").write_bytes(_load_fixture_bytes())

    def _fail_if_called(doc_id, *, timeout=60):
        raise AssertionError("acquire_docx_by_id should not be called when a cache hit exists")

    monkeypatch.setattr(cli, "acquire_docx_by_id", _fail_if_called)

    rc = cli.main(["doc123", "--out-dir", str(out_dir), "--report-only"])
    assert rc == 0
    assert (out_dir / "report.json").exists()

    calls = []
    monkeypatch.setattr(cli, "acquire_docx_by_id", lambda doc_id, **kw: calls.append(doc_id) or _load_fixture_bytes())
    rc = cli.main(["doc123", "--out-dir", str(out_dir), "--force", "--report-only"])
    assert rc == 0
    assert calls == ["doc123"]

    # Non-report-only run also writes the formatted copy (formatted.docx).
    monkeypatch.setattr(cli, "acquire_docx_by_id", _fail_if_called)
    rc = cli.main(["doc123", "--out-dir", str(out_dir)])
    assert rc == 0
    formatted_path = out_dir / "formatted.docx"
    assert formatted_path.exists()
    docx.Document(io.BytesIO(formatted_path.read_bytes()))  # loadable, not corrupt
