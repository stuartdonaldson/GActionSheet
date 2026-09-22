# NUUTS Phase 6 — `WebApp.js` split and homeless-file classification (DESIGN PROPOSAL)

**Status: proposal, not a decision. Phase 6 is not authorized to execute.** This document exists so
that whoever opens Phase 6 — or an earlier-than-planned slice of it — reviews a concrete design
instead of a blank page. Nothing here amends `nuuts-refactoring-plan.md` §3 until an owner says so.

**Written ahead of its dependencies, deliberately.** The plan's own ordering rationale
(`nuuts-refactoring-plan.md` §7, "Parallelism") says Phase 6 waits for Phases 4 and 5 "because its
scope is defined by what is left". Neither has started. This document therefore separates, in §D,
what can be classified today from what genuinely cannot — rather than guessing past the plan's
"measure before planning the hard cut" discipline.

**Scope widened beyond the Action-Item question.** The Phase 2 measurement
(`nuuts-phase2-measurement.md`) framed `WebApp.js`'s non-shell residue as "37 Action-Item
definitions". That framing is an undercount of the problem, not of Action Item: the residue is
Action Item **and** Format **and** Export. Every top-level definition is classified below, not only
the Action-Item-looking ones.

---

## 1. Method, and the count reconciliation

Same extraction the measurement bead used: column-0-anchored `function`/`const`/`let`/`var`/`class`
declarations in `src/WebApp.js`, so nested declarations are excluded.

```bash
grep -nE '^(function|const|let|var|class)[[:space:]]' src/WebApp.js
```

**This returns 96 definitions today; the measurement reported 91.** `src/WebApp.js` has gained
definitions since `gts-lrss` ran (the `gc_format_run` single-invocation collapse, `gts-v4d7`, and
the fixture-docx routes, `gts-atpv.36`/`.41`, account for most of the delta). The 96 below are the
current file at `src/WebApp.js` (4600 lines). Classification was done by reading each definition's
body and header comment, plus a route-to-test-file map (`grep` of each route name across `tests/`
and `scn/`) to ground "who actually consumes this".

Classification buckets, per the plan's §3 layers:

| Bucket | Meaning |
|---|---|
| **Shell** | Routing, gate, identity, logging, version, deploy-time config — stays in `WebApp.js` or moves to an existing shell file |
| **AIT** | Action Item — Actions-sheet model, action-row read/write, chip and team surfaces |
| **FMT** | Format — GC Format rule dispatch, its configurator surface, its fixture tooling |
| **EXP** | Export — document exporter routes and its config |
| **contested** | Assigned, but the assignment is a judgment call; the column names the rival home |

There is no separate "Unclear" bucket: every symbol gets a primary home, and the ones that are
genuinely arguable are marked `contested` with the rival named, which is more actionable than a
fifth pile. §D says which of the contested ones are *blocked* rather than merely arguable.

---

## 2. Headline result

| Bucket | Count | Share |
|---|---|---|
| Action Item (`AIT_`) | **53** | 55% |
| Shell | **21** | 22% |
| Format (`FMT_`) | **16** | 17% |
| Export (`EXP_`) | **6** | 6% |
| *of which contested* | *15* | *16%* |
| *of which hard-blocked on Phase 4/5* | *7* | *7%* |

**Three findings the Phase 2 measurement did not surface:**

1. **`WebApp.js` carries a Format feature, not just an Action-Item one.** 16 definitions — roughly
   lines 2028–2785 plus the `?cmd=gcformat_config` landing page — are GC Format. `_gcFormatExecute`
   alone is a ~230-line rule-dispatch core with a documented contract, living in the shell file.
   Under the plan's §3 table, `GcFormat.js`/`GcFormatRules.js`/`GcFormatDialog.html` are Format's
   whole GAS surface. **They are not.** Phase 4 moves Format to `NUUTS-Format` — if it moves only
   the files §3 names, Format's server-side route handlers are left behind in the shell and the
   extracted repo is not the feature.
2. **A Format → Action Item call already exists.** `_handleGcFormatGetContext` calls
   `_readDocDataRow(_openActionSheetSpreadsheet(), docId)` purely to populate `docName` in the
   configurator's context response. That is Format code reading the Action-Item DocData sheet. It is
   the only cross-feature call found in either direction and it is load-bearing for Phase 4, not
   Phase 6.
3. **The shell's portal-base URL is defined inside an Action-Item-bound file.**
   `_VERIFIED_TEAM_PORTAL_DEST` / `_verifiedTeamPortalBase` are defined in `src/DocView.js` and
   called from `WebApp.js` twice — once by the Action-Item chip preview (line 211) and once by the
   **Format** configurator landing page (line 324). If `DocView.js` goes to Action Item (§B says it
   should), Format depends on an Action-Item file for a URL constant.

---

## 3. §A — Classification of all 96 `WebApp.js` definitions

Line numbers are current-file, for locating only.

### A.1 Shell — core routing, gate and identity (9)

| Line | Symbol | Note |
|---|---|---|
| 58 | `doGet` | route dispatcher |
| 154 | `WEBAPP_DOGET_ROUTE_TABLE` | becomes a registry consumer at Phase 1 |
| 573 | `doPost` | route dispatcher |
| 808 | `WEBAPP_ROUTE_TABLE` | same |
| 941 | `_checkRouteGate` | gate machinery |
| 964 | `_checkWebappSecret` | gate machinery |
| 37 | `_handleVersionRequest` | deploy-verification contract |
| 53 | `_extractDeploymentId` | ditto |
| 4594 | `_extractDocIdFromString` | **contested** (rival: AIT). Pure Drive-ID-from-URL parser. Both current callers (`ArchiveManager.js`, `ActionSnapshot.js`) are Action Item, but Format and Export both take caller-supplied `docId`/URL inputs, so this is a "two features would each need a copy" case → `Util.js` |

### A.2 Shell — deploy-time config and logging probes (6)

| Line | Symbol | Note |
|---|---|---|
| 705 | `_handleSetWebappUrl` | deploy hook target |
| 991 | `_handleSetTestToken` | deploy hook target |
| 1021 | `_handleSetAxiomConfig` | deploy hook target |
| 1082 | `_handleAxiomProbe` | GasLogger → Axiom path probe |
| 1706 | `_handleVerifyLogErrorRedaction` | logging-redaction assertion |
| 685 | `_handleGetTestConfig` | returns `TEST_SHEET_ID`, `WEBAPP_URL`, `BUILD_INFO.version`, Axiom health — shell state only |

### A.3 Shell — shared test-support document scaffolding (6)

These are generic Google-Docs/Drive manipulation routes with consumers in **more than one feature's
suite**. None is routing, gate, identity, logging or version — see §E(c).

| Line | Symbol | Consumers | Note |
|---|---|---|---|
| 3558 | `_handleDumpDocParagraphs` | Format picker tests, Export tests, `test_admin_doc_scan.py`, the differential oracle | **contested** (rivals: FMT/EXP) |
| 3637 | `_handleDumpRawDocsApi` | `scn/contract.py` only (spike capture) | **contested** (rival: FMT) |
| 4032 | `_handleSeedDocContent` | Format, Export and Action-Item suites + both oracle runners | **contested** (rival: EXP) |
| 4063 | `_handleRenameDocForTest` | export-folder-isolation test only, but a bare `DriveApp.setName` | **contested** (rival: EXP) |
| 4471 | `_handleAppendDocParagraph` | `scn/session.py` act; scanner-lane and idempotency tests | **contested** (rival: AIT) |
| 4537 | `_handleJourneySession` | `scn/session.py`; UI smoke, scoped-drive, route-contract tests | journey doc lifecycle, feature-neutral |

### A.4 Format — 16

| Line | Symbol | Note |
|---|---|---|
| 309 | `_handleGcFormatConfigPage` | `?cmd=gcformat_config` landing page; calls `_verifiedTeamPortalBase` (see §C.2) |
| 2028 | `_handleGcFormatDocument` | route handler; browser-caller identity gate via `_resolveDocAccessTier` |
| 2117 | `_gcFormatExecute` | **the rule-dispatch core** (~230 lines) |
| 2345 | `_handleGcFormatGetSavedOperations` | |
| 2393 | `_handleGcFormatGetDialogContext` | |
| 2458 | `_handleGcFormatRunStage` | |
| 2542 | `_GC_FORMAT_PROGRESS_TTL_S` | |
| 2543 | `_gcFormatProgressCacheKey` | |
| 2593 | `_handleGcFormatRun` | single-invocation collapse (`gts-v4d7`) |
| 2751 | `_handleGcFormatGetContext` | **carries the FMT → AIT `_readDocDataRow` call** |
| 3766 | `FIXTURE_DOCX_MIME` | **contested** (rival: Shell) — fixture-docx block, see §D.1 |
| 3767 | `FIXTURE_GDOC_MIME` | **contested** (rival: Shell) |
| 3779 | `_resolveFixtureFolder` | **contested** (rival: Shell) |
| 3826 | `_uploadAndConvertFixtureDocx` | **contested** (rival: Shell) |
| 3856 | `_handleImportFixtureDocx` | **contested** (rival: Shell) — authored under `gts-atpv` (GC Format) |
| 3918 | `_handleCloneFixtureDoc` | **contested** (rival: Shell) — sole test consumer is `test_gc_format_master_journey.py`, but `scn/session.py` exposes it generically |

### A.5 Export — 6

| Line | Symbol | Note |
|---|---|---|
| 1052 | `_handleSetExportConfig` | sets `EXPORT_ROOT_FOLDER_ID` — a **feature** config setter currently sitting with the shell's deploy-time setters (§E(c)) |
| 3697 | `_handleExportDocumentJson` | headless seam into `Procedure-Exporter.js`'s `exportDocument_` |
| 3974 | `_handleRunExportForDialogTest` | |
| 4008 | `_handleGetExportProgressForDialogTest` | |
| 4086 | `_handleDumpExportIndexForTest` | calls `ExportFolderMap.js` |
| 4112 | `_handleCreateDocComment` | **contested** (rival: Shell) — generic `DriveV3.Comments.create`, but every consumer is export comment-traceability |

### A.6 Action Item — 53

**Actions-sheet row store (14)** — the block the five bidirectional files reach into:

| Line | Symbol |
|---|---|
| 15 | `_ACOL` (column map from `CONTRACT_SCHEMA.sheetAction`) |
| 1225 | `_loadExistingRowsByGlobalId` |
| 1239 | `_loadExistingRowsByGlobalIdInline` |
| 1254 | `_extractExistingRowsByGlobalId` |
| 1287 | `_rowIdentityKey` |
| 1844 | `_loadRowsForDocUrl` |
| 1855 | `_loadRowsForDocUrlInline` |
| 1875 | `_extractRowsForDocUrl` |
| 4240 | `_findSheetActionsForDoc` |
| 4254 | `_findSheetActionsForDocInline` |
| 4272 | `_extractSheetActionsForDoc` |
| 2985 | `_patchActionStatusCore` |
| 3484 | `_editActionRowCore` |
| 4589 | `_extractDocNameFromFormula` |

**Actions-sheet field shape (4):** `TEAM_ACTION_FIELDS` (3097), `TEAM_ACTION_FIELDS_WITH_TEAM`
(3113), `IMPORTABLE_ACTION_FIELDS` (3120), `TEAM_ACTIONS_DEFAULT_WINDOW_DAYS` (3126).

**Team-view read model (4):** `TEAM_VIEW_ALL_TIME_WINDOW_DAYS` (343), `_resolveTeamIdForDoc` (3136),
`_readTeamActions` (3180), `_projectFields` (3281).

**doGet HTML surfaces (8):** `_handlePreviewNotice` (192), `_renderPreviewNotice` (243),
`_handleTeamView` (362), `_renderTeamView` (426), `_handleRegister` (470), `_parseDocIdInput` (514,
**contested** — rival Shell; pure parser but single Action-Item caller), `_renderRegisterForm` (522),
`_renderRegisterResult` (539).

**Production doPost handlers (10):** `_handleUpsertActionRows` (1131), `_handleSyncActionRows`
(1315), `_handleSyncDocument` (1939), `_handleInsertTrackerTable` (1969), `_handleMarkDocNotFound`
(2785), `_handleDeleteActionRow` (2916), `_handlePatchActionStatus` (2956),
`_handleListImportableActions` (3039), `_listImportableActionsData` (3060), `_handleForwardActionRows`
(3383).

**Test-support doPost handlers (10):** `_verifyActionRowsCore` (1659), `_handleVerifyActionRows`
(1725), `_handleVerifyChipIntegrity` (1748), `_handleImportSelectedForTest` (3306),
`_handleEditActionRow` (3451), `_handleReadTeamActions` (4159), `_handleFindSheetActions` (4205),
`_handlePatchActionStatusAtdd` (4318), `_handleForwardActionRowsAtdd` (4365),
`_handleDeleteActionRowAtdd` (4427).

**Dispatch wrappers (3):** `_dispatchBootstrap` (723, **contested** — follows wherever
`TestFixtures.js` lands, see §B.6), `_dispatchPatchActionStatus` (746), `_dispatchDeleteActionRow`
(749).

---

## 4. §B — Homes for the five unclassified files

The Phase 2 measurement left `TeamListing.js`, `TeamSync.js`, `TeamActionWrite.js`, `DocView.js`,
`Admin.js` unclassified because §3's Shell row says "team/portal identity", which *could* be read as
covering them. Reading their bodies resolves it: **identity resolution is not in these files.** Every
one of them calls `AccessControl.js` (`_resolveIdentityAndAccessTier`, `_authorizeDocWrite`,
`_verifySignedAssertion`) to do the identity work and then operates on Actions-sheet rows. They are
consumers of the shell's identity boundary, not part of it.

| File | Lines | Home | Target module | Rationale |
|---|---|---|---|---|
| `TeamListing.js` | 122 | **AIT** | `AIT_ActionPortalRead.js` (new; with `DocView.js`) | `_handleListTeamActions` is a thin tier gate in front of `_readTeamActions`; its response rows *are* `TEAM_ACTION_FIELDS` |
| `DocView.js` | 108 | **AIT** | `AIT_ActionPortalRead.js` (new) | View B is `_findSheetActionsForDoc` + `_readDocDataRow` behind a tier gate — **except** its two portal-URL symbols, which go to Shell (below) |
| `TeamSync.js` | 67 | **AIT** | `AIT_ActionPortalWrite.js` (new; with `TeamActionWrite.js`) | tier gate in front of `SyncManager.js`'s `syncDocument` |
| `TeamActionWrite.js` | 128 | **AIT** | `AIT_ActionPortalWrite.js` (new) | tier gate in front of `_editActionRowCore` / `_patchActionStatusCore`; its own file header says it "never re-implements" the mutation cores |
| `Admin.js` | 91 | **Shell** | stays `Admin.js`, shell-owned | `bootstrapSecret` + `setScriptProperties` operate on Script Properties and the `ADMIN_SECRET` credential. Zero Actions-sheet content, zero feature knowledge. It is credential and configuration machinery — the same layer as `_handleSetWebappUrl`. Every NUUTS repo will want it; the shell is where one copy lives |

**Split out of `DocView.js` regardless of the above:** `_VERIFIED_TEAM_PORTAL_DEST` and
`_verifiedTeamPortalBase` → **Shell** (`Util.js` or `Constants.js`). Format's configurator landing
page already calls `_verifiedTeamPortalBase`. Leaving it in an Action-Item file creates FMT → AIT
coupling for a URL constant, and it is blocking for Phase 4, not Phase 6.

**Four new-file names above are placeholders**, chosen to keep the grouping visible; the `AIT_`
prefix per D2 applies to files and functions alike, and the actual names are the extracting bead's
to pick.

### B.6 A sixth homeless class the measurement excluded

`gts-lrss` explicitly scoped out `AtddContracts.js`, `ContractSchema.js`, `TestFixtures.js` (4698
lines), `TestWebApp.js`, `PROBE.js`, `SPIKE.js`, `SPIKE-CommentPosition.js` as "test/contract/spike
infrastructure, not a feature owner". That is correct as a *measurement* boundary and wrong as a
*classification* boundary: after the split these files must live somewhere, and `TestFixtures.js` is
larger than `WebApp.js`.

Not designed here — flagged as a gap with a recommended shape:

- `ContractSchema.js` — Shell (it is the cross-boundary schema both sides read), with each feature
  contributing its own schema fragment the way Phase 1's composer merges manifest fragments.
- `AtddContracts.js`, `TestWebApp.js` — Shell (the harness ↔ GAS boundary itself).
- `TestFixtures.js` — overwhelmingly Action Item (it hardcodes the TEST sheet), but 4698 lines is its
  own measurement bead, not a line in this table.
- `PROBE.js`, `SPIKE*.js` — already PROD-excluded; retire or park with whichever feature the spike
  belonged to, at Phase C.

**Recommendation: file an `[INF]` measurement bead for this class before Phase 6 plans its cut**, the
same shape as `gts-lrss`.

---

## 5. §C — What each move costs structurally

GAS has one flat global scope today, so every cross-file call is a bare identifier. Moving code
across a future repo boundary turns some of those into cross-repo calls, which the composer copies
into one script project — so they keep *working*, but they stop being reviewable, testable or
lintable as a boundary. The plan's §2/§A.6 position is that prefixes are a correctness requirement;
the corollary is that a bare call that crosses a feature boundary must become a **declared
interface**, not stay an accident of flat scope.

### C.1 Calls that stop being cross-file when the row store moves (the good case)

`ActionSnapshot.js`, `TeamListing.js`, `TeamActionWrite.js`, `DocView.js` and `WorkspaceAddonCard.js`
currently reach *into `WebApp.js`* for `_extractDocIdFromString`, `TEAM_ACTION_FIELDS_WITH_TEAM`,
`_readTeamActions`, `_editActionRowCore`, `_loadExistingRowsByGlobalId`, `_patchActionStatusCore`,
`_findSheetActionsForDoc`. **Every one of those is AIT → AIT once §A.6's row store moves out of the
shell.** This is the single largest structural win available: it does not create an interface, it
deletes a boundary crossing. The measurement's ten bidirectional files drop to a smaller set purely
as a consequence of splitting the file, before any repo move happens.

### C.2 New interfaces the split *creates*

| Direction | Concrete call today | What it needs |
|---|---|---|
| **FMT → AIT** | `_handleGcFormatGetContext` → `_readDocDataRow(_openActionSheetSpreadsheet(), docId)` for `docName` | Either (a) drop `docName` from the context response and have the page read it from Drive, or (b) a declared `AIT_getDocDisplayName(docId)` the Format repo calls. (a) is cheaper and removes the dependency entirely; **needs the Format configurator's contract frozen to choose** (§D.2) |
| **FMT → Shell** | `_handleGcFormatConfigPage` → `_verifiedTeamPortalBase` (currently in `DocView.js`) | Move the symbol to Shell (§B). No interface needed after the move |
| **AIT → Shell** | all four portal files → `_resolveIdentityAndAccessTier`, `_authorizeDocWrite`, `_verifySignedAssertion` | A declared shell identity interface. This is the boundary Phase 1's plugin contract should name explicitly — today it is three bare identifiers |
| **Shell → AIT / FMT / EXP** | both route tables hold bare handler references (`handler: _handleGcFormatRun`) | **Phase 1's route registry.** A shell that names feature handlers in its own source is not a shell. Until the registry lands, every extraction leaves the shell holding a reference to a symbol it does not own — the exact `ReferenceError` class `eslint no-undef` exists to catch (project `CLAUDE.md`, Backstop rules) |
| **AIT → AIT (internal)** | `SyncManager.js`'s 37/97 fan-in | Unchanged by this design. Still Phase 6's real work, per plan §0 |

### C.3 The route-table mechanics are the gating constraint

Both route tables are object literals evaluated at script-load time, so a bare handler reference to a
file excluded from a build throws `ReferenceError` on **every** request, not only that route's —
`WEBAPP_ROUTE_TABLE`'s `spike_comment_position` entry documents this and works around it with a
deferred `function (payload) { return _handleSpikeCommentPosition(payload); }` wrapper plus an
`enabledCheck`. **Any feature extraction that leaves the shell's table naming a feature handler
inherits that failure mode for real, not just for spikes.** This is why §F puts the registry ahead of
the repo move, and why the in-repo file splits (F1–F6) are safe before it: within one script project
the flat scope still resolves every name.

---

## 6. §D — Classifiable now vs. genuinely blocked on Phase 4/5

**89 of 96 are classifiable now.** Their domain is legible from the body and the consumer set; no
amount of Format or Export code moving out changes whether `_editActionRowCore` is Action Item.

### D.1 Hard-blocked — 6 symbols: the fixture-docx block

`FIXTURE_DOCX_MIME`, `FIXTURE_GDOC_MIME`, `_resolveFixtureFolder`, `_uploadAndConvertFixtureDocx`,
`_handleImportFixtureDocx`, `_handleCloneFixtureDoc`.

Assigned FMT above because every current consumer is GC Format (`gts-atpv.36`/`.41`,
`test_gc_format_master_journey.py`) — but `scn/session.py` exposes them as generic acts, and **the
one suite that would tell us whether Export needs them is the 117-test `doc_export_wip` set that has
not run since 2026-09-05** (plan §6a). Export's document-exporter tests work from real `.docx`
fixtures; if the baseline run shows them reaching for docx→Gdoc conversion, this block is Shell
test-support, not Format. Phase 5's baseline run answers it. Until then, **classify FMT
provisionally and do not move the block** — moving it into `NUUTS-Format` and then needing it in
`NUUTS-Export` is a cross-repo dependency of exactly the kind §6b exists to prevent.

### D.2 Hard-blocked — 1 seam: `_handleGcFormatGetContext`'s DocData read

Whether Format keeps a `docName` in its context response is a Format contract question that Phase 4
freezes. Classifying the *symbol* is not blocked (it is FMT); **resolving the dependency is.**

### D.3 Soft — 5 contested test-support routes, decidable now with a stated default

`_handleDumpDocParagraphs`, `_handleDumpRawDocsApi`, `_handleSeedDocContent`,
`_handleRenameDocForTest`, `_handleCreateDocComment`. Their consumer sets span feature suites today,
so **Shell is the safe default now**, and Phase 5's baseline may later show one or two can become
Export-private. Assigning Shell costs nothing if that happens (a later narrowing is a cheap move);
assigning EXP now and being wrong costs a cross-repo dependency. Default Shell, revisit at Phase 5.

### D.4 Not blocked, contrary to the plan's assumption

The plan says Phase 6's scope "is defined by what is left" after Formats and Export move. For
`WebApp.js` that is **only true of the 7 symbols above**. The other 89 do not become clearer by
waiting — and two of them (§2 findings 1 and 3) are Phase **4** blockers that the wait would have
hidden until Format's extraction ran into them. That is the substantive argument for doing this
design work now rather than at Phase 6: it moves two discoveries earlier, not later.

---

## 7. §E — Self-review of this design

### (a) Circular dependencies it would introduce

- **FMT → AIT → Shell → FMT is the live risk.** The FMT → AIT edge is real today (`_readDocDataRow`
  for `docName`). The Shell → FMT edge is created the moment the shell's route table names
  `_handleGcFormatRun`. With AIT → Shell for identity, the graph closes. **Both non-AIT edges are
  removable:** the route-table edge by Phase 1's registry (§C.3), the DocData edge by dropping
  `docName` (§C.2). If neither is removed, this design produces a genuine cycle and should not be
  executed. **Stated as a precondition, not a caveat.**
- **No AIT → FMT and no AIT → EXP call was found** in either direction outside the route tables.
  Export's clean-cut status from the 2026-08-27 measurement survives this analysis.

### (b) Symbols assigned two homes' worth of work

- `_handleDumpDocParagraphs` has consumers in the Format oracle, the Export suite **and**
  `test_admin_doc_scan.py`. It cannot be private to any feature. Assigned Shell — correct, but it
  means the shell owns a Docs-API structural dump route, which is not shell-shaped (see (c)).
- `_handleCreateDocComment` and `_handleSeedDocContent` are generic Drive/Docs passthroughs with
  feature-specific *reasons for existing*. Assigning by consumer rather than by authorship is the
  rule applied here; it is stated so a reviewer can reject it deliberately.
- `_extractDocIdFromString` vs `_parseDocIdInput` are assigned to **different** buckets (Shell and
  AIT) despite one calling the other. That is intentional — the inner one is a pure parser worth
  sharing, the outer adds a bare-ID fallback used only by Action Item's register form — but it is a
  boundary drawn through two adjacent 5-line functions, which is the sort of line that gets redrawn
  in review. Low stakes either way.
- **No symbol is assigned to two homes.** Each of the 96 appears exactly once.

### (c) Does Shell shrink to routing + gate + identity + logging + version?

**No — and this is the design's weakest point.** After the proposed split the shell keeps 21 of 96:

| Shell sub-group | Count | Matches §3's shell definition? |
|---|---|---|
| Routing, gate, identity, version | 9 | **Yes** |
| Deploy-time config + logging probes | 6 | **Yes** (deploy pipeline is explicitly §3 Shell) |
| Shared test-support doc scaffolding | 6 | **No** |

Three consequences a reviewer should decide on:

1. **§3's Shell row has no home for a shared test-support surface.** Either §3 gains that row
   explicitly, or these six move to a shell-owned test-support module (`TestWebApp.js` is the obvious
   host — it already describes itself as the HTTP fixture dispatcher). The second is preferable: it
   keeps the *file* `WebApp.js` honest even if the *repo* still owns the routes.
2. **`_handleSetExportConfig` proves the shell must not own feature config setters.** It sets
   `EXPORT_ROOT_FOLDER_ID` and currently sits in the shell's deploy-setter block. Phase 1's plugin
   contract needs a slot for "a feature contributes a deploy-time config route", or every future
   feature re-opens `WebApp.js` to add one — which is the pattern this whole program exists to end.
3. **Even at 9/96, the shell's two route tables still name 75 feature handlers.** The shell file
   shrinks from 4600 lines to roughly 900 by this design, but it is not *decoupled* until the
   registry lands. Do not read the line-count drop as the boundary being achieved.

---

## 8. §F — Proposed extraction groupings

Ordered, small, individually reviewable, each a candidate `[IMP]`/`[TST]` pair. **F1–F6 are in-repo
file splits inside one script project** — flat scope still resolves every name, so they are safe
before the repo moves and before Phase 1. F7–F9 require the mechanism.

| # | What moves | Where | Regression risk | Gate suggestion |
|---|---|---|---|---|
| **F1** | `_extractDocIdFromString`; `_VERIFIED_TEAM_PORTAL_DEST` + `_verifiedTeamPortalBase` (out of `DocView.js`) | `Util.js` / `Constants.js` | **Low.** Pure relocation of 3 symbols. Risk is a missed call site → `ReferenceError` at runtime; `pnpm run lint` (`no-undef`) catches exactly this class | lint + targeted subset; `regression=pending` |
| **F2** | The 16 Format definitions (§A.4), minus the fixture block (§D.1) — so 10 | new `GcFormatRoutes.js` (or append to `GcFormatRules.js`) | **Low-medium.** Relocation only; route table keeps pointing at the same names. `_gcFormatExecute` has 3 callers, all moving with it. **Do F2a first:** resolve the `_readDocDataRow` call (§C.2) or the move carries the FMT→AIT edge into the new file | Format suite (`test:regression:format`) |
| **F3** | The 6 Export definitions (§A.5) | new `ExportRoutes.js` (or append to `Procedure-Exporter.js`) | **Medium — unmeasurable today.** Export's suite has not run since 2026-09-05 (§6a). **Blocked on Phase 5's baseline run**, not on Phase 5 itself; the baseline is separable and can be taken standalone | Export baseline must be green first |
| **F4** | The 6 shared test-support routes (§A.3) | `TestWebApp.js` | **Low.** No production caller by construction | full targeted subset |
| **F5** | The Action-Item row store — §A.6's 14 row-store symbols + 4 field-shape constants + 4 team-view read symbols (**22**) | new `AIT_ActionRowStore.js` | **Medium.** The largest single move, and the highest-value one: it is what stops `ActionSnapshot.js`/`TeamListing.js`/`TeamActionWrite.js`/`DocView.js` reaching into the shell file (§C.1). Snapshot-fallback pairs (`*Inline`) must move **together** — splitting a fallback from its primary is a silent correctness change under the `gts-5kyu` snapshot path | Action suite (`test:regression:action`), both tiers |
| **F6** | The 20 remaining Action-Item doPost handlers (10 production + 10 test-support) + 3 dispatch wrappers | new `AIT_ActionRoutes.js` | **Low-medium** once F5 has landed (they call the store, which is already relocated) | Action suite |
| **F7** | The 8 Action-Item doGet HTML surfaces (§A.6, preview/teamview/register) | new `AIT_ActionPages.js`; shell keeps `_renderBrandedPage` | **Medium.** `?cmd=preview` and `?cmd=register` are anonymous production entry points; `register` additionally carries the known elevation-of-privilege finding (`bd remember doget-register-elevation-risk`) — **do not silently alter its gate while moving it** | Action suite + UI tier |
| **F8** | `TeamListing.js` + `DocView.js` → `AIT_ActionPortalRead.js`; `TeamSync.js` + `TeamActionWrite.js` → `AIT_ActionPortalWrite.js` (§B) | AIT | **Medium.** Four live portal routes behind signed-assertion gates. Requires F1 (portal-base symbol) and F5 (mutation cores) first | `test_team_*` + portal hardening tests |
| **F9** | Route tables → Phase 1 route registry; features contribute their own routes | Shell + each feature | **High, and the real cut.** Everything above is relocation within one flat scope; this is the first step where a name can fail to resolve at build time | **Requires Phase 1.** Composer assertion "every `runFunction` resolves" (§A.3 step 5) is the gate |

**Ordering rationale:** F1 unblocks Phase 4 (it removes Format's dependency on an Action-Item file).
F2 makes Phase 4's extraction complete rather than partial. F5 is the one that retires most of the
measurement's bidirectional coupling and should not wait for Phase 6 — it is a pure in-repo split
with an existing suite. F9 is the only step that genuinely needs the mechanism, and it is last.

**Explicitly out of scope of this design:** `SyncManager.js`'s 37/97 fan-in. Nothing above touches
it, and per plan §0 it remains Phase 6's largest single piece of work.
