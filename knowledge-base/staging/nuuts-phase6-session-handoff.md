# NUUTS Phase 6 prep — session handoff: WebApp.js shape, remote util/diag/test/admin surface, work done

**Status:** in-progress design + first implementation slice. Not a decision record — see
`nuuts-phase6-webapp-split-design.md` for the design itself and `nuuts-refactoring-plan.md` for
the governing plan. This doc exists so the next session (or reviewer) doesn't have to reconstruct
session state from bd + git diff.

---

## 1. Target shape of `WebApp.js` (confirmed this session)

Directive from the user: **other than common diagnostic/admin functions, `WebApp.js` should be a
thin dispatcher.** "Common" util functions count too, but `WebApp.js` may not be the right home
for them even so — they belong in `Util.js`/`Constants.js` if they're genuinely feature-neutral,
not left in the shell file just because they're widely called.

**Stays in `WebApp.js` (13 symbols) — dispatch + diagnostic/admin:**

| Group | Symbols |
|---|---|
| Dispatch machinery | `doGet`, `WEBAPP_DOGET_ROUTE_TABLE`, `doPost`, `WEBAPP_ROUTE_TABLE`, `_checkRouteGate`, `_checkWebappSecret` |
| Deploy-verification | `_handleVersionRequest`, `_extractDeploymentId` |
| Diagnostic/admin handlers | `_handleSetWebappUrl`, `_handleSetTestToken`, `_handleSetAxiomConfig`, `_handleAxiomProbe`, `_handleVerifyLogErrorRedaction`, `_handleGetTestConfig` |

**Everything else (83 of 96 current definitions) is slated to move** per the design's §F
extraction groupings (F1–F9) — Action Item (53), Format (16), Export (6), and the 6-symbol shared
test-support block that goes to `TestWebApp.js` (still Shell-owned, just not in the dispatcher
file). Full per-symbol classification is in the design doc §A.

**`Admin.js` is a separate file already, not `WebApp.js`-resident**, and stays Shell — it's pure
Script-Property/`ADMIN_SECRET` credential machinery (`bootstrapSecret`, `setScriptProperties`),
zero Actions-sheet/feature content.

**Explicitly declined this session:** a new `ADM_` route/function set for generic Drive/Properties
mechanism (folder scan, doc copy, doc trash, doc-level properties). Checked the actual code —
no shared layer exists today; every feature that touches `DriveApp`/`PropertiesService` already
rolls its own (`AccessControl.js` for identity-driven folder/file access checks, correctly Shell;
`ExportFolderMap.js`/`Procedure-Exporter.js` for Export; `AdminDocScan.js` — despite the name, is
Action-Item domain, not generic admin; `SyncManager.js`'s `_walkFolderForTeam`). No case today
where a second feature needs the same generic mechanism a first feature already implemented.
Creating `ADM_` speculatively would be an abstraction ahead of need (CLAUDE.md's own rule).
Extraction trigger: a genuine second consumer of the same mechanism — at that point it goes to
`Util.js` (ungated, Shell), by the same consumer-count rule the design already applies to
`_handleDumpDocParagraphs` et al. (design §D.3).

---

## 2. The remote-callable util/diag/test/admin surface — as it exists today

Every action below is reachable over HTTP via `doPost`'s `WEBAPP_ROUTE_TABLE` (or `doGet`'s table
for the two GET routes). This is the *current* production surface, before any F-step lands — the
design doesn't remove routes, it only moves which file defines the handler.

### Diagnostic (open or secret-gated, no test credential)

| Action | Gate | Handler | Purpose |
|---|---|---|---|
| `version` (GET+POST) | open | `_handleVersionRequest` | deploy-verification contract: `{ok, version, versionDate, target, deploymentId}` |
| `probe` | open, `payload.probe_run` truthy | — (early-return, no handler) | liveness probe, no credential |
| `axiom_probe` | secret | `_handleAxiomProbe` | GasLogger → Axiom connectivity check |
| `verify_logerror_redaction` | testToken | `_handleVerifyLogErrorRedaction` | asserts logging redaction is working |
| `get_test_config` | secret | `_handleGetTestConfig` | returns `TEST_SHEET_ID`, `WEBAPP_URL`, `BUILD_INFO.version`, Axiom health |

### Admin (`ADMIN_SECRET` — a distinct, higher-privilege credential, never accepted via `testToken`/`secret`)

| Action | Gate | Handler |
|---|---|---|
| `bootstrapSecret` | adminSecret (one-time, self-bootstrapping) | `_handleAdminAction` → `_adminBootstrapSecret` |
| `setScriptProperties` | adminSecret | `_handleAdminAction` |

### Deploy-time config setters (`secret`-gated, called by the deploy pipeline's post-deploy hooks)

`set_test_token`, `set_axiom_config`, `set_export_config`, `set_webapp_url` — each a thin
`PropertiesService` write. `set_export_config` is the one the design flags (§E(c)) as evidence the
shell shouldn't keep absorbing one setter per new feature.

### Test-support (`testToken`-gated — ATDD harness only, never production traffic)

`run_fixture`, `edit_action_row`, `find_sheet_actions`, `read_team_actions`,
`dump_doc_paragraphs`, `dump_raw_docs_api`, `export_document_json`, `import_fixture_docx`,
`clone_fixture_doc`, `run_export_for_dialog_test`, `get_export_progress_for_dialog_test`,
`seed_doc_content`, `rename_doc_for_test`, `dump_export_index_for_test`, `create_doc_comment`,
`begin_journey_session`, `end_journey_session`, `append_doc_paragraph`,
`import_selected_for_test`, `forward_action_rows_test`, `verify_chip_integrity`.

Of these, **6 have consumers spanning more than one feature suite** and are the design's §A.3 /
F4 group (destined for `TestWebApp.js`, not any single feature file):
`dump_doc_paragraphs`, `dump_raw_docs_api`, `seed_doc_content`, `rename_doc_for_test`,
`append_doc_paragraph`, `begin_journey_session`/`end_journey_session` (`_handleJourneySession`).
The rest are single-feature test-support and move with their feature (F2/F3/F5-F7 as classified).

### Dual-gated (`testToken` OR `secret`/`signedAssertion`)

`verify_action_rows`, `patch_action_status`, `delete_action_row`,
`gc_format_document`, `gc_format_run_stage` — production routes with a test-harness escape hatch.

**Spike routes** (`spike_check_access`, `spike_seed_access`, `spike_comment_position`) are
flag-gated and PROD-excluded by design; not in scope for this refactor.

---

## 3. Work done this session

1. **Design produced** (Opus, backgrounded agent, ~140K tokens, 2 attempts — first hit the
   session's Opus rate limit before doing any work, relaunched successfully) —
   `knowledge-base/staging/nuuts-phase6-webapp-split-design.md` (422 lines). Classifies all 96
   current `WebApp.js` top-level definitions plus the 5 previously-unclassified files
   (`TeamListing.js`, `TeamSync.js`, `TeamActionWrite.js`, `DocView.js`, `Admin.js`) into
   Shell/AIT/FMT/EXP, with a self-review pass and 9 ordered extraction steps (F1–F9). Key findings
   beyond the original ask: `WebApp.js` also embeds an undocumented Format feature (16 defs,
   including a ~230-line rule-dispatch core), a live FMT→AIT call, and a Shell-shaped constant
   stranded in an Action-Item file. Full detail in that doc — not repeated here.

2. **bd tracking created:**
   - `gts-0q1z` — parent epic, "WebApp.js thin-dispatcher split: F1-F9 tracking"
   - `gts-ks25` — F1 (relocate `_extractDocIdFromString` + portal-base symbols) — **IN_PROGRESS,
     code done, deploy verification blocked, see §4**
   - `gts-4rex` — F2a (break the FMT→AIT `docName` dependency) — open, not started
   - `gts-411e` — F2 (relocate Format route handlers) — open, blocked on F2a
   - `gts-o36f` — F4 (relocate shared test-support scaffolding to `TestWebApp.js`) — open
   - `gts-oxz5` — F5 (extract the Action-Item row store — highest-value move) — open
   - `gts-ag0v` — F6 (relocate remaining Action-Item doPost handlers) — open, blocked on F5
   - F3 (Export) and F9 (route registry) intentionally **not beaded yet** — F3 is blocked on
     Phase 5's baseline run (hasn't run since 2026-09-05); F9 needs Phase 1's mechanism.

3. **F1 implemented** (code complete, not yet deploy-verified):
   - `_extractDocIdFromString` moved `WebApp.js:4594` → `Util.js`. Confirmed via grep that its
     only callers are `ArchiveManager.js`, `ActionSnapshot.js`, and `WebApp.js` itself — a pure
     Drive-ID parser, not Action-Item-specific despite its old location.
   - `_VERIFIED_TEAM_PORTAL_DEST` + `_verifiedTeamPortalBase()` moved `DocView.js` → `Util.js`.
     This was the Shell-shaped constant stranded in an Action-Item file that the Format
     configurator page also depended on (FMT→AIT coupling for a URL constant) — moving it removes
     that dependency, which is why F1 is sequenced first (unblocks Phase 4).
   - `pnpm run lint`: **0 errors** (208 pre-existing `no-unused-vars` warnings, not this change's
     concern — GAS's flat scope means ESLint's single-file view can't see cross-file callers, a
     known, accepted gap per CLAUDE.md).

## 4. Open / blocked

- **F1's TEST deploy verification is stuck, unrelated to the code change.** Two consecutive
  `pnpm run deploy:test` runs: the GAS webapp itself pushed, redeployed, and verified fine both
  times (`?cmd=version` served the correct new build). Both times the pipeline then failed at the
  **static-portal SIT publish verification** step (`assertPublishedBuild`, polling GitHub Pages at
  `nuuc-it/Static`) — the git push to that repo succeeded both times, but GitHub Pages kept
  serving the prior build (`0.2.5.82`) after 5 minutes / 59-60 poll attempts. This is orthogonal
  to F1's source change (F1 touches no static-portal file). Per standing guidance, stopped after
  the second identical failure rather than retrying further — **needs either a longer wait, a
  direct look at the `nuuc-it/Static` repo/Pages settings, or an explicit decision to skip static
  verification for a deploy that doesn't touch the static portal.** `gts-ks25` cannot close until
  this resolves (or is explicitly waived) and the targeted test gate runs.
- **`src/Util.js` is pre-existing uncommitted work, not created this session.** It already existed
  untracked in the working tree (`_renderBrandedPage`, `_escapeQuotes`, `_jsonResponse` — header
  attributes those to `gts-qfd7`, `review-260910.md` stage `webapp-util-extract`, from before this
  session). F1 added to it; it was not created by F1. Flagging so it isn't mistaken for new scope.
- **F2 is blocked on F2a**, which is itself an open design question, not yet resolved: whether to
  drop `docName` from the Format configurator's context response (cheaper, removes the dependency
  entirely) or add a declared `AIT_getDocDisplayName(docId)` interface. Needs the Format
  configurator's contract owner to pick — see design §C.2.
- **F3 (Export) is blocked on Phase 5's baseline run**, not on this session's work — tracked in
  the plan already (§6a), not re-tracked here.
- **`nuuts-refactoring-plan.md` and `nuuts-phase2-measurement.md` have NOT yet been updated** to
  reference the new design doc or F1's completion. That update is still owed — deferred until F1's
  deploy-verification blocker resolves, so the plan update reflects a real, gate-passed state
  rather than an in-flight one.

## 5. Next steps, in order

1. Resolve the static-portal deploy-verification blocker (this session's F1 code is not the cause;
   see §4).
2. Run F1's targeted test gate once deploy verification passes; close `gts-ks25` with
   `regression=pending` per Backstop rules; update the two plan docs to reference this design and
   F1's completion.
3. Decide F2a's `docName` question, then proceed F2 → F4 → F5 → F6 in the order the design's §F
   ordering rationale gives (F5 is the highest-value move — it retires most of the original
   measurement's bidirectional coupling and doesn't need to wait for anything).
