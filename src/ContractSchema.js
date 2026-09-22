/**
 * ContractSchema.js
 *
 * Authoritative machine-readable contract definitions shared by the GAS app,
 * GAS fixtures, and external test consumers.
 *
 * Human-readable semantics, invariants, and ownership rules live in docs/DESIGN.md.
 */

var CONTRACT_SCHEMA = Object.freeze({
  actionItem: Object.freeze({
    fields: Object.freeze([
      'action_id',
      'assignee_email',
      'action_text',
      'status'
    ])
  }),

  sheetTeamData: Object.freeze({
    headers: Object.freeze(['Team Id', 'Folder Id', 'Contact', 'Team Link']),
    columnsByField: Object.freeze({
      team_id: 1,
      folder_id: 2,
      contact: 3,
      team_link: 4
    })
  }),

  sheetDocData: Object.freeze({
    headers: Object.freeze(['FileId', 'Doc Name', 'Last Sync Time', 'Doc Updated', 'SyncStatus', 'Team Id', 'Action Count', 'Resolved Count']),
    columnsByField: Object.freeze({
      file_id: 1,
      doc_name: 2,
      last_sync_time: 3,
      doc_updated: 4,
      sync_status: 5,
      team_id: 6,
      action_count: 7,
      resolved_count: 8
    })
  }),

  // configFormat() (MenuHandler.js -> SyncManager.js) writes one row per
  // Key ('ai_token' | 'action_text') sampled from a reference document's
  // first floating action; _getActionFormatConfig() reads it back to style
  // every subsequent doc write (gts-d99c). Value is a JSON-encoded
  // {fontFamily, fontSize, color, bold, italic, underline} object rather than
  // one column per field, so adding a new style property never requires a
  // schema/column change.
  sheetConfig: Object.freeze({
    headers: Object.freeze(['Key', 'Value']),
    columnsByField: Object.freeze({
      key: 1,
      value: 2
    })
  }),

  // gts-z6j0 — docId -> export-folder index, one row per document ever
  // exported. Lives in a spreadsheet created inside EXPORT_ROOT_FOLDER_ID
  // (see src/ExportFolderMap.js), keyed by Doc Id rather than Doc Title
  // because document titles collide and folder identity must not. Meta Json
  // is deliberately open-ended (empty object today) for other small
  // per-export metadata, mirroring sheetConfig's Key/Value JSON-value
  // convention above -- adding a field there never requires a column change.
  sheetExportIndex: Object.freeze({
    headers: Object.freeze(['Doc Id', 'Doc Title', 'Folder Id', 'Created At', 'Last Exported At', 'Meta Json']),
    columnsByField: Object.freeze({
      doc_id: 1,
      doc_title: 2,
      folder_id: 3,
      created_at: 4,
      last_exported_at: 5,
      meta_json: 6
    })
  }),

  sheetAction: Object.freeze({
    fields: Object.freeze([
      'global_id',
      'file_id',
      'action_id',
      'assignee_email',
      'assignee_name',
      'action_text',
      'status',
      'document_formula',
      'doc_id',
      'doc_name',
      'created_date',
      'modified_date',
      'sync_status',
      'custom_fields'
    ]),

    headers: Object.freeze([
      'globalId',
      'File Id',
      'ID',
      'Assignee Email',
      'Assignee Name',
      'Action',
      'Status',
      'Document',
      'Date Created',
      'Date Modified',
      'Sync Status',
      'Custom Fields'
    ]),

    // gts-nuur / ADR-0024 (schema half): custom_fields is ADDITIVE and
    // OPTIONAL, the same additive contract the `runs` field established
    // (gts-zocq) -- every pre-existing code path (appendRow's positional
    // arrays, SHEET_HEADERS.length-driven read ranges) keeps working
    // unchanged with this column blank. Cell holds JSON of
    // {FieldName: {text: string, runs: Array<{start,end,bold,italic,link}>}}
    // per ADR-0028 rule 6 -- never a bare string, so a hyperlink or inline
    // format inside a field value survives. action_text NEVER carries JSON;
    // this column exists precisely so it doesn't have to.
    columnsByField: Object.freeze({
      global_id: 1,
      file_id: 2,
      action_id: 3,
      assignee_email: 4,
      assignee_name: 5,
      action_text: 6,
      status: 7,
      document_formula: 8,
      created_date: 9,
      modified_date: 10,
      sync_status: 11,
      custom_fields: 12
    })
  }),

  webApp: Object.freeze({
    routeNames: Object.freeze([
      'set_test_token',
      'set_axiom_config',
      'set_export_config',
      'set_webapp_url', // gts-g4ax: WEBAPP_SECRET-gated deploy-time config setter
      'upsert_action_rows',
      'sync_action_rows',
      'sync_document',
      'insert_tracker_table',
      'gc_format_document', // gts-atpv.2: GC formatting enforcement (docs/interfaces/gc-format.md)
      // gts-atpv.14/.17 — the two WEBAPP_SECRET-gated reads/runs backing the add-on's own
      // surfaces. Reachable only over the add-on→WebApp proxy (ADR-0030's trust level),
      // never from a browser: 'get_saved_operations' backs "Re-apply (GC)", and the other
      // two back the classic Docs menu's self-contained modal dialog.
      'gc_format_get_saved_operations',
      'gc_format_get_dialog_context',
      'gc_format_run_stage',
      'verify_action_rows',
      'mark_doc_not_found',
      'delete_action_row',
      'patch_action_status',
      'list_importable_actions',
      'forward_action_rows',
      // gts-avan (review-260910.md stage route-table): reconciled against
      // WEBAPP_ROUTE_TABLE (WebApp.js) -- these four were already WEBAPP_SECRET-gated
      // production/deploy routes with NO contract entry at all, a real pre-existing
      // gap this stage's conformance test surfaced (not something this stage's own
      // changes introduced).
      'get_test_config',   // deployment health-check readback
      'axiom_probe',        // test-support Axiom-ingest sentinel probe
      'flush_access_cache', // admin cache-bust for the access-resolution cache
      'bootstrap'            // test-only script-properties bootstrap
    ]),

    // Routes that run in the WebApp but exist to support the ATDD harness — they
    // operate on production data/behaviour yet have no production caller. Kept out
    // of routeNames so production route enumeration stays clean. Gated to the test
    // token. Pre-code contract for gts-5vwu.2; implemented by .9.
    //
    // gts-8v8w (review-260910.md stage route-table): reconciled this list against
    // WEBAPP_ROUTE_TABLE (WebApp.js) -- the two must not silently diverge (F1's
    // root cause was exactly this: a declared contract the dispatcher didn't
    // implement, with nothing comparing them; see gts-avan's conformance test).
    // 'run_fixture' moved here from routeNames above: it is testToken-only in the
    // dispatcher, not WEBAPP_SECRET-gated -- routeNames' "production route" framing
    // never fit it. Ten more testToken-gated test-support routes were missing from
    // this list entirely (never contract-documented at all): export_document_json,
    // run_export_for_dialog_test, get_export_progress_for_dialog_test,
    // seed_doc_content, rename_doc_for_test, dump_export_index_for_test,
    // create_doc_comment, append_doc_paragraph, verify_logerror_redaction. All
    // added below with the same doc-truth reconciliation.
    testRouteNames: Object.freeze([
      'run_fixture',              // gts-8v8w: testToken-only in the dispatcher --
                                   // moved from routeNames above, which never fit
                                   // its actual gate
      'edit_action_row',          // the §16.9 `edit_sheet` act
      'find_sheet_actions',       // the §16.9 `find_sheet_actions` read query
      'dump_doc_paragraphs',      // read-only Docs structural dump for paragraph-
                                   // boundary diagnosis (flush merge defects)
      'dump_raw_docs_api',        // gts-283i.1: unfiltered Docs.Documents.get()
                                   // JSON dump for design-spike raw-capture assets
                                   // (embedded-image / box-table structure)
      'read_team_actions',        // gts-79dw.4.11: the team-scoped reader's full
                                   // filter surface, for capturing the View A
                                   // (gts-79dw.4.7) review fixture — kept off the
                                   // production list_importable_actions contract
      'verify_chip_integrity',    // post-sync doc chip assertion (6ov.8)
      'import_selected_for_test', // gts-8qe5: interactive-test-entry-point for
                                   // AC-2/AC-3 (Import tab CHECK_BOX selection cannot be
                                   // driven via Playwright — EPIC gts-pw5x)
      'forward_action_rows_test', // gts-apcu: drives _handleForwardActionRows'
                                   // core loop directly with an explicit forwards[]
                                   // payload, bypassing _listImportableActionsData's
                                   // resolved/Forwarded filter — the only way to reach
                                   // the seen[]/isResolved(entry.status) duplicate-
                                   // forward guard (UC-E AC4) from a test
      // gts-8v8w additions (2026-09-10) -- previously undocumented testToken-gated
      // test-support routes, found while enumerating WebApp.js's full dispatch table:
      'export_document_json',              // writes an export JSON file for a test doc
      'run_export_for_dialog_test',        // drives the export-dialog flow for a test
      'get_export_progress_for_dialog_test', // read-only poll of the above
      'seed_doc_content',                  // writes literal content into a test doc's body
      'rename_doc_for_test',               // renames a test doc via the Drive API
      'dump_export_index_for_test',        // read-only dump of the export index
      'create_doc_comment',                // writes a Drive comment onto a test doc
      'append_doc_paragraph',              // appends a paragraph to a test doc's body
      'verify_logerror_redaction',         // gts-ywbm: drives GasLogger.logError() with a
                                            // synthetic exception and returns a marker;
                                            // no domain state written
      'import_fixture_docx',                // gts-atpv.41: converts a committed .docx fixture
                                            // into a native Google Doc for test setup, no
                                            // human upload/convert step
      'clone_fixture_doc'                   // gts-atpv.36: same upload-and-convert as
                                            // import_fixture_docx, but no name-matched trash
                                            // sweep -- every call produces a distinct clone
                                            // for run isolation (ScenarioSession.from_fixture_doc)
    ]),

    // Per-route request/response shapes + completion signals. Field names that
    // denote a sheet row reuse the authoritative `sheetAction.fields` above; only
    // the message envelope is listed here (never the column table). Semantics:
    // docs/DESIGN.md §ATDD Journey Pre-Code Contract. Decisions: §16.11 #2/#3/#4.
    messages: Object.freeze({

      // sync_action_rows — bidirectional reconcile (Scenario C). The doPost handler
      // BLOCKS until the script-properties message queue (ACTION_SHEET_QUEUE) has
      // drained, so the harness's convergence primitive is simply "await the
      // response" — no log polling (§16.11 #4).
      //   Completion signal: the synchronous JSON response, returned only post-drain.
      // gts-zocq (2026-08-01): each docState row MAY additionally carry
      // `runs: [{start, end, bold, italic}]` — character-offset spans (into
      // that row's own actionText, end-exclusive) of inline bold/italic
      // formatting sampled from the doc at scan time. ADDITIVE and OPTIONAL:
      // omitted or empty means "no inline formatting" (the pre-gts-zocq
      // behavior, unchanged) — an older caller that never sends `runs` keeps
      // working exactly as before. Row identity/consistency comparisons
      // (_rowIdentityKey, VerifySync.js, TrackerTable.js._trackerRowsMatch)
      // deliberately compare actionText/action only — `runs` never
      // participates in identity, so a formatting-only change does not
      // orphan a row, mark it Dirty, or force a tracker re-render.
      //
      // SCOPE OF THAT RULE — read before citing it (ADR-0031 §Context):
      // it is about `runs` participating in ROW IDENTITY, i.e. the
      // DOC -> SHEET direction. A user bolding a word in the document must
      // not make their row look content-changed and get orphaned. That is
      // all it says.
      //
      // It is NOT a general "formatting never triggers a flush" invariant,
      // and has been misread as one (see ADR-0031 §Context for the specific
      // misreading and what it cost). Config-driven rendering conformance —
      // SR Indent / Field SR Indent / ai_token / action_text, ADR-0031 —
      // compares the DOCUMENT against CONFIG, a different axis entirely. It
      // never touches _rowIdentityKey, sheetWins, orphan detection or
      // _trackerRowsMatch, so it needs no carve-out from this note and does
      // not conflict with it. Precedent for a rendering-conformance flush
      // predicate already exists in tree: SyncManager.js's missing-explicit-
      // status materialize loop flushes an action whose content matches the
      // sheet purely because its rendered form lacks a status token.
      // gts-u0kh (2026-08-26): each docState row MAY additionally carry
      // `customFields: {FieldName: {text, runs}}` (ADR-0027 rule 5/5a scanned
      // field-line blocks). ADDITIVE and OPTIONAL, same contract as `runs`
      // above -- omitted or {} means "no custom fields" and an older caller
      // that never sends it keeps working unchanged. Written JSON-encoded
      // into the Actions sheet's custom_fields column (columnsByField above)
      // on both the appendRow (new-row) and doc-authoritative update paths;
      // NOT yet persisted through the Dirty/sheetWins flush path (gts-t6xs
      // -- the doc remains the sole source of truth for custom_fields until
      // sheet-side persistence of edits ships).
      sync_action_rows: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'docId']),
        response: Object.freeze(['ok', 'sheetWins', 'docWins', 'queueDrained']),
        completionSignal: 'synchronous response after ACTION_SHEET_QUEUE drains (§16.11 #4)'
      }),

      // sync_document — WEBAPP_SECRET-gated document sync with an opt-in force
      // flush (gts-366c). The only non-browser route to syncDocument(docId,
      // {force:true}); before it, force was reachable only from the Docs menu.
      // `force` is compared strictly against true (same gate discipline as
      // sync_action_rows' `scanned`), so a JSON string "true" does NOT force.
      // `result` carries syncDocument()'s own return — 'locked-skip' when it
      // raced a concurrent execution for the per-doc lock and did nothing,
      // else null — so a caller can tell a forced sync apart from a no-op.
      //   Completion signal: sync.complete {docId, upserted, updated, forced};
      //   additionally sync.forceFlush {docId, count} when force flushed >= 1.
      sync_document: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId', 'force']),
        response: Object.freeze(['ok', 'docId', 'forced', 'result']),
        completionSignal: "synchronous response; GasLogger 'sync.complete' with forced=<force>"
      }),

      // insert_tracker_table — WEBAPP_SECRET-gated proxy target for
      // insertTrackerTable(docId) (gts-6vzm, ADR-0030
      // knowledge-base/adr/0030-addon-entry-points-proxy-through-webapp.md): the
      // document-mutation half of the add-on entry points not already covered by
      // sync_document. `result` is always null (insertTrackerTable() has no
      // return value) — durable state (the rendered tracker table) is the oracle.
      //   Completion signal: GasLogger 'tracker.insert.complete' {docId, rowCount},
      //   or 'tracker.skip' {docId, ...} when the rendered table already matches.
      insert_tracker_table: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId']),
        response: Object.freeze(['ok', 'docId', 'result']),
        completionSignal: "synchronous response; GasLogger 'tracker.insert.complete' or 'tracker.skip'"
      }),

      // gc_format_document — WEBAPP_SECRET-gated GC formatting enforcement
      // (frozen contract docs/interfaces/gc-format.md §2). `range` is the §3
      // ordinal+offset selection descriptor; ABSENT means "whole body, front
      // matter excluded". `options` is {dryRun}. Full rule set now wired
      // (gts-atpv.3/.5/.7/.9): `applied` carries one entry per enforced rule
      // (or structural pass — 'strip'/'8a'/'8b'/'cleanup'), `findings` carries
      // Tier C rule 9/10/11/11a records, `changeReport` carries every
      // property gts-atpv.7's strip actually removed (OD1 visibility,
      // gts-atpv.9), and `resolvedRange` echoes the paragraphs the descriptor
      // resolved to (the ordinal-agreement seam, contract §7).
      //   Completion signal: GasLogger 'gcformat.complete' {docId, applied, findingCount}.
      gc_format_document: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId', 'range', 'options']),
        response: Object.freeze(['ok', 'docId', 'applied', 'findings', 'changeReport', 'resolvedRange', 'staleRange', 'version']),
        completionSignal: "synchronous response; GasLogger 'gcformat.complete'"
      }),

      // gc_format_get_dialog_context — WEBAPP_SECRET-gated read backing the classic Docs
      // menu's self-contained GC Format dialog (gts-atpv.17, src/GcFormatDialog.html via
      // GcFormat.js's gcFmtDialogGetContext). `operations` is the full server catalog
      // [{id,label,desc,rangeScoped}] — served rather than hardcoded specifically so a new
      // formatting operation costs no add-on-bound edit and therefore no Marketplace
      // Application Configuration bump (ADR-0032). `pickerRows`/`pickerGroups` (gts-atpv.28)
      // are the outcome-grouped checkbox catalog the dialog actually renders; `ruleLabels`
      // backs both the per-rule progress list and each row's "show spec wording" text.
      // `savedOperations` pre-checks what the document was last formatted with.
      gc_format_get_dialog_context: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId']),
        response: Object.freeze(['ok', 'docId', 'operations', 'pickerRows', 'pickerGroups', 'savedOperations', 'ruleLabels', 'version']),
        completionSignal: 'synchronous response (read-only; mutates nothing)'
      }),

      // gc_format_run_stage — WEBAPP_SECRET-gated, one stage of a multi-operation run
      // (gts-atpv.17). The caller passes the whole `operations` selection plus a
      // `stageIndex`; the STAGE PLAN is computed server-side (_gcFormatBuildRunStages) and
      // returned as `stages`/`totalStages`, so the add-on-bound dialog never carries the
      // ordering constraints (structure before format; format+report inseparable). Delegates
      // to the same _gcFormatExecute core gc_format_document runs — `result` is that route's
      // response body verbatim, and its own ok:false is a FAILED STAGE, distinct from this
      // envelope's ok:false (a malformed request).
      //   Completion signal: GasLogger 'gcformat.stage' then 'gcformat.complete', per stage.
      gc_format_run_stage: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId', 'operations', 'stageIndex', 'range', 'options']),
        response: Object.freeze(['ok', 'docId', 'stageIndex', 'totalStages', 'stages', 'stage', 'result']),
        completionSignal: "synchronous response; GasLogger 'gcformat.stage' + 'gcformat.complete'"
      }),

      // edit_action_row — simulate a user editing one ActionSheet field over the API.
      // Addressed by globalId (§16.11 #3). On this API path it MUST replicate
      // onActionSheetEdit's Dirty + Date-Modified stamp, because doPost writes run
      // as the deployer in a separate execution and do not fire the installable
      // trigger (§16.11 #2; DESIGN.md §Programmatic Write Suppression). `fields`
      // carries one or more of sheetAction's editable fields (assignee_email,
      // action_text, status). Sheet-wins on the next sync.
      //   Completion signal: synchronous response; Sync Status = 'Dirty' on the row.
      edit_action_row: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'global_id', 'fields']),
        response: Object.freeze(['ok', 'global_id', 'row']),
        completionSignal: "synchronous response; row stamped Sync Status='Dirty' + Date Modified"
      }),

      // patch_action_status — sidebar status fast path (Scenario A). Addressed by
      // globalId (§16.11 #3). Async/unconditional upsert (no conflict resolution);
      // converges when a following sync() drains the queue (§16.11 #4).
      //   Completion signal: synchronous { ok } ack; durable convergence at next sync.
      patch_action_status: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'global_id', 'status']),
        response: Object.freeze(['ok', 'global_id']),
        completionSignal: 'synchronous ack; durable status converges on the next sync_action_rows'
      }),

      // delete_action_row — sidebar delete. Addressed by globalId (§16.11 #3); the
      // row is stamped Sync Status = 'Deleted' (not physically removed by this route).
      //   Completion signal: synchronous response; Sync Status = 'Deleted'.
      delete_action_row: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'global_id']),
        response: Object.freeze(['ok', 'global_id']),
        completionSignal: "synchronous response; row stamped Sync Status='Deleted'"
      }),

      // find_sheet_actions — read the current document's ActionSheet rows, scoped to
      // docId (§16.3 #4). Read-only; no mutation. Each row carries the authoritative
      // sheetAction.fields; `doc_id` / `doc_name` are DERIVED from `document_formula`
      // (col 7), not stored columns — the loader/reader resolves them (see .3).
      //   Completion signal: synchronous response carrying the docId-scoped rows.
      find_sheet_actions: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'docId']),
        response: Object.freeze(['ok', 'docId', 'rows']),
        completionSignal: 'synchronous response; rows scoped to docId'
      }),

      // list_importable_actions — Import tab AC-1 (gts-eore). Read-only;
      // returns OPEN actions from OTHER documents in the current doc's team
      // scope (DocData join on docId -> Team Id), gated by assertTeamAccess.
      // Access failure or unknown team -> { ok:true, teamId, rows:[] }, never
      // an error leak. rows are pre-sorted by doc_name ASC then AI-N ASC, but
      // the renderer groups/sorts again per the frozen contract (epic-d-import-
      // contract-seams).
      //   Completion signal: synchronous response; GasLogger 'importList.done'.
      list_importable_actions: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'docId', 'clientVersion', 'caller']),
        response: Object.freeze(['ok', 'teamId', 'rows']),
        completionSignal: "synchronous response; rows scoped to current doc's team, excluding current doc"
      }),

      // forward_action_rows — Import tab AC-3 (gts-st24). Marks each
      // imported SOURCE action as 'Forwarded' (already counted as resolved
      // via isDelegated's 'forwarded' word), appends a
      // ' [Forward:<targetDocName> AI-<n>]' suffix to its Action text, and
      // re-marks it Dirty (_remarkRowDirty) so the source document reflects
      // 'Forwarded' on the next sync_action_rows.
      //   Completion signal: synchronous response; GasLogger 'FORWARD_ROWS.done'.
      forward_action_rows: Object.freeze({
        request:  Object.freeze(['action', 'secret', 'forwards', 'targetDocName', 'clientVersion', 'caller']),
        response: Object.freeze(['ok', 'forwarded']),
        completionSignal: "synchronous response; source rows stamped Status='Forwarded' + Sync Status='Dirty'"
      }),

      // import_selected_for_test — gts-8qe5 interactive-test-entry-point
      // (EPIC gts-pw5x). Drives the same core logic as _submitImport's
      // AC-2/AC-3 loop (_importSelectedRows: insert chip fragment, upsert
      // ActionSheet rows, forward source rows) with an explicit globalIds
      // selection instead of CardService form-collected checkboxes. Inserts at
      // the end of the document body (_resolveEndIndex), not at a cursor.
      //   Completion signal: synchronous response; GasLogger 'IMPORT_SELECTED.done'.
      import_selected_for_test: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'testDocId', 'globalIds']),
        response: Object.freeze(['ok', 'inserted', 'baseN']),
        completionSignal: "synchronous response; same as _submitImport's IMPORT_SELECTED.done"
      }),

      // read_team_actions — gts-79dw.4.11 test-only route over the shared
      // team-scoped reader (_readTeamActions). Read-only; testToken-gated with
      // no team-access gate of its own. `teamId` or `docId` (resolved to a team
      // via its DocData row) selects the scope; statusFilter 'open'|'closed'|
      // 'all', windowDays (age limit on resolved rows), excludeDocId and
      // assigneeEmail are the narrowings. Rows carry the full reader projection
      // (list_importable_actions' fields plus modified_date and the status_*
      // display fields), sorted doc_name ASC then AI-N ASC. Each row carries
      // getStatusDisplay()'s bucket/resolved/icon for its status so no consumer
      // re-derives the bucketing; `statusOptions` is getStatusIconButtons(),
      // the same canonical picker list the sidebar offers.
      //   Completion signal: synchronous response; GasLogger 'teamActions.read'.
      read_team_actions: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'teamId', 'docId', 'statusFilter',
                                 'windowDays', 'excludeDocId', 'assigneeEmail']),
        response: Object.freeze(['ok', 'teamId', 'rows', 'statusOptions']),
        completionSignal: 'synchronous response; rows scoped to teamId under the requested filters'
      }),

      // forward_action_rows_test — gts-apcu test-only route. Same
      // forwards[]/targetDocName shape and seen[]/isResolved guard as the
      // production forward_action_rows, testToken-gated instead of
      // secret-gated so a test can pass an explicit duplicate/already-
      // resolved sourceGlobalId that _listImportableActionsData would
      // otherwise have filtered out before forward_action_rows is ever
      // called in the production flow.
      //   Completion signal: synchronous response; GasLogger 'FORWARD_ROWS_TEST.done'.
      forward_action_rows_test: Object.freeze({
        request:  Object.freeze(['action', 'testToken', 'forwards', 'targetDocName']),
        response: Object.freeze(['ok', 'forwarded']),
        completionSignal: "synchronous response; same stamping behavior as forward_action_rows"
      })
    })
  }),

  documentRead: Object.freeze({
    modelNames: Object.freeze([
      'floating_action',
      'tracker_row',
      'verification_sheet_row'
    ])
  })
});

var SHEET_HEADERS = CONTRACT_SCHEMA.sheetAction.headers.slice();