"""D5 property-scoped direct-formatting strip -- the OWNED-PROPERTY VOCABULARY
half only (gts-atpv.33 split).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

This module holds exactly the named constants that define D5's contract:
which run-level and paragraph-level OOXML properties style definitions (D4,
gcformat_spec.styles) now own, and therefore must never survive as direct
(run/paragraph-level) formatting in a conformant document. It has no OOXML
mutation logic of its own -- the transform that actually removes these
properties is the archived POC's document_format.archive.strip, which
imports these constants from here rather than redefining them, so the
oracle's vocabulary and the transform's behavior cannot drift apart.

w:color is deliberately NOT in RUN_PROPS_STYLE_OWNED (removed 2026-09-21,
gts-atpv.49, reconciled against the GAS live-editing pass's
_gcFormatApplyStrip, which never stripped it to begin with): manually-applied
color is an editorial review convention (marking a proposed change that may
or may not be adopted), not direct formatting the style definitions have
taken ownership of. Style-level heading color (rule 4a, gcformat_spec.styles)
is unaffected -- that still forces Heading1-4's *style definition* to black.

See document_format/archive/strip.py for the full history/rationale
(hyperlink exemption, tracked-change interaction, front-matter exclusion,
etc.) -- none of that changes here, only the ownership boundary of which
module holds it.
"""
from __future__ import annotations

RUN_PROPS_STYLE_OWNED = ("rFonts", "sz", "szCs", "b", "bCs")
PARA_PROPS_STYLE_OWNED = ("jc", "spacing")
