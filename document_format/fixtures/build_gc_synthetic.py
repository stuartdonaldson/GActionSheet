#!/usr/bin/env python3
"""Generator for the gc-harden synthetic fixture (gts-0hbx).

Hand-builds a minimal .docx directly as OOXML, on
document_export/fixtures/build_fixtures.py's model, carrying exactly the
features gc-style-test.docx (the real-world sample) cannot exercise:
a `Procedure ##-##` line (AC5), Word comments including one anchored to an
otherwise-blank paragraph (AC10's guard), tracked changes -- including a
directly-formatted insertion (the tracked-change/strip interaction gap
gts-0hbx found and fixed in classify.py/strip.py), a bibliography section out
of order and a footnote reference (AC14, document-level rather than the
prior stage's isolated pure-function calls), and GC-violating formatting
(wrong Normal font/size, wrong margins) so the transform has real work to do.

Run to regenerate:
    python document_format/fixtures/build_gc_synthetic.py

Writes:
    document_format/fixtures/gc-synthetic-test.docx

Not part of the document_format package -- a one-shot content generator.
"""
from __future__ import annotations

import pathlib
import zipfile

FIXTURES_DIR = pathlib.Path(__file__).resolve().parent

CONTENT_TYPES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>
"""

ROOT_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>
"""

CORE_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>GC Synthetic Test Document</dc:title>
  <dc:creator>gc-formatting fixture generator</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">2026-09-11T00:00:00Z</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">2026-09-11T00:00:00Z</dcterms:modified>
</cp:coreProperties>
"""

APP_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>gc-formatting fixture generator</Application>
</Properties>
"""

# GC-violating: Normal is Arial 11pt (spec is Times New Roman 12pt, D4).
# Heading1/Heading2 are defined but excluded from all processing (plan
# Scope) -- present so AC13 has real content to assert byte-identity over.
# Heading3/Heading4 exist with deliberately wrong sizes so the
# style-*definition* pass (D4) has real work to do here too.
STYLES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="3"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="20"/></w:rPr>
  </w:style>
</w:styles>
"""

# Two comments: id=0 anchored to real body text; id=1 anchored to an
# otherwise-blank paragraph (nothing but the comment markers) -- the
# differential case D7/AC10 need and gc-style-test.docx has none of.
COMMENTS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:comment w:id="0" w:author="Reviewer" w:initials="R" w:date="2026-09-11T09:00:00Z">
    <w:p><w:r><w:t>Confirm this figure before the annual meeting.</w:t></w:r></w:p>
  </w:comment>
  <w:comment w:id="1" w:author="Reviewer" w:initials="R" w:date="2026-09-11T09:05:00Z">
    <w:p><w:r><w:t>Placeholder marker for an off-page annotation.</w:t></w:r></w:p>
  </w:comment>
</w:comments>
"""


def _run(text: str, *, bold: bool = False, size_half_pt: int | None = None, italic: bool = False) -> str:
    rpr_parts = []
    if bold:
        rpr_parts.append("<w:b/>")
    if italic:
        rpr_parts.append("<w:i/>")
    if size_half_pt is not None:
        rpr_parts.append(f'<w:sz w:val="{size_half_pt}"/>')
    rpr = f"<w:rPr>{''.join(rpr_parts)}</w:rPr>" if rpr_parts else ""
    return f'<w:r>{rpr}<w:t xml:space="preserve">{text}</w:t></w:r>'


def _p(style: str | None, inner: str) -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f"<w:p>{ppr}{inner}</w:p>"


def _document_xml() -> str:
    body: list[str] = []

    # 1. Heading1 title -- excluded from all processing (AC13).
    body.append(_p("Heading1", _run("GC Synthetic Test Document")))

    # 2. Heading2 -- also excluded (AC13).
    body.append(_p("Heading2", _run("1. Governance Text")))

    # 3. GC-violating body paragraph -- direct Arial 10pt, wrong font/size,
    # for the strip (D5) + style-definition (D4) passes to correct via Normal.
    body.append(
        _p(None, _run("This paragraph is authored in the wrong font and size.", size_half_pt=20))
    )

    # 4. AC5 -- a Procedure ##-## line as PLAIN text (not tracked-change
    # wrapped), so AC5's differential proof is independent of the
    # tracked-change interaction gap probed separately in #7 below.
    body.append(_p(None, _run("Northlake Procedure 02-01: Formatting Standards")))

    # 5. Bold lead-in content (AC6 differential, second corpus).
    body.append(_p(None, _run("Quorum: ") + _run("a majority of seated members constitutes a quorum.")))

    # 6. Comment id=0 anchored to real text (AC10).
    body.append(
        "<w:p>"
        + '<w:commentRangeStart w:id="0"/>'
        + _run("Attendance figures increase each quarter")
        + '<w:commentRangeEnd w:id="0"/>'
        + '<w:r><w:commentReference w:id="0"/></w:r>'
        + _run(".")
        + "</w:p>"
    )

    # 7. Blank paragraph carrying ONLY comment id=1's range markers -- no
    # visible text at all. D7's guard must keep this; AC10's differential
    # proof that a comment-anchored blank paragraph survives cleanup.
    body.append(
        "<w:p>"
        + '<w:commentRangeStart w:id="1"/>'
        + '<w:commentRangeEnd w:id="1"/>'
        + '<w:r><w:commentReference w:id="1"/></w:r>'
        + "</w:p>"
    )

    # 8. Tracked changes: ordinary insertion + deletion, both plain (no
    # direct formatting) -- the baseline tracked-changes-present case.
    body.append(
        "<w:p>"
        + _run("The board shall ")
        + '<w:ins w:id="2" w:author="Clerk" w:date="2026-09-01T09:00:00Z">'
        + _run("always ")
        + "</w:ins>"
        + _run("meet ")
        + '<w:del w:id="3" w:author="Clerk" w:date="2026-09-01T09:05:00Z">'
        + '<w:r><w:delText xml:space="preserve">monthly</w:delText></w:r>'
        + "</w:del>"
        + _run("quarterly.")
        + "</w:p>"
    )

    # 9. Tracked-change insertion carrying DIRECT bold+size formatting --
    # the specific gts-0hbx interaction gap: strip must reach into <w:ins>
    # runs (AC8), and classify must see inserted text for lead-in/heading
    # purposes. This paragraph's own lead-in ("Note:") is a direct run;
    # the inserted span must end up with its direct bold/size stripped.
    body.append(
        "<w:p>"
        + _run("Note: ")
        + '<w:ins w:id="4" w:author="Clerk" w:date="2026-09-01T09:10:00Z">'
        + _run("emphasized addition text", bold=True, size_half_pt=32)
        + "</w:ins>"
        + _run(" continues after the insertion.")
        + "</w:p>"
    )

    # 10. Italic survives the strip (AC9, second corpus).
    body.append(_p(None, _run("The founding ") + _run("charter", italic=True) + _run(" was ratified in 1978.")))

    # 11. Superscript survives the strip (AC9 -- a real document-level case,
    # not just the isolated fragment gc-strip proved this with).
    body.append(
        _p(
            None,
            _run("See note")
            + '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>1</w:t></w:r>'
            + _run(" for detail."),
        )
    )

    # 12. Footnote reference (AC14, document-level).
    body.append(
        _p(None, _run("This sentence cites a footnote.") + '<w:r><w:footnoteReference w:id="1"/></w:r>')
    )

    # 13. Bibliography section, out of order (AC14, document-level --
    # report.py's bibliography_order_findings has only been proven against
    # isolated fragments before this fixture). The heading text must be
    # exactly "Bibliography" (report.py's _bibliography_entries match) and
    # must NOT also match the Procedure/Policy patterns -- D3 patterns win
    # "wherever seen" (plan decision, no section-boundary detection), so a
    # heading text carrying "Procedure ##-##" would get reclassified to
    # Heading4 before report.py ever sees it as a Heading3 section marker.
    body.append(_p("Heading3", _run("Bibliography")))
    body.append(_p(None, _run("Baker, Alice. Governance Basics.")))
    body.append(_p(None, _run("Adams, Bob. Nonprofit Structures.")))

    # 14. A genuinely removable blank paragraph -- no guard markers, not the
    # final paragraph (D7 differential proof, second corpus).
    body.append("<w:p><w:r><w:t></w:t></w:r></w:p>")

    # 15. Final paragraph (body must not end on a removable blank).
    body.append(_p(None, _run("End of synthetic test document.")))

    sect_pr = (
        "<w:sectPr>"
        '<w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" '
        'w:header="720" w:footer="720" w:gutter="0"/>'
        "</w:sectPr>"
    )

    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>{''.join(body)}{sect_pr}</w:body>
</w:document>
"""


DOCUMENT_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>
"""


def _build(out_path: pathlib.Path) -> None:
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", CONTENT_TYPES_XML)
        zf.writestr("_rels/.rels", ROOT_RELS_XML)
        zf.writestr("docProps/core.xml", CORE_XML)
        zf.writestr("docProps/app.xml", APP_XML)
        zf.writestr("word/document.xml", _document_xml())
        zf.writestr("word/_rels/document.xml.rels", DOCUMENT_RELS_XML)
        zf.writestr("word/styles.xml", STYLES_XML)
        zf.writestr("word/comments.xml", COMMENTS_XML)


def main() -> None:
    out = FIXTURES_DIR / "gc-synthetic-test.docx"
    _build(out)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
