#!/usr/bin/env python3
"""Generator for the GC Format fixture corpus (gts-atpv.35, stage 3).

Renders tests/fixtures/gcformat/corpus.py's ordered Section table into
gc-master.docx (from MASTER_SECTIONS) and gc-degenerate.docx (from
DEGENERATE_SECTIONS). Nothing about section CONTENT is inline in this
script -- it only assembles the surrounding .docx package (content types,
rels, style table, sectPr, body) around whatever each Section's `build`
callable renders. Adding a rule/section means editing corpus.py, not this
file.

Precedent: document_format/fixtures/build_gc_synthetic.py hand-builds a
.docx as raw OOXML the same way (deliberately GC-violating content, comments,
tracked changes) for the older gc-harden fixture; this script is that
approach generalized to read a declarative table instead of carrying its
content inline.

Baseline style table / margins are NOT hand-duplicated here: a minimal
skeleton is built (bare <w:style> stubs, a placeholder <w:pgMar>) and then
run through gcformat_spec.styles.apply_style_definitions /
gcformat_spec.geometry.apply_margins -- the SAME production code the format
pipeline itself uses -- so the master starts from a baseline the checker
already agrees is conformant, and the only violations present are exactly
the ones each Section's `build` callable deliberately plants. This also
means a future change to the spec's own conformant values (e.g. a house-
style size bump) does not require hand-editing this script.

Run to regenerate:
    python scripts/build_gc_fixture.py

Writes:
    tests/fixtures/gcformat/gc-master.docx
    tests/fixtures/gcformat/gc-degenerate.docx
"""
from __future__ import annotations

import hashlib
import pathlib
import sys
import zipfile

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from gcformat_spec import geometry, styles  # noqa: E402
from tests.fixtures.gcformat import corpus  # noqa: E402
from tests.fixtures.gcformat.oxml import Body  # noqa: E402

FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures" / "gcformat"

CONTENT_TYPES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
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

DOCUMENT_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>
"""


def _core_xml(title: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>{title}</dc:title>
  <dc:creator>gc-format fixture builder (gts-atpv.35)</dc:creator>
</cp:coreProperties>
"""


APP_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>gc-format fixture builder (gts-atpv.35)</Application>
</Properties>
"""

# Bare style stubs -- deliberately minimal/placeholder-valued. Every value
# that matters gets overwritten by gcformat_spec.styles.apply_style_
# definitions() below, so nothing here needs to match, or even resemble,
# the spec's actual conformant values.
_SKELETON_STYLES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="3"/></w:pPr>
  </w:style>
</w:styles>
"""


def _conformant_styles_xml() -> str:
    """The skeleton above, run through the real D4 style-definition pass so
    the baseline the checker sees is exactly what the spec calls
    conformant -- not a hand-copied approximation of it."""
    xml = _SKELETON_STYLES_XML
    xml = styles.apply_style_definitions(xml)
    return xml


def _document_xml(body: Body) -> str:
    # Placeholder pgMar -- gcformat_spec.geometry.apply_margins overwrites
    # every attribute below unconditionally; the placeholder values are
    # deliberately wrong so a bug in apply_margins would be visible rather
    # than accidentally already-correct.
    sect_pr = (
        "<w:sectPr>"
        '<w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" '
        'w:header="720" w:footer="720" w:gutter="0"/>'
        "</w:sectPr>"
    )
    xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>{body.render()}{sect_pr}</w:body>
</w:document>
"""
    return geometry.apply_margins(xml)


def _build_docx(out_path: pathlib.Path, sections: tuple, title: str) -> None:
    body = Body()
    for section in sections:
        section.build(body)

    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", CONTENT_TYPES_XML)
        zf.writestr("_rels/.rels", ROOT_RELS_XML)
        zf.writestr("docProps/core.xml", _core_xml(title))
        zf.writestr("docProps/app.xml", APP_XML)
        zf.writestr("word/document.xml", _document_xml(body))
        zf.writestr("word/_rels/document.xml.rels", DOCUMENT_RELS_XML)
        zf.writestr("word/styles.xml", _conformant_styles_xml())


def content_hash() -> str:
    """SHA-256 over this builder script's own source plus corpus.py's own
    source -- the MANIFEST's "builder content hash", so a corpus/builder
    change is detectable without depending on the generated .docx being
    byte-identical (AC2: conformance-equivalent, not byte-equal)."""
    h = hashlib.sha256()
    for path in (pathlib.Path(__file__), REPO_ROOT / "tests/fixtures/gcformat/corpus.py"):
        h.update(path.read_bytes())
    return h.hexdigest()


def main() -> None:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    master_path = FIXTURES_DIR / "gc-master.docx"
    degenerate_path = FIXTURES_DIR / "gc-degenerate.docx"

    _build_docx(master_path, corpus.MASTER_SECTIONS, "GC Format Fixture -- Master")
    _build_docx(degenerate_path, corpus.DEGENERATE_SECTIONS, "GC Format Fixture -- Degenerate")

    print(f"wrote {master_path}")
    print(f"wrote {degenerate_path}")
    print(f"builder content hash: {content_hash()}")


if __name__ == "__main__":
    main()
