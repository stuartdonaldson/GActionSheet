"""Front-matter (title page + table of contents) boundary DETECTION only
(gts-atpv.33 split).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

front_matter_end is a pure read-only function: given document_xml, it returns
the character offset just past the TOC field's closing fldChar (or 0 if there
is no TOC). It is the oracle boundary every other gcformat_spec check (and
the archived POC's mutation passes) uses to know where front matter ends. The
MUTATION half -- freeze_front_matter_formatting, which writes protective
direct overrides onto front-matter paragraphs -- stays in
document_format/archive/frontmatter.py; it is POC behavior, not part of the
spec's read-only vocabulary.

See document_format/archive/frontmatter.py for the full history/rationale
(style bleed-through bug, freeze mechanism) -- none of that changes here,
only which module owns the boundary-detection logic.
"""
from __future__ import annotations

import re

_P_RE = re.compile(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", re.S)
_INSTR_TOC_RE = re.compile(r"<w:instrText\b[^>]*>\s*TOC\b")
_FLDCHAR_RE = re.compile(r'<w:fldChar\b[^>]*\bw:fldCharType="(begin|separate|end)"')


def front_matter_end(document_xml: str) -> int:
    """Character offset in document_xml just past the closing </w:p> of the
    paragraph containing the TOC field's closing fldChar. Returns 0 (no
    front matter) if no TOC field is found."""
    in_toc_field = False
    depth = 0
    for m in _P_RE.finditer(document_xml):
        fragment = m.group(0)
        if not in_toc_field:
            if not _INSTR_TOC_RE.search(fragment):
                continue
            in_toc_field = True
        for fm in _FLDCHAR_RE.finditer(fragment):
            kind = fm.group(1)
            if kind == "begin":
                depth += 1
            elif kind == "end":
                depth -= 1
                if depth <= 0:
                    return m.end()
    return 0
