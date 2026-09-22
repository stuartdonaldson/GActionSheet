"""X2 golden oracle: a marker-keyed, JSON-serializable dump of everything the
GC Format rules in `gcformat_spec/` (styles.py, geometry.py, strip.py,
lists.py) actually mutate, so a later test (gts-atpv.47) can freeze an
owner-approved formatted document and diff future runs against it.

`document_export/` is the WRONG substrate for this (gts-atpv.45's own
measurement): its run/paragraph vocabulary carries no font family, size,
alignment, line spacing, paragraph spacing, section margins or style
definitions at all, and its schema is frozen for a different consumer
(ADR-0026/ADR-0029). This module is new, narrow, and tied to
`knowledge-base/references/gc-formatting-spec.md` -- resist growing it into
a second general-purpose exporter; every field here exists because some rule
in that spec mutates it.

Substrate: stdlib `zipfile` + `xml.etree.ElementTree` directly over
`word/document.xml` / `word/styles.xml` / `word/numbering.xml`, using
`nuuts_docx.ooxml.wtag()` for namespaced tag/attr lookups (the same idiom
`gcformat_spec/styles.py` and `geometry.py` already use) and
`nuuts_docx.package.NS` for the namespace map. Read-only: nothing here
mutates or reserializes a fragment, so `replace_element`/`for_each_element`
(nuuts_docx.ooxml's write-side helpers) are not used.

Exclusions (AC4): `w:rsid*`, `w14:paraId`/`w14:textId`, `w:proofErr` carry no
spec meaning. This module never reads those attributes/elements into the
output dict in the first place (each field below is picked out by name, not
round-tripped via `ET.tostring()` on a whole element) -- excluded by
construction, not by a filter step.
"""
from __future__ import annotations

import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

from nuuts_docx.ooxml import wtag

# Bumped whenever this module's output *schema* changes shape (field added,
# removed, or renamed) -- gts-atpv.47's committed golden file records the
# version it was frozen against, so it can tell "the document changed" apart
# from "the extractor's own vocabulary changed" (gts-atpv.45's design note,
# provenance item 4). Populating the rest of gts-atpv.47's provenance
# (fixture sha256, GAS build version, approval date) is that later bead's
# job, not this one's -- this is just the seed key it will sit beside.
SCHEMA_VERSION = 1

# AC2: style DEFINITIONS for Normal and Heading 1-4 only (by styleId, per the
# bead's own instruction to key on styleId not w:name) -- not HeadingNChar,
# which is a separate character-style concern (rule 4's own linked-style
# fix in styles.py) outside this AC's literal list. Keep this list narrow
# rather than growing it to "every style in the document".
_STYLE_IDS = ("Normal", "Heading1", "Heading2", "Heading3", "Heading4")

# AC3: literal bracketed marker tokens embedded in paragraph text, e.g.
# "[T02-SECT]", "[T03-05-07-08]", "[T08A-1]", "[T-STRIP-PRESERVE]",
# "[T-TRACKED]" -- confirmed against the real marker text in
# tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx's
# word/document.xml (hyphens and digits/letters, no nested brackets, always
# fully contained in one <w:t> node).
_MARKER_RE = re.compile(r"\[T[^\]]*\]")


def extract(docx_path: str | Path) -> dict:
    """Serialize the GC-formatting-relevant XML of a .docx into a plain,
    JSON-serializable dict. Read-only -- opens the zip, parses the three
    parts it cares about, and never writes back."""
    docx_path = Path(docx_path)
    with zipfile.ZipFile(docx_path) as z:
        names = z.namelist()
        document_xml = z.read("word/document.xml")
        styles_xml = z.read("word/styles.xml") if "word/styles.xml" in names else None
        numbering_xml = z.read("word/numbering.xml") if "word/numbering.xml" in names else None

    doc_root = ET.fromstring(document_xml)
    styles_root = ET.fromstring(styles_xml) if styles_xml is not None else None
    numbering_root = ET.fromstring(numbering_xml) if numbering_xml is not None else None

    return {
        "_schema_version": SCHEMA_VERSION,
        "styles": _extract_styles(styles_root),
        "numbering": _extract_numbering(numbering_root),
        "sections": _extract_sections(doc_root),
        "paragraphs": _extract_paragraphs(doc_root),
    }


def to_json(data: dict) -> str:
    """Canonical serializer: sorted keys, fixed (no whitespace) separators,
    so two runs of `extract()` over the same bytes produce byte-identical
    JSON (AC1, AC5)."""
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


# ---------------------------------------------------------------------------
# shared pPr/rPr field extraction (styles.xml style defs AND per-paragraph/
# per-run document.xml content share the same underlying OOXML shapes)
# ---------------------------------------------------------------------------


def _ppr_dict(ppr) -> dict | None:
    if ppr is None:
        return None
    out: dict = {}
    pstyle = ppr.find(wtag("pStyle"))
    if pstyle is not None:
        out["pStyle"] = pstyle.get(wtag("val"))
    jc = ppr.find(wtag("jc"))
    if jc is not None:
        out["jc"] = jc.get(wtag("val"))
    spacing = ppr.find(wtag("spacing"))
    if spacing is not None:
        sp = {
            attr: spacing.get(wtag(attr))
            for attr in ("after", "line", "lineRule")
            if spacing.get(wtag(attr)) is not None
        }
        if sp:
            out["spacing"] = sp
    num_pr = ppr.find(wtag("numPr"))
    if num_pr is not None:
        num_id_el = num_pr.find(wtag("numId"))
        ilvl_el = num_pr.find(wtag("ilvl"))
        npr = {}
        if num_id_el is not None:
            npr["numId"] = num_id_el.get(wtag("val"))
        if ilvl_el is not None:
            npr["ilvl"] = ilvl_el.get(wtag("val"))
        if npr:
            out["numPr"] = npr
    return out or None


def _rpr_dict(rpr) -> dict | None:
    if rpr is None:
        return None
    out: dict = {}
    r_fonts = rpr.find(wtag("rFonts"))
    if r_fonts is not None:
        rf = {
            attr: r_fonts.get(wtag(attr))
            for attr in ("ascii", "hAnsi", "cs", "eastAsia")
            if r_fonts.get(wtag(attr)) is not None
        }
        if rf:
            out["rFonts"] = rf
    for tag in ("sz", "szCs"):
        el = rpr.find(wtag(tag))
        if el is not None:
            out[tag] = el.get(wtag("val"))
    for tag in ("b", "bCs", "i", "iCs"):
        el = rpr.find(wtag(tag))
        if el is not None:
            val = el.get(wtag("val"))
            # w:b with no w:val means "on"; w:val="0"/"false" means "off"
            # (OOXML boolean-element convention).
            out[tag] = val is None or val not in ("0", "false")
    color = rpr.find(wtag("color"))
    if color is not None:
        c = {
            attr: color.get(wtag(attr))
            for attr in ("val", "themeColor", "themeTint", "themeShade")
            if color.get(wtag(attr)) is not None
        }
        if c:
            out["color"] = c
    vert_align = rpr.find(wtag("vertAlign"))
    if vert_align is not None:
        out["vertAlign"] = vert_align.get(wtag("val"))
    return out or None


# ---------------------------------------------------------------------------
# styles.xml (AC2: Normal, Heading1-4 definitions)
# ---------------------------------------------------------------------------


def _extract_styles(styles_root) -> dict:
    out: dict = {}
    if styles_root is None:
        return out
    for style_el in styles_root.findall(wtag("style")):
        style_id = style_el.get(wtag("styleId"))
        if style_id not in _STYLE_IDS:
            continue
        name_el = style_el.find(wtag("name"))
        out[style_id] = {
            "name": name_el.get(wtag("val")) if name_el is not None else None,
            "pPr": _ppr_dict(style_el.find(wtag("pPr"))),
            "rPr": _rpr_dict(style_el.find(wtag("rPr"))),
        }
    return out


# ---------------------------------------------------------------------------
# numbering.xml (AC2: numId -> abstractNum map)
# ---------------------------------------------------------------------------


def _extract_numbering(numbering_root) -> dict:
    if numbering_root is None:
        return {}
    abstract_by_id: dict[str, dict] = {}
    for abstract_el in numbering_root.findall(wtag("abstractNum")):
        abstract_id = abstract_el.get(wtag("abstractNumId"))
        levels: dict[str, dict] = {}
        for lvl_el in abstract_el.findall(wtag("lvl")):
            ilvl = lvl_el.get(wtag("ilvl"))
            num_fmt_el = lvl_el.find(wtag("numFmt"))
            levels[ilvl] = {
                "numFmt": num_fmt_el.get(wtag("val")) if num_fmt_el is not None else None,
            }
        abstract_by_id[abstract_id] = levels

    out: dict = {}
    for num_el in numbering_root.findall(wtag("num")):
        num_id = num_el.get(wtag("numId"))
        abstract_ref_el = num_el.find(wtag("abstractNumId"))
        abstract_ref = abstract_ref_el.get(wtag("val")) if abstract_ref_el is not None else None
        out[num_id] = {
            "abstractNumId": abstract_ref,
            "abstractNum": abstract_by_id.get(abstract_ref),
        }
    return out


# ---------------------------------------------------------------------------
# EVERY sectPr in the document (AC2 -- gts-atpv.44 made every rule in this
# codebase reason per-section instead of only sections[0]; this extractor
# must do the same from day one, not retrofit it later).
# ---------------------------------------------------------------------------


def _extract_sections(doc_root) -> list[dict]:
    sections = []
    for sect_pr in doc_root.iter(wtag("sectPr")):
        pg_mar = sect_pr.find(wtag("pgMar"))
        pg_mar_d = None
        if pg_mar is not None:
            pg_mar_d = {
                attr: pg_mar.get(wtag(attr))
                for attr in ("top", "bottom", "left", "right", "header", "footer", "gutter")
                if pg_mar.get(wtag(attr)) is not None
            }
        pg_sz = sect_pr.find(wtag("pgSz"))
        pg_sz_d = None
        if pg_sz is not None:
            pg_sz_d = {
                attr: pg_sz.get(wtag(attr))
                for attr in ("w", "h", "orient")
                if pg_sz.get(wtag(attr)) is not None
            }
        footer_types = sorted(
            {
                fr.get(wtag("type"))
                for fr in sect_pr.findall(wtag("footerReference"))
                if fr.get(wtag("type")) is not None
            }
        )
        sections.append(
            {
                "pgMar": pg_mar_d,
                "pgSz": pg_sz_d,
                "titlePg": sect_pr.find(wtag("titlePg")) is not None,
                "footerReferenceTypes": footer_types,
            }
        )
    return sections


# ---------------------------------------------------------------------------
# paragraphs, keyed by [T...] marker (AC3)
# ---------------------------------------------------------------------------


def _paragraph_text(p_el) -> str:
    return "".join(t.text or "" for t in p_el.iter(wtag("t")))


def _walk_runs(el, context: str | None = None):
    """Yield (run_element, context) for every w:r beneath `el`, in document
    order, tracking whether a run sits inside a w:hyperlink/w:ins/w:del
    wrapper -- the spec explicitly distinguishes these (hyperlink runs are
    strip-exempt, w:ins runs are strip-governed, w:del runs are never
    touched; see gc-formatting-spec.md's "Direct-formatting strip scope").
    Does not descend past a w:r itself (a run's own children, e.g. w:t, are
    not runs)."""
    tag = el.tag
    if tag == wtag("r"):
        yield el, context
        return
    if tag == wtag("hyperlink"):
        context = "hyperlink"
    elif tag == wtag("ins"):
        context = "ins"
    elif tag == wtag("del"):
        context = "del"
    for child in el:
        yield from _walk_runs(child, context)


def _paragraph_dict(p_el) -> dict:
    runs = [
        {"context": context, "rPr": _rpr_dict(r_el.find(wtag("rPr")))}
        for r_el, context in _walk_runs(p_el)
    ]
    return {
        "pPr": _ppr_dict(p_el.find(wtag("pPr"))),
        "runs": runs,
    }


def _extract_paragraphs(doc_root) -> dict:
    """AC3: a paragraph carrying a [T...] marker is keyed by that marker's
    literal text. A paragraph with no marker of its own is keyed by its
    nearest PRECEDING marked paragraph's key plus a small offset suffix
    (e.g. "[T03-05-07-08]+1" for the paragraph immediately after that marker
    with no marker of its own) -- so inserting an unmarked paragraph
    perturbs one local region of the dict, not the whole file. Paragraphs
    before the first marker in the document are keyed by their raw index
    under a "_pre:" prefix -- clearly distinguishable from a marker key
    (which always starts with "[") and from an offset key (which always
    contains "+")."""
    body = doc_root.find(wtag("body"))
    if body is None:
        return {}
    out: dict = {}
    current_marker: str | None = None
    offset = 0
    pre_index = 0
    for p_el in body.iter(wtag("p")):
        text = _paragraph_text(p_el)
        match = _MARKER_RE.search(text)
        if match is not None:
            current_marker = match.group(0)
            offset = 0
            key = current_marker
        elif current_marker is None:
            key = f"_pre:{pre_index}"
            pre_index += 1
        else:
            offset += 1
            key = f"{current_marker}+{offset}"
        out[key] = _paragraph_dict(p_el)
    return out
