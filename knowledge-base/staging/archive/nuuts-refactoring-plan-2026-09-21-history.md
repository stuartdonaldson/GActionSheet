> **ARCHIVED 2026-09-21 — superseded by `knowledge-base/staging/nuuts-refactoring-plan.md`.**
> This is the last revision of the plan that carried its decision history inline: stacked
> `AMENDED`/`SUPERSEDED` blockquotes, struck-through clauses, and rejected options left standing so
> the cost accepted stayed visible. All of that is preserved here verbatim and nowhere else.
> The live plan states only the current position. **Read this file when you need to know *why* a
> decision reads the way it does, or what was rejected and at what cost — never to find out what
> to do next.**

---

# NUUTS refactoring plan (staged)

**Status:** §6's decisions answered by the owner 2026-09-20 — **D7 = Option B (greenfield
`NUUTS-Shell`, reusing the existing GCP project)**, which restructures §7. Ready to bead.
**2026-09-21:** the stage-3 gate on Phase 1 is lifted (superseding blockquote in §7) and a
**standards baseline** (§10) is now a precondition for every NUUTS repo, applied retroactively to
`NUUTS-Shell`.

**Scope.** Split this app into the features of the Northlake UU Tool Suite — **Action Item**,
**Format**, **Export**, and whatever follows — so each can be developed, tested and tracked in
parallel, while the user still installs **one** Marketplace add-on.

**Companion:** `knowledge-base/staging/gcformat-test-plan.md` (the GC Format test strategy). It
needs Phase 0 of this plan for the `feature_format` marker, and — since D7 = Option B — Phase S for
the `nuuts_docx/` half of its stage 2, which is now a cross-repo move. In the other direction, D6
makes Format the first feature extracted, so this plan's Phase 4 needs *its* stages 2 and 6. The
dependency runs both ways; neither plan is optional to the other.

**This plan does not start from zero.** `knowledge-base/staging/suite-composition.md` (staged plan,
15 beads, stage 0 closed 2026-08-27) and `docs/suite-composition-deployment.md` (DRAFT alignment
artifact) already designed most of the mechanism, for one sub-app. §2 states exactly what carries
over and what this plan adds.

---

## 1. The constraint, stated plainly

One Apps Script project, one manifest, one `/exec` URL, one version counter, one add-on install.
That is forced: Format and Action Item both need Docs add-on surfaces, and a Marketplace add-on is
one pinned script project (ADR-0030; ADR-0007 single-script dual-deployment). Three separate
Marketplace add-ons would mean three installs, three OAuth consents and three Application
Configuration bumps per surface change.

So "separate apps" cannot mean separate deployments. It means **separate sources, composed at deploy
time into one script project** — which is exactly what the owner described, and exactly what
`docs/suite-composition-deployment.md` Part B calls **model ③, split repo copied at deploy**.

```
NUUTS-Shell (this repo, renamed in role)          Feature repos — parallel development
  core src/  · WebApp shell · auth · GasLogger      NUUTS-ActionItem/gas/AIT_*.js
  registry · route table · menu registry            NUUTS-Format/gas/FMT_*.js
  manage-deployments.js · composer                  NUUTS-Export/gas/EXP_*.js
  appsscript.json (core)                            each + manifest.fragment.json + plugin.js
            \                                      /
             \--- compose into build/ -----------/
                          |
                   clasp push build/
                          |
             ONE Apps Script project · ONE add-on
```

---

## 2. What carries over from the prior work, and what is new

**Carries over unchanged** (already designed, already beaded — re-use, do not re-derive):

| From | What |
|---|---|
| `suite-composition-deployment.md` §A.3 | The 12-step deploy sequence with compose (step 4) and assert (step 5) as `gas-deploy` **`prePush`** hooks — a documented slot, not new machinery |
| §A.3 step 4 | Compose = wipe `build/` · copy core · copy each sub-app flat · merge `appsscript.json` fragments (union-dedup scopes/whitelist/services, append `universalActions`) |
| §A.3 step 5 | Assert = every file traces to a known source · no filename collisions · every `runFunction` resolves · every declared sub-app contributed |
| §A.6 | **Function prefixes are a correctness requirement, not style** — GAS has one flat global namespace. The six *string-bound* name sites across four binding kinds (manifest `runFunction`, `addItem` callback, `setFunctionName`, `google.script.run.<name>`) are the real risk: each fails at runtime, for a user, and `clasp push` validates none of them |
| §A.5 | Route table: each route a record with `action` · `gate` · `handler` · `owner`, replacing gate-by-statement-order |
| `suite-composition.md` stages 1–7 | plugin contract + ADR · composer · namespace · route registry · menu registry · plugin registration · sub-app test surface |
| ADR-0011 | NUTS/NUUTS naming and the single shared chip-URL namespace with `c=`-param dispatch — already suite-shaped, nothing to change |

**New in this plan** — the four things the prior work does not cover:

1. **N features, not one sub-app.** The prior plan's subject is the exporter. Format and Action Item
   are not mentioned. Every stage generalizes, but the beads name the exporter specifically.
2. **The core/Action-Item cut, which is a genuinely new and harder cut.** The exporter was *measured*
   independent (2026-08-27: zero references to `ACT-`, `AI-N`, `TrackerTable`, `actionRow`; one
   inbound dependency, `GasLogger`). **No such measurement exists for Action Item versus core**,
   because today they are the same thing — `SyncManager.js`, `TrackerTable.js`, the chip grammar and
   `WebApp.js` are simultaneously "the shell" and "the Action Item feature". Deciding where that line
   falls is this plan's central piece of work, and §3 makes it a measurement bead, not an estimate.
3. **Per-feature DEV deploy targets** — see §4. This, not the repo boundary, is what actually
   unblocks parallel development.
4. **Per-feature test suites and regression entry points** — §5.

**Resolves** `gts-ddhb` (stage 8 `module-decision`, `human`): the owner has now stated the model. §6
D1 records it formally rather than leaving the bead open.

---

## 3. The core/feature line

Three features and a shell. What belongs in the shell is anything **two features would otherwise
each need a copy of**:

| Layer | Contents |
|---|---|
| **Shell** (this repo) | `doGet`/`doPost` and the route table · auth gates and `_authorizeDocWrite` · `GasLogger` · `Version.js` and the stamper · `Util.js`/`Constants.js`/`GlobalId.js` · the registry · `AccessControl.js` · team/portal identity · the composer and deploy pipeline · `appsscript.json` core |
| **Action Item** | `SyncManager.js` · `TrackerTable.js` · `AdminDocScan.js` · `ActionToken.js` · `ActionSnapshot.js` · `ArchiveManager.js` · `PortableText.js` · `SheetSetup.js` · `WriteGuard.js` · `VerifySync.js` · `TriggerManager.js` · `EditorAddonCard.js` · `WorkspaceAddonCard.js` · `MenuHandler.js` · action token grammar · sidebar · the Actions sheet model · **plus the 37 Action-Item definitions resident in `WebApp.js`** (see below) |
| **Format** | `GcFormat.js` · `GcFormatRules.js` · `GcFormatDialog.html` · `static-portal/src/gcformat.html` |
| **Export** | `Procedure-Exporter.js` · `ExportFolderMap.js` · `ExportProgressDialog.html` |

The Format and Export columns are already nearly clean cuts — Format is new code written under
ADR-0030, and Export was measured. **Action Item is not**, and the honest statement is that the
Action Item / shell line is currently unknown, not merely unwritten.

**So the first bead of Phase 2 is a measurement**, on the exact model of the exporter measurement
that made the prior plan credible: for each candidate Action Item file, count inbound references
from shell files and outbound references to shell symbols, and list every one that is genuinely
bidirectional. Those bidirectional cases are the real work; everything else is a file move. **Do not
plan the Action Item extraction before that number exists.** That number now exists: see
`knowledge-base/staging/nuuts-phase2-measurement.md` (`gts-lrss`).

**What the measurement changed about this table (2026-09-21, `gts-lrss`).** Two corrections; the
table above already carries the first.

1. **`WebApp.js` is not a thin route table, and the Shell row was wrong to imply it.** Of its 91
   top-level definitions, **37 are Action-Item business logic** — Actions-sheet row read/write/patch
   helpers, Actions-sheet field constants, team-view rendering. Files across the tree call directly
   into them (`_readTeamActions`, `_editActionRowCore`, `_patchActionStatusCore`,
   `_findSheetActionsForDoc`, `_extractDocIdFromString`), not into the seven canonical shell files.
   **Phase 6 must split `WebApp.js`, not merely relocate the Action Item row's files.** That is a
   materially larger cut than this section assumed when it was written.
2. **Five files have no resting place under this table as written:** `TeamListing.js`, `TeamSync.js`,
   `TeamActionWrite.js`, `DocView.js`, `Admin.js`. The Shell row claims "team/portal identity", but
   identity resolution actually lives in `AccessControl.js` (already Shell); what these five files
   do is list, sync and edit Actions-sheet rows for a team — Actions-sheet-model behaviour, i.e.
   Action Item. They measured bidirectional. **Classification is open and is Phase 6's to decide**;
   they are deliberately left out of both rows rather than guessed into one.

Bidirectional cases, comment-stripped (in/out): `SyncManager.js` 37/97 — the largest and most
entangled, with shell files calling its *helper*-level functions (`isResolved`, `syncDocument`,
`getStatusDisplay`, `_readDocDataRow(s)`, `_walkFolderForTeam`) rather than one entry point ·
`EditorAddonCard.js` 3/60 · `AdminDocScan.js` 4/30, mostly clean route-table dispatch ·
`TrackerTable.js` 9/16 · `ActionSnapshot.js` 10/4. Raw-text counts run far higher (e.g.
`SyncManager.js` 86 inbound) because this codebase's comments name the functions they
cross-reference; the comment-stripped figures are the real ones.

---

## 4. What actually unblocks parallel development

The repo boundary is not the bottleneck. **The single shared TEST deployment is.** Two developers
working on two features today both `pnpm run deploy:test` into the same script project and overwrite
each other's build; the suite then runs against whichever landed last.

The fix is **per-feature DEV targets**: a DEV script project per feature, deployed with the existing
`manage-deployments.js --deploy-dev` path, composing shell + that one feature (+ any feature it
genuinely depends on). A feature's own suite runs against its own DEV `/exec` URL; TEST becomes the
integration target that the composed whole is promoted into.

This also closes a documented methodology problem. Project `CLAUDE.md` §"Proven-to-fail vs.
no-shared-context collision" (`gts-tz3j`, decided 2026-09-02) records that an `[IMP]` bead's
close-time deploy to the single shared TEST target can make the pre-change build unreachable, so
PROVEN-TO-FAIL has to be discharged by structural review instead of a live red run. That resolution
explicitly names the untried alternative: *"still untried for this purpose: an isolated DEV target
via `--deploy-dev`"*. Per-feature DEV targets make that alternative routine, and the structural-review
substitute goes back to being the exception it was meant to be.

Cost is honest and small: one extra script project per feature, and `local.settings.json` grows a
`devTargets` map. The composer already has to select which sub-apps contribute; a DEV target is that
selection with a shorter list.

---

## 5. Test-suite partition

**Markers** in `pyproject.toml`, orthogonal to the existing `no_live_session`/`live` tier markers —
feature is *what*, tier is *how expensive*:

| Marker | Meaning |
|---|---|
| `feature_format` | GC Format |
| `feature_action` | Action Item sync — today's bulk of the suite |
| `feature_export` | Document export — **not created in Phase 0.** The three export test files stay under the `doc_export_wip` exclusion until Phase 5 moves them; this marker and its two entry points are created there, with them (§6a) |
| `ui` | drives a browser; excluded by default from every feature regression |

Assignment is **total by construction**, on the model `H3` already uses for tiers: `tests/conftest.py`
stamps `feature_action` on anything unmarked **that does not carry a named exclusion marker** (§6a),
so a new file defaults into the largest existing suite
rather than into nothing.

**Entry points:**

```
test:regression:format      = -m "feature_format and not ui"
test:regression:format-ui   = -m "feature_format and ui"
test:regression:action      = -m "feature_action and not ui"
test:regression:action-ui   = -m "feature_action and ui"
test:regression             = the maintained non-ui suites, tier-gated exactly as today

# created at Phase 5, with the tests they select (§6a):
# test:regression:export    = -m "feature_export and not ui"
# test:regression:export-ui = -m "feature_export and ui"
```

`test:regression` stays the composing parent, so `H13`'s "one regression entry point" guarantee
survives and the feature scripts are documented subset selectors rather than an amendment to it.
`docs/atdd/harness-design.md` §9a's `H13` and `H1` rows get one sentence each recording this.

**The UI-excluded note is derived, never hardcoded** — a `pytest_report_header` hook counts the
`ui`-marked items the current `-m` expression deselected:

```
UI EXCLUDED: 4 feature_format ui test(s) not run. Run `pnpm run test:regression:format-ui` to cover them.
```

A hardcoded banner keeps printing after the last UI test is deleted and says nothing when someone
forgets to mark a new one.

This phase moves no source. It is additive, reversible, and every existing test keeps running —
which is why it goes first.

---

## 6. Decisions

- **D1 — module model.** Adopt **③ split repo, copied at deploy** (the owner's stated shape), *with
  its one real defect closed*: model ③ records nowhere which revision of a feature is live —
  `?cmd=version` reports only the shell's number, and the deployed feature is whatever happened to
  be in the sibling working tree. **Close it by stamping each contributing sub-app's git SHA and
  dirty-flag into the deployment ledger and the `?cmd=version` payload**, as part of compose step
  4.3. That is a few lines in the composer and the stamper, and it buys back the single property
  model ② (pinned library dep) was preferred for. Model ② remains a one-function change to the
  composer's read path if the two-repo edit loop later proves worse than the pinning discipline.
  **DECIDED (owner, 2026-09-20): adopt ③ with the provenance stamp.** The stamp is approved on the
  condition it integrates into each feature's deployment rather than being a separate step. Dirty
  feature tree: **warn for `--deploy-test` and `--deploy-dev`, fail for `--deploy-prod`** — DEV is
  explicitly included in the permitted set, since a per-feature DEV target exists precisely to run
  uncommitted work and blocking it there would defeat the target's purpose.
- **D2 — prefixes. DECIDED (owner, 2026-09-17): `FMT_` Format · `AIT_` Action Item Tracker ·
  `EXP_` Exporter.** File prefixes match the function prefixes, so `build/` collisions are
  impossible by inspection. **Consequence to action before Phase 1 runs:** `EXP_` supersedes the
  previously-proposed `GDX_`, which is written into `gts-hcic`'s AC (81 functions, six string-bound
  sites, and the `GDX_EXPORT_ROOT_FOLDER_ID` Script Property), `docs/suite-composition-deployment.md`
  §A.6 and its Part B diagram. A one-word amendment while the bead is open; an expensive second
  rename pass if it runs first.
- **D3 — repo/shell naming. DECIDED (owner, 2026-09-17): yes** — the repo's *role* is renamed to the
  shell in documentation, and `ADR-0011` is **amended** (not superseded) to record that
  `GActionSheet` denotes the shell rather than the action tool once `AIT_` moves out. **Explicitly
  not in that yes:** no git remote rename, no `scriptId` change, no `package.json` `name` change, no
  published add-on rename. Blast radius if that ever changes: 312 occurrences of the string across
  92 files, plus the `gts-` bead prefix, the GitHub remote and `.clasp.json`. Confirm this reading
  if it was meant differently.
- **D4 — Export re-entry. DECIDED (owner, 2026-09-17): deferred to Phase 5, as a general rule about
  excluded test sets.** See §6a.
- **D5 — Python packages. DECIDED (owner, 2026-09-20): approved** — `nuuts_docx/` is extracted as a
  fourth, shell-owned home before either feature's Python moves. See §6b for the measured dependency
  chain that forces it. ~~**Consequence of D7 = B:** the extraction is now *cross-repo* —
  `nuuts_docx/` is created in the new `NUUTS-Shell` repo, not in this tree. The GC Format test plan's
  stage 2 splits in two as a result: the POC split and `gcformat_spec/` rename stay in-tree and are
  unblocked; the substrate move waits on Phase 0's repo existing.~~ **Superseded (owner,
  2026-09-20):** `nuuts_docx/` is created **in-tree now**, holding `ooxml.py` + `package.py`, because
  §6b's measurement turned out to have missed `ooxml.py` and archiving it would have broken the GC
  Format plan's stage-2 seam assertion. Phase S relocates the directory rather than extracting it.
  Stage 2 is no longer split and is not blocked on any NUUTS phase. See §6b.
- **D6 — extraction order. DECIDED (owner, 2026-09-17): Format → Export → Action Item.** Format
  first, as the feature whose contract is freshest and whose boundary was drawn under ADR-0030
  rather than discovered. See §6c for what that costs and what it buys against the
  measured-independence argument that previously put Export first.
- **D7 — extraction strategy. DECIDED (owner, 2026-09-20): Option B — greenfield `NUUTS-Shell`,
  reusing the existing GCP project.** This is against §6d's recommendation; §6d's analysis is left
  standing unedited so the cost that was accepted stays visible rather than being quietly rewritten
  as agreement. What the decision changes, and one thing it retires:

  **Changes (all reflected in §7):** Phases 0–3 become work in the *new* repo, with this tree frozen
  except for bug fixes. §8's tag becomes a single whole-system `nuuts-baseline` rather than one per
  feature. A cutover phase appears that Option A did not need. Per-feature DEV targets become the
  *only* way to run anything until cutover, rather than an improvement on a working TEST target —
  which raises Phase 3 from "parallelism enabler" to "critical path".

  **Retired, partially:** §6d's table lists "new add-on install and re-consent" as a B cost. Reusing
  the existing GCP project retires most of it — binding the new script project to the same standard
  GCP project preserves the OAuth consent screen, OAuth client and API enablement, so the scopes users
  have already granted are unchanged. What still changes is the script project that the Marketplace
  listing's deployment points at. **This is asserted, not verified**, and it is the one thing that
  could make B materially more expensive than it looks — ~~so Phase 0 carries a spike to establish the
  listing-update path end to end before anything depends on it (`gts-cxgk`)~~. The owner's note that
  "we will need to update the project info in GCP when we have it" is the same item from the other
  side.

  **Spike rejected by the owner 2026-09-20** (`gts-cxgk` closed). We proceed directly and work around
  continuity problems if they appear. The assertion above therefore stays unverified all the way to
  Phase C, and D7 has no reopen trigger. If the listing repoint turns out to force re-consent or a
  new OAuth client, that is discovered at cutover with the shell repo already built — the cost is
  real but was accepted knowingly, in exchange for not spending owner time on research up front.

### 6a. Context for D4 — Export's re-entry into the suite

**What is excluded today.** Three files, 117 tests, isolated both physically (`tests/doc_export_wip/`,
`--ignore`d) and by marker (`doc_export_wip`) — belt and suspenders, by `gts-oi33`'s design (closed
2026-09-05).

| File | Tests | Median cost per run | Tier |
|---|---|---|---|
| `test_document_export.py` | 22 | **390s** | live |
| `test_export_dialog.py` | 5 | **220s** | live |
| `test_document_export_harness.py` | 90 | **~60s** | offline but `slow` — spawns a CLI subprocess per test |

≈ **11 minutes** per full export run. (Medians over the per-run totals in
`test-results/duration-log.jsonl`.)

**Why it was excluded**, in `gts-oi33`'s own words: export is "active WIP tracked toward a
sub-app/sub-project factor-out (`gts-6zed`/`gts-hcic`/`gts-odpk`)" and should not "block or noise up
the standard regression cycle … while the feature and its eventual repo split are in flight."

**DECIDED (owner, 2026-09-17), as a general rule and not only for export:**

> **An excluded test set stays excluded until the plan that refactors its subject actually
> refactors it. The tests belong where they end up; the exclusion question is readdressed there,
> and nowhere earlier.**

So `doc_export_wip` is left exactly as it is. Phase 0 does **not** classify the three files, does
**not** create `test:regression:export`/`:export-ui`, and does **not** retire the marker. All of
that happens inside Phase 5, as part of moving the tests to their home — at which point "should
these run in the suite?" is a question about a suite that exists, an owner who exists, and a
baseline someone is about to establish anyway.

**Why this is the better rule** (recorded because my earlier recommendation was the opposite):
classifying a file into a feature suite is a claim about where it lands, and for an unextracted
feature that claim is a guess. Making it early creates a second source of truth about the partition
— one in the markers, one in the plan — that has to be kept in agreement across every intervening
phase for no benefit, since nothing runs the suite in the meantime. Deferring costs one clause at
Phase 4 and removes the drift surface entirely.

**Consequence for §5's total-by-construction rule** — this is the part that has to be built
correctly, or the rule quietly breaks: `tests/conftest.py`'s default stamp must **skip any item
carrying a named exclusion marker**, rather than sweeping it into `feature_action`. The invariant is
restated as: *every collected test either carries a feature marker, or carries a named exclusion
marker with a tracking bead.* An excluded file that silently reads as `feature_action` would be the
exact mislabelling this decision exists to avoid.

**The baseline question is deferred with the tests, not answered now.** Whether the 117 excluded
tests are still green (nothing has run them since 2026-09-05) is Phase 5's first measurement, not
Phase 0's. It is real debt of unknown size; it is just not debt anyone can act on before the
extraction that owns it. Note that D6 moves Export from second to third position overall, so this
debt now sits unmeasured for one phase longer — the rule that defers it is unchanged, the wait is
not. If that wait is judged too long, the baseline run is separable from the extraction and can be
taken as a standalone `[INF]` at any point; it is only the *classification* that has to wait.

### 6b. Context for D5 — where the Python packages live

**The decisive fact is that the dependency chain already runs the wrong way.** Measured 2026-09-17:

```
document_format/  ──imports──>  document_export/
  transform.py  -> document_export.package (DocxPackage, PackageError)
  ooxml.py      -> document_export.package (NS)
  cli.py        -> document_export.acquire

document_export/acquire.py ──imports──> tests/helpers/download.py
                                          -> scn.session.resolve_auth_file
                                          -> tests/helpers/auth_probe
                                          -> playwright (lazy)
```

So **Format's Python depends on Export's Python, which depends on the Action-Item test harness.** The
GC Format test plan's journey inherits both, because it verifies through
`document_export/acquire.py:acquire_docx_by_id`.

Moving each package with its feature would therefore create exactly the cross-repo dependency this
plan exists to avoid: `NUUTS-Format` depending on `NUUTS-Export` depending on `NUUTS-Shell`'s test
helpers.

**Recommendation — a fourth home, extracted before either feature's Python moves.** The shared
substrate is small and is infrastructure neither feature owns:

| Moves to a shell-owned package (`nuuts_docx/`) | Stays with its feature |
|---|---|
| `document_export/package.py` — `DocxPackage`, `PackageError`, `NS` (the OOXML reader both use) | `document_export/` — `schema.py`, `build.py`, `structure.py`, `revisions.py`, `comments.py`, `images.py`, `cli.py` → **Export** |
| **`document_format/ooxml.py`** — `wtag`, `rattr`, `FragmentNotFound`, `replace_element`, `for_each_element`, `remove_elements`. **Added 2026-09-20; see below.** | `gcformat_spec/` (post-split, see the GC Format test plan §5) → **Format** |
| `document_export/acquire.py` + `tests/helpers/download.py` — the authenticated Drive→`.docx` downloader. **Deferred — not moved in stage 2** (see below). | |

**Missing row, found 2026-09-20: `document_format/ooxml.py`.** The measurement above traced
**cross-package** imports and therefore could not see an **intra-package** one. `ooxml.py` carries
zero GC rule logic and is imported by six oracle-side modules (`styles`, `classify`, `geometry`,
`strip`, `lists`, `frontmatter`), and it imports `NS` from `document_export.package`. It is
substrate, in exactly the sense this section defines — the GC Format plan's §5 had assigned it to
the archive half, which would have made that plan's stage-2 seam assertion unsatisfiable.

**Owner decision 2026-09-20 — `nuuts_docx/` is created IN-TREE NOW**, not at Phase S. It holds
`ooxml.py` and `package.py`. This supersedes D5's "Consequence of D7 = B" clause below: the
substrate extraction is no longer cross-repo and no longer waits on the shell repo. **Phase S's
job becomes `git mv nuuts_docx/` into `NUUTS-Shell`** — a relocation, not an extraction — and the
dependency graph is correct from day one instead of at cutover.

**Scope bound, deliberate:** only `ooxml.py` and `package.py` move now. `acquire.py` +
`tests/helpers/download.py` stay put — their move is about cross-repo dependency direction (a
Phase 4/5 concern) and would drag the `scn.session`/playwright chain along with it. It is not
needed to make the stage-2 seam hold.

After that extraction each feature's Python depends only on the shell, which is the same shape as its
GAS source — one rule, not two.

**Sequencing:** this extraction belongs in the GC Format test plan's stage 2 (the POC split), because
that stage is already moving `document_format/`'s two halves apart and is the only cheap moment to
do it. It is a prerequisite of Phase 4, not of Phase 0.

~~*Not yet measured, and needed before Phase 5:* the reverse direction — what `document_export/` still
reaches into `scn/` for beyond `download.py`.~~ **Measured 2026-09-21 (`gts-lrss`, folded into §3's
bead as planned): nothing.** `document_export/`'s package code imports no `scn.*` and touches no
`ScenarioSession` member anywhere outside the already-documented
`acquire.py` → `tests/helpers/download.py` → `scn.session.resolve_auth_file` chain. The scope bound
stated above is confirmed, not revised. (The prior plan's three `ScenarioSession` members —
`.doc_id`, `._post_route`, `.sheet_id` — remain a property of the export *test files*, not the
package.)

Note that D6 makes `nuuts_docx/` a **hard prerequisite of the first extraction**, not of the second.
Format's Python reaches into Export's (`transform.py`/`ooxml.py` → `document_export.package`,
`cli.py` → `document_export.acquire`), so moving Format first without the shared substrate already
extracted would create the cross-repo dependency `NUUTS-Format → NUUTS-Export` on day one. The
sequencing does not actually change — the extraction was already scheduled into the GC Format test
plan's stage 2, which precedes that plan's green suite and therefore precedes Phase 4 either way —
but it is now load-bearing rather than merely convenient, and stage 2 slipping blocks the first
extraction rather than the second.

### 6c. Context for D6 — why Format goes first

The previous ordering (Export → Format → Action Item) rested on one argument: Export is the feature
someone actually *measured* independent (2026-08-27 — zero references to `ACT-`, `AI-N`,
`TrackerTable`, `actionRow`; one inbound dependency, `GasLogger`), and it is beaded end to end. That
argument is still true. What it does not account for:

- **Format's boundary was designed, not discovered.** It is new code written under ADR-0030, in
  files that have never been anything but Format (`GcFormat.js`, `GcFormatRules.js`,
  `GcFormatDialog.html`, `static-portal/src/gcformat.html`). Export's independence is a measurement
  of a boundary that emerged; Format's is a property of how it was built. A clean cut by
  construction is a better first exercise of the composer than a clean cut by audit, because when
  something breaks, the mechanism is the only suspect.
- **Format is the feature under active development.** It is where the next several sessions' work
  lands regardless, so the port-forward window (§8) — the interval between tagging and the extracted
  repo becoming sole owner — is the one that most needs to be short. Extracting the actively-developed
  feature first means the drift it accumulates is measured in days; extracting it last means it
  accumulates across every intervening phase.
- **Export is the only feature with a dormant suite.** 117 tests, unrun since 2026-09-05, of unknown
  greenness (§6a). Making it the first extraction couples "does the composer work?" to "were these
  tests already broken?" — two unknowns resolved in one step, which is exactly the shape that makes
  a first attempt hard to read.

**What this costs, stated plainly.** Phase 4 now depends on the GC Format test plan reaching stage 6
(hardening `[TST]` beads green), which is six stages of that plan plus an owner review gate.
Export's beads, by contrast, are ready now. So D6 trades *time to first extraction* for *quality of
first extraction*. If the shell mechanism (Phases 1–3) lands well before the Format suite does, the
correct response is to run Phase 5 (Export) in parallel rather than to idle — the two phases share
only Phase 3's DEV targets, and per-feature DEV targets exist precisely so two extractions can be in
flight at once. D6 fixes the order in which features are *proven*, not an embargo on starting the
next one.

### 6d. Context for D7 — grow the shell, or build a new one

**Option A — grow the shell in place.** Build the composer, registry, route table and per-feature DEV
targets inside this repo (Phases 0–3), then lift each feature's files out to its own repo one at a
time (Phases 4–6). `GActionSheet` *becomes* NUUTS-Shell by subtraction.

**Option B — greenfield.** Create `NUUTS-Shell` as a new repo and script project, populate it from
this one as each feature migrates, and cut over when it is deployable.

| | A — grow in place | B — greenfield |
|---|---|---|
| Suite coverage during the work | The existing suite runs against the tree the whole time | The new tree has no suite until one is ported; the old suite tests the system being abandoned |
| Reversibility | Every phase is a normal change, revertable individually | Reversible only by abandoning the new repo |
| Port-forward window | Per feature, days-to-weeks, bounded by that feature's own extraction | Whole-system, open until cutover — every change to the old tree in that window is a candidate port |
| Deployment identity | `scriptId`, `/exec` URL, add-on install and OAuth consents unchanged throughout | New script project means a new add-on install and re-consent, or a migration of the published listing |
| Legacy accretion | Whatever is wrong with the shell today is inherited | Genuine chance to not carry it |
| Add-on continuity | Never broken | Broken until cutover, or maintained twice |

**Recommendation: A.** The decisive factor is not code cleanliness, it is that B's port-forward window
is whole-system and open-ended on a project with active development on the very feature being
extracted. B pays that cost to buy a clean slate the shell does not obviously need — the shell's
contents (§3) are `GasLogger`, auth gates, the route table, `Version.js` and the composer, most of
which Phases 1–3 are rewriting anyway. B also forfeits the add-on install identity, which ADR-0030
and ADR-0007 spent real design effort on.

**What B is right about, and what is adopted from it regardless:** that there is an interval in which
work lands in the old structure and has to be carried into the new one, and that this interval needs
a mechanism rather than good intentions. §8 makes that mechanism explicit and mandatory in **both**
options — the difference is only its scope (per-feature in A, whole-system in B) and its length.

**If B is chosen instead**, the changes to this plan are bounded and worth stating: Phases 0–3 become
work in the *new* repo with the old tree frozen except for bug fixes; §8's tag is a single
whole-system `nuuts-baseline` rather than one per feature; the cutover needs its own phase covering
the Marketplace listing, OAuth consent and Application Configuration migration, which Option A does
not need at all; and the per-feature DEV targets of Phase 3 become the *only* way to run anything at
all until cutover, rather than an improvement over a working TEST target.

---

## 7. Phases

Beads marked *(exists)* are `suite-composition.md`'s, re-used and generalized rather than re-filed.

**Cross-plan execution order (owner-decided 2026-09-20): GC Format finishes before Phase S.** The
authoritative table is `gcformat-test-plan.md` §0. In short: **Phase 0 runs first** (it is additive,
moves no source, and that plan's stage 1 needs its markers), ~~**`gts-cxgk` runs in parallel starting
now**~~ (**rejected 2026-09-20 — D7 has no reopen trigger; see §6d**), and
**Phase S waits** until GC Format's stages and in-flight `[IMP]` beads are done — because the freeze
this phase imposes turns any unfinished Format work into port-forward drift.

> **AMENDED (owner, 2026-09-21) — the GC Format dependency is policy, not structure, and it binds a
> different phase.** The real requirement is that **GC Format reaches the end of stage 3 before the
> integration moves onto the refactored approach** — i.e. stage 3 gates **Phase 1**, not Phase S.
> Standing up the shell repo and its script project touches no Format code and blocks no Format
> work, so **Phase S proceeds now**, with stage 3's remaining items still being wrapped up in this
> tree. Phase 1 then checks stage 3 is complete before it starts.
>
> **The freeze is NOT applied.** Format work continues in this tree through stage 3 and beyond,
> which is the deliberate trade: the tree keeps moving, and in exchange §8's port-forward window is
> open from the moment Phase S tags rather than from a later freeze. That makes §8's baseline tag
> and the derived drift check **load-bearing immediately**, not prudent — they are Phase S's first
> deliverable, ahead of any port. Every sentence below that says this tree is frozen for Phases 1–3
> is superseded by this paragraph.

> **SUPERSEDED (owner, 2026-09-21) — the stage-3 gate on Phase 1 above is lifted.** The paragraph
> immediately above this one still correctly states the 2026-09-20 policy (stage 3 gates Phase 1,
> not Phase S); it is kept for history, not deleted. As of 2026-09-21 it no longer applies: GC
> Format stage 3's remaining automated-testing beads (`gts-atpv.37`, `gts-atpv.46`, `gts-atpv.47`)
> are **no longer a gate on Phase 1**. Owner: "the purpose of format stage 3 was to lock down the
> feature development to minimize drift while the nuuts refactoring was going on... we can finalize
> the testing in the new refactored projects so i am good with proceeding now." Phase 1 may start as
> soon as its own dependency (Phase 0) is done, without checking stage 3's automated-testing beads
> at all. `gts-atpv.37`/`.46`/`.47` remain open and worth finishing, but their completion is no
> longer a precondition recorded in this plan — track their disposition (finish here vs. fold into
> the refactored project's own hardening `[TST]` pass) in the GC Format epic itself, not here.
> §8's port-forward drift mechanism is what actually protects Format's in-flight work once Phase 1
> starts touching the composer/registries — that mechanism does not depend on stage 3 being done
> either, so lifting this gate does not weaken it.
>
> This decision also makes the standards baseline in §10 a **precondition for every new NUUTS repo,
> applied retroactively to `NUUTS-Shell` as of this pass** — see §10 for the checklist and
> `NUUTS-Shell`'s own conformance record.

**Restructured for D7 = Option B (2026-09-20).** Two phases are added at the ends and the middle
phases change repo, not content. Phase **S** stands up the new repo and script project before
anything else can land in it; Phase **C** is the cutover Option A would not have needed. Phases 1–3
are now work in `NUUTS-Shell`, not here, and **this tree is frozen except for bug fixes** for their
duration — which is what makes §8's port-forward window whole-system and open-ended rather than
per-feature and short. Phase 0 is the exception: the suite partition is additive, touches no source,
and is cheapest done here where the suite already runs.

| # | Phase | Work | Depends on |
|---|---|---|---|
| **S** | **Shell standup.** Create the `NUUTS-Shell` repo and a new Apps Script project bound to the **existing** GCP project (D7). Port the shell's file set (§3, Shell row) and the deploy pipeline. Establish that the new project deploys and serves `?cmd=version`. ~~**Carries `gts-cxgk`**~~ — the Marketplace-listing/OAuth-continuity spike was **rejected by the owner 2026-09-20**; that risk is carried unmitigated into Phase C. | 1× `[INF]` (repo + script project), 1× `[IMP]` (shell port) | — |
| **0** | **Suite partition.** §5: the `feature_format`/`feature_action`/`ui` markers, the total-by-construction stamp *with its exclusion-marker skip* (§6a), four scripts, the derived UI-excluded header, the `H13`/`H1` note in harness-design §9a. `doc_export_wip` is left untouched. No source moves. | 1× `[INF]`, 1× `[TST]` (the header's own test: assert the count is derived, with a deselected UI test present and absent; plus the stamp's exclusion skip) | — |
| **1** | **Mechanism** — `suite-composition.md` stages 1–5, generalized from "the exporter" to "a feature": plugin contract + ADR-0030-adjacent ADR *(gts-an8x, gts-3gw1)*, composer + assertions *(gts-qeis, gts-unhl)*, namespace *(gts-9omu, gts-hcic — **amend `GDX_`→`EXP_` before it runs**, D2)*, route registry *(gts-68vz, gts-8v8w — currently re-homed to `review-260910.md`, check before claiming)*, menu registry *(gts-oddb, gts-sa9w)*. Amend each bead's wording from exporter-specific to feature-generic. | 1× `[INF]` amendment pass + the existing beads | 0 |
| **2** | **The Action Item / shell measurement** (§3). Reference counts in both directions for every candidate file; the bidirectional list is the extraction's real scope. **No extraction is planned before this lands.** | 1× `[INF]` | 1 |
| **3** | **Provenance + per-feature DEV targets** (§4, D1). Sub-app SHA in the ledger and `?cmd=version`; `devTargets` in `local.settings.json`; composer learns a feature subset. Deliverable: two features deployable to two DEV targets at once. | 1× `[IMP]`, 1× `[TST]` | 1 |
| **4** | **Feature #1 — Format** (D6, §6c). Register Format as a sub-app, stand up its DEV target, then move `GcFormat.js`/`GcFormatRules.js`/`GcFormatDialog.html`/`static-portal/src/gcformat.html` + `gcformat_spec/` to `NUUTS-Format`. This is the phase that proves the composer, the registries and the DEV targets against a real feature; treat mechanism defects found here as Phase 1 bugs, not Format bugs. Cutover gate is §8's dispositioned drift diff. | 1× `[INF]` (register), 1× `[IMP]` (repo move), 1× `[TST]` (suite runs green against the Format DEV target) | 1, 3, gcformat-test-plan stages 2 + 6 |
| **5** | **Feature #2 — Export.** Register as a sub-app *(gts-6zed, gts-lxfg)*, sub-app test surface *(gts-8xef, gts-tygg)*, then move to its own repo. **Owns the whole export-test question** (§6a): establish the green/red baseline of the 117 excluded tests, classify them `feature_export`, create the two entry points, retire `doc_export_wip`. First step, before any of that, is the baseline run — the extraction's scope is not known until it is. May run in parallel with Phase 4 once Phase 3 lands (§6c); its beads are ready and its only shared dependency is the DEV-target mechanism. | existing beads + 1× `[INF]` (baseline), 1× `[IMP]` (repo move), 1× `[TST]` (classification + entry points) | 1, 3 |
| **6** | **Feature #3 — Action Item.** Scope set by Phase 2's measurement (`gts-lrss`), which came in larger than §3 assumed: **`WebApp.js` must be split** (37 of its 91 definitions are Action Item), and the `Team*`/`DocView`/`Admin` classification is this phase's to decide. Last, and largest — and the one where §8's port-forward window is longest, because the residue left in the shell after the other two moves *is* this feature. Under Option B there is no separate `nuuts-baseline-action` tag; the single whole-system `nuuts-baseline` covers it (§8). | TBD by Phase 2 | 2, 4, 5 |
| **C** | **Cutover.** Option A does not have this phase. Point the Marketplace listing at the new script project's deployment — **without a rehearsed procedure**, since `gts-cxgk` was rejected 2026-09-20; migrate Application Configuration; confirm existing installs and granted scopes survive, and discover here rather than earlier whether a re-consent path is needed. Discharge §8's port-forward drift list against the frozen tree, retire the old script project's TEST/PROD deployments, and archive this repo. **Gate: the drift list is empty or every entry is explicitly dispositioned** — an undischarged entry at cutover is work silently lost. | 1× `[INF]` (drift discharge), 1× `[IMP]` (listing + config migration), 1× `[TST]` (post-cutover smoke against PROD identity) | 4, 5, 6, `gts-cxgk` |

**Standards baseline applies at every standup step above that creates a repo** (Phase S; each of
Phase 4/5/6's "register X as a sub-app" `[INF]` bead) — run §10.5's conformance checklist as part
of that bead, not as a follow-on. §10.5 also states which items NUUTS-Shell already satisfies vs.
still has a gap in (its missing ADR directory, §10.1), so a feature-repo standup can check against
a corrected reference rather than an unaudited one.

**Ordering rationale** (beyond `suite-composition.md`'s own, which still holds):

- **Suites before source.** A feature suite that does not exist cannot protect the code move that
  creates the feature. Phase 0 is cheap, additive and reversible; nothing after it is.
- **Measure before planning the hard cut.** The exporter extraction is credible because someone
  counted. The Action Item cut has no equivalent number, so Phase 2 produces one before Phase 6 is
  planned at all.
- **Cleanest boundary first, most entangled last.** Format (boundary designed under ADR-0030) →
  Export (boundary measured independent) → Action Item (boundary unknown until Phase 2). Each move
  proves the mechanism on a smaller problem than the next; the full argument for Format over Export
  at the head of that list, and what it costs, is §6c.
- **Extract the actively-developed feature early.** The port-forward window (§8) is only expensive
  for a feature that is still being changed. Format is that feature now; Action Item's window is
  unavoidably long, which is a further reason not to also carry Format's.
- **DEV targets early.** Phase 3 sits before the repo moves because it is what makes Phases 4–6
  parallelizable — and because it retires a standing methodology compromise (§4).

**Parallelism.** 0 → 1 → 3 is the critical path; 2 can run any time after 1 and is pure measurement.
Phases 4 and 5 are independent of each other after 3 (separate DEV targets, disjoint file sets,
disjoint suites) — D6 orders which one's completion is treated as the mechanism's proof, not which
one may be started. Phase 6 waits for both, because its scope is defined by what is left.

---

## 8. Baseline tags and the port-forward window

**The problem.** Between the moment a feature's extraction starts and the moment its new repo is the
sole owner of that code, work continues in this tree. Anything landing in the old location during
that window is silently lost at cutover unless something enumerates it. **D7 = Option B (2026-09-20) makes this section load-bearing rather than prudent**: the window is
now whole-system and open until Phase C, so the drift list is the only thing standing between "work
done during the migration" and "work lost at cutover".

**The tag.** At the first commit of Phase S, one annotated whole-system tag:

```bash
git tag -a nuuts-baseline -m "NUUTS migration baseline — everything at or before this commit ships \
in the initial NUUTS-Shell import; anything after is port-forward."
```

One tag, not one per feature: under Option B every feature's window opens at the same moment (the
shell standup) and closes at the same moment (cutover), so per-feature baselines would all carry the
same commit. The tag is Phase S's `[INF]` bead's first deliverable, not an afterthought at cutover.

**The drift list is derived, never hand-maintained** — the same rule §5 applies to the UI-excluded
header, for the same reason: a hand-kept list of "things to port" is wrong the first time someone
forgets to append to it, and says nothing when a file is added that nobody thought of.

```bash
# Every change to the feature's files since the baseline:
git diff --name-status nuuts-baseline..HEAD -- \
  src/GcFormat.js src/GcFormatRules.js src/GcFormatDialog.html \
  static-portal/src/gcformat.html gcformat_spec/ tests/test_gc_*.py
```

The path list is not free-form: it is **the feature's file set as the composer already declares it**
(§2, the sub-app's source manifest), plus its test files as the feature marker already selects them
(§5). If the composer and the drift check disagree about what belongs to a feature, that is a defect
in the composer's manifest, and it is better to find it here than at compose time. Wire the check as
a script — `scripts/port-forward-drift.js <feature>` — reading the same manifest the composer reads,
so there is one definition of a feature's extent, not two.

**Cutover gate.** A feature's extraction is not done until the drift diff is **empty or fully
dispositioned**. Every entry gets one of three dispositions, recorded in the extraction bead's
closing comment:

| Disposition | Meaning |
|---|---|
| **replayed** | Applied to the new repo; name the commit there |
| **superseded** | The extraction already implements it differently; say how |
| **dropped** | Deliberately not carried; say why |

An undispositioned entry blocks the gate. "Looks like nothing important" is not a disposition.

**Shortening the window is worth more than managing it.** Two practices, in preference order:

1. **Freeze the feature's files in this tree** once its extraction bead is claimed — new work on that
   feature goes to the new repo from day one, and the drift diff stays empty by construction. This is
   the cheapest outcome and should be the default for Format and Export.
2. Where a freeze is not practical (Action Item, whose files are also the shell's until Phase 2's
   measurement says otherwise), run the drift check at **every** session close during the window, not
   only at cutover, so the port-forward list is reviewed while the change is still fresh in someone's
   memory rather than reconstructed from a diff months later.

**A tag is not a branch.** The old tree keeps moving and keeps deploying; the tag only fixes the
point the diff is taken from. Nothing here freezes `master` or interrupts the TEST/PROD cycle.

---

## 9. Housekeeping

- `knowledge-base/staging/suite-composition.md` becomes a **child** of this plan rather than a
  sibling: add a banner pointing here, and amend its stage-8 `module-decision` bead (`gts-ddhb`) to
  record D1 instead of re-asking the question.
- `docs/suite-composition-deployment.md` is a DRAFT with drift checkpoints already wired as bead AC
  lines. Its Part B (three module models) becomes *history* once D1 is recorded — keep the section,
  mark the choice.
- Neither document is deleted or rewritten by this plan. They are the design; this is the program.

---

## 10. Standards baseline (owner, 2026-09-21)

> **Added 2026-09-21**, alongside lifting the stage-3 gate on Phase 1 (§7's superseding blockquote).
> Owner's framing: "This is an opportunity as we spin up refactored projects to re-establish
> standard solutions around things like logging, deployments, test strategies, use of direnv,
> common tools and libraries from both GAS-Core and DevStandard/tools." This section is that
> re-establishment, made a **precondition** every NUUTS repo satisfies **at creation**, so Phases
> 3–6 (Format, Export, Action Item extraction) inherit it rather than each re-deriving or
> re-litigating it. **Applied retroactively to `NUUTS-Shell`** as of this pass (see §"NUUTS-Shell
> conformance record" below) — Phase S predates this section, so its standup did not originally
> have it as a gate; it does now, for every repo split out after it.

> **AMENDED (owner, 2026-09-21) — this section is incomplete as first written and reads as
> NUUTS-Shell-specific; it is neither.** Two gaps, both closed by §10.1–§10.5 below rather than by
> rewriting the paragraph above:
>
> 1. **It did not require the new repos to adopt DevStandard's own frameworks** — it named
>    GAS-Core-side mechanism (deploy pipeline, logging, lint, direnv shape) and cited doc-framework
>    and test-framework in passing (checklist items #9/#12), but never stated the actual tier
>    names, the actual per-tier required document set, the actual T/I/H/ADR ids a repo is bound
>    by, or which `$DEVSTANDARD/tools/` scripts a repo is expected to wire up. §10.1–§10.3 state
>    those concretely.
> 2. **It reads as NUUTS-Shell-only** because the only conformance record in this section audits
>    NUUTS-Shell, and the checklist has no restatement that "this binds the shell AND every
>    feature repo" beyond the opening paragraph's one sentence. §10.5 restates the binding
>    explicitly and is also linked from §7's phase table at each feature-repo standup step, so the
>    requirement is visible at the point a new repo is actually created, not only here.
>
> Nothing in the original checklist (items #1–#14) is withdrawn; §10.1–§10.5 add to it.

### Authority order (important — corrects an earlier framing)

**`$DEVSTANDARD` (`/mnt/c/dev/DevStandard`) and `GAS-Core` are authoritative.** They define the
standard. **`GActionSheet` is illustrative, not authoritative** — it is the reference
*implementation*, useful for copying a working mechanism's actual shape (a config file, a hook
wiring, a script name), but its current state is not proof that something IS the standard. Per the
owner: "GActionSheet should be an example, but it is somewhat dirty because the standards have been
evolving and used to update GActionSheet but often things were grandfathered in." Where GActionSheet
diverges from DevStandard/GAS-Core, **the standard wins for every new repo** — a compromise that
existed in GActionSheet because retrofitting it there was expensive does not transfer to a
greenfield repo, which is born clean instead.

### The checklist

A future agent standing up (or auditing) a NUUTS repo executes this list and names the concrete
artifact for each item — not a paragraph of prose, a file that exists or a decision that is
recorded.

| # | Item | Concrete artifact | Authority |
|---|---|---|---|
| 1 | Deploy pipeline | `gas-deploy` + `gas-static` (GAS-Core packages) pinned in `package.json`; `manage-deployments.js` as this repo's configuration of them; `pnpm run deploy:test`/`deploy:prod`/`push`/`verify*` scripts; `?cmd=version` deploy-verification contract wired | GAS-Core `packages/gas-deploy` + `packages/gas-static` READMEs |
| 2 | Never call `clasp` directly | Every deploy path routes through `gas-deploy`'s `claspEnv`; no bare `npx clasp push` anywhere in scripts or docs | GAS-Core `best-practices/gas-cm-and-deployment` |
| 3 | `Version.js` is generated | Never hand-edited; stamped by the deploy pipeline's build-info stamper | GAS-Core `gas-deploy` |
| 4 | Project truth vs. secrets split | `gas-project.json` (scriptId/sheetId/static dest per env, committed) vs. `local.settings.json` (gitignored: `claspAuth`, secrets, Axiom tokens) | GAS-Core ADR-0004 |
| 5 | Logging | `GasLogger.js` + `AxiomLogger.js` ported from GAS-Core `best-practices/gas-server-logging`; tag/data-key conventions (`domain.event[.subEvent]`, reserved data keys) followed as documented there, not re-derived | GAS-Core `best-practices/gas-server-logging/README.md` (ADR-0019/ADR-0020 provenance noted in that README, but the README itself is the citable standard now) |
| 6 | **Each repo gets its own Axiom dataset, decided explicitly, not defaulted to reuse** | A named dataset in `local.settings.example.json`'s `axiomDataset` key, with a one-line reason if it's shared vs. new. **Do not reuse a dataset at/near a column-limit ceiling** — the concrete failure mode (`nuuts` dataset, 257/257 columns, new field names silently dropped at ingest) is recorded in GActionSheet's `bd remember` key `axiom-nuuts-dataset-257-column-limit`; a new repo inherits the same ceiling if it reuses the same dataset | Not a written GAS-Core/DevStandard rule (checked — silent on multi-repo dataset topology); this row is a project-level decision the owner should ratify explicitly per repo, not a promoted standard |
| 7 | ESLint (`no-undef` safety net) | `no-undef`/`no-unreachable`/`no-fallthrough` at `'error'` from day one, using the project-globals regex-collection mechanic (real, GAS-flat-scope-driven, repo-independent) | Not published by DevStandard/GAS-Core (checked: no eslint config exists in either); GActionSheet's config is the only implementation to copy the *mechanism* from |
| 8 | ESLint (`no-unused-vars`) | `'warn'`, justified by the structural GAS entry-point-invisibility reason, **with zero deferred backlog at creation** — a new repo does not inherit GActionSheet's "~90-hit backlog, ratchet later" framing, because a greenfield repo has no such backlog to defer | Same as #7 — not a DevStandard/GAS-Core rule; a repo-level judgment call, restated fresh per repo rather than copied verbatim |
| 9 | Test strategy | ATDD lifecycle adopted from creation: `[IMP]`/`[TST]`/`[FIX]`/`[INF]` bead prefixes, twin-ticket rule, pre-code contract, no-shared-context rule, entry-point coverage invariant (`T17`), single regression entry point (`H13`) — even before a suite exists, so the *conventions* aren't retrofitted later | `$DEVSTANDARD/test-framework/` (`sdlc-testing-principles.md`, `sdlc-implementation-principles.md`, `harness-standards.md`); GAS+Python mechanics in GAS-Core `best-practices/gas-acceptance-testing/README.md`; `[TST]` disposition rule in `ADR-0011` / `$DEVSTANDARD/dot-claude/skills/bd/SKILL.md` |
| 10 | direnv | `.envrc` setting the Python venv, `clasp_config_auth`, `$DEVSTANDARD` — same shape as the reference implementation's, extended (not reinvented) when a UI test harness is added | No DevStandard/GAS-Core-published `.envrc` template found (checked); shape is copied from the reference implementation as a *mechanism*, not asserted as a written standard |
| 11 | Beads workspace | `bd init --prefix <repo>` — a **standalone** tracker per repo, not shared with GActionSheet's `gts-*` tracker; cross-repo references cited by ID, not duplicated as issues | `$DEVSTANDARD/dot-claude/skills/bd/SKILL.md` |
| 12 | Doc-framework tier + document set | Tier declared in the repo's `CLAUDE.md` header; `docs/CONTEXT.md` / `docs/DESIGN.md` / `docs/OPERATIONS.md` populated (not left as generator stubs) | `$DEVSTANDARD/doc-framework/doc-standard.md` |
| 13 | Project `CLAUDE.md` | A real instruction file (reading order, document map, placement rules, deploy/logging/test-strategy sections) — not the bare `bd init` stub | This section + `$DEVSTANDARD` doc-framework conventions |
| 14 | Authority note in the repo's own `CLAUDE.md` | State explicitly that DevStandard/GAS-Core are authoritative and the reference implementation (GActionSheet) is illustrative, so a future agent in that repo doesn't re-promote the reference implementation's current state to "the standard" by default | This section |

### NUUTS-Shell conformance record (this pass, 2026-09-21)

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Deploy pipeline | Pass (pre-existing) | Ported at Phase S standup; `gas-deploy`/`gas-static` pinned, `manage-deployments.js` configured with this repo's own disjoint scriptId/static dests. |
| 2 | Never call `clasp` directly | Pass (pre-existing) | `package.json` scripts route through `manage-deployments.js`; this pass's docs restate the rule in `NUUTS-Shell/CLAUDE.md`. |
| 3 | `Version.js` generated | Pass (pre-existing) | Contract stated in `NUUTS-Shell/CLAUDE.md` and `docs/DESIGN.md`. |
| 4 | Project truth vs. secrets | Pass (pre-existing) | `gas-project.json` committed; `local.settings.json` gitignored and, correctly, absent (owner has not filled it yet). |
| 5 | Logging | Pass (pre-existing) | `GasLogger.js` ported. |
| 6 | Own Axiom dataset | Pass (pre-existing, now documented) | `nuuts-shell` dataset already created by the owner 2026-09-20, referenced in `local.settings.example.json`; this pass adds the *why* (257-column ceiling) to `docs/DESIGN.md`/`OPERATIONS.md` so the decision isn't silently rediscovered later. |
| 7 | ESLint `no-undef` | Pass, with a known open item | Config present at `'error'`; **currently reports ~178 hits**, all references into feature files not yet ported (composer-pending, expected per Phase S's scope). Tracked as `nuuts-rpo` in NUUTS-Shell's own tracker — an owner decision (wait for Phase 1 vs. scoped allowlist), not something this pass resolved by editing application code. |
| 8 | ESLint `no-unused-vars` | Fixed this pass | Was a byte-for-byte copy of GActionSheet's file, including its "~90-hit backlog, ratchet later" comment — which does not describe NUUTS-Shell (zero deferred backlog). Rewrote the comment to state the real, structural reason and the zero-backlog starting point. |
| 9 | Test strategy | Structure only — no suite yet | No pytest/Playwright harness exists (Phase S didn't port one; not this pass's job to author one from nothing). This pass adopts the *conventions* now (bead prefixes, twin-ticket rule, etc.) in `NUUTS-Shell/CLAUDE.md`, so the first real `[TST]` bead in that repo already has the rules to follow. |
| 10 | direnv | Fixed this pass | `.envrc` created (Python venv, `clasp_config_auth`, `$DEVSTANDARD`); correctly untracked by git per the same global `.gitignore` rule GActionSheet's own `.envrc` follows. |
| 11 | Beads workspace | Fixed this pass | `bd init --prefix nuuts` run; standalone Dolt DB, `nuuts-*` issue ids, committed `.beads/` scaffold. |
| 12 | Doc-framework tier + document set | Fixed this pass | Tier declared **Standard**; `docs/CONTEXT.md`, `docs/DESIGN.md`, `docs/OPERATIONS.md` written for the actual Phase S state (not templated placeholders, not aspirational). |
| 13 | Project `CLAUDE.md` | Fixed this pass | Replaced the `bd init` generator stub with a full instruction file. |
| 14 | Authority note | Fixed this pass | `NUUTS-Shell/CLAUDE.md` states the authority order explicitly, plus a "Divergences From GActionSheet" section naming what NOT to inherit. |

### Known GActionSheet divergences found while doing this pass

Each one below is marked with what it means for *new* repos — this list is the actual point of
doing this pass now, per the owner: it is what stops the next extracted repo (Format, Export,
Action Item) from copying GActionSheet's debt forward as if it were the standard.

- **`eslint.config.js` `no-unused-vars: 'warn'` with an explicit ~90-hit backlog and a deferred
  ratchet comment.** — **Grandfathered in GActionSheet, NOT inherited by new repos.** A new repo
  starts at zero backlog and should treat any *non-structural* growth in this warning count as
  real debt to fix immediately, not a backlog to defer. (NUUTS-Shell fixed this pass, item #8
  above.)
- **Bead title prefixes (`[IMP]`/`[TST]`/`[FIX]`/`[INF]`) were explicitly not applied
  retroactively to pre-existing GActionSheet issues.** — Not a divergence from the standard; this
  is the standard's own stated transition rule (apply going forward, don't rewrite history) and
  applies the same way in every repo, including a brand-new one (there's just no history to
  exempt).
- **`namedRangeId` survives as a retained alias for `globalId`.** — **Grandfathered in
  GActionSheet** (an intentional rename-in-progress, not a defect); irrelevant to NUUTS-Shell
  today since the Action Item extraction (Phase 6) hasn't landed there yet. Worth a reminder when
  it does: don't re-introduce the old name in the extracted feature's fresh code.
- **`regression=pending` debt tolerated at close by explicit owner policy, reconciled in a later
  sweep.** — This is GActionSheet's own CLAUDE.md Backstop-rules policy, not a DevStandard/GAS-Core
  rule; DevStandard is silent on this specific close-time gate shape. It's a reasonable policy to
  carry forward by choice (it's a lever for coping with an expensive live-backend suite), but a new
  repo should adopt it as a **decision**, not inherit it as a default — record it explicitly in the
  new repo's own CLAUDE.md if adopted, same as GActionSheet did.
- **ADR numbering collision, repaired after the fact (GActionSheet `adr-reconciliation-2026-05-29`
  memory).** — **Grandfathered/historical** — a one-time repair event, not an ongoing practice;
  nothing for a new repo to inherit either way.
- **A genuine gap this pass found, not merely grandfathered debt:** GActionSheet's own
  `best-practices`-sourced `GasLogger.js`'s `_postToAxiom` swallows a non-2xx Axiom response into
  `Logger.log()` only, giving the caller no signal that ingestion failed — this is the actual
  mechanism behind the 257-column silent-drop failure mode (item #6 above), and it exists in the
  GAS-Core lineage itself, not only in GActionSheet's copy. This is a real defect worth fixing at
  the source (GAS-Core `best-practices/gas-server-logging`), not something to route around per-repo
  forever. **Filed `gts-5zgk` in GActionSheet's tracker** (not fixed by this pass — out of scope for
  a standards-conformance pass on NUUTS-Shell) to propose `_postToAxiom` surface ingest failures to
  the caller (e.g. a return value or a distinct log tag) rather than only writing to the ephemeral
  `Logger.log()`.

### Explicit DevStandard/GAS-Core silences (not promoted to a standard by this pass)

Where GActionSheet does something and neither `$DEVSTANDARD` nor `GAS-Core` say anything on the
topic, this pass records the silence rather than quietly treating GActionSheet's choice as settled
policy — these are open questions for the owner, not resolved by this section:

- **No published ESLint config or policy** in DevStandard or GAS-Core (checked both trees). Items
  #7/#8 above are reasoned from GAS's structural properties (flat global scope), not from a cited
  standard — a future ESLint policy question should check DevStandard/GAS-Core again rather than
  assume GActionSheet's config is canonical.
- **No published `.envrc`/direnv template or convention** in DevStandard or GAS-Core beyond
  DevStandard's own repo-root `.envrc` (which only activates a Python venv — no clasp/GAS-specific
  pattern). Item #10 above copies the reference implementation's shape as a *mechanism*, not a
  cited standard.
- **No stated policy on Axiom dataset topology across multiple repos** (one shared dataset vs.
  one per repo vs. one per feature) in DevStandard or GAS-Core. Item #6 above is a per-repo owner
  decision, driven by the concrete column-limit failure mode, not a general rule — a future NUUTS
  feature repo (Format, Export, Action Item) should make this decision explicitly too, not assume
  "one dataset per repo" is now written policy.

### 10.1 DevStandard doc-framework requirement (binds the shell and every feature repo)

Source: `$DEVSTANDARD/doc-framework/README.md`, `doc-standard.md` §Tier Overview and §File
Structure and Placement Rules, `doc-bootstrap.md`. Verified against the actual files, not
paraphrased from memory.

**Actual tier names** (`doc-standard.md` §Tier Overview) — there are exactly three, no others
exist: **Minimal** (solo tool, 1–2 modules, one contributor), **Standard** (small team, multiple
modules, internal stakeholders), **Extended** (multiple stakeholder groups, compliance,
distributed system, or safety-critical behavior). "Tier defines adoption defaults, not a
ceiling" — a repo may hold a higher-tier document without changing tier.

**Actual per-tier required artifacts** (`doc-standard.md` §File Structure and Placement Rules,
§Document Tree):

| Tier | README.md | CONTEXT/DESIGN/OPERATIONS | ADR directory |
|---|---|---|---|
| Minimal | Combines CONTEXT, DESIGN, OPERATIONS in one file (separate docs optional if content justifies) | Optional, in `/docs/` if split out | `/adr/` |
| Standard | Navigation hub only (description + getting-started + links) | Required, separate files in `/docs/` | `/knowledge-base/adr/` |
| Extended | Same as Standard | Same as Standard, plus `QUALITY.md` in `/docs/` | `/knowledge-base/adr/` |

Every tier also carries `/doc-framework/` (read-only copies of `doc-standard.md`, `README.md`,
`templates/`) and a `CLAUDE.md` declaring the tier in its header — that declaration is what a
future agent reads first, per `doc-bootstrap.md` Phase 1.5.

**Requirement, atomic and testable, on every NUUTS repo (shell and each feature repo):**

1. The repo's `CLAUDE.md` states its tier (`Minimal` / `Standard` / `Extended`) in a header line,
   matching `NUUTS-Shell/CLAUDE.md`'s existing `**Tier:** Standard` convention.
2. The repo carries the document set its declared tier requires per the table above — not
   generated-stub placeholders.
3. The repo carries an ADR directory at the path its tier specifies (`/adr/` Minimal,
   `/knowledge-base/adr/` Standard/Extended), created before the first decision needs recording —
   not deferred until one does.
4. New capabilities, architecture changes, and resolved decisions follow `doc-standard.md`'s
   placement rules (already the pattern this project's own `CLAUDE.md` §Placement Rules
   restates for GActionSheet — every NUUTS repo restates the same rules for itself, scoped to
   its own document set).

**Tier recommendation:**

- **`NUUTS-Shell`: Standard.** It is infrastructure multiple feature repos depend on for a
  contract (composer, registry, route table, deploy pipeline) — "internal stakeholders" is the
  feature-repo maintainers who consume that contract, which is the Standard-tier profile even
  with one human owner. (Matches the tier `NUUTS-Shell/CLAUDE.md` already declares.)
- **Each feature repo (`NUUTS-Format`, `NUUTS-Export`, the eventual Action-Item repo): Minimal**
  at creation. Each is, at standup, a solo-owned 1–2-module repo (its GAS files + its Python
  package + its test suite) with no independent internal-stakeholder set of its own — the
  Minimal profile fits exactly, and `doc-standard.md`'s "not a ceiling" clause is the graduation
  path if a feature repo later grows multiple modules or contributors.

**Flagged, not silently resolved:** `NUUTS-Shell`'s own tree (verified this pass,
`/home/stuar/proj/NUUTS-Shell`) declares **Standard** tier and has `docs/CONTEXT.md`,
`docs/DESIGN.md`, `docs/OPERATIONS.md`, but **has no ADR directory at all** — no `/adr/` and no
`/knowledge-base/adr/`. Standard tier requires `/knowledge-base/adr/`. Item #12 in the existing
checklist below records the doc set as "Fixed this pass" without having caught this gap. This is
a real nonconformance in the repo the rest of this plan calls the reference implementation, and
it is left here for the owner to action (create the directory, or record why not) rather than
fixed silently by this pass.

### 10.2 DevStandard test-framework requirement (binds the shell and every feature repo)

Source: `$DEVSTANDARD/test-framework/README.md`, `sdlc-testing-principles.md`,
`sdlc-implementation-principles.md`, `harness-standards.md`, `test-bootstrap.md`. IDs cited, not
restated, per that package's own rule.

**Obligations that bind a new repo from day one**, before it has a single test file:

- **Methodology declaration.** `CLAUDE.md` states `Testing: atdd-bdd —
  $DEVSTANDARD/test-framework/README.md`, the same line this project's own `CLAUDE.md` already
  carries — this is the layer-4 citation point, not something re-derived per repo.
- **Entry-point coverage invariant — `T17`.** Every state-modifying entry point (menu item,
  trigger, sidebar button, HTTP route) is the call-site of ≥1 scenario with observable-state
  verification, tracked in a machine-readable entry-point registry (`H12`).
- **Twin-ticket `[IMP]`/`[TST]` rule — `I2`, amended by `ADR-0011`.** The pairing is per-AC, not
  per-ticket: a `[TST]` item is not automatically a new-artifact commitment.
- **Per-`[TST]` disposition — `ADR-0011`.** Every `[TST]` work item carries an explicit
  disposition at creation (ordinal 0–4, cheapest-first — revise an AC row / extend a
  fixture-table / extend a journey / new focused test / new journey), recorded in the tracker
  shape `$DEVSTANDARD/dot-claude/skills/bd/SKILL.md` §"Disposition on `[TST]` Issues" defines. A
  `[TST]` item without one is malformed at creation, the same as in this project.
- **Pre-code contract — `I4`.** Before either twin ticket starts coding: entry-point signature,
  completion log tag, output schema — the exact shape this project's own `CLAUDE.md` §Testing
  Strategy already requires; a new repo states it fresh rather than inheriting it by reference.
- **No-shared-context — `I3`.** `[TST]` owner does not read implementation; `[IMP]` owner does
  not read test assertions.
- **Single regression entry point — `H13`**, composed of tiers gated `H1` (network-free tier
  gates the live tier) with markers declared per `H3`.
- **Harness-design record.** Once a harness exists, every `H1`–`H13` id carries one of the four
  DevStandard-wide conformance states (`conformant` / `waived` / `not applicable` / `declined`,
  `$DEVSTANDARD/README.md` §Conformance States) in the repo's own filled harness-design doc — this
  project's `docs/atdd/harness-design.md` §9a is the worked example to copy the *shape* of, not
  the *numbers* of.
- **Adoption is bootstrap-run, not hand-assembled.** A new repo runs
  `$DEVSTANDARD/test-framework/test-bootstrap.md` against itself rather than improvising the
  Phase 1–3 sequence; Phase 1 discovery falls back to reference-implementation defaults
  (`docs/atdd/` placement) when the repo holds neither `doc-framework` nor `agent-framework` yet.

**Not required at creation, and not to be treated as though it were:** a filled harness — Phase
S already correctly records this for `NUUTS-Shell` ("Structure only — no suite yet") in the
existing conformance table below. The requirement above is the *conventions*, so the first real
`[TST]` bead already has rules to follow; it is not a demand to author a suite from nothing.

### 10.3 DevStandard tools a new repo is expected to wire up

Source: `$DEVSTANDARD/tools/README.md` and `CONTEXT.md`, read this pass. Two of the six tools
named in the owner's original list turned out, on inspection, not to be what a NUUTS repo wires
up — stated plainly rather than silently substituted:

| Tool | What it actually is (verified) | Wired up by a NUUTS repo? |
|---|---|---|
| `bd-run-beads` | Standalone CLI (`~/bin/bd-run-beads`), repo-independent: runs bd issues to completion via headless `claude -p` sessions, one session per bead, dependency-first | **Yes** — run against the repo's own `bd` workspace once beads exist; buys unattended execution of a dependency-ordered backlog. |
| `bd-config-audit` | Standalone CLI: audits (and with `--fix` repairs) per-project bd/beads git configuration; catches the `.beads/issues.jsonl` git-tracked-and-gitignored defect class | **Yes**, at `bd init` time and periodically after — buys early detection of a bd/git config defect that otherwise surfaces as mysteriously-dirty `git status`. |
| `session-miner` | Standalone CLI: mines a project's Claude Code session transcripts for signal, emits dated Markdown; also the Tier-2 fidelity oracle the `work-log-audit` skill uses | **Yes**, once the repo has session history worth mining — buys blog/analysis/troubleshooting-recall passes and work-log fidelity scoring, same as this project. |
| `playwright-auth/` | A vendorable resolver (`playwright-auth.js`/`.py`) + capture script (`auth.setup.js`) + probe (`auth_probe.py`/`check_auth.py`) for a **shared** Playwright auth session across projects, per `docs/standards/playwright-shared-auth.md` | **Conditionally** — only once a repo stands up a UI/Playwright test harness (§10.2's "not required at creation" note applies here too). When it does, vendor per that doc's "Vendoring into a project" steps rather than re-deriving GActionSheet's `scn/session.py` port from scratch — buys one shared, already-hardened auth-resolution contract instead of a third independent fork. |
| `acceptance.py` / `validate.py` (`$DEVSTANDARD/tools/`) | **Not a general-purpose test-tool for product repos.** Per `tools/CONTEXT.md`, this is the **Agent Framework Acceptance Test Infrastructure** — it runs DevStandard's own framework validation matrix (skills, subagents) against declarative YAML fixtures, and is explicitly scoped "must not modify `agent-framework/` or any `SKILL.md`." A NUUTS repo does not wire this up as part of its own product test suite. | **No** — flagged because the owner's original list named it alongside tools a repo genuinely does adopt; conflating the two would have told a future agent to bolt DevStandard's own framework-test harness onto a NUUTS repo's test suite, which is not what it is for. |

`mv-claude-project` (also in that directory, not in the owner's original list) is worth naming
too: `mv`-semantics repo mover that also carries Claude Code session-history state to a new path
— relevant only if a NUUTS repo is later relocated, not at standup.

### 10.4 `$DEVSTANDARD` environment variable (binds every repo)

Per `ADR-0003`, gate skills (merge-gate, increment-gate, bootstrap Preflight P1) check the
**literal environment variable**, not a CLAUDE.md declaration. Every NUUTS repo's `.envrc` must
`export DEVSTANDARD=/mnt/c/dev/DevStandard` (WSL2/Linux) — verified this pass:
`NUUTS-Shell/.envrc` already does this correctly (`# --- DevStandard path (ADR-0003) ---`). This
is a per-machine, per-repo requirement, not inherited from the shell repo by any mechanism other
than each repo's own `.envrc` copying the line.

### 10.5 Conformance checklist and the reference-implementation rule

**This binds NUUTS-Shell and every feature repo (`NUUTS-Format`, `NUUTS-Export`, the Action Item
repo), not the shell alone.** A repo is measured against this list at its own standup (the
`[INF]` "register X as a sub-app" step in §7's Phase 4/5/6 rows) and again at any later standup
review:

1. Tier declared in `CLAUDE.md`; required document set for that tier present (§10.1).
2. ADR directory exists at the path the tier specifies, even if empty (§10.1).
3. `Testing: atdd-bdd` methodology line in `CLAUDE.md`; twin-ticket/disposition/pre-code-contract
   conventions stated even before a suite exists (§10.2).
4. `.envrc` exports `$DEVSTANDARD` (§10.4).
5. `bd init --prefix <repo>` run as a standalone tracker (checklist item #11, unchanged).
6. Deploy pipeline, logging, ESLint, project-truth/secrets split conform to checklist items
   #1–#8 (unchanged).
7. Applicable §10.3 tools wired up, or explicitly deferred with a stated trigger (e.g. "no
   Playwright harness yet").
8. An "Authority order" / divergences note in the repo's own `CLAUDE.md` (checklist item #14,
   unchanged).

**`NUUTS-Shell` is the reference implementation the feature repos copy their mechanism from** —
its `manage-deployments.js` configuration, its `.envrc` shape, its `CLAUDE.md` structure. **This
plan (`GActionSheet`) is illustrative only.** Per the Authority order section above:
GActionSheet's current state carries grandfathered compromises — the ESLint `no-unused-vars`
backlog-and-ratchet framing, the `namedRangeId` alias, `regression=pending` tolerated-by-policy —
that exist because retrofitting them out of an established repo was expensive. **None of those
three are to be copied into a feature repo just because they appear in the file a feature repo's
author is reading for shape.** Where NUUTS-Shell itself has since fixed one of these (item #8,
this pass), a feature repo copies NUUTS-Shell's fixed version, not GActionSheet's original.

---

## Superseded 2026-09-22 — §8 "Baseline tag and the port-forward window" (single whole-system tag)

Replaced by §8 "Per-feature migration tags and the port-forward window". The superseding decision
(owner, 2026-09-22): all refactoring work lands in `NUUTS-Shell`; `GActionSheet` keeps developing;
each feature is migrated from its own annotated tag `nuuts-migrate/<feature>` rather than from a
single whole-system baseline; the two trees run in parallel and post-tag `GActionSheet` changes are
ported forward.

**What was wrong with the old model.** Its load-bearing claim was *"One tag, not one per feature:
every feature's window opens at the shell standup and closes at cutover, so per-feature baselines
would all carry the same commit."* That is true only if `NUUTS-Shell` takes ownership of every
feature at Phase S, which it does not — it takes them one at a time across Phases 4, 5 and 6. Under
the old model a Format change made in this tree on the day after Phase S counted as drift for
months before anyone owned the code it drifted from. Per-feature tags make the window start when
ownership actually transfers.

The old section's text follows verbatim.

> **The problem.** Between the moment a feature's extraction starts and the moment its new repo is
> the sole owner of that code, work continues in this tree. Anything landing in the old location
> during that window is silently lost at cutover unless something enumerates it. Under Option B the
> window is whole-system and open until Phase C, so the drift list is the only thing standing
> between "work done during the migration" and "work lost at cutover".
>
> **This tree is NOT frozen.** Format work continues here, which is the deliberate trade: the tree
> keeps moving, and in exchange the drift mechanism below is load-bearing from the moment Phase S
> tagged, not prudent housekeeping for later.
>
> **The tag** — one annotated whole-system tag, created at the first commit of Phase S (done):
>
> ```bash
> git tag -a nuuts-baseline -m "NUUTS migration baseline — everything at or before this commit ships \
> in the initial NUUTS-Shell import; anything after is port-forward."
> ```
>
> One tag, not one per feature: every feature's window opens at the shell standup and closes at
> cutover, so per-feature baselines would all carry the same commit.
>
> > **Known coverage gap (recorded on `gts-4fyu`):** the tag points at commit `9538ca5`. At tag time
> > this tree had ~77 modified/untracked paths uncommitted on `test-framework-upgrade`; none of that
> > work is covered by `nuuts-baseline` and untracked files never appear in
> > `git diff nuuts-baseline..HEAD` at all. Account for it explicitly at Phase C rather than trusting
> > the diff to be complete.
>
> **The drift list is derived, never hand-maintained** — a hand-kept list of "things to port" is
> wrong the first time someone forgets to append to it, and says nothing when a file is added that
> nobody thought of.
>
> ```bash
> scripts/port-forward-drift.js <feature>
> ```
>
> The path list is not free-form: it is **the feature's file set as the manifest declares it**
> (`nuuts-manifest.json`), plus its test files as the feature marker selects them (§5). If the
> composer and the drift check disagree about what belongs to a feature, that is a defect in the
> manifest — better found here than at compose time. One definition of a feature's extent, not two.
>
> **Cutover gate.** A feature's extraction is not done until the drift diff is **empty or fully
> dispositioned**. Every entry gets one of three dispositions, recorded in the extraction bead's
> closing comment: **replayed** (applied to the new repo; name the commit there), **superseded**
> (the extraction already implements it differently; say how), **dropped** (deliberately not
> carried; say why). An undispositioned entry blocks the gate. "Looks like nothing important" is not
> a disposition.
>
> **Shortening the window beats managing it.** Where a feature's files *can* be frozen in this tree
> once its extraction bead is claimed, freeze them — new work goes to the new repo from day one and
> the drift diff stays empty by construction. Where that is not practical (Format now; Action Item
> throughout), run the drift check at **every session close** during the window, so the list is
> reviewed while the change is fresh rather than reconstructed from a diff months later.
>
> **A tag is not a branch.** The old tree keeps moving and keeps deploying; the tag only fixes the
> point the diff is taken from. Nothing here freezes `master` or interrupts the TEST/PROD cycle.

**Also superseded 2026-09-22 — §0's three-way "Where a Phase 1 bead's work lands" split.** The rule
was: mechanism → `NUUTS-Shell`; a namespace rename over unported source → `GActionSheet`; anything
extending the pytest suite → `GActionSheet`. The third carve-out was retired on 2026-09-22 on its
own terms (its premise, that `NUUTS-Shell` had no harness, was already false when written). The
second was retired by the tag model: a feature's source is migrated at a fixed commit *before* a
rename touches it, so "a rename over unported source" is no longer a case that arises. One rule
remains — every migration bead executes in `NUUTS-Shell`.
