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

**GC Format finishes before Format is migrated.**

> **Corrected 2026-09-22.** This paragraph used to say "this tree freezes except for bug fixes when
> that plan's Phase S starts." That never happened and was never the plan's intent — Phase S ran on
> 2026-09-21 and `nuuts-refactoring-plan.md` §8 has said throughout that **this tree is not frozen**.
> The owner's 2026-09-22 decision settles it: `GActionSheet` keeps developing, all refactoring lands
> in `NUUTS-Shell`, and each feature is migrated from a per-feature tag rather than at a global
> freeze point (§8.0). What follows is the same argument restated against the real mechanism.

Format's port-forward window opens when the **`nuuts-migrate/format`** tag is cut at Phase 4 claim
time — not at Phase S, and not at any freeze. Everything in this plan still outstanding when that
tag is cut becomes port-forward drift that must be replayed, superseded or dropped at cutover. So
the window's contents, and therefore its cost, are set by how much of this plan is finished before
Phase 4 claims Format. That is what this ordering buys. The dependency graph runs the same way
independently — NUUTS Phase 4 needs this plan's stages 2 and 6 regardless.

```
NUUTS Phase 0 ─> gcformat 2(in-tree) -> 3 -> 4 ∥ 5 -> 6 -> 7 ─> NUUTS Phase S -> 1,2,3 -> 4,5,6 -> C
                 (+ the in-flight GC Format [IMP] beads)
```

Two carve-outs come from the NUUTS plan first:

1. **NUUTS Phase 0** before this plan's stage 1 — it owns the `feature_format` marker and the format
   entry points. Additive, moves no source, cheapest done in this tree where the suite already runs.
2. **The `nuuts_docx/` half of stage 2 is deferred to NUUTS Phase S.** Split the POC and do the
   `gcformat_spec/` rename in-tree now. Cost of deferring: this plan's suite is built against
   `document_export/acquire.py` import paths that change at Phase S — mechanical, bounded churn, and
   much cheaper than blocking the corpus on a repo standup.
~~3. **`gts-cxgk` runs in parallel, starting now.**~~ **Rejected by the owner 2026-09-20.** The
Marketplace-listing/OAuth-continuity spike is not being run. We proceed directly with D7 = Option B
and work around continuity problems if they surface. Consequence to hold onto: **D7 no longer has a
reopen trigger** — the risk that spike would have retired is now carried into NUUTS Phase C, where
the listing repoint and Application Configuration migration happen without a rehearsed procedure.
See NUUTS plan §6d and Phase C.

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
| Committed `.docx` → Drive import as a Google Doc | **Adopted.** Expresses every violation class directly in OOXML, is diffable in git via its builder source, and the import is a one-time cost rather than a per-run one. ~~the import is a one-time human step~~ — **corrected 2026-09-20 (owner): the import is AUTOMATED, not human.** The original wording was an argument about *cost*, defending this route against per-run Doc generation; it was then misread as a statement about *capability* and propagated into stage 3 as "there is no Drive-upload path in this repo". There is: `src/appsscript.json` enables Drive v2 **and** v3 advanced services with full `drive` scope, and `WEBAPP_ROUTE_TABLE` already carries a `gate:'testToken'` class. See `gts-atpv.41`. |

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

**Automated deployment (owner directive, 2026-09-20).** The fixture corpus is infrastructure and is
deployed as code: once its structure is settled, a clean checkout must be able to stand the fixture
up with no human step unless validation is being requested. `gts-atpv.41` adds an
`import_fixture_docx` route that converts committed `.docx` bytes server-side into a **native Google
Doc**; `gts-atpv.42` measures how much of the human-delta checklist below GAS can build directly and
automates what it can.

**The `.docx`-in-Docs trap, stated once so nobody hits it.** Drive will open a `.docx` in the Docs
editor in *Office editing mode*, leaving its mimeType as
`application/vnd.openxmlformats-officedocument.wordprocessingml.document`. That is **not** a Google
Doc — `DocumentApp.openById()` throws on it, as does every GAS path behind GC Format — and in the
Docs UI it is indistinguishable from the real thing until it fails later with a confusing error. A
native Doc is `application/vnd.google-apps.document`. This is precisely why the import is automated
and why the mimeType is an assertion rather than a comment: the wrong outcome is invisible to
inspection. **Conversion is Drive v3** (owner, 2026-09-20) — `DriveV3.Files.create` with target
mimeType — not v2's deprecated `convert: true`. The route verifies its own output and throws if the
result is not a native Doc, which is where that check lives instead of in a separate test.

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

---

## 1.4 Fixture strategy — SUPERSEDED 2026-09-20 (owner-supplied master)

§1.1–§1.3 above describe a **generated** master (`corpus.py` -> `build_gc_fixture.py` ->
`gc-master.docx`). That route is retired for the master. The owner supplied a hand-authored
master fixture and a mapping document, and both are now committed:

```
tests/fixtures/gcformat/
  gc-master-formatting-test-fixture.docx   # the master. immutable. sha256 pinned.
  gc-formatting-test-map.md                # the manifest: spec item -> [T...] marker -> expected behaviour
  gc-degenerate.docx                       # retained: boundary/negative control, still generated
  corpus.py                                # retained, SCOPED DOWN to the degenerate generator only
```

**Why the supplied master replaces the generated one.** The generated master was python-docx's
idea of OOXML — tidier than anything the formatter meets in production. The supplied master is a
sample of what Word and Google Docs actually emit: `w:rsid` noise, theme-colour heading styles, a
complex-field TOC cached with entries whose bookmarks do not exist, and **two `w:sectPr` with
different margins**. That last one is not decoration; it exposed a live defect (§1.4c) that the
generated fixture could not have, because a generator writes one section.

It also covers more. Measured against the committed file: 39 `[T...]` markers, a real
`w:footnoteReference`, a `w:commentRangeStart`, one `w:ins` and one `w:del`, 5 hyperlinks, 3
distinct `numId`s, a first/default footer split, and a `vertAlign` pair. python-docx 1.2.0 can
build the comments and the footer split, but has **no API for footnotes and none for tracked
changes** — generating this fixture would mean hand-writing raw OOXML string literals for those
parts, i.e. a `.docx` authored in a worse editor.

**Reviewability.** A committed binary cannot be diffed in a PR. Three guards replace that, and
they are stronger than a diff:

1. `gc-formatting-test-map.md` is the reviewable artifact — the map, not the bytes, is what a
   reviewer reads.
2. The sha256 is pinned in the integrity test (`gts-atpv.37`), so changing the fixture is a
   deliberate act visible in the same commit.
3. Marker presence is asserted. If someone opens the master in Word and Word silently eats the
   tracked change or collapses the field split, the suite names the marker that vanished instead
   of scattering failures across the rule tests.

`corpus.py` keeps one job: generating **minimal single-defect** files as negative controls, where
"exactly one violation and nothing else" is a property worth guaranteeing by construction. That is
also how `gts-atpv.40` gets its proof case (a TOC-less file where `AC8-stray-size` must fire).

### 1.4a The primary format test — one document, one journey, three oracles

The primary formatting test is **against this one document**, end to end, with no Playwright:

```
    tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx   (committed, immutable)
          |
          v  clone_fixture_doc  -- Drive copy + CONVERT to a native Google Doc,
          |                        mimeType asserted (see 1.4b)
          v
    gc_format_run(dryRun:false)  -- pass 1, whole document
          |
          v  acquire_docx_by_id(clone)  -- document_export/acquire.py, already built
          |
          +--> ORACLE X1  conform.check_document(docx)          <- rule-level
          +--> ORACLE X2  golden.extract(docx) == committed golden   <- total
          |
          v
    gc_format_run(dryRun:false)  -- pass 2, same clone
          |
          +--> ORACLE X3  report says ZERO operations applied,
                          and the pass-2 export is byte-identical to pass 1
```

**X1 — rule-level, available now, needs no owner time.** `gcformat_spec.conform.check_document()`
over the exported `.docx`. The assertion is not "empty": it is "the residual violation set equals
`EXPECTED_RESIDUAL`", a named constant holding the **report-only** Tier C findings that survive
formatting by design — `rule10-bibliography-order`, `rule11-footnote-usage`,
`broken-internal-link`. The formatter reports those and deliberately does not mutate them, so a
fixture that carries them must still carry them afterwards. Everything else must be gone. Asserting
equality rather than emptiness is what stops a regression that silently *stops reporting* from
reading as a pass.

**X3 — idempotency, available now.** Two independent assertions, and both are needed. (i) the
route's own report for pass 2 lists zero applied operations — the code claims convergence; (ii)
`word/document.xml` and `word/styles.xml` from the pass-2 export are byte-identical to pass 1 — the
document agrees. (i) alone trusts the reporter; (ii) alone passes if the formatter converges while
mis-reporting.

**X2 — the golden, gated on owner approval.** The owner visually reviews the formatted clone in
Google Docs and approves it; that approved state is exported and frozen as a JSON golden. Future
runs compare against it, and future fixture extensions are landed as a reviewed golden diff.

This is the same event as **stage 5's review gate (`gts-atpv.11`)**. Wiring them together is the
point: the gate currently ends in a verdict written on a bead, which nothing can re-check. Ending
it in a committed golden turns owner approval into a machine-checkable artifact, and makes "what
the owner approved" and "what the suite asserts" the same object rather than two descriptions of
one. `gts-atpv.11` is amended accordingly, and it now runs against a clone of **this** master
rather than a real governance document — so the reviewed document and the asserted document are
also the same object.

### 1.4b The golden extractor is NOT `document_export/`

The obvious move is to build the golden with the existing Python document-extractor pipeline.
**Measured against the tree, it cannot serve.** `document_export/structure.py`'s run vocabulary is
`bold / italic / underline / strikethrough / foreground_color / background_color / link`, and its
paragraph vocabulary is `named_style / kind / label`. It carries **no font family, no font size, no
alignment, no line spacing, no paragraph spacing, no section margins, and no style definitions** —
`grep` for `rFonts|w:sz|w:jc|pgMar|spacing` across `structure.py` and `build.py` returns nothing.

Those are precisely what rules 2, 3, 4a, 4b, 5, 6, 6a, 7, 8 and 9 mutate. A golden built from that
exporter would be blind to most of the spec and would pass while the formatter did nothing. Its
schema is also frozen by ADR-0026/ADR-0029 and back-ported to `src/Procedure-Exporter.js`, so
widening it to serve a test oracle is the wrong direction.

**Decision: a new `gcformat_spec/golden.py`**, small, over the `nuuts_docx` substrate, emitting a
deterministic marker-keyed dump of exactly the properties `gc-formatting-spec.md` governs — the
`styles.xml` definitions for Normal and Heading 1-4, per-paragraph `pPr` (`pStyle/jc/spacing/numPr`),
per-run `rPr` (`rFonts/sz/szCs/b/i/color/vertAlign`), every `sectPr` (`pgMar`/`titlePg`/footer
references), and the numbering map. Keyed by `[T...]` marker, never by paragraph index, so an edit
that inserts a paragraph does not reshuffle the whole golden. `document_export/` is left alone;
what it IS reused for is `acquire_docx_by_id()`, the downloader, which is feature-neutral.

### 1.4c Defect the supplied fixture exposed — multi-section blindness

Running `conform.check_document()` against the master returns 22 violations. Conspicuously
**absent**: `rule2-margins` and every `AC8-stray-*`. Both absences are defects, not conformance.

- **`AC8-*` silent** — `gts-atpv.40`, already open at P0. The master's TOC is a complex field, not a
  `w:sdt`; `conform.front_matter_paragraph_count()` keys on `w:sdt`, finds none, and returns
  "82 of 82 paragraphs are front matter", so `check_no_stray_direct_formatting` scans an empty
  slice. `frontmatter.front_matter_end()` gets the same document right (2739). The fixture is
  correct; the checker is wrong.
- **`rule2-margins` silent** — NEW, filed this session. The master has two `w:sectPr`, one
  conformant and one not. `geometry.apply_margins` and `apply_footer_pagination` both route through
  `nuuts_docx.ooxml.replace_element`, which mutates the **first** match and returns — section 2 is
  never corrected. Independently, `conform.check_margins` reads `doc.sections[0]`, which in this
  file is the *conformant* one — so the check never fires. **Mutator and checker are independently
  single-section, they agree with each other, and they are both wrong.** Neither the generated
  master nor `gc-style-test.docx` could surface this.

A third, smaller item: the map says rule 9's `w:titlePg` is "intentionally absent". That is true of
section 1 only; section 2 already carries it and has no footer references. The map is amended, not
the fixture.

### 1.4d UI testing is deferred, and UAT grants the gate

Playwright dialog testing is **one epic with no children**, deliberately unplanned below the epic
level, and may be deferred indefinitely. Until it is automated, the owner's user-acceptance test
grants the UI gate. §3's "one UI test to start" is what that epic will contain if it is ever
picked up; nothing in §1.4a depends on it. Everything above runs without a browser.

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
  per §1.3. **With an owner validation gate after the first section — a review of the docx/corpus STRUCTURE, not of the import mechanics** (owner clarification, 2026-09-20; the import is automated, `gts-atpv.41`). `corpus.py`'s first section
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
| **3** | **Fixture corpus.** ~~`corpus.py`, `build_gc_fixture.py`, `gc-master.docx`, `MANIFEST.md`, the human import+delta pass~~ **Re-based 2026-09-20 on an owner-supplied master — see §1.4.** The committed artifacts are `gc-master-formatting-test-fixture.docx` (immutable, sha256-pinned) and `gc-formatting-test-map.md` (the manifest); `corpus.py` is scoped down to the degenerate negative-control generator. Still in stage 3: `gcFixtureDocId`, `clone_fixture_doc` + `from_fixture_doc()` (now upload-**and-convert**, mimeType asserted), and the re-scoped integrity guard. D1's owner gate is **closed by substitution** — the owner authored the structure the gate existed to review. | `gts-atpv.35` (closed), `.36` `[IMP]`, `.37` `[TST]` (re-scoped), `.44` `[FIX]` P0, `.45` `[INF]`, `.46` `[TST]`, `.47` `[TST]` | 2 |
| **4** | **Exporter-fidelity calibration** — `gts-atpv.13`, amended to calibrate against `gc-master.docx` rather than an unspecified fixture. Produces the CARRIES OVER / NEEDS NORMALIZATION / NOT APPLICABLE triage table every later assertion selects from. | `gts-atpv.13` (amend) | 3 |
| **5** | **Review gate** — `gts-atpv.11`, amended to run against a clone of the master fixture rather than a real governance document, so what the owner reviews and what the suite asserts are the same document. Freezes the AC. | `gts-atpv.11` (amend) | 3 |
| **6** | **Hardening `[TST]` beads**, each rewritten as a parameterization of §2's journey: `.4` styles+page setup, `.6` classification, `.8` format rules + cross-section non-interference, `.10` report-only, `.21` live non-dryRun, `.12` entry-point coverage + idempotency. No new harness in any of them. | `gts-atpv.4/.6/.8/.10/.12/.21` (amend) | 4, 5 |
| **7** | **UI minimum. DEFERRED INDEFINITELY (owner, 2026-09-20).** One epic with **no children** — `gts-atpv.48`. Owner UAT grants the UI gate until it is automated; it may never be. Nothing in stages 3–6 depends on it, since the whole format feature is exercised without a browser (§1.4a). `gts-atpv.19`/`.30` are **not** re-parented — their durable invariants stay asserted route-side where they are cheap. | `gts-atpv.48` (epic, empty) | — |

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
closed `regression=pending`. Twin `gts-atpv.34` is **also closed** — see its own entry below.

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

**Stage 2 twin — `gts-atpv.34`. DONE.** Closed `regression=pending`. The seam is now *enforced*
rather than asserted once: an AST scan over every `.py` under `gcformat_spec/`, found by `rglob`, so
a module added later is covered without editing the test. Proven-to-fail discharged via the
freeze-then-read sequence with an auditable marker (file sha256 + a non-destructive `git stash
create`), and the margin mutation was made on the *transform* side rather than on the checker's own
constant — a genuine divergence, not a circular self-check.

*What it proved, including what did not work:* the real find was not in the split at all.
`tests/test_format_document.py` carried only `no_live_session`, so `conftest.py`'s
total-by-construction rule stamped it `feature_action` — the GC Format acceptance test was invisible
to `pnpm run test:regression:format`, i.e. **this bead's own targeted gate could never have run the
module it was about**. Stage 1's hand-applied marker pass missed it. Now `[no_live_session,
feature_format]`; the format tier collects 3 tests from this file where it previously collected 0.
Worth checking whether any other format-side module has the same hole. One gap the AC did not catch,
recorded on the bead rather than silently fixed (the assertions are frozen and the marker is the
audit trail): two `"Times New Roman"` literals remain where `styles.FONT` exists. AC1 said *"no
literal point value"* — naming a **type** when it meant a **provenance**: no spec value may be
restated in a test the oracle already defines. Future `[TST]` AC on this epic should be worded as the
provenance rule, which also catches fonts, twips, style ids and colors.

**Stage 3 — `gts-atpv.35`. FIRST SECTION BUILT; STOPPED AT D1'S OWNER GATE. AWAITING OWNER VERDICT.**
Seven artifacts in the working tree, uncommitted: `tests/fixtures/gcformat/{corpus.py, oxml.py,
__init__.py, gc-master.docx, gc-degenerate.docx, MANIFEST.md}`, `scripts/build_gc_fixture.py`, plus a
`gcFixtureDocId` subsection in `docs/OPERATIONS.md`. The master Doc id is committed nowhere. Exactly
one section (FX-06) plus the degenerate row; no second section authored.

*Design decisions taken before building* (recorded in full on the bead): the plan's illustrative
`rules=("8a",)` **does not work** — `conform.py`'s Violation ids are their own namespace
(`rule2-margins`, `AC8-stray-size`, `D4-style-font`…) with no mechanical mapping onto the spec's
prose rule numbers, and the bead's own design question said a hand-maintained lookup table means the
shape is wrong. So `pre`/`expect` hold **conform Violation ids** (identity mapping) and the spec rule
number moved to a documentation-only `spec=` field. `expect` holds violation ids, never property
values, which is what makes a point literal structurally impossible in `corpus.py` — there is no
field one would fit in. FX-06 was chosen first because **its marker is itself a heading**, so the
formatting pass rewrites the very paragraph the addressing scheme resolves against.

*What it proved, including what did not work — the gate earned its keep, but not where expected.*
The shape came back **sound**: eight fields sufficed, the identity mapping held, marker-based
addressing survived, and FX-06's human-delta list measured out empty exactly as predicted. What the
gate caught instead was worse and better: **`check_document()` silently scans nothing on any
TOC-less document.** `front_matter_paragraph_count()` counts paragraphs before the first `<w:sdt>`;
with zero `<w:sdt>` the flag never flips, so *every* paragraph is counted as front matter and
`doc.paragraphs[count:]` is empty. Measured on the built master: 2 paragraphs, 2 counted as front
matter, 0 scanned, `check_document() -> []` — against a file demonstrably carrying a 13pt direct run
size. It contradicts the spec (*"a document with no TOC field has no front matter to exclude"*), its
sibling `front_matter_end()` (which correctly returns 0 on the same file), and **its own docstring's
explicit claim that the two agree**. Pre-existing since `41d47d2`, invisible because
`gc-style-test.docx` — the only fixture ever asserted against — has a TOC. Filed as **`gts-atpv.40`,
P0**, blocking `gts-atpv.37` and `.13`. This is the vacuous-pass class the Backstop rules exist to
prevent: every section's `pre` violations would have been "confirmed" by a checker looking at an
empty slice, and the integrity guard would have gone green on a fixture carrying no violations at
all. Twenty sections first, and that arrives as twenty rows of false confidence.

*Designer rulings on the two questions the builder correctly refused to decide:* no ninth
`addressing` field — `marker=None` alone is the document-scoped signal, and encoding it twice
creates a state where the two can disagree. And **do not reorder the corpus**: the builder inferred
that FX-FRONT might need to go first so a TOC exists and `pre` violations become visible, but that
designs the corpus around a defect. `gts-atpv.40` is bounded; once it lands the constraint vanishes
and Q5's rationale is untouched. A workaround baked into fixture structure outlives the bug and is
never unwound.

**Stages 4–7 — NOT STARTED, fully beaded.** `.36` (GAS `clone_fixture_doc` + `from_fixture_doc()`),
`.37` (integrity guard, now blocked on `.40` and `.39`), `.38` (stage 7 UI minimum). Stages 4/5/6 are
amendments on existing beads: `.13` recalibrated onto `gc-master.docx`, `.11` re-pointed at a master
clone, and `.4/.6/.8/.10/.12/.21` rewritten as parameterizations of §2's journey shape. Two beads
filed this session that the plan did not anticipate: **`gts-atpv.39`** (Violations carry no location,
so per-section attribution on a single multi-section master is unexpressible — both the integrity
guard and the preservation guard depend on it) and **`gts-atpv.40`** above.

**Fixture deployment is automated and live — `gts-atpv.41`. DONE**, closed `regression=pending`, on
TEST v0.2.5.78. `import_fixture_docx` (gate `testToken`) converts committed `.docx` bytes to a
**native** Google Doc via **Drive v3**, verifies its own output's mimeType and throws a named
`FixtureDocxConversionError` otherwise, and lands the file in the shared-drive TEST folder.
`python scripts/import_gc_fixture.py` stands the fixture up from a clean checkout with no human
step. `gcFixtureDocId` is now an **optional cache**, not required environment state. No twin
`[TST]` — owner decision: it is test tooling, and the mimeType check lives inside the route where it
cannot be skipped.

*What it proved, including what did not work — two defects found in review, after the bead reported
green.* (1) The route defaulted its target folder to **Drive root** and then trashes every file
there matching the fixture name; running as `USER_DEPLOYING` against a real Drive, that could trash
an unrelated personal file. Now defaults to `TEST_SHEET_ID`'s parent and **refuses with a named
error** rather than falling back somewhere it would sweep by filename. (2) Fixing that immediately
exposed a second bug: `drive.files.create failed with error: File not found: <folderId>` — the id
named is the **parent**, not the file. The TEST folder is on a **Shared Drive**, which `DriveApp`
resolves transparently but Drive v3 rejects without `supportsAllDrives: true`. Fixed on both
`Files.create` and `Files.get`.

The lesson is the one worth carrying: the original live verification passed *because* it wrote to
Drive root — a personal-drive location where the flag is not needed — so "verified live" was only as
strong as the environment it was verified against, and the route would have failed the first time it
was pointed at the real folder. **Second instance this session**, after `gts-atpv.40`'s checker
looking correct because the only fixture ever asserted against had a TOC. Both were convenience
defaults standing in for the real case.

**Next step, specific enough to start cold:** the owner's D1 verdict on the **corpus/docx structure**
(not the import — that is automated now). `python scripts/import_gc_fixture.py` stands up
`gc-master.docx`; the current instance is `1WNq9PiS_gCeKdygnmtyWLtdOLLYA32yuhmMmObAl57I`, whose first
paragraph reads "Northlake Policy 60: SEC FX-06 heading classification precedence". Review that
against `gc-style-test.docx`. On **approve**: land `gts-atpv.40` (worth landing on its own merits —
it silences AC8 on every TOC-less document, corpus or not), re-run `check_document()` against
`gc-master.docx` to confirm `AC8-stray-size` now fires, then author the remaining sections. On
**reshape**: revise `corpus.py`'s field set and re-gate after one section.

*Litter awaiting an owner call:* two fixture Docs were created in the owner's Drive **root** during
the pre-fix verification (one trashed, one live — `1gwGgLBX4Y4fAPa45TmkXqyxTX7yCMfxnyutWGm2Q1E0`).
The corrected route's cleanup is scoped to the TEST folder and will not reach them.

**Standing blocker:** `gts-bvap` — Axiom ingest has returned 403 since 2026-09-17. Root cause
isolated: the `axiomToken` credential itself is dead (it fails identically from a local shell, so
redeploying will not help). Awaiting owner token rotation. Until it clears, assert on route
responses and exported document state, never on a log event.

---

### Stage 3 — fixture corpus. RESTARTED AND RE-BASED on an owner-supplied master, 2026-09-20.

**Status in plain language.** The fixture question is settled and the artifacts are in the repo.
The generated master is retired; the master is now a hand-authored `.docx` the owner supplied,
committed alongside a mapping document that says what every marker in it is for. The primary
formatting test is a single journey over that one document with three oracles, and it needs no
browser. Two defects block it from being honest, both now filed. UI automation is deferred to an
epic with no children, with owner UAT granting the gate meanwhile.

**Committed this session:**

```
tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx   41651 B, sha256 5d04081a…4d9f9
tests/fixtures/gcformat/gc-formatting-test-map.md                the manifest, + a corrections section
knowledge-base/staging/gcformat-test-plan.md §1.4                this decision and its reasoning
```

**What was done and what it proved.**

Ran `conform.check_document()` against the supplied master. It returns **22 violations** —
`D4-style-font`/`-size`/`-bold`/`-alignment` across Normal and Heading 1–4 (the styles are Arial and
the headings are RIGHT-aligned), `rule8-paragraph-spacing`, `rule10-bibliography-order` (Zulu before
Adams), `rule11-footnote-usage`, and `broken-internal-link` for `fixture_missing_target`. Rule 11a
behaves exactly as specified: the valid target passes, and the TOC's cached `_TocFixtureMissing*`
entries are correctly excluded as front matter.

**Two things that should have been in that list were not, and both are defects:**

- `rule2-margins` — **`gts-atpv.44`, new, P0.** The master has two `w:sectPr`, one conformant and
  one not. `replace_element` mutates the first match and returns, so section 2's margins are never
  corrected; `check_margins` reads `doc.sections[0]`, which here is the *conformant* section, so the
  check never fires. Mutator and checker are independently single-section, they agree with each
  other, and both are wrong. **Neither the generated master nor `gc-style-test.docx` could have
  surfaced this** — a generator writes one section.
- every `AC8-stray-*` — **`gts-atpv.40`, already open, P0.** The master's TOC is a complex field, not
  a `w:sdt`. `front_matter_paragraph_count` keys on `w:sdt`, finds none, and reports 82 of 82
  paragraphs as front matter, so the stray-formatting scan walks an empty slice.
  `frontmatter.front_matter_end()` gets the same document right (2739). The fixture is correct; the
  checker is wrong.

**What did not work / what was corrected.**

- A first pass claimed python-docx 1.2.0 could not build comments or the first-page footer split.
  Measured against the venv: it can — `Document.add_comment`, `Section.different_first_page_header_footer`,
  `Section.first_page_footer` all exist. The genuine gaps are **footnotes** (no API anywhere) and
  **tracked changes** (`w:ins`/`w:del`, no API). The generation-vs-commit argument does not rest on
  that gap anyway; it rests on the fixture's value being that it is real Word output.
- The obvious plan for the golden — reuse `document_export/` — **does not work**, and this is the
  finding most likely to be re-derived by a later session if it is not written down. That pipeline's
  run vocabulary is bold/italic/underline/strike/colour/link and its paragraph vocabulary is
  named_style/kind/label. It carries **no font family, size, alignment, line spacing, paragraph
  spacing, section margins or style definitions** — the properties nine of the rules mutate. A golden
  built from it would pass while the formatter did nothing. Hence `gts-atpv.45`, a new narrow
  `gcformat_spec/golden.py`. `document_export`'s **downloader** (`acquire_docx_by_id`) is still
  reused and is feature-neutral.

**Beads.** `gts-atpv.35` closed by substitution. New: `.44` (multi-section defect, P0), `.45`
(golden extractor), `.46` (primary test: X1 + idempotency), `.47` (X2 golden), `.48` (deferred UI
epic, no children). Amended: `.37` (integrity guard now asserts sha256 + marker presence + the
pre-format 22-violation baseline, against the clone as well as the local file), `.36`
(clone_fixture_doc must upload-and-**convert** and assert the resulting mimeType — see the
Office-editing-mode trap), `.11` (review gate now runs against a master clone and its output
artifact is the golden), `.12` (idempotency moved out to `.46`; entry-point coverage remains).

**Next step, specific enough to start cold.** Land `gts-atpv.44` and `gts-atpv.40` — both are P0,
both are Python-side only, neither needs a deploy, and until both land `EXPECTED_RESIDUAL` in
`gts-atpv.46` would be freezing two defects as expected behaviour. `.44` first: add an all-matches
mode to `replace_element` (leave the single-match default alone — six oracle-side modules import it)
and make `check_margins` iterate `doc.sections`. Prove it by re-running `check_document()` on the
committed master and watching `rule2-margins` appear for section 2. Then `gts-atpv.36` unblocks the
clone route, and `.46` becomes the first end-to-end run.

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
