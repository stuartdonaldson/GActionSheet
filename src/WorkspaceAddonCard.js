/**
 * WorkspaceAddonCard.js
 *
 * Google Workspace add-on: homepage card builder and button/mutation handlers
 * (surface ① in DESIGN.md). Entry point: buildHomepageCard() — registered as
 * homepageTrigger in appsscript.json. Status/delete handlers rewrite the doc
 * via the shared REST flush in SyncManager.js (_flushActionParagraph).
 */

// Icon constants are defined in Constants.js (generated — see assets/brand-NUUTS/deploy-brand.sh)

/** Published end-user guide (docs/USER_GUIDE.md, rendered via GitHub Pages). */
var _USER_GUIDE_URL = 'https://stuartdonaldson.github.io/GActionSheet/docs/USER_GUIDE.html';

/**
 * @param {object=} opts
 * @param {boolean=} opts.skipSheetFetch  When true, omit the verify_action_rows HTTP call.
 *   Used after sidebar mutations where the sheet was just patched and is known correct —
 *   avoids a second ~3s WebApp round-trip just to rebuild the card.
 * @param {boolean=} opts.includeDocScan  When true, walk the doc body
 *   (_collectFloatingActionState/_readTrackerTableState) to populate the action list and
 *   tracker status. Defaults to false — the cold homepageTrigger open (Google calls
 *   buildHomepageCard() with no opts at all) and plain back-navigation (onImportBack/
 *   onNotifyBack) never scan, since that walk scales with document size and was measured
 *   pushing the platform's ~44s card-build budget on large docs (gts-8py3 follow-up: the
 *   user's own report after the self-HTTP-call fix — a *small* doc's sidebar opened fine,
 *   pointing at the doc scan itself as the remaining cost on large docs). Every call site
 *   that follows an actual doc mutation (Sync, tracker insert, status set, delete) passes
 *   includeDocScan: true explicitly so its refreshed card reflects that mutation.
 * @param {boolean=} opts.allowCachedState  When true and includeDocScan is false, restore
 *   the last real scan's homepageState from cache instead of the "Not loaded" placeholder
 *   (gts-zg2t). Used by onImportBack/onNotifyBack so Back-navigation shows cached state
 *   rather than resetting the card. No-op if nothing has been cached yet.
 */
function buildHomepageCard(opts) {
  var skipSheetFetch = !!(opts && opts.skipSheetFetch);
  var includeDocScan = !!(opts && opts.includeDocScan);
  var allowCachedState = !!(opts && opts.allowCachedState);
  var _t0 = Date.now();

  try {
    // Test-only error injection (gts-rvwu AC-5 coverage) — never set
    // outside the test harness; see TestFixtures.js 'force_homepage_error'.
    if (PropertiesService.getScriptProperties().getProperty('_TEST_FORCE_HOMEPAGE_ERROR')) {
      throw new Error('Forced error (test fixture)');
    }

    // Unconditional (not PROBE-gated) — the doc-reopen call right below is
    // the first potentially-slow call in this function and previously had
    // zero instrumentation ahead of it, so a hang there produced a total
    // blackout in the logs (gts-8py3).
    GasLogger.log('addon.homepage.start', {});
    var doc = _resolveActiveDocForRead(DocumentApp.getActiveDocument());
    GasLogger.log('addon.homepage.doc_resolved', { ms: Date.now() - _t0, docId: doc ? doc.getId() : '' });

    // [PROBE]
    PROBE_log('sidebar.' + PROBE_docState(doc), { docId: doc ? doc.getId() : '' });
    var teamInfo = _safeGetDocTeamInfo(doc);
    var card = CardService.newCardBuilder();
    var header = CardService.newCardHeader()
      .setTitle(_NORTHLAKE_UU_SUITE_NAME)
      .setImageUrl(_NORTHLAKE_UU_EMBLEM_URL);

    card.addSection(_buildTeamSection(teamInfo));
    card.addSection(_buildTopButtonsSection());

    if (!doc) {
      card.addSection(
        CardService.newCardSection().addWidget(
          CardService.newTextParagraph().setText('Open a Google Doc to use Action Sync.')
        )
      );
    } else {
      var homepageState = _buildHomepageState(doc, skipSheetFetch, includeDocScan, allowCachedState);
      header.setSubtitle(homepageState.docName);
      card
        .addSection(_buildOverviewSection(homepageState))
        .addSection(_buildActionListSection(homepageState));
    }

    card.setHeader(header);

    card.addSection(
      CardService.newCardSection()
        .addWidget(
          CardService.newTextButton()
            .setText('User Guide')
            .setAltText('Open the published Action Sync user guide in a new tab.')
            .setOpenLink(CardService.newOpenLink().setUrl(_USER_GUIDE_URL))
        )
        .addWidget(CardService.newTextParagraph().setText(BUILD_INFO.version))
    );

    GasLogger.log('addon.homepage.complete', { ms: Date.now() - _t0 });
    GasLogger.flush();
    return card.build();
  } catch (e) {
    GasLogger.log('addon.homepage.error', { msg: e.message, stack: e.stack || '', ms: Date.now() - _t0 });
    GasLogger.flush();

    return CardService.newCardBuilder()
      .setHeader(
        CardService.newCardHeader()
          .setTitle(_NORTHLAKE_UU_SUITE_NAME)
          .setImageUrl(_NORTHLAKE_UU_EMBLEM_URL)
      )
      .addSection(
        CardService.newCardSection().addWidget(
          CardService.newTextParagraph().setText('Unable to load the document state right now.')
        )
      )
      .addSection(
        CardService.newCardSection().addWidget(
          CardService.newTextParagraph().setText(BUILD_INFO.version)
        )
      )
      .build();
  }
}

// ---------------------------------------------------------------------------
// Top-level navigation — 4 action buttons always visible on the homepage.
// Import and Notify navigate to sub-cards (updateCard); back returns home.
// ---------------------------------------------------------------------------

function _buildTopButtonsSection() {
  return CardService.newCardSection().addWidget(
    CardService.newButtonSet()
      .addButton(
        CardService.newTextButton()
          .setText('Sync')
          .setAltText('Scan this document for actions and reconcile them with the Actions sheet.')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(_buildCardAction('onSyncNow'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('Import')
          .setAltText('Bring OPEN actions from other documents in this team into this one.')
          .setOnClickAction(_buildCardAction('onShowImport'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('Notify')
          .setAltText('Review this document\'s actions as tracked in the sheet and notify assignees.')
          .setOnClickAction(_buildCardAction('onShowNotify'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('Insert Tracker')
          .setAltText('Insert or refresh the status tracker table at the top of this document.')
          .setOnClickAction(_buildCardAction('onInsertTrackerTable'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('Format (GC)…')
          .setAltText('Open the GC Format configurator to choose which formatting rules to run.')
          .setOnClickAction(_buildCardAction('onGcFormatCard'))
      )
      .addButton(
        CardService.newTextButton()
          .setText('Re-apply (GC)')
          .setAltText('Re-run this document\'s last saved GC Format operation set.')
          .setOnClickAction(_buildCardAction('onGcFormatReapplyCard'))
      )
  );
}

// Export is not on this card (gts-s7ut, superseding gts-7ca7's sidebar
// button): it's reachable only from the classic Docs 'Action Sync' menu
// (MenuHandler.js -> menuShowExportDialog -> Procedure-Exporter.js's
// showDocumentExportDialog_), since a live progress dialog requires
// Ui.showModalDialog, which CardService action handlers can't call. See
// the design note atop Procedure-Exporter.js's export-dialog entry points.

function onShowImport(e) { // eslint-disable-line no-unused-vars
  var doc = DocumentApp.getActiveDocument();
  var docId = doc ? doc.getId() : '';
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(_buildImportCard(docId, false)))
    .build();
}

function onShowNotify(e) { // eslint-disable-line no-unused-vars
  var doc = DocumentApp.getActiveDocument();
  var docId = doc ? doc.getId() : '';
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(_buildNotifyCard(docId)))
    .build();
}

function onImportBack(e) { // eslint-disable-line no-unused-vars
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard({ allowCachedState: true })))
    .build();
}

function onNotifyBack(e) { // eslint-disable-line no-unused-vars
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard({ allowCachedState: true })))
    .build();
}

function _buildImportCard(docId, selectAll) {
  var sections = _buildImportTabSection(docId, selectAll);
  var card = CardService.newCardBuilder();
  card.addSection(
    CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Back')
        .setAltText('Return to the Action Sync homepage.')
        .setOnClickAction(_buildCardAction('onImportBack'))
    )
  );
  (Array.isArray(sections) ? sections : [sections]).forEach(function (s) {
    card.addSection(s);
  });
  return card.build();
}

/**
 * Notify card (gts-0r0s): opens with the current document's action list
 * pulled from the Actions sheet (_findSheetActionsForDoc), NOT a doc scan —
 * unlike Sync/Import, Notify targets whatever is currently tracked in the
 * sheet, so a stale doc-only action shouldn't appear as notifiable.
 * Send/recipient-selection business logic lands in EPIC-E; this card is
 * read-only today.
 */
function _buildNotifyCard(docId) {
  return CardService.newCardBuilder()
    .addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextButton()
          .setText('Back')
          .setAltText('Return to the Action Sync homepage.')
          .setOnClickAction(_buildCardAction('onNotifyBack'))
      )
    )
    .addSection(_buildSheetActionListSection(docId))
    .build();
}

/**
 * Renders the current document's Actions-sheet rows (_findSheetActionsForDoc),
 * called in-process since the add-on and WebApp share the same script project
 * — no HTTP round trip or auth needed. See _buildNotifyCard.
 */
function _buildSheetActionListSection(docId) {
  var section = CardService.newCardSection().setHeader('Actions for this document');

  if (!docId) {
    section.addWidget(
      CardService.newTextParagraph().setText('Open a Google Doc to use Notify.')
    );
    return section;
  }

  var rows;
  try {
    rows = _findSheetActionsForDoc(_openActionSheetSpreadsheet(), docId);
  } catch (e) {
    GasLogger.log('addon.notify.sheet_read_error', { msg: e.message });
    GasLogger.flush();
    section.addWidget(
      CardService.newTextParagraph().setText('Unable to load actions from the sheet right now.')
    );
    return section;
  }

  section.setHeader('Actions for this document (' + rows.length + ')');

  if (rows.length === 0) {
    section.addWidget(
      CardService.newTextParagraph().setText('No actions recorded in the sheet for this document.')
    );
    return section;
  }

  rows.forEach(function (row) {
    var assignee = row.assignee_name || row.assignee_email || 'Unassigned';
    var topLabel = [row.action_id, assignee, row.status || 'Open'].filter(function (p) { return p; }).join(' • ');
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel(topLabel)
        .setText(_escapeAddonHtml(row.action_text || '(blank action)'))
        .setWrapText(true)
    );
  });

  return section;
}

/**
 * Card action handler for the Import card's "Select all" button (AC-2,
 * gts-fgh4). Re-renders the Import card with every checklist item
 * across ALL source-doc groups pre-selected — server-side, so the client
 * never needs to be trusted with the full selection set.
 */
function onImportSelectAll(e) { // eslint-disable-line no-unused-vars
  var doc = DocumentApp.getActiveDocument();
  var docId = doc ? doc.getId() : '';
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(_buildImportCard(docId, true)))
    .build();
}

/**
 * Import tab body — AC-1 read+render (gts-eore). Calls
 * list_importable_actions for OPEN team-scoped actions from OTHER documents,
 * then renders one CardSection per source document: a header TextParagraph
 * linking to the document, followed by a CHECK_BOX SelectionInput (one item
 * per action, fieldName 'importSelection::'+doc_id, value=global_id) per the
 * frozen contract (epic-d-import-contract-seams). Also renders the "Select
 * all" / "Import selected" buttons (AC-2, gts-fgh4): Select all
 * re-renders this section with selectAll=true so every item across all
 * groups is pre-checked server-side; Import selected submits to _submitImport.
 *
 * @param {string} docId  Active document id, or '' if no doc is open.
 * @param {boolean=} selectAll  When true, every checklist item is rendered pre-checked.
 * @return {Array<CardSection>}
 */
function _buildImportTabSection(docId, selectAll) {
  if (!docId) {
    return [
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText('Open a Google Doc to use Action Sync.')
      )
    ];
  }

  var result = _callWebApp('list_importable_actions', { docId: docId });
  if (!result || result.error) {
    return [
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText('Unable to load importable actions right now.')
      )
    ];
  }

  var rows = result.rows || [];
  if (rows.length === 0) {
    return [
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText('No open team actions to import.')
      )
    ];
  }

  // Group by doc_id, then order groups by doc_name ASC and each group's
  // actions by AI-N ASC — applied here regardless of the API's own ordering
  // (epic-d-import-contract-seams).
  var groups = [];
  var groupsByDocId = {};
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var group = groupsByDocId[row.doc_id];
    if (!group) {
      group = { docId: row.doc_id, docName: row.doc_name, docUrl: row.doc_url, actions: [] };
      groupsByDocId[row.doc_id] = group;
      groups.push(group);
    }
    group.actions.push(row);
  }

  groups.sort(function (a, b) {
    return a.docName < b.docName ? -1 : (a.docName > b.docName ? 1 : 0);
  });

  var sections = [];
  for (var g = 0; g < groups.length; g++) {
    var grp = groups[g];
    grp.actions.sort(function (a, b) {
      return parseGlobalId(a.global_id).N - parseGlobalId(b.global_id).N;
    });

    var section = CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        '<a href="' + grp.docUrl + '">' + _escapeAddonHtml(grp.docName) + '</a>'
      )
    );

    var selectionInput = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.CHECK_BOX)
      .setFieldName('importSelection::' + grp.docId);

    for (var a = 0; a < grp.actions.length; a++) {
      var action = grp.actions[a];
      var actionId = parseGlobalId(action.global_id).actionId;
      selectionInput.addItem(
        actionId + ' · ' + _escapeAddonHtml(action.action_text),
        action.global_id,
        !!selectAll
      );
    }

    section.addWidget(selectionInput);
    sections.push(section);
  }

  sections.push(
    CardService.newCardSection().addWidget(
      CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText('Select all')
            .setAltText('Check every importable action across all source documents.')
            .setOnClickAction(_buildCardAction('onImportSelectAll'))
        )
        .addButton(
          CardService.newTextButton()
            .setText('Import selected')
            .setAltText('Copy the checked actions into this document.')
            .setOnClickAction(_buildCardAction('_submitImport'))
        )
    )
  );

  return sections;
}

function _resolveActiveDocForRead(doc) {
  if (!doc) {
    return null;
  }

  try {
    return withGasRetry('WorkspaceAddonCard._resolveActiveDocForRead:DocumentApp.openById',
      function () { return DocumentApp.openById(doc.getId()); });
  } catch (e) {
    GasLogger.log('addon.doc.reopen_failed', { msg: e.message });
    GasLogger.flush();
    return doc;
  }
}


/**
 * ADR-0030: dispatches through the Web App proxy (_callWebAppProxy) instead of
 * calling insertTrackerTable(docId) in-process under the add-on binding, so
 * this card action's behavior always matches the deployed
 * TEST-WEB-APP/PROD-WEB-APP revision regardless of the Marketplace SDK's
 * pinned deployment version.
 */
function onInsertTrackerTable() {
  var doc = DocumentApp.getActiveDocument();
  if (!doc) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No active document'))
      .build();
  }

  var resp = _callWebAppProxy('insert_tracker_table', { docId: doc.getId() }, 'addon.tracker.error');
  if (!resp || resp.ok !== true) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(
        'Tracker refresh failed' + (resp && resp.error ? ': ' + resp.error : '')))
      .build();
  }
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText('Tracker refreshed'))
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard({ includeDocScan: true })))
    .build();
}

/**
 * ADR-0030: dispatches through the Web App proxy instead of calling
 * syncDocument()/insertTrackerTable() in-process under the add-on binding — see
 * onInsertTrackerTable. trackerPresent is read locally (read-only, no
 * staleness risk per ADR-0030's "out of scope" list) before the proxied sync,
 * to decide whether the tracker also needs a proxied refresh afterward.
 */
function onSyncNow() {
  var doc = DocumentApp.getActiveDocument();
  if (!doc) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No active document'))
      .build();
  }
  var trackerPresent = _readTrackerTableState(doc).found;
  var docId = doc.getId();

  var syncResp = _callWebAppProxy('sync_document', { docId: docId }, 'addon.sync.error');
  if (!syncResp || syncResp.ok !== true) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(
        'Sync failed' + (syncResp && syncResp.error ? ': ' + syncResp.error : '')))
      .build();
  }

  if (trackerPresent) {
    var trackerResp = _callWebAppProxy('insert_tracker_table', { docId: docId }, 'addon.tracker.error');
    if (!trackerResp || trackerResp.ok !== true) {
      return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification().setText(
          'Sync complete, but tracker refresh failed' + (trackerResp && trackerResp.error ? ': ' + trackerResp.error : '')))
        .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard({ includeDocScan: true })))
        .build();
    }
  }

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText('Sync complete'))
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard({ includeDocScan: true })))
    .build();
}


/**
 * Renders the team name above the tab bar. Always shown:
 *   - Team + link → "Team: <a href=url target=_blank>name</a>"
 *   - No team → "Team: (none)"
 *
 * `link` is always populated once a team is resolved — TeamData's own Team
 * Link when set, otherwise the branded team-view page (_buildTeamViewUrl,
 * SyncManager.js) — see _safeGetDocTeamInfo.
 *
 * @param {{team: string, link: string}} teamInfo
 */
function _buildTeamSection(teamInfo) {
  var team  = teamInfo && teamInfo.team;
  var link  = teamInfo && teamInfo.link;
  var label = team
    ? ('Team: ' + (link ? '<a href="' + link + '" target="_blank">' + team + '</a>' : team))
    : 'Team: (none)';
  return CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(label));
}

/**
 * Reads team name and link for the active doc directly from DocData/TeamData
 * (the authoritative source). Does not rely on the teamScope appProperty cache
 * which is only stamped during sync. When TeamData has no Team Link for the
 * resolved team, falls back to the branded team-view WebApp page
 * (_buildTeamViewUrl, SyncManager.js) so the sidebar link is never dead.
 */
function _safeGetDocTeamInfo(doc) {
  if (!doc) return { team: '', link: '' };
  try {
    var ss     = _openActionSheetSpreadsheet();
    var docRow = _readDocDataRow(ss, doc.getId());
    if (!docRow || !docRow.teamId) return { team: '', link: '' };
    var teamRows = _readTeamDataRows(ss);
    for (var i = 0; i < teamRows.length; i++) {
      if (teamRows[i].teamId === docRow.teamId) {
        return { team: docRow.teamId, link: teamRows[i].teamLink || _buildTeamViewUrl(docRow.teamId) };
      }
    }
    return { team: docRow.teamId, link: _buildTeamViewUrl(docRow.teamId) };
  } catch (e) {
    return { team: '', link: '' };
  }
}

function _safeGetDocTitle(doc) {
  try {
    return doc.getName();
  } catch (e) {
    GasLogger.log('addon.header.doc_name_unavailable', { msg: e.message });
    GasLogger.flush();
    return '';
  }
}

function _buildHomepageState(doc, skipSheetFetch, includeDocScan, allowCachedState) {
  if (!includeDocScan) {
    // Doc not scanned this build (gts-8py3 follow-up) — no floatingActions/tracker
    // read, so nothing here can claim "no actions found"; say so explicitly instead
    // of rendering a misleadingly-empty list. EXCEPTION (gts-zg2t): plain
    // back-navigation (onImportBack/onNotifyBack) passes allowCachedState so a
    // *second* Back round-trip restores the last real scan instead of resetting
    // to this placeholder — the cache is written below whenever a full scan
    // actually runs, so it's always at least as fresh as the last mutation.
    if (allowCachedState) {
      var cached = _readCachedHomepageState(doc.getId());
      if (cached) {
        return cached;
      }
    }
    return {
      docName: _safeGetDocTitle(doc),
      floatingActions: [],
      docScanSkipped: true,
      trackerFound: false,
      sheetRowCount: 0,
      syncState: 'Not loaded',
      syncMeta: 'Click Sync to scan this document for actions.',
      statusBreakdown: {}
    };
  }

  var floatingActions = _collectFloatingActionState(doc);
  var tracker = _readTrackerTableState(doc);
  var sheetRows = [];
  var syncState = 'No actions found';
  var syncMeta = 'Add a floating action and click Sync.';

  if (!skipSheetFetch) {
    try {
      sheetRows = _fetchSheetRowsForVerification(doc.getUrl());
    } catch (e) {
      syncState = 'Status unavailable';
      syncMeta = 'Status check failed.';
    }
  }

  if (floatingActions.length > 0 && syncState !== 'Status unavailable') {
    var missingAnchors = _countMissingAnchors(floatingActions);
    if (missingAnchors > 0) {
      syncState = 'Needs sync';
      syncMeta = missingAnchors + ' action(s) still need a named-range anchor.';
    } else if (skipSheetFetch) {
      // Post-mutation fast path: sheet was just patched, doc is source of truth.
      syncState = 'Tracked';
      syncMeta = floatingActions.length + ' action(s) recorded for this document.';
    } else if (sheetRows.length === floatingActions.length) {
      syncState = 'Tracked';
      syncMeta = sheetRows.length + ' action(s) recorded for this document.';
    } else {
      syncState = 'Review suggested';
      syncMeta = floatingActions.length + ' doc action(s), ' + sheetRows.length + ' sheet row(s).';
    }
  }

  var homepageState = {
    docName: _safeGetDocTitle(doc),
    floatingActions: floatingActions,
    docScanSkipped: false,
    trackerFound: tracker.found,
    sheetRowCount: skipSheetFetch ? floatingActions.length : sheetRows.length,
    syncState: syncState,
    syncMeta: syncMeta,
    statusBreakdown: _summarizeStatuses(floatingActions)
  };
  _writeCachedHomepageState(doc.getId(), homepageState);
  return homepageState;
}

// ---------------------------------------------------------------------------
// Homepage-state cache (gts-zg2t) — lets a plain Back-navigation
// (onImportBack/onNotifyBack) restore the last real doc scan instead of
// resetting to the "Not loaded" placeholder. Per-user (CardService homepage
// state is per-viewer, not shared), short TTL so a stale scan can't outlive
// a user's active session by much. Written only when a full scan actually
// runs (includeDocScan: true), so cost stays exactly what gts-8py3 intended —
// Back itself never triggers a scan.
var _HOMEPAGE_STATE_CACHE_TTL_SECONDS = 600; // 10 min

function _homepageStateCacheKey(docId) {
  return 'homepageState_' + docId;
}

function _readCachedHomepageState(docId) {
  try {
    var raw = CacheService.getUserCache().get(_homepageStateCacheKey(docId));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    GasLogger.log('addon.homepage.cache_read_error', { msg: e.message });
    return null;
  }
}

function _writeCachedHomepageState(docId, homepageState) {
  try {
    CacheService.getUserCache().put(
      _homepageStateCacheKey(docId),
      JSON.stringify(homepageState),
      _HOMEPAGE_STATE_CACHE_TTL_SECONDS
    );
  } catch (e) {
    // Cache is a best-effort restore aid, not a durable store — a write
    // failure (e.g. >100KB value on a very large doc) must not break the
    // scan itself.
    GasLogger.log('addon.homepage.cache_write_error', { msg: e.message });
  }
}

function _buildOverviewSection(homepageState) {
  var section = CardService.newCardSection();
  section
    .addWidget(
      CardService.newDecoratedText()
        .setText('Sync status: ' + homepageState.syncState)
        .setBottomLabel(homepageState.syncMeta)
        .setWrapText(true)
    );
  return section;
}


function _buildActionListSection(homepageState) {
  if (homepageState.docScanSkipped) {
    var placeholderSection = CardService.newCardSection().setHeader('Actions for this document');
    placeholderSection.addWidget(
      CardService.newTextParagraph().setText('Click Sync to load the action list.')
    );
    return placeholderSection;
  }

  var header = 'Actions for this document (' + homepageState.floatingActions.length + ')';
  var section = CardService.newCardSection().setHeader(header);

  if (homepageState.floatingActions.length === 0) {
    section.addWidget(
      CardService.newTextParagraph().setText('No detected actions in this document.')
    );
    return section;
  }

  // Render in AI-N order rather than document order (gts-kkm7.6),
  // mirroring the Import tab's existing per-group AI-N sort above. Sort a
  // local copy only — homepageState.floatingActions stays in doc-scan order
  // for its other consumers (missing-anchor count, status summary, Tracker
  // table), which are order-independent. Not-yet-anchored actions (no
  // globalId, "Needs sync") have no N to sort by; keep them after every
  // numbered action, in their existing relative order.
  var sortedActions = homepageState.floatingActions.slice().sort(function (a, b) {
    var aN = a.globalId ? parseGlobalId(a.globalId).N : null;
    var bN = b.globalId ? parseGlobalId(b.globalId).N : null;
    if (aN === null && bN === null) return 0;
    if (aN === null) return 1;
    if (bN === null) return -1;
    return aN - bN;
  });

  // gts-zocq rendering decision (per-surface, documented not silent):
  // CardService's DecoratedText.setText() DOES support a small inline-HTML
  // subset (<b>/<i>/<u>/<font>/<a>), so this surface COULD honour bold/italic
  // runs if they were plumbed through this reader — unlike the tracker table
  // (genuine API ceiling, see TrackerTable.js). Not done this session: the
  // read path here (homepageState.floatingActions, sourced from the doc scan
  // directly) would need its own explicit decision on how <b>/<i> composes
  // with _escapeAddonHtml's existing escaping (tags must be re-injected AFTER
  // escaping the surrounding text, not before). DELIBERATELY FLATTENED for
  // now; left as a follow-up candidate for ROADMAP §Funnel, not a filed gap
  // bead (no user report asks for sidebar formatting fidelity today).
  for (var i = 0; i < sortedActions.length; i++) {
    var action = sortedActions[i];
    var assignee = action.assigneeName || action.assigneeEmail || 'Unassigned';
    var actionId = action.globalId ? parseGlobalId(action.globalId).actionId : '';
    // Compact: AI-N • Assignee • Status on the top label line
    var topParts = [];
    if (actionId) topParts.push(actionId);
    topParts.push(assignee);
    topParts.push(action.status || 'Open');
    var topLabel = topParts.join(' • ');
    var bottomLabel = action.globalId ? '' : 'Needs sync';
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel(topLabel)
        .setText(_escapeAddonHtml(action.action || '(blank action)'))
        .setBottomLabel(bottomLabel)
        .setWrapText(true)
    );

    // Per-action mutations — only shown when the action is anchored.
    if (action.globalId) {
      // One ImageButton per status + one delete button, all in a single row.
      var _STATUS_ICONS = getStatusIconButtons();
      var mutationRow = CardService.newButtonSet();
      for (var si = 0; si < _STATUS_ICONS.length; si++) {
        var sIcon = _STATUS_ICONS[si];
        mutationRow.addButton(
          CardService.newImageButton()
            .setIconUrl(sIcon.icon)
            .setAltText(sIcon.alt)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onSetActionStatus')
                .setParameters({ globalId: action.globalId, newStatus: sIcon.status })
            )
        );
      }
      mutationRow.addButton(
        CardService.newImageButton()
          .setIconUrl(_ACTION_DELETE_IMAGE)
          .setAltText('Delete action')
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onDeleteAction')
              .setParameters({ globalId: action.globalId })
          )
      );
      section.addWidget(mutationRow);
    }
  }

  return section;
}

function _countMissingAnchors(floatingActions) {
  var count = 0;
  for (var i = 0; i < floatingActions.length; i++) {
    if (!floatingActions[i].globalId) {
      count++;
    }
  }
  return count;
}

function _summarizeStatuses(floatingActions) {
  if (!floatingActions.length) {
    return 'No actions to summarize.';
  }

  var counts = {};
  for (var i = 0; i < floatingActions.length; i++) {
    var status = floatingActions[i].status || 'Open';
    counts[status] = (counts[status] || 0) + 1;
  }

  var parts = [];
  for (var statusName in counts) {
    if (Object.prototype.hasOwnProperty.call(counts, statusName)) {
      parts.push(statusName + ': ' + counts[statusName]);
    }
  }

  return parts.join(' • ');
}

function _limitVerificationLines(lines, maxLines) {
  if (lines.length <= maxLines) {
    return lines;
  }

  var limited = lines.slice(0, maxLines);
  limited.push('... ' + (lines.length - maxLines) + ' more');
  return limited;
}

function _htmlLines(lines) {
  var escaped = [];
  for (var i = 0; i < lines.length; i++) {
    escaped.push(_escapeAddonHtml(lines[i]));
  }
  return escaped.join('<br>');
}

function _escapeAddonHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function _isVerificationResult(value) {
  return !!(
    value &&
    value.counts &&
    typeof value.counts.floating !== 'undefined' &&
    typeof value.counts.tracker !== 'undefined' &&
    typeof value.counts.sheet !== 'undefined' &&
    typeof value.counts.matched !== 'undefined'
  );
}

function _buildCardAction(functionName) {
  var action = CardService.newAction().setFunctionName(functionName);
  if (action.setLoadIndicator && CardService.LoadIndicator) {
    action.setLoadIndicator(CardService.LoadIndicator.SPINNER);
  }
  return action;
}

// ---------------------------------------------------------------------------
// Sidebar mutation functions
// ---------------------------------------------------------------------------

/**
 * Finds a floating action paragraph by its globalId (format: {docId}/AI-{N}).
 * Returns the paragraph/list-item element, or null if not found.
 *
 * @param {GoogleAppsScript.Document.Document} doc
 * @param {string} globalId
 * @returns {GoogleAppsScript.Document.Paragraph|GoogleAppsScript.Document.ListItem|null}
 */
function _findParaByGlobalId(doc, globalId) {
  var parsed = parseGlobalId(globalId);
  if (isNaN(parsed.N)) return null;
  var tokenPrefix = parsed.actionId + ':';
  var body = doc.getBody();
  var trackerHeadingSeen = false;
  var trackerTableSkipped = false;
  for (var i = 0; i < body.getNumChildren(); i++) {
    var child = body.getChild(i);
    var t = child.getType();
    if (t === DocumentApp.ElementType.PARAGRAPH || t === DocumentApp.ElementType.LIST_ITEM) {
      var txt = child.getText().trim();
      if (!trackerHeadingSeen && (txt === _TRACKER_HEADING || txt === _TRACKER_HEADING_OLD)) {
        trackerHeadingSeen = true;
      }
      if (child.getText().replace(/\n$/, '').indexOf(tokenPrefix) === 0) return child;
    } else if (t === DocumentApp.ElementType.TABLE) {
      if (trackerHeadingSeen && !trackerTableSkipped) { trackerTableSkipped = true; continue; }
      var table = child.asTable();
      for (var r = 0; r < table.getNumRows(); r++) {
        var row = table.getRow(r);
        for (var c = 0; c < row.getNumCells(); c++) {
          var cell = row.getCell(c);
          for (var p = 0; p < cell.getNumChildren(); p++) {
            var cp  = cell.getChild(p);
            var cpt = cp.getType();
            var elem = cpt === DocumentApp.ElementType.PARAGRAPH ? cp.asParagraph()
                     : cpt === DocumentApp.ElementType.LIST_ITEM  ? cp.asListItem()
                     : null;
            if (elem && elem.getText().replace(/\n$/, '').indexOf(tokenPrefix) === 0) return elem;
          }
        }
      }
    }
  }
  return null;
}

/**
 * Updates the status of a floating action by globalId and syncs to the
 * ActionSheet.  Uses REST flush to rewrite the paragraph with the new status.
 *
 * Log tag: sidebar.status-set.complete
 *
 * @param {string} globalId  globalId (format: {docId}/AI-{N})
 * @param {string} newStatus
 * @param {string=} docId  Optional — resolved from getActiveDocument() when omitted.
 */
function sidebarSetStatus(globalId, newStatus, docId) {
  var t0 = Date.now();
  if (!docId) {
    var activeDoc = DocumentApp.getActiveDocument();
    docId = activeDoc ? activeDoc.getId() : '';
  }

  var doc = withGasRetry('WorkspaceAddonCard.sidebarSetStatus:DocumentApp.openById',
    function () { return DocumentApp.openById(docId); });
  var t1  = Date.now();

  // Scan to get current action state for the flush
  var floatingActions = _scanFloatingActions(doc);
  var currentAction   = null;
  for (var i = 0; i < floatingActions.length; i++) {
    if (floatingActions[i].globalId === globalId) {
      currentAction = floatingActions[i];
      break;
    }
  }

  var hasTracker = currentAction ? _readTrackerTableState(doc).found : false;
  doc.saveAndClose(); // close before REST calls
  var t2 = Date.now();

  if (currentAction) {
    var N     = parseGlobalId(globalId).N;
    var token = ScriptApp.getOAuthToken();
    _flushActionParagraph(docId, token, N, globalId,
      currentAction.actionText, newStatus, currentAction.assigneeEmail, currentAction.assigneeName,
      currentAction.runs, // gts-zocq: preserve the doc's own just-scanned inline runs
      currentAction.customFields); // gts-t6xs: preserve the doc's own just-scanned field lines
    var t3 = Date.now();

    _patchActionStatus(globalId, newStatus);
    var t4 = Date.now();

    // ADR-0030: proxy through the Web App instead of calling insertTrackerTable()
    // in-process under the add-on binding, matching _patchActionStatus above.
    if (hasTracker) _callWebAppProxy('insert_tracker_table', { docId: docId }, 'sidebar.tracker.error');
    var t5 = Date.now();

    GasLogger.log('sidebar.status-set.complete', {
      globalId: globalId,
      newStatus:    newStatus,
      hasTracker:   hasTracker,
      ms: {
        openById:       t1 - t0,
        scanAndClose:   t2 - t1,
        restFlush:      t3 - t2,
        patchHttp:      t4 - t3,
        trackerRefresh: t5 - t4,
        total:          t5 - t0
      }
    });
  } else {
    GasLogger.log('sidebar.status-set.warn', { msg: 'Action not found', globalId: globalId });
  }
  GasLogger.flush();
}

/**
 * Deletes a floating action paragraph from the doc and removes the
 * corresponding ActionSheet row.  Complete round-trip before returning.
 *
 * Log tag: sidebar.delete.complete
 *
 * @param {string} globalId  globalId (format: {docId}/AI-{N})
 * @param {string=} docId  Optional — resolved from getActiveDocument() when omitted.
 */
function sidebarDeleteAction(globalId, docId) {
  if (!docId) {
    var activeDoc = DocumentApp.getActiveDocument();
    docId = activeDoc ? activeDoc.getId() : '';
  }
  var doc  = withGasRetry('WorkspaceAddonCard.sidebarDeleteAction:DocumentApp.openById',
    function () { return DocumentApp.openById(docId); });
  var para = _findParaByGlobalId(doc, globalId);

  var deleted = false;
  if (para) {
    // Guard: append a blank paragraph so the target is never the last element
    // in the body section. GAS throws without this when removing the last paragraph.
    doc.getBody().appendParagraph('');
    para.removeFromParent();
    deleted = true;
  }

  doc.saveAndClose();

  if (deleted) {
    _deleteActionRowFromSheet(globalId);
    GasLogger.log('sidebar.delete.complete', { globalId: globalId });
  } else {
    GasLogger.log('sidebar.delete.warn', { msg: 'Action not found', globalId: globalId });
  }
  GasLogger.flush();
}

/**
 * Routes known to be safe to retry after a lost (non-JSON) reply, because
 * re-running the request against an already-executed call is a no-op or
 * converges to the same state rather than re-applying a mutation a second
 * time. _callWebAppProxy is shared by every add-on-bound proxy call
 * (mutating and read-only alike, gts-8f3q); a route earns a place here only
 * once its handler has actually been checked — do not add one on the
 * assumption that "it's just a proxy" makes retry safe.
 *
 *   gc_format_document / gc_format_run_stage / gc_format_run — docs/interfaces/gc-format.md
 *     §Idempotency: "Re-running the whole transform must produce no further
 *     batchUpdate diff on a second pass" / "ENFORCED". All three routes share the
 *     same rule engine (src/GcFormatRules.js) via _gcFormatExecute; gc_format_run_stage
 *     runs it in slices, gc_format_run (gts-v4d7) runs every slice in one invocation
 *     over a shared document snapshot — same per-rule idempotency guarantee, just fewer
 *     Docs.Documents.get calls.
 *   gc_format_get_saved_operations / gc_format_get_dialog_context — read-only
 *     (no Drive/Doc mutation in either handler), so a retry can only re-read.
 *   sync_document — MenuHandler.js's own doc comment labels "Document Sync"
 *     idempotent; syncDocument() (SyncManager.js) converges sheet<->doc state
 *     under its own per-doc lock (_acquireDocSyncLock) rather than appending.
 *   insert_tracker_table — TrackerTable.js's insertTrackerTable() compares the
 *     rendered table to the desired rows first and no-ops (`tracker.skip` log)
 *     when they already match; a retry after a completed run is a same-input
 *     no-op, not a duplicate insert.
 *   patch_action_status — _handlePatchActionStatus (WebApp.js) unconditionally
 *     SETS Status/Date Modified for (globalId, newStatus); re-sending the same
 *     pair writes the same state again, not an increment.
 *   delete_action_row — _handleDeleteActionRow (WebApp.js) looks the row up by
 *     globalId first; a retry after a completed delete finds nothing and
 *     returns {deleted:0}, not an error.
 *
 * NOT listed (and therefore never retried by this helper): anything reached
 * only via MenuHandler.js's generic `_menuProxyAction(action, ...)` pass-
 * through with an action not in this table, and any future route added to
 * WEBAPP_ROUTE_TABLE without being checked against this list first.
 */
var _WEBAPP_PROXY_RETRYABLE_ACTIONS = {
  gc_format_document:             true,
  gc_format_run_stage:            true,
  gc_format_run:                  true,
  gc_format_get_saved_operations: true,
  gc_format_get_dialog_context:   true,
  sync_document:                  true,
  insert_tracker_table:           true,
  patch_action_status:            true,
  delete_action_row:              true
};

// Mirrors scripts/call_webapp.py's call() and static-portal/src/gcformat.html's
// postJson() — same bound (5 attempts) and backoff (3s/6s/12s/24s, exponential
// off a 3000ms base) for the same failure signature (a non-JSON /exec reply,
// documented there as a redirect-replayed-as-GET routing quirk, not a fixed
// post-deploy propagation window). Kept in one place so the three retry
// policies mirroring each other don't drift into three different numbers.
var _WEBAPP_PROXY_RETRY_ATTEMPTS = 5;
var _WEBAPP_PROXY_RETRY_BASE_MS  = 3000;

/**
 * True when a non-200 response body is recognizably a Google OAuth/account
 * interstitial page, not our own WebApp's response (gts-atpv.55, owner
 * decision 2026-09-22). Confirmed live: a `gc_format_run` HTTP 404 whose body
 * began `<!DOCTYPE html>...window['ppConfig'] = {...}` — `ppConfig` is a
 * marker Google's own generated account/consent-chooser HTML carries, never
 * anything this project's error pages emit. Deliberately narrow (exact known
 * marker, not a loose "contains 'google'" heuristic) — a false positive here
 * means retrying a request that might have actually reached and mutated
 * through our route, the exact risk _callWebAppProxy's docstring warns about.
 */
function _looksLikeOAuthInterstitial(bodyText) {
  return (bodyText || '').indexOf("ppConfig") !== -1;
}

/**
 * Calls a WEBAPP_SECRET-gated Web App route from the add-on binding (ADR-0012's
 * two-layer auth: OAuth Bearer for GAS's own HTTP gate, WEBAPP_SECRET in the
 * payload for application auth), so a state-mutating add-on entry point's actual
 * behavior always matches the currently deployed TEST-WEB-APP/PROD-WEB-APP
 * revision, never the (possibly stale) Marketplace-pinned binding executing this
 * call (ADR-0030, knowledge-base/adr/0030-addon-entry-points-proxy-through-webapp.md).
 *
 * On success, returns the parsed JSON response body (whatever shape the route
 * itself returns, e.g. {ok:true, ...} or a route-specific error envelope like
 * {ok:false, error} — that case is passed through unchanged, this helper does
 * not touch it). On a TRANSPORT failure (nothing about the route's own logic
 * ran, or ran but its answer was lost) this helper never returns null — every
 * caller already tests `resp.ok !== true`, so a synthesized failure envelope
 * is drop-in compatible — and instead returns one of:
 *   { ok:false, error, transportState:'unreachable' } — missing WEBAPP_URL, a
 *     thrown UrlFetchApp exception, or a non-200: the route did not run.
 *   { ok:false, error, transportState:'unknown' } — the POST got a 200 back
 *     but the body was never valid JSON (echo-page routing quirk) across every
 *     retry attempt: for a route in _WEBAPP_PROXY_RETRYABLE_ACTIONS this means
 *     the underlying handler may well have run and the reply was simply lost;
 *     for a non-retried route it means exactly one such reply was lost. Either
 *     way, whether the route's own side effects happened is UNKNOWN, not "no".
 * Retries (bounded, _WEBAPP_PROXY_RETRY_ATTEMPTS/_WEBAPP_PROXY_RETRY_BASE_MS)
 * happen on the non-JSON-body case, and — as of gts-atpv.55, owner decision
 * 2026-09-22 — on a non-200 whose body is recognizably a Google OAuth/
 * account interstitial page (`_looksLikeOAuthInterstitial`), for an action
 * listed in _WEBAPP_PROXY_RETRYABLE_ACTIONS. Seeing the request through once
 * already risks re-running a mutation, so an unlisted action still gets
 * exactly one attempt regardless of either signature. A thrown exception or
 * a missing WEBAPP_URL is never retried. Any OTHER non-200 (our own route's
 * real error page, a genuine 404/500) is also never retried — the
 * OAuth-interstitial carve-out exists specifically because that signature
 * means Google intercepted the request BEFORE it ever reached our doPost
 * handler (confirmed live: a 404 whose body was Google's own
 * `window['ppConfig']` consent-page HTML, not one of our error pages) — so,
 * unlike a real non-200 from our own code, there is no risk the underlying
 * route already ran; retrying is exactly as safe as the echo-page case this
 * function already retries.
 *
 * @param {string} action    Web App `action` field (e.g. 'patch_action_status').
 * @param {Object} payload   Action-specific fields merged into the request body.
 * @param {string} errorTag  GasLogger tag for a failed call.
 * @return {Object}
 */
function _callWebAppProxy(action, payload, errorTag) {
  var webAppUrl = getWebAppUrl();
  var secret    = PropertiesService.getScriptProperties().getProperty('WEBAPP_SECRET');
  var docId     = (payload && payload.docId) || undefined;

  if (!webAppUrl) {
    GasLogger.log(errorTag, { msg: 'WEBAPP_URL not set', action: action, docId: docId });
    return { ok: false, error: 'Could not reach the Web App service.', transportState: 'unreachable' };
  }

  var body = {
    secret:        secret || '',
    action:        action,
    clientVersion: BUILD_INFO.version,
    caller:        _getIdentity(),
    opId:          (GasLogger.getParentOp() || GasLogger.getCurrentOp())
  };
  for (var k in payload) body[k] = payload[k];

  var oauthToken  = ScriptApp.getOAuthToken();
  var maxAttempts = _WEBAPP_PROXY_RETRYABLE_ACTIONS[action] ? _WEBAPP_PROXY_RETRY_ATTEMPTS : 1;

  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    var resp;
    try {
      resp = UrlFetchApp.fetch(webAppUrl, {
        method:             'post',
        contentType:        'application/json',
        muteHttpExceptions: true,
        headers:            { 'Authorization': 'Bearer ' + oauthToken },
        payload:            JSON.stringify(body)
      });
    } catch (e) {
      // logError(), not log({msg: ...e.message}): a thrown UrlFetchApp exception can embed
      // the request/response payload in its message text (same class of leak as gts-gwyg's
      // exportError incident, see GasLogger.js module docstring) -- errorName/errorKeyword
      // are the safe, structurally-guaranteed-content-free substitute.
      GasLogger.logError(errorTag, e, {
        msg: action + ' UrlFetchApp threw', action: action, docId: docId,
        attempt: attempt, maxAttempts: maxAttempts
      });
      return { ok: false, error: 'Could not reach the Web App service.', transportState: 'unreachable' };
    }

    if (resp.getResponseCode() !== 200) {
      var nonOkBody     = resp.getContentText();
      var isInterstitial = _looksLikeOAuthInterstitial(nonOkBody);
      GasLogger.log(errorTag, {
        msg:        action + ' HTTP ' + resp.getResponseCode() +
                    (isInterstitial ? ' (oauth interstitial' + (attempt < maxAttempts ? ', retrying' : ', attempts exhausted') + ')' : ''),
        action:     action,
        docId:      docId,
        httpStatus: resp.getResponseCode(),
        attempt:    attempt,
        maxAttempts: maxAttempts,
        oauthInterstitial: isInterstitial,
        // first 200 chars only, same cap this project already uses for other WebApp-response
        // diagnostic logging (SyncManager.js/TrackerTable.js) -- this is the WebApp's own error
        // page (e.g. an Apps Script HTML error/consent page), never Doc/Drive content.
        body:       nonOkBody.substring(0, 200)
      });
      // gts-atpv.55: retry ONLY the OAuth-interstitial signature -- see this
      // function's docstring for why that specific case is safe to retry
      // (the request never reached our route) while every other non-200
      // still fails fast on the first attempt.
      if (isInterstitial && attempt < maxAttempts) {
        Utilities.sleep(_WEBAPP_PROXY_RETRY_BASE_MS * Math.pow(2, attempt - 1));
        continue;
      }
      return { ok: false, error: 'The Web App service returned an unexpected HTTP status.', transportState: 'unreachable' };
    }

    try {
      return JSON.parse(resp.getContentText());
    } catch (_parseErr) {
      if (attempt < maxAttempts) {
        GasLogger.log(errorTag, {
          msg: action + ' non-JSON response, retrying (' + attempt + '/' + maxAttempts + ')',
          action: action, docId: docId, attempt: attempt, maxAttempts: maxAttempts,
          body: resp.getContentText().substring(0, 200)
        });
        Utilities.sleep(_WEBAPP_PROXY_RETRY_BASE_MS * Math.pow(2, attempt - 1));
        continue;
      }
      GasLogger.log(errorTag, {
        msg: action + ' non-JSON response after ' + maxAttempts + ' attempt(s)',
        action: action, docId: docId, attempt: attempt, maxAttempts: maxAttempts,
        body: resp.getContentText().substring(0, 200)
      });
      return {
        ok:             false,
        error:          'The Web App service ran, but its reply could not be read.',
        transportState: 'unknown'
      };
    }
  }
}

/**
 * Calls the Web App proxy to update Status + Date Modified for a single ActionSheet
 * row, and clears any stale 'Dirty' Sync Status flag.  Used by sidebarSetStatus in
 * place of the full syncDocument round-trip.
 */
function _patchActionStatus(globalId, newStatus) {
  // Response shape is {patched:0|1} (or {error,patched:0}), not {ok:true} — a
  // transport failure here already means _callWebAppProxy logged it (missing
  // WEBAPP_URL / thrown fetch / non-200 / non-JSON exhausted its retries) and
  // returned its own {ok:false,...} envelope; nothing further to check on
  // success. This route is in _WEBAPP_PROXY_RETRYABLE_ACTIONS, so a single
  // lost reply is retried before that envelope is ever returned.
  _callWebAppProxy('patch_action_status', { globalId: globalId, newStatus: newStatus }, 'sidebar.patch.error');
}

/**
 * Calls the Web App proxy to permanently delete an ActionSheet row by globalId.
 */
function _deleteActionRowFromSheet(globalId) {
  // Response shape is {deleted:0|1} (or {error,deleted:0}) — see _patchActionStatus.
  _callWebAppProxy('delete_action_row', { globalId: globalId }, 'sidebar.delete.error');
}

// ---------------------------------------------------------------------------
// Card action handlers for sidebar mutations
// ---------------------------------------------------------------------------

/**
 * Card ImageButton handler: set the action status to the value in
 * e.parameters.newStatus.  No form input required — status is baked into
 * the button's action parameters at render time.
 */
function onSetActionStatus(e) {
  var globalId  = e.parameters.globalId;
  var newStatus = e.parameters.newStatus;

  if (!newStatus) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('No status specified'))
      .build();
  }

  try {
    var tA = Date.now();
    sidebarSetStatus(globalId, newStatus);
    var tB = Date.now();
    var card = buildHomepageCard({ skipSheetFetch: true, includeDocScan: true });
    var tC = Date.now();
    GasLogger.log('sidebar.status-set.handler', {
      ms: { sidebarSetStatus: tB - tA, buildHomepageCard: tC - tB, total: tC - tA }
    });
    GasLogger.flush();
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Status set to ' + newStatus))
      .setNavigation(CardService.newNavigation().updateCard(card))
      .build();
  } catch (err) {
    GasLogger.log('addon.setstatus.error', { msg: err.message });
    GasLogger.flush();
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Set status failed: ' + err.message))
      .build();
  }
}

/**
 * Card button handler: delete the action from doc and ActionSheet.
 * Called with e.parameters.globalId.
 */
function onDeleteAction(e) {
  var globalId = e.parameters.globalId;
  sidebarDeleteAction(globalId);
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText('Action deleted'))
    .setNavigation(CardService.newNavigation().updateCard(
      buildHomepageCard({ skipSheetFetch: true, includeDocScan: true })
    ))
    .build();
}

// ---------------------------------------------------------------------------
// Smoke-test helpers (retained for diagnostics)

function smokeDocsApi() {
  var docId = DocumentApp.getActiveDocument().getId();
  var url   = 'https://docs.googleapis.com/v1/documents/' + docId;
  var resp  = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  var code = resp.getResponseCode();
  if (code !== 200) throw new Error('Expected 200, got ' + code + ': ' + resp.getContentText());
  return code;
}
