"""Minimal raw-OOXML paragraph/run primitives for the GC Format fixture
builder (gts-atpv.35), generalized from document_format/fixtures/
build_gc_synthetic.py's private `_run`/`_p` helpers so corpus.py's per-
section `build` callables share one implementation instead of each hand-
rolling paragraph XML.

Deliberately tiny: this is plumbing for corpus.py's declarative section
table, not a second OOXML library. Add a primitive here only when a
corpus.py `build` callable actually needs it -- do not pre-build vocabulary
speculatively for sections that don't exist yet.
"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class RunSpec:
    """One <w:r> worth of direct (run-level) formatting. `size_half_pt`
    is deliberately a bare int here, not a gcformat_spec constant --
    callers (corpus.py's `build` functions) are the ones obligated to pass
    a named gcformat_spec constant rather than a bare literal; this class
    is just the OOXML-shaped container."""

    text: str
    bold: bool = False
    italic: bool = False
    size_half_pt: int | None = None
    font: str | None = None


def _run_xml(spec: RunSpec) -> str:
    rpr_parts: list[str] = []
    if spec.font is not None:
        rpr_parts.append(f'<w:rFonts w:ascii="{spec.font}" w:hAnsi="{spec.font}" w:cs="{spec.font}"/>')
    if spec.bold:
        rpr_parts.append("<w:b/>")
    if spec.italic:
        rpr_parts.append("<w:i/>")
    if spec.size_half_pt is not None:
        rpr_parts.append(f'<w:sz w:val="{spec.size_half_pt}"/><w:szCs w:val="{spec.size_half_pt}"/>')
    rpr = f"<w:rPr>{''.join(rpr_parts)}</w:rPr>" if rpr_parts else ""
    return f'<w:r>{rpr}<w:t xml:space="preserve">{spec.text}</w:t></w:r>'


@dataclass
class Body:
    """Accumulates <w:p> blocks for one .docx body. A corpus.py `build`
    callable receives one of these and appends its section's content to
    it; build_gc_fixture.py owns the surrounding package (styles, sectPr,
    content types) and simply concatenates every section's rendered
    paragraphs in corpus order."""

    _paragraphs: list[str] = field(default_factory=list)

    def add(self, *runs: RunSpec, style: str | None = None) -> None:
        ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
        inner = "".join(_run_xml(r) for r in runs)
        self._paragraphs.append(f"<w:p>{ppr}{inner}</w:p>")

    def add_blank(self) -> None:
        self._paragraphs.append("<w:p/>")

    def render(self) -> str:
        return "".join(self._paragraphs)
