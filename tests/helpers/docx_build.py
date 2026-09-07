"""Offline .docx builder for oracle-parser tests (gts-e5cl).

Builds an in-memory OOXML document from a compact segment spec, so a parser
test can express "this exact paragraph shape" without a live Google Doc.  It
covers the constructs ADR-0027's grammar cares about:

  - soft returns (``\\n`` in a text segment -> ``<w:br/>``) and tabs
    (``\\t`` -> ``<w:tab/>``), the two things ``para.text`` silently drops
  - a PERSON chip (a hyperlink whose URL carries the email)
  - a non-email hyperlink, which is how a flushed ``ACT-N:`` token's chip-badge
    link appears in an export
  - bold runs (ADR-0027 rule 8's field label)
  - list items (``w:numPr``) and table cells, the two containers APT v2 allows

This is a *test fixture* builder, not a serializer: it deliberately shares no
code with ``src/PortableText.js`` or ``scripts/apt_lib.py`` (twin-track
independence — the oracle track must not be able to agree with the
implementation by construction).
"""
import io

import docx
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt

_R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_HYPERLINK_RELTYPE = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink"
)


# --- segment constructors -------------------------------------------------

def text(value: str) -> tuple:
    """Plain text.  ``\\n`` becomes a soft return, ``\\t`` becomes a tab."""
    return ("text", value)


def bold(value: str) -> tuple:
    return ("bold", value)


def link(display: str, url: str) -> tuple:
    """A hyperlink whose URL is not an email — e.g. the token's chip badge."""
    return ("link", display, url)


def chip(email: str, display: str) -> tuple:
    """A PERSON chip: a hyperlink whose URL carries the assignee's email."""
    return ("chip", email, display)


def image(
    *,
    width_pt: float | None = None,
    height_pt: float | None = None,
    anchor: bool = False,
    wrap_in_link: bool = False,
) -> tuple:
    """A status icon: a flush-inserted inline image (``w:drawing``), with no
    real image data -- doc_inspect's `_has_image` detector is presence-only
    (gts-dxgo).

    gts-ng6z: by default this still emits a bare, dimensionless
    ``<w:drawing/>`` (the original shape, sufficient for presence-only
    tests). Pass ``width_pt``/``height_pt`` to emit a real ``wp:extent``
    child so `status_icon_sizes_pt` has something to measure; ``anchor=True``
    emits a ``wp:anchor`` drawing instead of ``wp:inline``; ``wrap_in_link``
    nests the image's run inside a ``w:hyperlink`` -- the shape
    SyncManager.js actually produces (`insertInlineImage` followed by an
    `updateTextStyle` link request whose range starts at the image), which
    breaks python-docx's `inline_shapes` fixed XPath (`//w:p/w:r/w:drawing/...`
    requires the run to be a *direct* child of `w:p`)."""
    return ("image", width_pt, height_pt, anchor, wrap_in_link)


def para(*segments, list_item: bool = False) -> dict:
    return {"segments": list(segments), "list_item": list_item}


def table(cells: list[list[list[dict]]]) -> dict:
    """A table: ``cells[r][c]`` is a list of paragraph specs from ``para()``."""
    return {"table": cells}


# --- rendering ------------------------------------------------------------

def _append_text(run_el, value: str) -> None:
    """Append text to a ``w:r``, spelling ``\\n`` as w:br and ``\\t`` as w:tab."""
    buf = ""

    def flush():
        nonlocal buf
        if buf:
            t = OxmlElement("w:t")
            t.text = buf
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            run_el.append(t)
            buf = ""

    for ch in value:
        if ch == "\n":
            flush()
            run_el.append(OxmlElement("w:br"))
        elif ch == "\t":
            flush()
            run_el.append(OxmlElement("w:tab"))
        else:
            buf += ch
    flush()


def _make_run(value: str, *, is_bold: bool = False):
    run = OxmlElement("w:r")
    if is_bold:
        rpr = OxmlElement("w:rPr")
        rpr.append(OxmlElement("w:b"))
        run.append(rpr)
    _append_text(run, value)
    return run


def _add_hyperlink(paragraph, display: str, url: str) -> None:
    r_id = paragraph.part.relate_to(url, _HYPERLINK_RELTYPE, is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(f"{{{_R_NS}}}id", r_id)
    hyperlink.append(_make_run(display))
    paragraph._element.append(hyperlink)


def _mark_list_item(paragraph) -> None:
    ppr = paragraph._element.get_or_add_pPr()
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num_id = OxmlElement("w:numId")
    num_id.set(qn("w:val"), "1")
    num_pr.append(ilvl)
    num_pr.append(num_id)
    ppr.append(num_pr)


_WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"


def _make_drawing(width_pt: float | None, height_pt: float | None, *, anchor: bool):
    """Build a minimal ``w:drawing`` containing either a ``wp:inline`` or
    ``wp:anchor`` child with a ``wp:extent`` (cx/cy in EMU). No
    ``a:graphic``/``pic:pic`` payload -- `status_icon_sizes_pt` and
    `_has_image` only ever look at the drawing wrapper and its extent, never
    the picture payload, so building one would only add noise (gts-ng6z)."""
    drawing = OxmlElement("w:drawing")
    if width_pt is None and height_pt is None:
        # Original bare shape: presence-only, no wp:inline/wp:anchor at all.
        return drawing
    cx = Pt(width_pt if width_pt is not None else 0).emu
    cy = Pt(height_pt if height_pt is not None else 0).emu
    tag = "wp:anchor" if anchor else "wp:inline"
    container = OxmlElement(tag)
    if anchor:
        # Minimal attributes a real anchor drawing carries; `status_icon_sizes_pt`
        # doesn't read these, but they keep the fixture recognizably anchor-shaped.
        for attr, val in (
            ("distT", "0"), ("distB", "0"), ("distL", "0"), ("distR", "0"),
            ("simplePos", "0"), ("relativeHeight", "1"), ("behindDoc", "0"),
            ("locked", "0"), ("layoutInCell", "1"), ("allowOverlap", "1"),
        ):
            container.set(attr, val)
    extent = OxmlElement("wp:extent")
    extent.set("cx", str(cx))
    extent.set("cy", str(cy))
    container.append(extent)
    drawing.append(container)
    return drawing


def _render_para(paragraph, spec: dict) -> None:
    for run in list(paragraph.runs):
        run._element.getparent().remove(run._element)
    if spec.get("list_item"):
        _mark_list_item(paragraph)
    for seg in spec["segments"]:
        kind = seg[0]
        if kind == "text":
            paragraph._element.append(_make_run(seg[1]))
        elif kind == "bold":
            paragraph._element.append(_make_run(seg[1], is_bold=True))
        elif kind == "link":
            _add_hyperlink(paragraph, seg[1], seg[2])
        elif kind == "chip":
            _add_hyperlink(paragraph, seg[2], f"mailto:{seg[1]}")
        elif kind == "image":
            _, width_pt, height_pt, is_anchor, wrap_in_link = seg
            run = OxmlElement("w:r")
            run.append(_make_drawing(width_pt, height_pt, anchor=is_anchor))
            if wrap_in_link:
                # Mirrors SyncManager.js's real shape: insertInlineImage then
                # an updateTextStyle link request whose range starts at the
                # image -- the run ends up a grandchild of w:p, not a direct
                # child, which is what defeats inline_shapes.
                r_id = paragraph.part.relate_to(
                    "https://example.com/status-icon", _HYPERLINK_RELTYPE, is_external=True
                )
                hyperlink = OxmlElement("w:hyperlink")
                hyperlink.set(f"{{{_R_NS}}}id", r_id)
                hyperlink.append(run)
                paragraph._element.append(hyperlink)
            else:
                paragraph._element.append(run)
        else:  # pragma: no cover - programming error in a test spec
            raise ValueError(f"unknown segment kind: {kind!r}")


def build_docx(blocks: list[dict]) -> bytes:
    """Render paragraph/table specs to .docx bytes."""
    doc = Document()
    for block in blocks:
        if "table" in block:
            cells = block["table"]
            rows, cols = len(cells), len(cells[0])
            tbl = doc.add_table(rows=rows, cols=cols)
            for r, row in enumerate(cells):
                for c, cell_paras in enumerate(row):
                    cell = tbl.cell(r, c)
                    first = True
                    for pspec in cell_paras:
                        p = cell.paragraphs[0] if first else cell.add_paragraph()
                        first = False
                        _render_para(p, pspec)
        else:
            _render_para(doc.add_paragraph(), block)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def load(docx_bytes: bytes) -> docx.Document:
    return Document(io.BytesIO(docx_bytes))
