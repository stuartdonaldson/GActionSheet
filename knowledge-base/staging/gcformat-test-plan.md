# GC Format — test plan (staged)

**Status:** §6's decisions answered by the owner 2026-09-20; ready to bead. §7 lists the bead set
to create.

**Scope.** A single test strategy for epic `gts-atpv`'s `[TST]` beads: one committed fixture
corpus, one journey shape, one checker, one non-UI regression entry point plus one UI entry point.

**Companion:** `knowledge-base/staging/nuuts-refactoring-plan.md` — the app/repo partition. This
plan needs two things from it: the `feature_format` marker and the format entry points (that plan's
Phase 0), and — since its D7 chose Option B — the `NUUTS-Shell` repo existing before the
`nuuts_docx/` half of stage 2 can land (that plan's Phase S). Everything else here is independent of
the refactor and can run first, including the POC split and the `gcformat_spec/` rename.

---

## 0. Execution order across both plans (owner-decided 2026-09-20)

**GC Format finishes before the NUUTS freeze.** Under NUUTS D7 = Option B this tree freezes except
for bug fixes when that plan's Phase S starts, and the port-forward window stays open until cutover.
Format is the actively-developed feature, so everything still outstanding at the freeze becomes
port-forward drift. The window's *length* is fixed by Option B; its *contents* are not, and this
ordering is what keeps them small. The dependency graph runs the same way independently — NUUTS
Phase 4 needs this plan's stages 2 and 6 regardless.

```
NUUTS Phase 0  ─┐
                ├─> gcformat 2(in-tree) -> 3 -> 4 ∥ 5 -> 6 -> 7 ─> NUUTS Phase S -> 1,2,3 -> 4,5,6 -> C
gts-cxgk       ─┘   (+ the in-flight GC Format [IMP] beads)
```

Three carve-outs come from the NUUTS plan first:

1. **NUUTS Phase 0** before this plan's stage 1 — it owns the `feature_format` marker and the format
   entry points. Additive, moves no source, cheapest done in this tree where the suite already runs.
2. **The `nuuts_docx/` half of stage 2 is deferred to NUUTS Phase S.** Split the POC and do the
   `gcformat_spec/` rename in-tree now. Cost of deferring: this plan's suite is built against
   `document_export/acquire.py` import paths that change at Phase S — mechanical, bounded churn, and
   much cheaper than blocking the corpus on a repo standup.
3. **`gts-cxgk` runs in parallel, starting now.** It is research and owner time, so it does not
   contend with this plan. If its answer on Marketplace/OAuth continuity is unfavourable, **NUUTS D7
   reopens** — which must happen before Phase S, not after the shell repo exists.

**"Finish off GC Format" includes the in-flight `[IMP]` beads**, not only this plan's seven stages:
`gts-atpv.17` (single modal), `.22` (convergence model), `.28` (checkbox selection), `.30` (picker
invariants), plus the six hardening `[TST]`s currently blocked on the stage 5 gate. All of it is
Format work; all of it is drift if it is still open at the freeze.

---

## 1. Fixture strategy — one corpus, four committed artifacts

### 1.1 Why a `.docx` builder and not the alternatives

| Route | Verdict |
|---|---|
| `.md` → Drive import | **Rejected as the primary route.** The fixture's job is to carry *violations* — Arial 11pt body text, a manual indent, direct bold on a heading, a wrong margin. Markdown has no vocabulary for "this paragraph is formatted wrongly in this specific way", so a markdown fixture can only express the *clean* half of every rule. Usable as bulk prose filler inside a section; never as the carrier of a negative case. |
| GAS code generates the Doc | **Rejected.** Two independent objections. (a) It puts fixture authoring on the Marketplace-pinned path, so extending the corpus costs an Application Configuration bump (ADR-0030's consequence; the same argument `gts-atpv.15` made about CardService). (b) The fixture generator and the code under test would share `DocumentApp` semantics — a rule that mis-reads a property would build a fixture that mis-carries the same property, and the test confirms itself. |
| Committed `.docx` → Drive import as a Google Doc | **Adopted.** Expresses every violation class directly in OOXML, is diffable in git via its builder source, and the import is a one-time human step, not a per-run cost. |

### 1.2 The artifacts

```
tests/fixtures/gcformat/
  corpus.py            # 1. declarative section table — the single source of truth
  gc-master.docx       # 2. generated, committed
  MANIFEST.md          # 3. human-delta checklist + builder hash + provenance
scripts/build_gc_fixture.py   # renders corpus.py -> gc-master.docx
tests/test_gc_fixture_integrity.py   # 4. pre-condition guard
```

**1. `corpus.py` — the section table.** An ordered list of sections, each carrying:

```python
Section(
  id="FX-08A",                     # stable, greppable
  marker="§FX-08A lead-in",   # literal heading text; how a range is addressed
  rules=("8a",),                   # rule ids from gc-formatting-spec.md
  pre=...,                         # the violation to build in
  expect=...,                      # the durable invariant after formatting
)
```

This table — not the `.docx`, and not any test file — is what both the builder and the assertions
read. Adding a rule means adding a row. It is also what makes the rule→location map mechanical, so
no test ever addresses a paragraph by index.

**2. `gc-master.docx`.** Generated output, committed so a fresh clone needs no build step, and
regenerable. A fast-tier test asserts `build_gc_fixture.py` reproduces the committed file
(conformance-equivalent, not necessarily byte-equal), so the committed binary can never silently
drift from `corpus.py`.

Builder precedent exists: `document_format/fixtures/build_gc_synthetic.py` already hand-builds a
`.docx` as raw OOXML carrying a `Procedure ##-##` line, comments including one anchored to a blank
paragraph, tracked changes, and deliberately GC-violating formatting. `build_gc_fixture.py` is that
script generalized to read `corpus.py` rather than carry its content inline.

**3. `MANIFEST.md` — the human-delta protocol.** The piece that makes a human-touched asset safe to
depend on. Per corpus version it records the builder content hash, the date, and an **ordered
checklist of operations a human applies after import** — what python-docx cannot express and Drive's
importer will not create:

- insert a Docs-native Table of Contents at the front-matter position;
- paragraph borders + background shading on the `§FX-BORDER` section;
- a page break establishing the front-matter boundary (front-matter exclusion rule);
- one comment anchored to an otherwise-blank paragraph (the AC10 guard);
- ~~a suggested (tracked) edit~~ — **dropped per D3** (2026-09-20): tracked changes are out of the
  frozen AC, so the master carries no suggestion and this step is not performed. If `gts-ydh9`'s
  spike later brings suggestions into scope, this line comes back and the manifest version bumps.

The **master Doc id is not committed** — it is environment-specific. It lives in
`local.settings.json` as `gcFixtureDocId`, alongside `webappTestUrl`. The manifest carries the
recipe; the settings file carries the instance.

**4. `tests/test_gc_fixture_integrity.py` — the pre-condition guard.** Runs first in the format
suite. Clones the master, exports it, and asserts the *unformatted* state: every rule id in
`corpus.py` has its violation actually present, the TOC exists, the borders exist, the builder hash
matches the manifest. A human editing the master Doc, or an import losing the delta, then fails one
named test with a clear reason instead of scattering inexplicable failures across the suite.
Without this guard a human-applied fixture is an unversioned dependency.

### 1.3 How many fixture documents

**Two.** The master, and one near-empty degenerate doc for boundary cases (empty selection, no
headings, document with only front matter).

One master rather than one-doc-per-rule is deliberate and load-bearing: **cross-section
non-interference is itself a durable invariant**, and only a multi-section document can express it.
Every scoped test gets its negative coverage free — run `structure` against `§FX-06`'s range, then
assert every *other* section is unchanged under the calibrated normalization. That is the
preservation guard (`gts-atpv.8`) and the F3 regression (page 1 and the TOC silently reformatted) in
one assertion, with no extra fixture.

The existing real-world `gc-style-test.docx` stays, unasserted, as a surprise-catcher. It is good at
finding things nobody anticipated and bad at being a fixture, because nobody can state its expected
post-state — its own README already enumerates the rules it cannot exercise.

---

## 2. The journey shape — one shape, every format test

```
clone_fixture_doc(gcFixtureDocId)      # new fixture route; Drive copy into the test folder,
      |                                #   deferred-trash registered exactly as new_doc() does
      v
resolve_range(section_id)              # scn/gcfixture.py: marker text -> range descriptor
      |
      v
gc_format_document / gc_format_run     # the route under test, with the operation set
      |
      v
acquire_docx_by_id(clone)              # document_export/acquire.py — the existing downloader
      |
      v
conform.check(docx, expect=corpus)     # the shared checker, asserting named constants
```

Every `[TST]` bead in the epic is a **parameterization** of this shape — an operation set, a range,
and a set of corpus section ids — not a new harness. Idempotency (`gts-atpv.12`) is the same shape
run twice with the two exports compared. The live non-dryRun bead (`gts-atpv.21`) is the same shape
with `dryRun:false` plus a fresh `Docs.Documents.get` read-back.

**GAS-side cost: one fixture case.** `clone_fixture_doc` in `TestFixtures.js`
(`DriveApp.getFileById(id).makeCopy(...)` into the test folder), plus a
`ScenarioSession.from_fixture_doc()` classmethod registering the same `request.addfinalizer`
deferred trash that `new_doc()` does. Nothing else.

---

## 3. The UI minimum, and what it may assert

**One UI test to start** (`tests/ui/test_gc_format_dialog.py`): open a fixture clone in Docs, open
the GC Format dialog, assert it renders rows derived from the served context (not a literal list),
select one operation, apply, and assert (a) the dialog reaches a completion state and (b) the
durable change landed — verified through the same export+conform route as every non-UI test.

What it must **not** assert: row layout, stage labels, button copy, ordering. Those are the volatile
surface the review gate will still move; `gts-atpv.30`'s design field already names them. The UI test
proves *the dialog can invoke the format update and the update happened* — nothing about how it
looks.

`gts-atpv.19` and `.30` re-scope onto this: their durable invariants (operations derivation,
label provenance from the served map, stage ordering) are asserted route-side where they are cheap,
and only the invoke-path is asserted through the browser.

---

## 4. Entry points for this feature

Two, per §4 of the NUUTS plan (which owns the marker scheme):

```
test:regression:format      = -m "feature_format and not ui"     # the DEFAULT for format work
test:regression:format-ui   = -m "feature_format and ui"
```

The default excludes UI and prints a **derived** note — a `pytest_report_header` hook counts the
`ui`-marked items the current `-m` expression deselected:

```
UI EXCLUDED: 4 feature_format ui test(s) not run. Run `pnpm run test:regression:format-ui` to cover them.
```

A hardcoded banner would keep printing after the last UI test was deleted and would say nothing when
someone forgot to mark a new one. Deriving it from the deselection count makes the note a
measurement.

---

## 5. The Python POC — split before archiving

The owner's instruction is that the incomplete Python docx-formatting tool suite be archived. It
**cannot be archived wholesale**: four `[TST]` beads and the epic's entire verification strategy
point into `document_format/` — the named constants in `styles.py`/`classify.py` and the `conform.py`
refactor `gts-atpv.13` specifies. Archiving as-is silently deletes the oracle.

Split along the seam that already exists:

| Half | Contents | Disposition |
|---|---|---|
| **The tool** — docx→docx transform | `transform.py`, `writer.py`, `cli.py`, and the mutation halves of `strip.py`/`cleanup.py`/`lists.py` | **Archive** to in-tree `document_format/archive/` (D2, 2026-09-20), `--ignore`d by the tiers. This is the incomplete POC. It stays with the legacy tree at NUUTS cutover; it does not migrate. |
| **The rule vocabulary** — the oracle | the named constants in `styles.py`, the pattern regexes in `classify.py`, `report.py`'s rule ids, `geometry.py`, and the new `conform.py` lifted from `tests/test_format_document.py` | **Keep, renamed** — `gcformat_spec/`. A test-side library and the GAS implementation's executable specification, not part of the archived tool. |
| **The OOXML substrate** — neither feature's | `ooxml.py` (`wtag`, `rattr`, `FragmentNotFound`, `replace_element`, `for_each_element`, `remove_elements`) | **Move to `nuuts_docx/`, in-tree** (owner, 2026-09-20). See the correction below. |

**Correction, 2026-09-20 — `ooxml.py` is not archivable.** This table originally placed
`ooxml.py` in the archive half. Measured against the tree: it carries **zero GC rule logic**
and is imported by **six** oracle-side modules (`styles`, `classify`, `geometry`, `strip`,
`lists`, `frontmatter`). Archiving it would make stage 2's own seam assertion — *nothing under
`gcformat_spec/` imports from `document_format/archive/`* — unsatisfiable. It also imports `NS`
from `document_export.package`, which makes it the same class of artifact as the `nuuts_docx/`
substrate the NUUTS plan §6b already names.

Why §6b missed it: that measurement traced **cross-package** imports (`document_format` →
`document_export`) and so could not see an **intra-package** one. `ooxml.py` is a missing row in
§6b's substrate table, not a contested archive assignment — completing the measurement, not
overturning D5.

**Owner decision 2026-09-20: create `nuuts_docx/` in-tree now**, holding `ooxml.py` and
`document_export/package.py`. NUUTS Phase S's job shrinks from *extract* to *`git mv` the
directory*, and the import graph is correct from day one rather than at cutover. Deliberately
**not** moved now: `document_export/acquire.py` and `tests/helpers/download.py` — their move is
about cross-repo dependency direction (a Phase 4/5 concern) and would drag the
`scn.session`/playwright chain with it. It is not needed to make this seam hold.

`knowledge-base/references/gc-formatting-spec.md` stays the authoritative prose; `gcformat_spec/`
becomes its executable form. The `[TST]` beads' standing instruction — assert against named
constants, never literals — then survives the archive verbatim, with only an import path changing.

`tests/test_format_document.py` (which hardcodes `Pt(16)` — the anti-pattern `gts-atpv.4` names) is
re-pointed at `conform.py` in the same move, so the Python and GAS tracks cannot drift.

---

## 6. Decisions (answered 2026-09-20)

- **D1 — corpus provenance. DECIDED: clean-room**, with `gc-style-test.docx` retained unasserted
  per §1.3. **With an owner validation gate after the first section.** `corpus.py`'s first section
  is built, imported and deployed, and then work *stops*: the corpus bead hands the owner a written
  account of how the fixture was deployed, the resulting Google Doc, and the formatted results, with
  `gc-style-test.docx` available alongside for comparison. No further sections are authored until
  that review returns. This is a hard AC on the stage 3 `[INF]`, not a courtesy check-in — the point
  is to catch a wrong corpus *shape* after one section rather than after twenty.
- **D2 — archive location. DECIDED: in-tree `document_format/archive/`**, `--ignore`d by the tiers,
  git history retained. Note the interaction with NUUTS D7 (Option B): "in-tree" means *this* tree,
  which becomes the legacy tree at cutover. The archive stays behind with it; it is archived code
  and does not migrate to `NUUTS-Shell`.
- **D3 — tracked changes in scope? DECIDED: excluded from the frozen AC**, with a spike filed to
  bound the risk (`gts-ydh9`, P2 `[INF]`). Rationale, and what the exclusion does *not* mean:

  The `<w:ins>`/`<w:del>` strip rule is already decided and already implemented — but **on the
  Python side only**. `gc-formatting-spec.md` §148–149 states it (runs inside `<w:ins>` are
  strip-governed; runs inside `<w:del>` are never touched), `gts-0hbx` found and fixed a real bug
  against it (`classify.py`/`strip.py` saw only runs that were direct children of `<w:p>`, so a run
  nested in `<w:ins>` escaped both classification and the AC8 strip; fixed via
  `_collect_runs_with_parent`, proven-to-fail by revert), and `build_gc_synthetic.py` §8/§9 carry
  fixture cases for it.

  The GAS implementation has no such concept: `grep -niE "suggest|tracked" src/GcFormat.js
  src/GcFormatRules.js` returns nothing across 2,947 lines. In a live Google Doc a tracked change is
  a *suggestion*, not `<w:ins>` markup, and `DocumentApp` exposes no suggestion API at all. So
  including this in the frozen AC would not harden existing behaviour — it would specify absent
  behaviour, making it an `[IMP]` bead rather than a `[TST]` one, on a fixture route whose ability to
  carry suggestions at all is unverified (the `.docx` → Drive import may well drop them; §1.2's
  MANIFEST already assumes so by listing the suggested edit as a human-delta step).

  **What the spike must answer** (`gts-ydh9`): what `Docs.Documents.get()` returns for a document
  with open suggestions, and what `batchUpdate` does to them. The risk being bounded is silent: a
  governance document under review carries suggestions, and if GC Format's batchUpdate path
  reformats suggested text or drops the suggestion, nothing in the suite catches it and the person
  who finds out is a Governance Committee member mid-review. Excluded ≠ safe; excluded means *known
  to be unspecified, with the unknown named*.

---

## 6a. The twin-ticket rule, restated for this plan (owner, 2026-09-20)

**The rule stands. What changes is the `[TST]` bead's default deliverable.**

Read literally — "every new feature AC, once frozen, gets a paired `[IMP]` + `[TST]` issue" — the
twin-ticket rule reads as *one new test per AC*. Applied to an epic with `gts-atpv`'s AC count that
produces a suite of independent tests, each paying the full cost of a live journey, to assert one
property apiece. That is the opposite of this plan's §2 (every `[TST]` is a parameterization of one
journey shape) and it is a measured problem in this repo, not a hypothetical one:

- `gts-xse8`: 51 of 1,022 executed tests — 5.0% — consume 6,798s of 9,761s wall time (**69.6%**),
  reproducing almost exactly the distribution `H4`'s rationale cites as the reason the standard
  exists. `H4`'s §9a row cannot flip to conformant until every one is resolved or waived.
- `gts-ir1f`: the one-scenario-per-test convention costs ~1–2 min per test because the dominant cost
  is the live sweep itself, not assertion logic. Adding tests under that convention grew wall time
  directly.

**So the `[TST]` obligation is discharged by extending regression coverage, not by adding an
independent test.** Order of preference, and the bead states which it used:

1. **Extend** — add assertions to the existing journey test that already covers this area.
2. **Parameterize** — add a case (operation set, range, corpus section id, fixture path) to an
   existing parameterized test.
3. **Refactor, then extend** — if the existing test is shaped wrongly to accept the new case,
   reshaping it **is** this bead's work, not a follow-up bead. This is the part that makes the rule
   real; without it every bead finds an awkward fit and reaches for option 4.
4. **New independent test** — requires a stated justification on the bead.

**Precedent.** This generalizes `gc-formatting.md`'s owner decision of 2026-09-10 ("One growing
acceptance test, not one test per stage or per AC") from that plan to the twin-ticket rule itself.
It is `test-functional`'s coverage-inventory disposition — fully covered / partially covered →
extend / no coverage → new — applied as standing policy rather than re-decided per bead. Note the
trap that decision already names: because the answer is "extend" by construction, it is tempting to
skip the check. **Skipping the check is not license to skip *recording* it** — implementation-gate
step 4(a) still requires the determination written on each bead.

**What is genuinely unchanged** — none of this relaxes an invariant:

- **Coverage-before-merge** is untouched. It was always the load-bearing half of "test-first"
  (project `CLAUDE.md` §"Ordering is oracle-driven"); this changes the *shape* of the artifact that
  discharges it, never whether it exists.
- **The entry-point coverage invariant** is untouched — every state-modifying entry point still
  appears as a call-site in ≥1 scenario, with the entry point itself as the call-site.
- **No shared context** is untouched. The frozen contract is still the only shared artifact; a
  `[TST]` author extending an existing test still may not read the implementation.
- **The pre-code contract** (entry-point signature, completion log tag, output schema) is still
  required on both beads before either starts.

**What still earns its own test**, without needing an argument: a new entry-point class; a
degenerate/boundary case that cannot parameterize the main journey (the near-empty doc of §1.3); and
negative or rejection cases where folding them into a shared journey would let the failure hide.

**Scope of this restatement.** It is written here as this plan's operative rule. It reads as a
project-wide correction to the twin-ticket rule rather than a GC-Format-local one — promoting it to
project `CLAUDE.md` §Testing Strategy and `docs/atdd/project-testing-guide.md` §9 is an open owner
call, not done here.

---

## 7. Stages

| # | Stage | Beads | Depends on |
|---|---|---|---|
| **1** | **Feature markers and the two format entry points.** Purely additive; every existing test keeps running. Owned by the NUUTS plan's Phase 0 — listed here because this plan's stage 4 needs it. | see NUUTS plan | — |
| **2** | **Split and archive the Python POC.** `gcformat_spec/` extraction, `conform.py` lift from `test_format_document.py`, transform half archived, `test_format_document.py` re-pointed. **Also extract the shared docx substrate** — `document_export/package.py` (`DocxPackage`/`PackageError`/`NS`) and `acquire.py` + `tests/helpers/download.py` → a shell-owned `nuuts_docx/`; see NUUTS plan §6b for why, and why this is the only cheap moment to do it. ~~**Under NUUTS D7 = Option B this extraction is cross-repo**: `nuuts_docx/` is created in the new `NUUTS-Shell` repo, not in this tree, so stage 2 cannot complete before that repo exists (NUUTS Phase S — this row previously said "Phase 0", which was a typo: Phase 0 is the suite partition, Phase S is the repo standup).~~ **Superseded 2026-09-20 (owner):** `nuuts_docx/` is created **in-tree now**, holding `ooxml.py` + `package.py` — see §5's correction. Stage 2 is therefore not blocked on any NUUTS phase, and Phase S relocates the directory rather than extracting it. | 1× `[INF]` (`gts-atpv.33`), 1× `[TST]` (`gts-atpv.34`) | D2 only — no longer blocked on a NUUTS phase |
| **3** | **Fixture corpus.** `corpus.py`, `build_gc_fixture.py`, `gc-master.docx`, `MANIFEST.md`, the human import+delta pass, `gcFixtureDocId`, `clone_fixture_doc` + `from_fixture_doc()`, `test_gc_fixture_integrity.py`. **Carries D1's owner validation gate**: the first section only, then stop and hand the owner the deployment account + rendered results before authoring the rest. | 1× `[INF]` (corpus design, gate on its AC), 1× `[IMP]` (GAS clone route), 1× `[TST]` (integrity guard) | 2, D1 |
| **4** | **Exporter-fidelity calibration** — `gts-atpv.13`, amended to calibrate against `gc-master.docx` rather than an unspecified fixture. Produces the CARRIES OVER / NEEDS NORMALIZATION / NOT APPLICABLE triage table every later assertion selects from. | `gts-atpv.13` (amend) | 3 |
| **5** | **Review gate** — `gts-atpv.11`, amended to run against a clone of the master fixture rather than a real governance document, so what the owner reviews and what the suite asserts are the same document. Freezes the AC. | `gts-atpv.11` (amend) | 3 |
| **6** | **Hardening `[TST]` beads**, each rewritten as a parameterization of §2's journey: `.4` styles+page setup, `.6` classification, `.8` format rules + cross-section non-interference, `.10` report-only, `.21` live non-dryRun, `.12` entry-point coverage + idempotency. No new harness in any of them. | `gts-atpv.4/.6/.8/.10/.12/.21` (amend) | 4, 5 |
| **7** | **UI minimum.** §3's single test; `gts-atpv.19`/`.30` re-scoped. | `gts-atpv.19/.30` (amend), 1× `[TST]` | 5, 6 |

**Downstream dependency.** The NUUTS plan's Phase 4 (Format is now the **first** feature extracted —
that plan's D6) depends on this plan's **stage 2** and **stage 6**: stage 2 because the shared
`nuuts_docx/` substrate must exist before Format's Python can move without dragging
`document_export/` with it (NUUTS plan §6b), and stage 6 because a green Format suite is what proves
the extraction. Both are on the NUUTS critical path now, not merely convenient.

**Ordering note.** Stages 4 and 5 both depend on stage 3 and are independent of each other —
calibration is Python-side with no GAS dependency (as `gts-atpv.13` already states), and the review
gate is owner time. Run them in parallel.

---

## 7b. Status — as of 2026-09-20

Everything below is uncommitted on branch `test-framework-upgrade`.

**Stage 1 — NUUTS Phase 0 (suite partition). DONE.** `gts-x16f` + twin `gts-pamd`, both closed
`regression=pending`. The suite is now partitioned by feature (`feature_format`, `feature_action`,
`ui`) orthogonally to the tier markers, with `feature_action` stamped total-by-construction on
anything carrying neither a feature marker nor a *named exclusion marker*. Four subset-selector
scripts added; `test:regression` remains the composing parent, so `H13` is intact.
`tests/doc_export_wip/` was not touched.

*What it proved, including what did not work:* the first implementation's UI-excluded note **never
printed**. It was correctly derived rather than hardcoded, but emitted from `pytest_report_header`,
which pytest calls during session start — before collection, and therefore before the mark plugin
deselects anything. The count was always zero. Found by acting out the twin's "no ui test
deselected" case; fixed by moving emission to `pytest_terminal_summary`. **This is why the bead
requires both cases**: the "ui present" case alone passes just as happily against a hardcoded
banner. The twin now drives the real hooks through `pytester` in subprocess mode and is
proven-to-fail against both mechanisms.

**Stage 2 — POC split. DONE (in-tree half; there is no longer a deferred half).** `gts-atpv.33`
closed `regression=pending`. Twin `gts-atpv.34` is **open and is the next thing to run.**

Final layout:

```
nuuts_docx/        ooxml.py, package.py            <- shared substrate
gcformat_spec/     styles, classify, report, geometry, conform,
                   + the non-mutation halves of strip/cleanup/lists/frontmatter
document_format/archive/   transform, writer, cli,
                   + the mutation halves of those four
```

`conform.py`'s signature is `check_document(docx_path: str | Path) -> list[Violation]`, with
`Violation = dataclass(rule: str, message: str)`. `tests/test_format_document.py` now imports the
lifted helpers and filters `violations` rather than re-deriving checks; its `Pt(16)`-class literals
are gone, replaced by `gcformat_spec.styles` constants. Verified: no `import` in `gcformat_spec/`
reaches `document_format.archive` (the only hits are prose in docstrings); every package imports
cleanly; `test_format_document.py` 2 passed; fast tier 738 passed / 9 failed, all 9 the
pre-existing `gc_format_run` entry-point-registry gap.

*What did not work / what changed:* the plan's §5 table put `ooxml.py` in the archive half. That is
wrong and was corrected — see §5's correction block. Consequence: `nuuts_docx/` is created **in-tree
now**, so stage 2 has no half deferred to NUUTS Phase S, and Phase S relocates a directory instead
of extracting one.

*One deliberate scope call by the implementer, flagged for the AC freeze:* `conform.py`'s positive
"the lead-in span IS bold" check stayed a per-prefix spot check rather than becoming a
document-wide `Violation` rule, because generalising it risks false positives against source
content the lead-in pass never touches. The negative constraint (no stray direct formatting) has no
such hazard and *is* document-wide. Revisit at stage 5.

**Stages 3–7 — NOT STARTED, fully beaded.** `gts-atpv.35` (corpus design, carries D1's gate), `.36`
(GAS `clone_fixture_doc` + `from_fixture_doc()`), `.37` (integrity guard), `.38` (stage 7 UI
minimum). Stages 4/5/6 are amendments on existing beads: `.13` recalibrated onto `gc-master.docx`,
`.11` re-pointed at a master clone, and `.4/.6/.8/.10/.12/.21` rewritten as parameterizations of
§2's journey shape.

**Next step, specific enough to start cold:** run `gts-atpv.34` (the stage 2 twin — assert the
oracle survived, the seam is severed, and the archived transform is still exercised as
`gts-atpv.12` AC6's divergence oracle). Then stage 3, which **stops at D1's owner gate after the
first corpus section**.

**Standing blocker:** `gts-bvap` — Axiom ingest has returned 403 since 2026-09-17. Root cause
isolated: the `axiomToken` credential itself is dead (it fails identically from a local shell, so
redeploying will not help). Awaiting owner token rotation. Until it clears, assert on route
responses and exported document state, never on a log event.

---

## 7a. Status reporting convention

This plan is the status surface for the work it describes. A session working a stage **updates this
document before it ends**, in plain language, not tracker shorthand:

- a **Status** line per stage in §7 — what is actually true now, readable by someone who has not read
  the beads;
- what was **done** this session and what it proved, including what did not work;
- the **next step**, specific enough to start from cold.

Beads remain the authority for state (`bd` owns AC, claim, close, `regression=` state — Pattern D).
This document holds sequencing rationale, deliverable previews and handoff notes. The test to apply:
if a fact belongs to one bead, it goes in the bead; if it tells the next session *where the work is
and what to do next*, it goes here.

**Human-validation-first is the ordering rule for this plan** (ADR-0013 review-fidelity phasing,
project `CLAUDE.md` §Ordering is oracle-driven). GC Format's oracle is largely perceptual — rendered
document output is recognised as correct on sight and cannot be cheaply pre-specified. So: build the
slice, get it in front of the owner, freeze the AC at stage 5, and only then author the hardening
`[TST]` matrix against the frozen contract. D1's validation gate after the *first* corpus section is
the same rule applied one level down. Extensive regression-test development before those two gates is
work against a contract that has not stopped moving.

---

## 8. What this plan deliberately does not do

- It does not test the dialog's appearance. Perceptual oracle; discharged by the review gate.
- It does not add a second `.docx` downloader or a second checker. One `acquire_docx_by_id`, one
  `conform.py`.
- It does not fixture-per-rule. One master, addressed by section marker.
- It does not move any `src/` file. That is the NUUTS plan.
