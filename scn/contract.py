"""
contract.py — load and expose ContractSchema.json (GTaskSheet-5vwu.3).

Single source of truth for field names, headers, column indices, and route names.
Consumed by all scenario harness modules (scn/ai, scn/engine, scn/surfaces, etc.)
to avoid duplicating contract definitions.

Contract semantics: docs/DESIGN.md §ATDD Journey Pre-Code Contract.
Machine-readable schema: src/ContractSchema.js (exported to ContractSchema.json).
"""
import json
from pathlib import Path

# Load ContractSchema.json — path is relative to this file's parent (scn/).
_contract_path = Path(__file__).parent.parent / "ContractSchema.json"
with open(_contract_path) as f:
    _schema = json.load(f)

# Top-level contract shapes
_action_item = _schema.get("actionItem", {})
_sheet_action = _schema.get("sheetAction", {})
_web_app = _schema.get("webApp", {})
_doc_read = _schema.get("documentRead", {})

# ActionItem contract
ACTION_ITEM_FIELDS: list[str] = list(_action_item.get("fields", []))

# SheetAction contract (10 stored columns + 2 derived fields)
SHEET_ACTION_FIELDS: list[str] = list(_sheet_action.get("fields", []))
SHEET_HEADERS: list[str] = list(_sheet_action.get("headers", []))
COLUMNS_BY_FIELD: dict[str, int] = dict(_sheet_action.get("columnsByField", {}))

# Derived fields — not stored columns; resolved from document_formula (col 7)
DERIVED_FIELDS: frozenset[str] = frozenset(["doc_id", "doc_name"])

# WebApp routes (production + test-support)
ROUTE_NAMES: list[str] = list(_web_app.get("routeNames", []))
TEST_ROUTE_NAMES: list[str] = list(_web_app.get("testRouteNames", []))

# Per-route request/response/completion-signal shapes
MESSAGES: dict = dict(_web_app.get("messages", {}))

# Document read model names
MODEL_NAMES: list[str] = list(_doc_read.get("modelNames", []))


# Acceptance Criteria Registry (T24 traceability — see GTaskSheet-1wuu)
# Maps AC identifier to description. Used by scripts/check_coverage.py to validate test coverage.
AC_REGISTRY: dict[str, str] = {
    "b7 write-edit": "B7 action edit via web form",
    "b7 write-status": "B7 action status change via web form",
    "journey idempotent": "Journey idempotency across operations",
    "journey status-change": "Journey status change propagation",
    "journey sync-create": "Journey create action → doc+sheet sync",
    "journey tracker-present": "Journey tracker field presence",
    "journey ui-create": "Journey UI create form",
    "sidebar mutation-baseline": "Sidebar baseline state after mutations",
    "sidebar mutation-changed": "Sidebar state change tracking",
    "sidebar sync-SHEET": "Sidebar SHEET surface sync",
    "sidebar tracker-insert": "Sidebar tracker insert operation",
    "import access-readable": "1dxz P1-P3 - list_importable_actions exposes actions for a readable team",
    "import access-absent": "1dxz P4 - list_importable_actions returns rows:[] for a TeamNotFound docId",
    "import ac1-list": "4gsx AC-1 - Import tab list grouped by source doc (doc_name ASC) and AI-N ASC within group",
    "import ac2-select": "4gsx AC-2 - select all + Import selected inserts new sequential AI-N rows",
    "import ac3-forward": "4gsx AC-3 - source rows marked Forwarded, suffixed, and dirty after import",
    "teamscope teamdata-safety": "S0 - TeamData fixture setup leaves pre-existing rows unchanged; new rows are test-marked only",
    "teamscope direct-match": "S1a - auto-assign when doc is directly in a registered team's folder",
    "teamscope subteam-match": "S1b - auto-assign matches a more specific sub-team folder over its registered parent",
    "teamscope deep-walk": "S1c - auto-assign walks multiple unregistered ancestor levels to the nearest registered folder",
    "teamscope no-match": "S2 - no TeamData match leaves teamScope blank",
    "teamscope updatedoc-override": "S3 - DocData SyncStatus=UpdateDoc overrides document teamScope (DocData wins)",
    "teamscope idempotent": "S4 - second sync with no changes makes no further teamScope writes",
    "teamscope security-gate": "S5 - assertTeamAccess allows valid team-folder access",
    "teamscope teamdata-missing": "S6 - sync completes without assignment when TeamData is empty",
    "teamscope updatedoc-blank": "S7 - UpdateDoc with blank Team Id clears SyncStatus without crash",
    "teamscope sticky-after-move": "S8 - moving an already-assigned doc to another team's folder does not reassign",
    # gts-u6ew.12 (F7) — six journeys asserted but drained no AC; these tag one existing
    # assertion each so the journey reaches the T24 report. See testing guide §6.
    "sync-all reconcile": "Scenario D - syncAll integrity-pass reconciles DocData row counts and doc_name after a sweep across all registered docs",
    "scanner tracker-exclude": "dq6t AC-6 - AI: tokens inside the Action Item Tracker table are excluded from the floating-action scan",
    "menu entrypoint-callsite": "Sheets/Docs menu wrappers (menuSync et al.) are call-sites in their own right, not merely a pass-through to the delegate they invoke (T17)",
    "link-preview status": "cug8 - Editor add-on onLinkPreview card in-card status control converges the sheet row's status (_setStatusFromPreview)",
    "link-preview chip-disclosure": "ADR-0017 - anonymous chip-preview page discloses only non-confidential metadata and never the action text",
    "archive lifecycle": "d33z - a closed, aged action item is swept out of Actions and lands in Archive with globalId and File Id intact",
}

# Harness self-test fixture registry (gts-u6ew.4 / plan R22, finding F10).
#
# These are NOT acceptance criteria — they are tags the harness's own unit tests (test_scn_engine.py,
# test_scn_session.py) use to exercise ScenarioSession/Engine's verify()/expect_absent()/
# verify_all_expectations() machinery in isolation. They used to live in AC_REGISTRY, where they
# inflated the denominator by 27% (37 nominal vs. 27 real ACs) and were permanently counted as
# "uncovered" by scripts/check_coverage.py, since no production scenario ever tags them.
# scripts/check_coverage.py does NOT diff against this dict — it is documentation only.
AC_SELFTEST_FIXTURES: dict[str, str] = {
    "t": "Generic test marker",
    "t1": "Test scenario 1",
    "t2": "Test scenario 2",
    "uc AC-1": "Use case AC-1",
    "uc AC-2": "Use case AC-2",
    "uc TEST": "Use case test marker",
    "uc1 AC1": "Use case 1 AC1",
    "uc1 AC2": "Use case 1 AC2",
    "uc1 AC3": "Use case 1 AC3",
    "uc1 AC4": "Use case 1 AC4",
}

# Entry-Point Registry (T1/T17 entry-point coverage; T24 gap-diff — see GTaskSheet-me6w.2)
# Maps every *state-modifying* GAS entry point across the project to its description. Each
# scenario tags the entry point it exercises; ScenarioSession emits ep.<entry_point>.<surface>
# JUnit properties alongside ac.<tag>.<surface>. scripts/check_coverage.py diffs these keys
# against the emitted ep.* properties — the entry-point half of the gap-diff (T17), binding on
# new harness work per the ratified T24 status note.
#
# Project-wide buildout per GTaskSheet-z6f8 (T24 follow-up 2(b)): enumerates every
# state-modifying entry point in the four call-site classes the entry-point-coverage invariant
# names — menu items, time-based triggers, sidebar/add-on card actions, HTTP routes — plus the
# state-modifying test-support routes. Each description is prefixed with a [category] tag;
# [test-support ...] flags entries that exist only for the test harness (not product surface).
# Read-only / navigation entry points are intentionally NOT registered — the invariant scopes to
# state-modifying call-sites only. Those exemptions are no longer prose: the UI-handler ones are
# enumerated machine-readably in ENTRY_POINT_SOURCE_EXEMPT below, which
# scripts/check_entry_point_extraction.py reads (gts-u6ew.11). Read-only doPost routes
# (find_sheet_actions, verify_action_rows, get_test_config, ...) remain prose-only, since the
# route class is out of that extractor's scope — see that script's docstring.
#
# Entry points with no current scenario call-site are listed in ENTRY_POINT_DEFERRED below;
# check_coverage.py treats those as explicitly warn-only (enumerated but not yet asserted),
# so the gap-diff stays green while the deferral backlog (EPIC GTaskSheet-rz4k) converts each
# to a real, tagged, durable-state call-site assertion.
ENTRY_POINT_REGISTRY: dict[str, str] = {
    # ── Core / covered ─────────────────────────────────────────────────────────────
    "syncDocument": "[core] syncDocument(docId) — auto-assign / UpdateDoc-override / idempotent re-sync",
    "assertTeamAccess": "[core] assertTeamAccess(teamId, ss) — team-scoped security gate on filtered reads",
    # ── Workspace add-on card actions (WorkspaceAddonCard.js) ────────────────────────
    "syncDocument.onSyncNow": "[workspace-card] syncDocument(docId) via onSyncNow ('Sync' button, "
        "doc-context) — distinct call-site from the run_fixture/Web-App path; getActiveSpreadsheet() "
        "is null here (GTaskSheet-yuvq)",
    "onSetActionStatus": "[workspace-card] onSetActionStatus(e) — per-row status control -> sidebarSetStatus",
    "onDeleteAction": "[workspace-card] onDeleteAction(e) — per-row delete control -> sidebarDeleteAction",
    "onInsertTrackerTable": "[workspace-card] onInsertTrackerTable() — 'Insert tracker' button -> insertTrackerTable",
    "importSelectedSubmit": "[workspace-card] _submitImport(e) — Import tab 'Import selected' button: "
        "select+insert+upsert+forward (AC-2/AC-3/EPIC-D). The CHECK_BOX SelectionInput state cannot be "
        "driven via Playwright; importSelectedForTest is the interim surrogate (EPIC GTaskSheet-pw5x)",
    # ── Editor add-on card actions (EditorAddonCard.js) ──────────────────────────────
    "_submitCreateAction": "[editor-card] _submitCreateAction(e) — editor add-on create-action submit",
    "_setStatusFromPreview": "[editor-card] _setStatusFromPreview(e) — link-preview status dropdown -> _scheduleSheetUpdate",
    # ── Installable triggers ─────────────────────────────────────────────────────────
    "syncAll": "[trigger] syncAll() — 30-min time-based sweep (TriggerManager.js); ID-map P1-1 call-site",
    "onActionSheetEdit": "[trigger] onActionSheetEdit(e) — onEdit installable trigger (SyncManager.js); ID-map P1-2",
    "_processPendingSheetUpdates": "[trigger] _processPendingSheetUpdates(e) — async ACTION_SHEET_QUEUE drain (EditorAddonCard.js)",
    # ── Sheets menu items (MenuHandler.js) — state-modifying only ────────────────────
    "menuSync": "[menu] menuSync -> syncAll() (Action Sync > Sync)",
    "menuEnsureSheetStructure": "[menu] menuEnsureSheetStructure -> ensureSheetStructure() (Setup submenu)",
    "menuInitializeTriggers": "[menu] menuInitializeTriggers -> initializeTriggers() (Setup submenu)",
    "menuBootstrap": "[menu] menuBootstrap -> bootstrap() (Setup submenu)",
    "menuRunArchive": "[menu] menuRunArchive -> ArchiveManager.archive() (Test menu)",
    # ── HTTP routes (WebApp.js doPost) — state-modifying production routes ────────────
    "patch_action_status": "[route] patch_action_status — sidebar fast-path status enqueue (unconditional upsert)",
    "edit_action_row": "[route] edit_action_row — stamps Sync Status='Dirty' + Date Modified (onActionSheetEdit surrogate)",
    "upsert_action_rows": "[route] upsert_action_rows — programmatic write path (WEBAPP_SECRET-gated); no Dirty stamp",
    "sync_action_rows": "[route] sync_action_rows — bidirectional reconcile write route",
    "mark_doc_not_found": "[route] mark_doc_not_found — stamps DocData SyncStatus='Doc Not Found'",
    "delete_action_row": "[route] delete_action_row — stamps Sync Status='Deleted' (ADR-0009 §B terminal)",
    "forward_action_rows": "[route] forward_action_rows — AC-3 mark source rows Forwarded + suffix + dirty",
    "importList": "[route] list_importable_actions via Import card render (show_tab('Import') -> "
        "_buildImportCard/_buildImportTabSection) — AC-1/EPIC-D team-scoped read; retained as the established import entry point",
    "menuSyncActiveDoc": "[menu] menuSyncActiveDoc -> syncDocument(docId) (Docs 'Action Sync > Sync')",
    "menuInsertTrackerActiveDoc": "[menu] menuInsertTrackerActiveDoc -> insertTrackerTable(docId) (Docs 'Action Sync > Insert Tracker')",
    "team_sync_document": "[route] team_sync_document (TeamSync.js, _handleTeamSyncDocument) — team-portal "
        "write route; re-verifies identity/access tier and re-authorizes the doc-specific write (R3b) "
        "before running the existing syncDocument() path — gts-79dw.4.5/4.11/4.12",
    "onDocumentExportMenu": "[menu] onDocumentExportMenu (Procedure-Exporter.js, appsscript.json "
        "addOns.common.universalActions) — Extensions-menu universal action; runs exportDocument_() "
        "against the active document, writes a JSON export file to Drive (exportPdf=false)",
    "onDocumentExportAndPdfMenu": "[menu] onDocumentExportAndPdfMenu (Procedure-Exporter.js, appsscript.json "
        "addOns.common.universalActions) — same as onDocumentExportMenu with exportPdf=true, additionally "
        "writes a PDF export file to Drive",
    # ── GC Format (gts-atpv.2, Slice) — docs/interfaces/gc-format.md ─────────────────
    # One route, three UI surfaces (universal action, homepage card button, classic Docs
    # menu). The Slice route mutates nothing; the hardening [TST] beads gts-atpv.4/.6/.8
    # tag the call-sites once rules land, which is what clears the DEFERRED rows below.
    "gc_format_document": "[route] gc_format_document (WebApp.js, _handleGcFormatDocument) — "
        "WEBAPP_SECRET-gated GC formatting enforcement; re-resolves the add-on's selection "
        "descriptor via Docs.Documents.get() and (from gts-atpv.3 on) applies the rule set",
    "onGcFormatUniversalAction": "[addon] onGcFormatUniversalAction (GcFormat.js, appsscript.json "
        "addOns.common.universalActions 'Format (GC)') — primary GC Format surface; proxies to "
        "gc_format_document (ADR-0030)",
    "onGcFormatCard": "[card] onGcFormatCard (GcFormat.js) — homepage-card 'Format (GC)' button; "
        "same dispatch as the universal action",
    "menuGcFormatActiveDoc": "[menu] menuGcFormatActiveDoc (GcFormat.js, Docs 'Action Sync > "
        "Format (GC)') — the only GC Format surface able to show a modal dialog, which since "
        "gts-atpv.17 is the whole flow: one self-contained HtmlService dialog "
        "(src/GcFormatDialog.html) driving gc_format_get_dialog_context/gc_format_run_stage over "
        "google.script.run, replacing the launcher-modal + popup-window + Google-Sign-In hop",
    # ── GC Format, gts-atpv.14/.17 additions ──────────────────────────────────────────
    "gc_format_get_saved_operations": "[route] gc_format_get_saved_operations (WebApp.js) — "
        "WEBAPP_SECRET-gated read of a document's last-saved operations set; backs the four "
        "'Re-apply (GC)' surfaces, which refuse to run when it comes back empty",
    "gc_format_get_context": "[route] gc_format_get_context (WebApp.js) — signed-assertion-gated "
        "read backing the configurator page: doc-scoped access tier, doc name/url, the operation "
        "catalog, and the document's saved operations. Reads only; mutates nothing",
    "gc_format_get_dialog_context": "[route] gc_format_get_dialog_context (WebApp.js, gts-atpv.17) "
        "— WEBAPP_SECRET-gated read backing the classic-menu dialog: the operation catalog plus "
        "the document's saved operations. Reads only; mutates nothing",
    "gc_format_run_stage": "[route] gc_format_run_stage (WebApp.js, gts-atpv.17) — WEBAPP_SECRET-"
        "gated; computes the stage plan server-side and runs ONE stage through the same "
        "_gcFormatExecute core gc_format_document uses, so it mutates the document and persists "
        "the saved-operations property exactly as that route does",
    "menuGcFormatReapplyActiveDoc": "[menu] menuGcFormatReapplyActiveDoc (GcFormat.js, Docs "
        "'Action Sync > Re-apply (GC)') — re-runs the document's saved operation set with no "
        "selection UI, reporting via Ui.alert",
    "onGcFormatReapplyUniversalAction": "[addon] onGcFormatReapplyUniversalAction (GcFormat.js, "
        "appsscript.json addOns.common.universalActions 'Re-apply (GC)') — same dispatch as the "
        "menu twin, rendering the result as a card",
    "onGcFormatReapplyCard": "[card] onGcFormatReapplyCard (GcFormat.js) — homepage-card "
        "'Re-apply (GC)' button; same dispatch as the universal action",
    # ── Admin doc-scan routes (AdminDocScan.js) — gts-4p1h ────────────────────────────
    # Previously absent from this registry entirely (surfaced by the 2026-09-06 intent review
    # of gts-xqls); all four have real call-site coverage in tests/test_admin_doc_scan.py's
    # _admin() helper but none goes through scn.verify(..., entry_point=...) yet — see
    # ENTRY_POINT_DEFERRED below.
    "admin_scan_start": "[route] admin_scan_start — clears prior scan state and seeds the folder "
        "stack for one team; admin-gated (AdminDocScan.js)",
    "admin_scan_status": "[route] admin_scan_status — read-only progress for UI polling; still "
        "admin-gated (AdminDocScan.js)",
    "admin_scan_resume": "[route] admin_scan_resume — reschedules a stalled/incomplete scan "
        "(AdminDocScan.js)",
    "resumeAdminDocScan": "[trigger] resumeAdminDocScan() — one-shot/self-rescheduling trigger "
        "handler that runs one scan pass (AdminDocScan.js); global GAS-callable, "
        "ADMIN_DOC_SCAN_TRIGGER_HANDLER",
    # ── Test-support entry points (harness only; flagged [test-support]) ─────────────
    "importSelectedForTest": "[test-support route] import_selected_for_test testToken route — interactive "
        "test entry point (GTaskSheet-8qe5/EPIC GTaskSheet-pw5x) standing in for the Import tab "
        "'Import selected' (_submitImport) AC-2/AC-3 select+insert+upsert+forward logic until the "
        "CHECK_BOX SelectionInput can be driven via Playwright",
    "setup_team_scope_fixture": "[test-support] setup_team_scope_fixture — idempotent TeamData/folder fixture setup",
    "run_fixture": "[test-support route] run_fixture — seeds doc/sheet fixtures for a scenario",
    "set_test_token": "[test-support route] set_test_token — writes the per-run test token script property",
    "bootstrap": "[test-support route] bootstrap — bootstraps test script properties",
    "begin_journey_session": "[test-support route] begin_journey_session — opens a journey test-session marker",
    "end_journey_session": "[test-support route] end_journey_session — closes a journey test-session marker",
    # ── Source-extraction sweep (gts-u6ew.11) ───────────────────────────────────────
    # Registered because scripts/check_entry_point_extraction.py found them wired in src/
    # (onOpen menu registration / appsscript.json runFunction / CardService action /
    # ScriptApp.newTrigger) and state-modifying, but absent from this registry — i.e. exactly
    # the silent uncoverage H12 exists to prevent. Every one is deferred below with a reason;
    # none was previously enumerated at all.
    "menuConfigFormat": "[menu] menuConfigFormat -> configFormat() (Setup > Configure Action Format) — "
        "samples a reference doc's formatting and writes the Config sheet's style rows",
    "menuForceRefreshActiveDoc": "[menu] menuForceRefreshActiveDoc -> sync_document(force=true) "
        "(Docs 'Action Sync > Force Refresh Style') — unconditional re-render of every ACT/AI paragraph",
    "nightlyAdminScanAllTeams": "[trigger] nightlyAdminScanAllTeams() — nightly admin sweep over every "
        "TeamData team (AdminDocScan.js); writes scan state per team",
    "_runNearImmediateSyncAll": "[trigger] _runNearImmediateSyncAll(e) — one-shot self-deleting trigger "
        "created by onActionSheetEdit to run syncAll() shortly after an edit (SyncManager.js)",
    "menuCleanupTestDocs": "[test-support menu] menuCleanupTestDocs() -> ArchiveManager.purgeByPrefix "
        "(Test > Cleanup Test Docs) — permanently deletes prefix-matching Actions/DocData rows",
    "menuBeginTestSession": "[test-support menu] menuBeginTestSession() -> beginTestSession(masterDocId) "
        "(Test > Begin Session), TestControl!A1-driven manual twin of the begin_journey_session route",
    "menuEndTestSession": "[test-support menu] menuEndTestSession() -> endTestSession(cloneId) "
        "(Test > End Session), TestControl!B1-driven manual twin of the end_journey_session route",
    "menuSetupFixture": "[test-support menu] menuSetupFixture() -> setupTestFixtures(scenario) "
        "(Test > Setup Fixture), manual twin of the run_fixture route",
    "menuSyncDocument": "[test-support menu] menuSyncDocument() -> syncDocument(docId) "
        "(Test > Sync Document), TestControl!A1-driven manual twin of the sync_document route",
    "menuSetupAndSync": "[test-support menu] menuSetupAndSync() -> setupAndSync(scenario, docId) "
        "(Test > Setup And Sync), manual twin of the run_fixture + sync_document pair",
    "menuInsertTrackerTable": "[test-support menu] menuInsertTrackerTable() -> insertTrackerTable(docId) "
        "(Test > Insert Tracker Table), TestControl!A1-driven manual twin of onInsertTrackerTable",
    # ── doPost route-class extraction sweep (gts-otmu, review-260910.md stage route-table) ──
    # gts-8v8w converted WebApp.js's scattered `payload.action === 'x'` if-chain into
    # WEBAPP_ROUTE_TABLE, a flat object literal check_entry_point_extraction.py can now
    # reliably extract every doPost action name from (previously judged "judgement, not
    # extraction" and left entirely untracked — this script's own docstring said so). These
    # 12 are state-modifying routes the extraction sweep found with NO existing registry
    # entry under any name; every one is deferred below (no confirmed scn.verify(...,
    # entry_point=...) call-site as of 2026-09-10) rather than silently claimed as covered.
    "sync_document": "[route] sync_document — production document sync write path "
        "(WEBAPP_SECRET-gated); the bare route underlying menuSyncActiveDoc/onSyncNow",
    "insert_tracker_table": "[route] insert_tracker_table — writes the tracker table into a "
        "document body (WEBAPP_SECRET-gated); the bare route underlying "
        "menuInsertTrackerActiveDoc/onInsertTrackerTable",
    "team_edit_action": "[route] team_edit_action (TeamActionWrite.js) — verified-team-portal "
        "edit route; _authorizeDocWrite (EDIT tier), reuses _editActionRowCore",
    "team_patch_status": "[route] team_patch_status (TeamActionWrite.js) — verified-team-portal "
        "status-change route; _authorizeDocWrite OR assignee-email match (R17), reuses "
        "_patchActionStatusCore",
    "admin_scan_track": "[route] admin_scan_track (AdminDocScan.js) — registers selected scan "
        "candidates into DocData (upsert only, no doc open); admin-gated",
    "append_doc_paragraph": "[test-support route] append_doc_paragraph — appends a paragraph to "
        "a test document's body",
    "create_doc_comment": "[test-support route] create_doc_comment — writes a Drive comment onto "
        "a test document",
    "seed_doc_content": "[test-support route] seed_doc_content — writes literal content into a "
        "test document's body",
    "rename_doc_for_test": "[test-support route] rename_doc_for_test — renames a test document "
        "via the Drive API",
    "export_document_json": "[test-support route] export_document_json — writes an export JSON "
        "file for a test document",
    "run_export_for_dialog_test": "[test-support route] run_export_for_dialog_test — drives the "
        "export-dialog flow for a test document",
    "forward_action_rows_test": "[test-support route] forward_action_rows_test — drives "
        "_handleForwardActionRows' core loop directly with an explicit forwards[] payload "
        "(gts-apcu)",
    "clone_fixture_doc": "[test-support route] clone_fixture_doc (WebApp.js, gts-atpv.36) — "
        "uploads base64 .docx bytes and converts to a native Google Doc (shares "
        "_uploadAndConvertFixtureDocx with import_fixture_docx), giving every call a fresh "
        "_testDocSuffix()-suffixed name so N calls produce N distinct clones (run isolation, "
        "no name-matched trash sweep). Backs ScenarioSession.from_fixture_doc()",
}

# Handlers wired in src/ that scripts/check_entry_point_extraction.py extracts but which are
# deliberately NOT entry points for the T17 invariant: they render or navigate a card, open a
# dialog, or emit a probe log, and modify no durable state. Machine-readable so the exemption
# is auditable (I6) instead of living in a prose comment that nothing reads. Adding a handler
# here is a claim that it is read-only — the reason is the claim's justification.
ENTRY_POINT_SOURCE_EXEMPT: dict[str, str] = {
    "onOpen": "simple trigger; builds the Sheets/Docs 'Action Sync' menus and logs. No durable state.",
    "buildHomepageCard": "add-on homepage card builder (appsscript.json homepageTrigger). Render-only.",
    "createActionTrigger": "Docs 'Create action' trigger — renders _buildCreationCard(); the mutation "
        "is the card's submit, _submitCreateAction, which IS registered.",
    "onLinkPreview": "link-preview card render (appsscript.json linkPreviewTriggers); the mutation is "
        "the preview's status dropdown, _setStatusFromPreview, which IS registered.",
    "onShowImport": "sidebar navigation — pushes the Import tab card.",
    "onShowNotify": "sidebar navigation — pushes the Notify tab card.",
    "onImportBack": "sidebar navigation — returns to the homepage card.",
    "onNotifyBack": "sidebar navigation — returns to the homepage card.",
    "onExportBackToHome": "export card navigation — returns to the homepage card.",
    "onImportSelectAll": "toggles CHECK_BOX selection state inside the rendered Import card only; "
        "nothing is written until _submitImport (registered as importSelectedSubmit).",
    "menuVerifyConsistency": "Test > Verify Consistency -> verifyConsistencyForTest(docId) — reads "
        "sheet+doc and reports; writes nothing.",
    "menuDebugDocBody": "Test > Debug Doc Body -> debugDocBody(docId) — dumps the doc body to the log.",
    "menuProbeIdentity": "Test > Probe Identity -> PROBE_log('menu.identity') — probe log only.",
    "menuShowExportDialog": "Docs 'Export…' -> showDocumentExportDialog_() — opens the modal dialog; "
        "the export write path runs from the dialog and is covered via the export_document_json seam.",
    # ── doPost route-class extraction sweep (gts-otmu, review-260910.md stage route-table) ──
    # Read-only routes: named explicitly as such in this file's own prior comment ("Read-only
    # doPost routes (find_sheet_actions, verify_action_rows, get_test_config, ...) remain
    # prose-only, since the route class is out of that extractor's scope") -- that comment
    # predates the extractor actually covering routes; these are that promise kept.
    "dump_doc_paragraphs": "read-only Docs structural dump for paragraph-boundary diagnosis.",
    "dump_raw_docs_api": "read-only unfiltered Docs.Documents.get() JSON dump (design-spike capture).",
    "dump_export_index_for_test": "read-only dump of the export index.",
    "find_sheet_actions": "read-only ActionSheet query (§16.9 find_sheet_actions).",
    "read_team_actions": "read-only team-scoped reader (full filter surface).",
    "get_document_actions": "read-only verified-portal document view (View B render).",
    "get_export_progress_for_dialog_test": "read-only poll of export-dialog progress.",
    "get_test_config": "read-only deployment health-check readback (Script Properties).",
    "list_my_teams": "read-only team-switcher discovery — no teamId in the request by design.",
    "list_team_actions": "read-only verified-team-portal listing.",
    "verify_action_rows": "read-only consistency check (assignee/action/status vs. doc + "
        "teamScope drift), no sheet or doc write.",
    "verify_and_resolve_access": "read-only access-tier resolution.",
    "verify_chip_integrity": "read-only post-sync doc chip assertion.",
    "verify_logerror_redaction": "test-support probe: throws a synthetic exception through "
        "GasLogger.logError() and returns a marker; writes no domain state.",
    "version": "deploy-verification identity readback; routed ahead of every gate by design.",
    "probe": "[PROBE] observability marker only, gated on payload.probe_run presence not a "
        "credential; no domain state.",
    "spike_check_access": "SPIKE.js read-only access-resolution probe; SPIKE_ENABLED-gated, "
        "inert in every real deployment.",
    "axiom_probe": "test-support Axiom-ingest sentinel probe; writes a log entry, no domain state.",
    # Deploy-time / ops config setters: written once per deploy by manage-deployments.js's
    # postDeploy hooks (scripts/deploy-hooks.js) or, for the admin pair, by a human operator via
    # scripts/call_webapp.py -- never called by an automated scn scenario.
    "set_axiom_config": "deploy-time config setter (Axiom ingest token/dataset), ops-only.",
    "set_export_config": "deploy-time config setter (export root folder id), ops-only.",
    "set_webapp_url": "deploy-time config setter (gts-g4ax); registers WEBAPP_URL, ops-only.",
    "flush_access_cache": "admin cache-bust for the access-resolution cache; no durable domain "
        "state, ADMIN operator escape hatch only.",
    "bootstrapSecret": "one-time ADMIN_SECRET bootstrap (Admin.js); ops-only, refuses to run "
        "again once set.",
    "setScriptProperties": "ADMIN_SECRET-gated ops config setter (Admin.js); never called by an "
        "automated scenario.",
    # SPIKE.js/SPIKE-CommentPosition.js routes: genuinely state-modifying per their own module
    # docstrings, but flag-gated inert in every real deployment (SPIKE_ENABLED/
    # SPIKE_COMMENT_POSITION_ENABLED both default false) and SPIKE-CommentPosition.js is
    # additionally excluded from the PROD push entirely (gts-q0a2). Exempt as dev-only harness,
    # not tracked as product state.
    "spike_seed_access": "SPIKE_ENABLED-gated dev-only harness; 'Temporarily mutates real "
        "sharing' per SPIKE.js's own docstring, not reachable in any real deployment.",
    "spike_comment_position": "SPIKE_COMMENT_POSITION_ENABLED-gated AND PROD-excluded "
        "(gts-q0a2); not reachable in any real deployment.",
}

# src/ handler name -> ENTRY_POINT_REGISTRY key, for the cases where the registry key is not the
# handler's own function name. Read by scripts/check_entry_point_extraction.py so an aliased
# handler is not reported as unregistered.
ENTRY_POINT_SOURCE_ALIASES: dict[str, str] = {
    "onSyncNow": "syncDocument.onSyncNow",
    "_submitImport": "importSelectedSubmit",
    # gts-otmu (review-260910.md stage route-table): the "route" extraction class's
    # handler IS the literal payload.action string (WEBAPP_ROUTE_TABLE's own keys),
    # which for these two differs from the pre-existing registry key chosen when they
    # were registered under a UI-flow-based name instead of the raw route string.
    "list_importable_actions": "importList",
    "import_selected_for_test": "importSelectedForTest",
}

# Deferred entry points (GTaskSheet-z6f8 / EPIC GTaskSheet-rz4k). Maps a registered entry point
# with NO current tagged scenario call-site to a one-line reason. check_coverage.py treats
# these as explicitly warn-only (not uncovered), so the T17 gap-diff stays green. Most entries
# here are *backlog* (a tracking bead converts them to a real tagged call-site); rz4k.5's
# entries are *permanent exemptions* with rationale (epic AC alternative (b)) -- pure
# test-harness plumbing exercised implicitly by every scenario, where a dedicated
# entry_point= tag would be redundant with the suite-wide failure a regression here would
# already cause. "Warn-only" == enumerated but not asserted at its own call-site.
ENTRY_POINT_DEFERRED: dict[str, str] = {
    # rz4k.3 — workspace/editor card mutations
    "importSelectedSubmit": "real Import card submit; CHECK_BOX SelectionInput not Playwright-drivable — covered via importSelectedForTest surrogate, EPIC GTaskSheet-pw5x — GTaskSheet-rz4k.3",
    # Docs add-on menu entry points (GTaskSheet-lmsd) — no Playwright test coverage yet; test harness
    # runs in Sheets context so Docs menu items are not reachable without a separate Docs browser session.
    "menuSyncActiveDoc": "Docs menu 'Action Sync > Sync' — drives syncDocument(docId) in Docs context; "
        "covered at the equivalent onSyncNow sidebar call-site. Docs menu harness deferred — GTaskSheet-lmsd.",
    "menuInsertTrackerActiveDoc": "Docs menu 'Action Sync > Insert Tracker' — drives insertTrackerTable(docId); "
        "covered at the equivalent onInsertTrackerTable sidebar call-site. Docs menu harness deferred — GTaskSheet-lmsd.",
    # rz4k.4 — menu entry points. menuSync / menuEnsureSheetStructure / menuRunArchive
    # are now covered at their own menu-wrapper call-sites (tests/test_menu_entry_points.py
    # via the menu_sync / menu_ensure_sheet_structure / menu_run_archive fixtures) and have
    # been removed from this map. The two below are PERMANENT EXEMPTIONS (epic AC alt (b)):
    "menuBootstrap": "menu wrapper over bootstrap() — itself a permanent exemption below. "
        "One-time script-property setup; driving it mid-suite would overwrite "
        "TEST_SHEET_ID and break every subsequent scenario. A dedicated tag "
        "would require save/restore plumbing redundant with the bootstrap-route exemption "
        "— GTaskSheet-rz4k.4.",
    "menuInitializeTriggers": "menu wrapper over initializeTriggers(); driving it mid-suite "
        "delete+recreates the live deployment's installable triggers — shared-deployment "
        "state outside the per-doc scenario sandbox. Trigger registration is exercised "
        "operationally by every `npm run deploy:test` — GTaskSheet-rz4k.4.",
    # rz4k.5 — test-support routes (PERMANENT EXEMPTIONS, resolved GTaskSheet-rz4k.5)
    "run_fixture": "every scn._post_fixture(...) call across the suite POSTs run_fixture "
        "(hundreds of call-sites per run); a regression here surfaces as an immediate "
        "FixtureError/non-JSON response failing essentially every scenario's setup or act -- "
        "a dedicated entry_point= tag would be redundant with that suite-wide signal.",
    "set_test_token": "invoked once per `npm run deploy:test`, outside the pytest run, to mint "
        "the TEST_TOKEN every testToken-gated call depends on; a regression here fails every "
        "such call with test-token-unauthorized/expired (fixture_invoke.FixtureTokenError) "
        "before any test body runs.",
    "bootstrap": "one-time script-properties setup (TEST_SHEET_ID/GAS_LOGGER_FOLDER_ID), "
        "run manually from the Apps Script editor after the first clasp push "
        "(clasp-bootstrap-pattern) -- not part of the per-run pytest harness loop.",
    "begin_journey_session": "every ScenarioSession.new_doc() call POSTs this (hundreds of "
        "call-sites per run); a regression here raises RuntimeError('begin_journey_session "
        "response missing docId') immediately for every test using new_doc.",
    "end_journey_session": "every ScenarioSession.close() call POSTs this; a regression here "
        "fails the engine.close() drain-invariant assertion for every test, surfacing "
        "immediately and suite-wide.",
    # gts-79dw.4.8 review follow-up (PR #5 Copilot review) — team_sync_document has call-site
    # coverage (tests/test_verify_access.py, tests/test_team_portal_hardening.py) but only on
    # the rejection/negative paths, asserted against the raw JSON dict directly -- none of those
    # calls go through scn.verify(..., entry_point=...), and the one positive-path test
    # (test_write_succeeds_at_edit_tier) is skipped pending a configured EDIT-tier identity and,
    # even unskipped, only resolves the caller's tier -- it does not itself call
    # team_sync_document or assert durable post-sync state. Tagging a negative-path assertion
    # with entry_point= here would misrepresent coverage of the success/durable-state path.
    "team_sync_document": "no scn.verify()-based durable-state assertion yet for the success "
        "path; existing coverage is raw-dict assertions on the rejection paths (R14/R15 tier "
        "gate, R3b cross-folder scope) plus a skipped positive test that never calls the route -- "
        "PR #5 review.",
    # Extensions-menu universal actions (Procedure-Exporter.js) are CardService UI card builders
    # with no headless/testToken call-site of their own -- test coverage instead goes through the
    # export_document_json testability seam (exportDocument_() directly, see
    # tests/test_document_export.py's header comment), which is a distinct call-site, not these
    # two menu handlers. No scn.verify() assertion exists at onDocumentExportMenu/
    # onDocumentExportAndPdfMenu's own call-site.
    "onDocumentExportMenu": "CardService universalAction with no headless call-site; covered "
        "indirectly via the export_document_json seam's exportDocument_() call, not at its own "
        "entry point — PR #5 review.",
    "onDocumentExportAndPdfMenu": "same gap as onDocumentExportMenu (exportPdf=true variant) — "
        "PR #5 review.",
    # gts-u6ew.11 (source-extraction sweep) — newly enumerated, none previously registered.
    # Deferred rather than covered: each is state-modifying and now visible to the gap-diff,
    # but none has a scn.verify(..., entry_point=...) tagged call-site today.
    "menuConfigFormat": "opens an interactive SpreadsheetApp.getUi().prompt for a reference doc id "
        "and returns on Cancel — no headless call-site exists; the underlying Config style rows are "
        "asserted through the config fixtures instead — gts-u6ew.11.",
    "menuForceRefreshActiveDoc": "Docs menu 'Force Refresh Style' — drives sync_document(force=true) "
        "in Docs context; same deferral as menuSyncActiveDoc/menuInsertTrackerActiveDoc (the harness "
        "runs in Sheets context, so Docs menu items are unreachable) — GTaskSheet-lmsd.",
    "nightlyAdminScanAllTeams": "nightly time-based admin sweep over every TeamData team; a scenario "
        "call-site would run a full multi-team scan against the shared TEST spreadsheet. Covered "
        "indirectly by the per-team admin_scan_* routes (registered below, gts-4p1h), not at this "
        "trigger's own call-site — gts-u6ew.11.",
    "_runNearImmediateSyncAll": "one-shot self-deleting trigger created by onActionSheetEdit; it "
        "deletes itself and calls syncAll(), both already registered. Time-based trigger firing is "
        "not drivable from a scenario — gts-u6ew.11.",
    "menuCleanupTestDocs": "tests/test_cleanup_test_docs.py drives this entry point through its own "
        "'menu_cleanup_test_docs' run_fixture wrapper and asserts durable row deletion, but with raw "
        "XLSX/dict assertions rather than scn.verify(..., entry_point=...) — same shape as the "
        "team_sync_document deferral above; tagging it is the work that clears this row — gts-u6ew.11.",
    "menuBeginTestSession": "PERMANENT EXEMPTION: manual TestControl!A1-driven twin of the "
        "begin_journey_session route every ScenarioSession.new_doc() already POSTs. Driving the menu "
        "wrapper would require a live Sheets UI session and would re-point TestControl!B1 mid-suite "
        "— gts-u6ew.11.",
    "menuEndTestSession": "PERMANENT EXEMPTION: manual TestControl!B1-driven twin of the "
        "end_journey_session route every ScenarioSession.close() already POSTs — gts-u6ew.11.",
    "menuSetupFixture": "PERMANENT EXEMPTION: manual twin of the run_fixture route, itself a "
        "permanent exemption above (hundreds of call-sites per run) — gts-u6ew.11.",
    "menuSyncDocument": "PERMANENT EXEMPTION: manual TestControl!A1-driven twin of syncDocument(docId), "
        "which is the registry's most heavily covered entry point — gts-u6ew.11.",
    "menuSetupAndSync": "PERMANENT EXEMPTION: manual twin of the run_fixture + sync_document pair, "
        "both already covered at their own call-sites — gts-u6ew.11.",
    "menuInsertTrackerTable": "PERMANENT EXEMPTION: manual TestControl!A1-driven twin of "
        "insertTrackerTable(docId), covered at the onInsertTrackerTable card call-site — gts-u6ew.11.",
    # gts-4p1h — admin doc-scan routes, newly registered above. Each has a real call-site in
    # tests/test_admin_doc_scan.py's _admin() helper (13 tests, AC1-AC7 in that file's docstring),
    # but none goes through scn.verify(..., entry_point=...) — same shape as the
    # team_sync_document/menuCleanupTestDocs deferrals above; tagging those call-sites is the work
    # that clears these rows.
    "admin_scan_start": "tests/test_admin_doc_scan.py's _admin() helper POSTs this at the start of "
        "every AC in that file, asserting the JSON response and downstream durable state via raw "
        "dict/XLSX reads rather than a tagged scn.verify() call — gts-4p1h.",
    "admin_scan_status": "tests/test_admin_doc_scan.py polls this to observe scan state (phase, "
        "candidates, teamsQueue) after admin_scan_start/admin_scan_resume — same untagged-assertion "
        "shape as admin_scan_start — gts-4p1h.",
    "admin_scan_resume": "tests/test_admin_doc_scan.py's AC3 (idempotency) and AC7 exercise this "
        "directly against real scan state — same untagged-assertion shape as admin_scan_start — "
        "gts-4p1h.",
    "resumeAdminDocScan": "tests/test_admin_doc_scan.py's AC5 invokes this trigger handler via the "
        "admin_scan_pass real-trigger-fire helper described in the file's own docstring — same "
        "untagged-assertion shape as admin_scan_start — gts-4p1h.",
    # gts-atpv.2 (GC Format Slice) — the route and its three UI surfaces are newly wired and
    # deliberately non-mutating in this bead; the hardening [TST] beads gts-atpv.4/.6/.8 author
    # the tagged call-sites once the rule set lands. Deferred, not claimed as covered.
    "gc_format_document": "Slice route: resolves the range and mutates nothing, so there is no "
        "durable state to assert yet. Tagged call-site arrives with the first enforced rule "
        "(gts-atpv.3/.4) — gts-atpv.2.",
    "onGcFormatUniversalAction": "CardService universalAction with no headless call-site — same "
        "shape as onDocumentExportMenu's deferral; covered indirectly through gc_format_document "
        "once that route is tagged — gts-atpv.2.",
    "onGcFormatCard": "homepage-card button handler; same no-headless-call-site deferral as its "
        "universal-action twin — gts-atpv.2.",
    "menuGcFormatActiveDoc": "Docs menu item — the harness runs in Sheets context, so Docs menu "
        "items are unreachable; same deferral as menuSyncActiveDoc/menuInsertTrackerActiveDoc "
        "(GTaskSheet-lmsd) — gts-atpv.2.",
    # gts-atpv.14/.17 — newly registered above; no tagged scn.verify(..., entry_point=...)
    # call-site yet. Deferred explicitly rather than counted as covered (implementation-gate
    # Step 7): the hardening [TST] bead for gts-atpv.17 owns closing these.
    "gc_format_get_saved_operations": "read-only route with no durable state to assert; its "
        "call-sites are the four Re-apply surfaces, themselves deferred below — gts-atpv.14.",
    "gc_format_get_context": "read-only route; no durable state to assert — gts-atpv.14.",
    "gc_format_get_dialog_context": "read-only route; no durable state to assert. The durable "
        "claim it DOES make (the dialog renders the server catalog rather than a literal, AC2/AC9) "
        "is asserted against this route by gts-atpv.17's hardening [TST] — gts-atpv.17.",
    "gc_format_run_stage": "MUTATING and not yet covered: the stage plan's ordering constraints "
        "and the shared-core equivalence with gc_format_document are exactly what gts-atpv.17's "
        "blocking hardening [TST] asserts. Deferred, NOT claimed as covered — gts-atpv.17.",
    "menuGcFormatReapplyActiveDoc": "Docs menu item — unreachable from the Sheets-context harness; "
        "same deferral as menuGcFormatActiveDoc — gts-atpv.14.",
    "onGcFormatReapplyUniversalAction": "CardService universalAction with no headless call-site — "
        "same shape as its Format twin's deferral — gts-atpv.14.",
    "onGcFormatReapplyCard": "homepage-card button handler; same no-headless-call-site deferral as "
        "its universal-action twin — gts-atpv.14.",
    # gts-otmu (review-260910.md stage route-table) — doPost route-class extraction sweep.
    # These 12 are newly registered above (ENTRY_POINT_REGISTRY) with no confirmed
    # scn.verify(..., entry_point=...) tagged call-site as of 2026-09-10 -- deferred rather
    # than silently claimed as covered, same shape as gts-u6ew.11's sweep above.
    "sync_document": "production route with existing coverage via tests/test_sync_*.py and "
        "test_journey.py, but not via a tagged scn.verify(..., entry_point='sync_document') "
        "call-site — gts-otmu.",
    "insert_tracker_table": "existing coverage in tests/test_insert_tracker_table_route.py, "
        "untagged — gts-otmu.",
    "team_edit_action": "existing coverage in tests/test_team_write_routes.py / "
        "test_team_write_hardening.py, untagged — gts-otmu.",
    "team_patch_status": "existing coverage in tests/test_team_write_routes.py / "
        "test_team_write_hardening.py, untagged — gts-otmu.",
    "admin_scan_track": "existing coverage in tests/test_admin_doc_scan.py, untagged, same "
        "shape as its admin_scan_start/status/resume siblings above — gts-otmu.",
    "append_doc_paragraph": "existing coverage in tests/test_f3me1_append_idempotency.py, "
        "untagged — gts-otmu.",
    "create_doc_comment": "test-support route; no confirmed tagged call-site found in a "
        "repo-wide search as of 2026-09-10 — gts-otmu.",
    "seed_doc_content": "test-support route; no confirmed tagged call-site found in a "
        "repo-wide search as of 2026-09-10 — gts-otmu.",
    "rename_doc_for_test": "test-support route; no confirmed tagged call-site found in a "
        "repo-wide search as of 2026-09-10 — gts-otmu.",
    "export_document_json": "existing coverage in tests/test_apt_scanner_lane.py and the "
        "document-export test suite, untagged — gts-otmu.",
    "run_export_for_dialog_test": "test-support route; no confirmed tagged call-site found "
        "in a repo-wide search as of 2026-09-10 — gts-otmu.",
    "forward_action_rows_test": "existing coverage in tests/test_import.py (gts-apcu's "
        "duplicate-forward-guard scenario), untagged — gts-otmu.",
    # gts-atpv.36 — clone_fixture_doc, newly registered above. Verified live this session via
    # a one-off manual script (ok:true/docId/mimeType, two distinct clones, malformed-call
    # early-return) and via ScenarioSession.from_fixture_doc()'s smoke run, but neither goes
    # through a tagged scn.verify(..., entry_point='clone_fixture_doc') call-site — that lands
    # with gts-atpv.37/.46's hardening tests, which are the actual scenario callers of
    # from_fixture_doc(). Deferred, not claimed as covered.
    "clone_fixture_doc": "manually verified live (ok:true response, distinct docIds across two "
        "calls, malformed-call error path) and via ScenarioSession.from_fixture_doc()'s smoke "
        "run, but no tagged scn.verify() call-site yet — gts-atpv.37/.46 own that — gts-atpv.36.",
}

__all__ = [
    "ACTION_ITEM_FIELDS",
    "SHEET_ACTION_FIELDS",
    "SHEET_HEADERS",
    "COLUMNS_BY_FIELD",
    "DERIVED_FIELDS",
    "ROUTE_NAMES",
    "TEST_ROUTE_NAMES",
    "MESSAGES",
    "MODEL_NAMES",
    "AC_REGISTRY",
    "AC_SELFTEST_FIXTURES",
    "ENTRY_POINT_REGISTRY",
    "ENTRY_POINT_DEFERRED",
    "ENTRY_POINT_SOURCE_EXEMPT",
    "ENTRY_POINT_SOURCE_ALIASES",
]
