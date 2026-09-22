"""The GC Format fixture corpus (gts-atpv.35, stage 3) -- the single
declarative source of truth every format assertion reads.

THIS TABLE -- not gc-master.docx, and not any test file -- is what both
scripts/build_gc_fixture.py and the (future) fixture-integrity guard
(gts-atpv.37) read. Adding a rule means adding a row here. See gts-atpv.35's
"DESIGN ANSWERS (designer, 2026-09-20)" comment for the frozen shape this
file implements exactly -- do not re-derive the field set, the rule-id
mapping, or which section goes first; that comment is the authority, this
docstring is only a pointer to it.

D1 OWNER VALIDATION GATE (gts-atpv.35 AC5): this file currently carries
EXACTLY TWO rows -- FX-06 (the first, gate-stressing section) and the
degenerate near-empty document row. No further section is added until the
owner's verdict on the D1 gate is recorded on gts-atpv.35.

Field set (frozen, Q1):
    id: str                     stable, greppable ("FX-06").
    marker: str | None          literal heading text a range is addressed
                                 by; None = document-scoped (the degenerate
                                 doc -- see Q6 on the bead).
    spec: tuple[str, ...]       spec rule numbers from gc-formatting-spec.md.
                                 DOCUMENTATION ONLY -- nothing resolves
                                 against these.
    pre: tuple[str, ...]        gcformat_spec.conform.py Violation .rule ids
                                 the UNFORMATTED master must exhibit within
                                 this section.
    expect: tuple[str, ...]     Violation ids still permitted AFTER
                                 formatting. Normally ().
    invariants: tuple[str, ...] NAMES (dotted module.callable strings) of
                                 gcformat_spec callables for positive
                                 properties the Violation vocabulary cannot
                                 express. A name, never a value.
    build: Callable[[Body], None]   appends this section's pre-state
                                 paragraphs to the shared document body
                                 (see oxml.Body).
    human_delta: tuple[str, ...]  steps the builder cannot express -> rows
                                 in MANIFEST.md's ordered checklist.

Q2 -- rule id -> Violation id mapping is IDENTITY: pre/expect hold
gcformat_spec.conform.Violation.rule values directly (conform.py's own
namespace -- "rule2-margins", "AC8-stray-size", etc.), because that
namespace does not map onto the spec's prose rule numbers without a
hand-maintained lookup table (which the bead's own design question 2 rules
out). The spec rule number lives in `spec=` as documentation only.

CONSEQUENCE (gts-atpv.39, not this bead): conform.check_document() today
returns a flat, location-free list -- a Violation cannot yet be attributed
to a section of a multi-section master. FX-06's `pre`/`expect` below are
written AS IF that attribution already exists (i.e. as the set of Violation
ids attributable to FX-06's own marker range), because gts-atpv.39 is filed
to build exactly that and this corpus is the consumer, not the design site,
for the attribution rule.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from gcformat_spec import classify

from tests.fixtures.gcformat.oxml import Body, RunSpec

# ---------------------------------------------------------------------------
# Section
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Section:
    id: str
    marker: str | None
    spec: tuple[str, ...]
    pre: tuple[str, ...]
    expect: tuple[str, ...]
    invariants: tuple[str, ...]
    build: Callable[[Body], None]
    human_delta: tuple[str, ...]


# ---------------------------------------------------------------------------
# FX-06 -- heading classification and precedence (rules 6 / 6a / 6b)
#
# Chosen first (Q5, verbatim reasoning on the bead, not re-derived here):
#   (a) the marker IS the heading being classified -- if marker-based range
#       resolution cannot survive the very transform it addresses, this is
#       the only section that shows it;
#   (b) rule 6b (pattern outranks size) needs both vocabularies in one row:
#       `build` plants a direct run-level size violation (AC8-stray-size)
#       that, read alone by the size-fallback rule, would suggest the WRONG
#       heading level -- while the paragraph's own TEXT matches the Policy
#       pattern, which must win;
#   (c) its post-state is a style RECLASSIFICATION, exercising the
#       attribution mechanism of Q2 rather than assuming it.
#
# The marker text below is deliberately a Policy-pattern line (matches
# classify.POLICY_RE), not a bare label, precisely because (a) above
# requires the marker paragraph itself to be the thing under transform.
# ---------------------------------------------------------------------------

_FX06_MARKER = "Northlake Policy 60: SEC FX-06 heading classification precedence"

# The direct run-level size that conflicts with the marker's own text
# pattern: alone (no pattern match), classify.classify_style's size
# fallback would read this as Heading4 (see classify.HEADING4_SIZE_HALF_PT).
# The Policy pattern must outrank it and produce Heading3 instead -- that
# conflict is rule 6b's whole subject. Named constant, not a literal (Q1's
# "no literal point value" guard).
_FX06_CONFLICTING_SIZE_HALF_PT = classify.HEADING4_SIZE_HALF_PT


def _build_fx06(body: Body) -> None:
    # The marker/heading-under-test paragraph: no pStyle yet (pre-format,
    # this is still an ordinary Normal paragraph), carrying the one direct
    # run-level size override that both (1) is the AC8-stray-size pre
    # violation and (2) is the size the pattern must outrank.
    body.add(RunSpec(_FX06_MARKER, size_half_pt=_FX06_CONFLICTING_SIZE_HALF_PT))
    # Ordinary conformant body prose under the heading -- gives the section
    # a body beneath its marker (a realistic single-section shape) without
    # adding any violation of its own; keeps FX-06's violation surface
    # limited to exactly the one paragraph under test.
    body.add(
        RunSpec(
            "This paragraph carries no direct formatting and sits beneath the "
            "FX-06 heading under test."
        )
    )


FX_06 = Section(
    id="FX-06",
    marker=_FX06_MARKER,
    spec=("6", "6a", "6b"),
    pre=("AC8-stray-size",),
    expect=(),
    invariants=("classify.classify_style",),
    build=_build_fx06,
    human_delta=(),
)


# ---------------------------------------------------------------------------
# Degenerate near-empty document (Q6) -- no section markers, so marker-based
# range resolution does not apply. Registered with marker=None (Q1: "None =
# document-scoped"), addressed by the format route's whole-body/no-selection
# path -- a real entry-point case in its own right, not a fixture
# workaround. Built by the same builder from its own row, so it carries the
# same provenance protocol as the master and needs its own MANIFEST section
# (empty human-delta list by construction: nothing here needs a human pass).
# ---------------------------------------------------------------------------


def _build_degenerate(body: Body) -> None:
    # One near-empty, already-conformant paragraph -- no headings, no
    # direct formatting, nothing for the format pass to change. Exercises
    # the whole-body/no-selection addressing path, not any specific rule.
    body.add(RunSpec("Near-empty degenerate document -- boundary case, no section markers."))


FX_DEGENERATE = Section(
    id="FX-DEGENERATE",
    marker=None,
    spec=(),
    pre=(),
    expect=(),
    invariants=(),
    build=_build_degenerate,
    human_delta=(),
)


# ---------------------------------------------------------------------------
# The ordered table. gc-master.docx renders MASTER_SECTIONS in order;
# gc-degenerate.docx renders DEGENERATE_SECTIONS. Exactly two rows total
# across both tables, per the D1 gate (AC5) -- do not add a third.
# ---------------------------------------------------------------------------

MASTER_SECTIONS: tuple[Section, ...] = (FX_06,)
DEGENERATE_SECTIONS: tuple[Section, ...] = (FX_DEGENERATE,)
