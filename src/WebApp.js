/**
 * WebApp.js
 *
 * doGet  — read-only; WEBAPP_URL is registered at deploy time
 *          (manage-deployments.js, gts-g4ax). See WEBAPP_DOGET_ROUTE_TABLE.
 * doPost — routes action payloads through WEBAPP_ROUTE_TABLE, a declared
 *          gate per route (gts-8v8w, review-260910.md stage route-table).
 *
 * The Web App runs as USER_DEPLOYING (sheet owner) so the add-on sidebar
 * (which runs as the active user) can write to the restricted ActionSheet.
 */

// 1-based column numbers from the authoritative schema — use these everywhere
// instead of magic integers so a future column change only touches ContractSchema.js.
var _ACOL = CONTRACT_SCHEMA.sheetAction.columnsByField;

// _getIdentity() moved to Util.js (gts-qfd7, review-260910.md stage webapp-util-extract).

/**
 * ?cmd=version — the deploy-verification contract (GAS-Core gas-deployment RECOMMENDATION §3.2).
 *
 * Answers the one question `clasp deploy` exiting 0 cannot: is this /exec URL actually serving
 * the build that was just stamped, and is it the environment we meant to deploy to? The deploy
 * pipeline (manage-deployments.js -> gas-deploy's assertDeployedVersion) polls this and fails the
 * deploy on a mismatch.
 *
 * Deliberately requires NO secret and is routed ahead of every gate in both doGet and doPost, so
 * it answers on an ANYONE_ANONYMOUS deployment and before WEBAPP_SECRET/TEST_TOKEN/ADMIN_SECRET
 * are bootstrapped. It exposes only the build identity — nothing about documents or users.
 *
 * `version` is reported BARE (no leading 'v'): BUILD_INFO.version carries the 'v' for display
 * (sidebar footer, static portal), the wire contract does not. `target` is the deploy target's
 * label ('TEST'/'PRODUCTION'/'DEV'), which is what catches a deploy landing in the wrong
 * environment — distinct from BUILD_INFO.env ('test'/'production'/'dev'), which remains the
 * source of truth for Axiom's env column.
 */
function _handleVersionRequest() {
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (_) {}
  return ContentService
    .createTextOutput(JSON.stringify({
      ok: true,
      version: String(BUILD_INFO.version || '').replace(/^v/, ''),
      versionDate: BUILD_INFO.buildDate || '',
      target: BUILD_INFO.target || '',
      env: BUILD_INFO.env || '',
      deploymentId: _extractDeploymentId(url)
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/** 'https://script.google.com/macros/s/<id>/exec' -> '<id>' ('' when it does not match). */
function _extractDeploymentId(url) {
  var m = String(url || '').match(/\/macros\/s\/([^\/]+)\/(?:exec|dev)/);
  return m ? m[1] : '';
}

function doGet(e) {
  // Ahead of the WEBAPP_URL read and logging below: a version poll must stay cheap and
  // must not depend on any script property or side effect succeeding.
  if (e && e.parameter && e.parameter.cmd === 'version') {
    return _handleVersionRequest();
  }

  var url = ScriptApp.getService().getUrl();
  // Normalize org-specific URL to the canonical form stored in script properties
  url = url.replace(/https:\/\/script\.google\.com\/a\/[^\/]+\/macros\//, 'https://script.google.com/macros/');

  // gts-g4ax (review-260910.md stage route-table): READ-ONLY. doGet used to
  // write WEBAPP_URL to Script Properties on every anonymous hit (registering
  // it on first visit, updating it on drift) -- a Script Property write on
  // every single GET, paid by any anonymous caller. WEBAPP_URL is now
  // registered once, at deploy time, by manage-deployments.js's postDeploy
  // hook (scripts/deploy-hooks.js's registerWebappUrl -> the set_webapp_url
  // route, WEBAPP_SECRET-gated). This diagnostic line only ever READS the
  // stored value now; nothing currently reachable depends on doGet being the
  // one to keep it fresh (getWebAppUrl(), Version.js, returns BUILD_INFO.
  // webappUrl -- stamped at deploy time -- and never reads this property at
  // all; the property's only consumer is get_test_config's diagnostic
  // readback and this plain-text line, both informational).
  var storedUrl = PropertiesService.getScriptProperties().getProperty('WEBAPP_URL') || '';
  var urlStatus = !storedUrl
    ? 'unset (register via manage-deployments.js)'
    : (storedUrl !== url ? 'stale (stored: ' + storedUrl + ')' : 'unchanged');

  GasLogger.log('webapp.doGet', { url: url, urlStatus: urlStatus });
  if (e && e.parameter && e.parameter.deploy === '1') {
    // Distinct from webapp.doGet so "a deployment just went live" is its own
    // queryable Axiom event, not buried in every routine ping/visit.
    GasLogger.log('webapp.deploy', { url: url });
  }
  // gts-g4ax: the eager flush() that used to sit here (a synchronous
  // UrlFetchApp POST before any page rendered, paid by every anonymous hit)
  // is gone -- these entries now ride along with whichever branch below
  // flushes on its own way out (_handlePreviewNotice/_handleTeamView/
  // _handleRegister all already do), or the flush() added at the plain-text
  // fallback's own return, just below.

  // [PROBE]
  var _probeRun     = (e && e.parameter && e.parameter.probe_run)     || '';
  var _probeSurface = (e && e.parameter && e.parameter.probe_surface) || 'doGet';
  PROBE_setRunId(_probeRun);
  PROBE_log(_probeSurface, {
    queryString: (e && e.queryString)  || '',
    parameter:   JSON.stringify((e && e.parameter) || {}),
    pathInfo:    (e && e.pathInfo)     || ''
  });

  if (e && e.parameter && e.parameter.cmd === 'preview') {
    return _handlePreviewNotice(e);
  }

  if (e && e.parameter && e.parameter.cmd === 'teamview') {
    return _handleTeamView(e);
  }

  if (e && e.parameter && e.parameter.cmd === 'register') {
    return _handleRegister(e);
  }

  if (e && e.parameter && e.parameter.cmd === 'gcformat_config') {
    return _handleGcFormatConfigPage(e);
  }

  var params = (e && e.parameter) ? JSON.stringify(e.parameter) : '{}';
  var fallback = ContentService.createTextOutput(
    'GActionSheet ' + BUILD_INFO.version + '\n' +
    'Build:      ' + BUILD_INFO.buildDate + '\n' +
    'WebApp:     ' + url + '\n' +
    'URL:        ' + urlStatus + '\n' +
    '\n--- Request ---\n' +
    'queryString:   ' + ((e && e.queryString)  || '(none)') + '\n' +
    'parameter:     ' + params + '\n' +
    'pathInfo:      ' + ((e && e.pathInfo)     || '(none)') + '\n' +
    'contentLength: ' + ((e && e.contentLength != null) ? e.contentLength : '-1')
  );
  // gts-g4ax: this branch previously had NO flush() of its own -- the now-
  // removed eager flush() above used to cover it. Added here (response
  // already built, so this is "past response construction" per the bead's
  // design) so the webapp.doGet/webapp.deploy entries logged above are never
  // stranded in the buffer for a plain unrecognized-cmd hit.
  GasLogger.flush();
  return fallback;
}

// gts-otmu: doGet's cmd table, for documentation/registry completeness --
// gts-6mm5 (stage auth-gate-close) already established every doGet command
// is 'open' by design; there is no auth-by-statement-order risk here the way
// there was in doPost (WEBAPP_ROUTE_TABLE), so doGet's own dispatch (above)
// is left as plain `if`s rather than converted to a second table-driven
// mechanism -- a table with zero gate diversity buys no correctness benefit,
// only indirection. Declared here purely so gts-avan/gts-otmu's conformance
// and registry checks have a complete, accurate map of doGet's surface too.
var WEBAPP_DOGET_ROUTE_TABLE = {
  version:  { gate: 'open', handler: _handleVersionRequest },
  preview:  { gate: 'open', handler: _handlePreviewNotice },
  teamview: { gate: 'open', handler: _handleTeamView },
  // register (WebApp.js's _handleRegister) is 'open' by the same dispatcher-
  // level standard as the other three, but is a known, separately-tracked
  // elevation-of-privilege finding (DriveApp.getFileById + syncDocument run
  // as the deployer for ANY anonymous caller-supplied docId) -- see
  // `bd remember doget-register-elevation-risk`, discovered in stage
  // auth-gate-close (gts-6mm5) and deliberately NOT fixed here; this stage's
  // route table records its gate as it actually is today, not as it should be.
  register: { gate: 'open', handler: _handleRegister,
    note: 'known elevation-of-privilege finding, see bd remember doget-register-elevation-risk' },
  gcformat_config: { gate: 'open', handler: _handleGcFormatConfigPage,
    note: 'thin landing page only -- discloses nothing beyond the docId it was already given; the actual identity-gated picker UI lives on the verified team portal (see handler header, ADR-0032)' }
};

/**
 * doGet ?cmd=preview&docId=<docId>&ain=AI-N — ADR-0017 Phase 1 anonymous chip
 * notice. Discloses only non-confidential metadata (doc name, team, AI-N,
 * status, doc link) and never the action text. Unknown/missing globalId
 * renders a non-leaking not-found variant.
 *
 * gts-79dw.4.9 — team handoff (implementation choice (a), see bd notes):
 * when the chip's docId resolves to a DocData.teamId (_readDocDataRow, NOT
 * _walkFolderForTeam -- that walk is only for assigning teamScope at sync
 * time), the rendered page gains a "Sign in for the full view" CTA pointing
 * at the verified per-document view (View B, gts-79dw.4.13) on the static
 * portal frontend (_VERIFIED_TEAM_PORTAL_BASE, src/DocView.js), carrying
 * both docId and the resolved teamId as query params (mirrors the
 * ?team=<teamId> convention DocView.js already uses for View B's own
 * teamPortalUrl/View-A link, R20). An untracked docId or a doc with no
 * DocData.teamId degrades to the plain anonymous notice (no CTA) rather than
 * erroring -- the existing Phase-1 rendering is unchanged in that case.
 *
 * @param {Object} e doGet event; reads e.parameter.docId and e.parameter.ain.
 * @return {HtmlOutput}
 */
function _handlePreviewNotice(e) {
  var docId = (e && e.parameter && e.parameter.docId) || '';
  var ain   = (e && e.parameter && e.parameter.ain)   || '';
  var globalId = docId + '/' + ain;

  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  var row          = actionsSheet ? _loadExistingRowsByGlobalId(actionsSheet)[globalId] : null;

  GasLogger.log('webapp.preview.notice', { docId: docId, ain: ain, found: !!row });
  GasLogger.flush();

  if (!row) {
    return _renderPreviewNotice(null);
  }

  var docDataRow = _readDocDataRow(ss, docId);
  var teamId     = (docDataRow && docDataRow.teamId) || '';
  var docViewUrl = teamId
    ? (_verifiedTeamPortalBase() + '?doc=' + encodeURIComponent(docId) + '&team=' + encodeURIComponent(teamId))
    : '';

  // webapp.team.handoff — completion log for the chip -> verified-portal
  // handoff decision (gts-79dw.4.9 pre-code contract §3). route names which
  // branch was taken: a resolved teamId offers the View B CTA; no teamId
  // (untracked doc or no DocData.teamId) falls back to the plain preview.
  GasLogger.log('webapp.team.handoff', {
    docId:  docId,
    teamId: teamId,
    route:  teamId ? 'docview-cta' : 'anonymous-preview-fallback'
  });
  GasLogger.flush();

  return _renderPreviewNotice({
    docName:    (docDataRow && docDataRow.docName) || '(unknown document)',
    teamName:   teamId,
    actionId:   ain,
    status:     row.status || 'Open',
    docLink:    'https://docs.google.com/document/d/' + encodeURIComponent(docId) + '/edit',
    docId:      docId,
    docViewUrl: docViewUrl
  });
}

/**
 * Renders the ADR-0017 Phase 1 notice page HTML. `model === null` renders the
 * non-leaking not-found variant. `model` must never carry action text.
 *
 * @param {?{docName: string, teamName: string, actionId: string, status: string, docLink: string, docViewUrl: string}} model
 * @return {HtmlOutput}
 */
function _renderPreviewNotice(model) {
  var body;
  if (!model) {
    body =
      '<h1>Action not found</h1>' +
      '<p>This link no longer points to a known action.</p>';
  } else {
    var teamRow = model.teamName
      ? '<p><strong>Team:</strong> ' + _escapeHtml(model.teamName) + '</p>'
      : '';
    var syncLink = ACTION_CHIP_URL_BASE + '?cmd=register&docId=' + encodeURIComponent(model.docId);
    // gts-79dw.4.9 — only rendered when a DocData.teamId resolved (R20).
    var docViewRow = model.docViewUrl
      ? '<p><a href="' + _escapeHtml(model.docViewUrl) + '" target="_top">Sign in for the full view</a></p>'
      : '';
    body =
      '<h1>' + _escapeHtml(model.actionId) + '</h1>' +
      '<p><strong>Document:</strong> ' + _escapeHtml(model.docName) + '</p>' +
      teamRow +
      '<p><strong>Status:</strong> ' + _escapeHtml(model.status) + '</p>' +
      docViewRow +
      '<p><a href="' + _escapeHtml(model.docLink) + '" target="_blank">' +
        'Open the document to view or edit this action</a></p>' +
      '<p><a href="' + _escapeHtml(syncLink) + '" target="_top">Sync this document</a></p>' +
      '<p><a href="' + _escapeHtml(ACTION_CHIP_URL_BASE + '?cmd=register') + '" target="_top">Register a new document</a></p>';
  }

  return _renderBrandedPage('GActionSheet', body);
}

// _renderBrandedPage() moved to Util.js (gts-qfd7, review-260910.md stage webapp-util-extract).

/**
 * doGet ?cmd=gcformat_config&docId=<docId> — GC Format configurator landing
 * page (gts-atpv.14, ADR-0032). "Format (GC)…" (GcFormat.js, every surface)
 * opens this URL.
 *
 * DESIGN DECISION, recorded here and in the contract §4 amendment — flagged
 * for the Slice review gate (gts-atpv.11) to confirm: this page is
 * deliberately a THIN landing page, not the picker UI itself. ADR-0021
 * already established, empirically, that Google Identity Services' sign-in
 * widget cannot run inside an HtmlService page — GAS serves such pages from
 * a rotating `*.googleusercontent.com` sandbox origin, which cannot be
 * registered as an Authorized JavaScript origin with Google Cloud Console.
 * That is exactly why the verified team portal (index.html/doc.html) is
 * hosted externally on GitHub Pages instead (ADR-0021's "External hosting is
 * now load-bearing" consequence). The actual operations checklist + GIS
 * sign-in therefore lives on a NEW page on that same external portal
 * (static-portal/src/gcformat.html) — reusing its already-built, already-
 * tested GIS+assertion machinery rather than re-solving a problem this
 * project already solved once. This doGet page satisfies "served by doGet"
 * at the menu's own entry point (AC5/AC6) and discloses nothing beyond the
 * docId it was already given (`gate: 'open'`, WEBAPP_DOGET_ROUTE_TABLE) —
 * the actual identity gate is _resolveDocAccessTier (gts-atpv.16), enforced
 * inside gc_format_document/gc_format_get_context, not here.
 *
 * No team/DocData lookup here (gts-atpv.16): GC Format's access model is
 * doc-scoped, not team-scoped, so this landing page needs nothing beyond
 * the docId it was already given to build the portal link; an untracked
 * docId still renders a link (the portal page resolves the caller's real
 * doc-scoped tier via _resolveDocAccessTier and explains the gap if NONE,
 * exactly like doc.html already does for any document a caller can't see).
 *
 * @param {Object} e doGet event; reads e.parameter.docId.
 * @return {HtmlOutput}
 */
function _handleGcFormatConfigPage(e) {
  var docId = (e && e.parameter && e.parameter.docId) || '';
  // Opaque pass-through only -- this landing page never parses it, just relays it to
  // gcformat.html exactly as GcFormat.js's menu/card/universalAction surfaces built it
  // (_gcFmtBuildRangeDescriptor, contract §3). Absent when the caller had no selection open.
  var rangeParam = (e && e.parameter && e.parameter.range) || '';

  GasLogger.log('gcformat.config.page', { docId: docId, hasRange: !!rangeParam });
  GasLogger.flush();

  if (!docId) {
    return _renderBrandedPage('GC Format',
      '<h1>GC Format</h1><p>This link doesn\'t name a document to configure.</p>');
  }

  var portalUrl = _verifiedTeamPortalBase() + 'gcformat.html?doc=' + encodeURIComponent(docId) +
                    (rangeParam ? '&range=' + encodeURIComponent(rangeParam) : '');

  var body =
    '<h1>GC Format</h1>' +
    '<p>Choose which formatting rules to enforce, sign in to confirm it\'s you, and run them ' +
    'against this document.</p>' +
    '<p><a href="' + _escapeHtml(portalUrl) + '" target="_top">Open the GC Format configurator</a></p>' +
    '<meta http-equiv="refresh" content="0; url=' + _escapeHtml(portalUrl) + '">';

  return _renderBrandedPage('GC Format', body);
}

/**
 * Effectively unbounded age limit for _readTeamActions' 'closed'/'all'
 * windowDays, so ?cmd=teamview's per-doc counts (below) reflect every
 * resolved action ever recorded, not just a recent slice — matching the
 * un-windowed DocData.actionCount/resolvedCount counters this replaced.
 */
var TEAM_VIEW_ALL_TIME_WINDOW_DAYS = 36500;

/**
 * doGet ?cmd=teamview&team=<teamId> — branded team summary page. Sidebar Team
 * link fallback target when TeamData has no Team Link of its own
 * (_buildTeamViewUrl, SyncManager.js). Discloses the team's contact info and,
 * for every document with at least one open action, the document name (linked
 * to open the doc), open count, and resolved count — never action text.
 *
 * Since gts-79dw.4.11, per-doc counts are derived from the shared
 * _readTeamActions reader (this file) rather than DocData's cached
 * actionCount/resolvedCount columns, so a document whose DocData row is
 * itself Deleted/Doc Not Found (R13b) — or whose action rows are individually
 * orphaned — is excluded the same way list_importable_actions and
 * list_team_actions already are.
 *
 * @param {Object} e doGet event; reads e.parameter.team.
 * @return {HtmlOutput}
 */
function _handleTeamView(e) {
  var teamId = (e && e.parameter && e.parameter.team) || '';

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var teamRows = _readTeamDataRows(ss);
  var teamRow = null;
  for (var i = 0; i < teamRows.length; i++) {
    if (teamRows[i].teamId === teamId) { teamRow = teamRows[i]; break; }
  }

  GasLogger.log('webapp.teamview', { team: teamId, found: !!teamRow });
  GasLogger.flush();

  if (!teamRow) {
    return _renderTeamView(null);
  }

  var actionRows = _readTeamActions(teamId, {
    statusFilter: 'all',
    windowDays:   TEAM_VIEW_ALL_TIME_WINDOW_DAYS,
    fields:       ['doc_id', 'doc_name', 'status_resolved'],
    ss:           ss
  });

  var countsByDoc = {};
  for (var r = 0; r < actionRows.length; r++) {
    var row = actionRows[r];
    var entry = countsByDoc[row.doc_id];
    if (!entry) {
      entry = countsByDoc[row.doc_id] = { fileId: row.doc_id, docName: row.doc_name, openCount: 0, resolvedCount: 0 };
    }
    if (row.status_resolved) entry.resolvedCount++;
    else entry.openCount++;
  }

  var docRows = Object.keys(countsByDoc)
    .map(function (docId) { return countsByDoc[docId]; })
    .filter(function (d) { return d.openCount > 0; });

  docRows.sort(function (a, b) {
    return String(a.docName) < String(b.docName) ? -1 : (String(a.docName) > String(b.docName) ? 1 : 0);
  });

  return _renderTeamView({
    teamId:  teamId,
    contact: teamRow.contact || '',
    docs: docRows.map(function (d) {
      return {
        docName:       d.docName || '(untitled document)',
        docLink:       'https://docs.google.com/document/d/' + encodeURIComponent(d.fileId) + '/edit',
        openCount:     d.openCount,
        resolvedCount: d.resolvedCount
      };
    })
  });
}

/**
 * Renders the team-view page HTML. `model === null` renders the non-leaking
 * not-found variant (unknown teamId).
 *
 * @param {?{teamId: string, contact: string, docs: Array<{docName: string, docLink: string, openCount: number, resolvedCount: number}>}} model
 * @return {HtmlOutput}
 */
function _renderTeamView(model) {
  var body;
  if (!model) {
    body =
      '<h1>Team not found</h1>' +
      '<p>This link no longer points to a known team.</p>';
  } else {
    var contactRow = model.contact
      ? '<p><strong>Contact:</strong> ' + _escapeHtml(model.contact) + '</p>'
      : '';

    var rows = model.docs.map(function (d) {
      return '<tr><td><a href="' + _escapeHtml(d.docLink) + '" target="_blank">' +
        _escapeHtml(d.docName) + '</a></td><td>' + d.openCount + '</td><td>' + d.resolvedCount + '</td></tr>';
    }).join('');

    var table = model.docs.length
      ? '<table><thead><tr><th>Document</th><th>Open</th><th>Resolved</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>'
      : '<p>No documents with open actions.</p>';

    body =
      '<h1>Team: ' + _escapeHtml(model.teamId) + '</h1>' +
      contactRow +
      table;
  }

  return _renderBrandedPage('GActionSheet — Team View', body);
}

/**
 * doGet ?cmd=register[&docId=<docId-or-url>] — self-service document
 * registration for callers without add-on access. No docId param renders a
 * prompt form; a submitted docId is resolved, gated on Drive folder ancestry
 * (must sit under a TeamData-registered team folder — _walkFolderForTeam,
 * SyncManager.js), and — only on a match — registered/synced via the same
 * syncDocument() entry point the add-on menu uses (MenuHandler.js). A doc
 * outside any team folder is refused rather than silently registered with no
 * team, so every DocData row this route creates always has a resolvable team
 * contact.
 *
 * @param {Object} e doGet event; reads e.parameter.docId.
 * @return {HtmlOutput}
 */
function _handleRegister(e) {
  var input = (e && e.parameter && e.parameter.docId) || '';
  if (!input) {
    return _renderRegisterForm();
  }

  var docId = _parseDocIdInput(input);
  if (!docId) {
    return _renderRegisterResult({ ok: false, reason: 'unparseable', input: input });
  }

  // _walkFolderForTeam swallows Drive errors internally and returns null for
  // both "no matching ancestor" and "doc inaccessible" — check accessibility
  // separately first so a bad/unreadable docId gets its own message instead
  // of the misleading "move it into a team folder" copy.
  try {
    withGasRetry('WebApp._handleRegister:DriveApp.getFileById',
      function () { return DriveApp.getFileById(docId); });
  } catch (ex) {
    GasLogger.log('webapp.register.error', { docId: docId, msg: ex.message });
    GasLogger.flush();
    return _renderRegisterResult({ ok: false, reason: 'not-found', docId: docId });
  }

  var ss = _openActionSheetSpreadsheet();
  var teamDataRows = _readTeamDataRows(ss);
  var walkResult = _walkFolderForTeam(docId, teamDataRows);

  if (!walkResult) {
    GasLogger.log('webapp.register.no-team', { docId: docId });
    GasLogger.flush();
    return _renderRegisterResult({ ok: false, reason: 'no-team', docId: docId });
  }

  syncDocument(docId);
  GasLogger.log('webapp.register.synced', { docId: docId, teamId: walkResult.teamId });
  GasLogger.flush();
  return _renderRegisterResult({ ok: true, docId: docId, teamId: walkResult.teamId });
}

/**
 * Accepts either a bare Drive file ID or a full Google Docs URL and returns
 * the file ID, or '' if neither pattern matches.
 */
function _parseDocIdInput(input) {
  var s = String(input || '').trim();
  if (!s) return '';
  var fromUrl = _extractDocIdFromString(s);
  if (fromUrl) return fromUrl;
  return /^[a-zA-Z0-9_-]{10,}$/.test(s) ? s : '';
}

function _renderRegisterForm() {
  var body =
    '<h1>Register a document</h1>' +
    '<p>Enter the document ID or the full Google Docs URL. The document must ' +
    'live inside a folder that has already been registered for a team.</p>' +
    '<form method="GET" target="_top">' +
      '<input type="hidden" name="cmd" value="register">' +
      '<input type="text" name="docId" placeholder="Document ID or URL" ' +
        'style="width:100%;padding:6px;box-sizing:border-box">' +
      '<p><button type="submit">Register &amp; sync</button></p>' +
    '</form>';
  return _renderBrandedPage('GActionSheet — Register a Document', body);
}

/**
 * @param {{ok: boolean, reason?: string, input?: string, docId?: string, teamId?: string}} model
 */
function _renderRegisterResult(model) {
  var body;
  if (model.ok) {
    var docLink = 'https://docs.google.com/document/d/' + encodeURIComponent(model.docId) + '/edit';
    body =
      '<h1>Document registered</h1>' +
      '<p>Team: <strong>' + _escapeHtml(model.teamId) + '</strong></p>' +
      '<p>The document has been synced.</p>' +
      '<p><a href="' + _escapeHtml(docLink) + '" target="_blank">Open the document</a></p>' +
      '<p><a href="' + _escapeHtml(ACTION_CHIP_URL_BASE + '?cmd=register') + '" target="_top">Register another document</a></p>';
  } else if (model.reason === 'unparseable') {
    body =
      '<h1>Could not read that document</h1>' +
      '<p>"' + _escapeHtml(model.input) + '" is not a recognizable document ID or Google Docs URL.</p>' +
      '<p><a href="' + _escapeHtml(ACTION_CHIP_URL_BASE + '?cmd=register') + '" target="_top">Try again</a></p>';
  } else if (model.reason === 'no-team') {
    body =
      '<h1>Document is not under a registered team folder</h1>' +
      '<p>This document cannot be registered because it is not stored inside ' +
      'a folder that has been set up for a team. Move it into a team folder ' +
      'and try again, or contact your team lead.</p>' +
      '<p><a href="' + _escapeHtml(ACTION_CHIP_URL_BASE + '?cmd=register') + '" target="_top">Try again</a></p>';
  } else {
    body =
      '<h1>Document not found</h1>' +
      '<p>The document could not be opened — it may not exist, or this ' +
      'service may not have access to it.</p>' +
      '<p><a href="' + _escapeHtml(ACTION_CHIP_URL_BASE + '?cmd=register') + '" target="_top">Try again</a></p>';
  }
  return _renderBrandedPage('GActionSheet — Register a Document', body);
}

// _escapeHtml() moved to Util.js (gts-qfd7, review-260910.md stage webapp-util-extract).

function doPost(e) {
  // ?cmd=version / action:'version' — deploy verification (see _handleVersionRequest above).
  // First, before the JSON parse and before every auth gate: the deploy pipeline polls this
  // immediately after `clasp deploy`, when nothing else about this deployment is guaranteed yet.
  if (e && e.parameter && e.parameter.cmd === 'version') {
    return _handleVersionRequest();
  }

  var payload;
  try {
    payload = JSON.parse(e.postData.contents);
  } catch (ex) {
    return _jsonResponse({ error: 'bad JSON' }, 200);
  }

  if (payload.action === 'version') {
    return _handleVersionRequest();
  }

  // This execution's own op id, carrying the addon caller's op id (if any) as
  // parentOp on every entry made while handling this request -- the HTTP-
  // boundary leg of gts-65g1's correlation (gts-j8cn). Never
  // adopts payload.opId as this execution's own op (see GasLogger.startOp doc).
  GasLogger.startOp(payload.opId);

  // Log identity and caller context for every request so errors can be
  // attributed to a specific user and surface without needing PROBE.
  var _id = _getIdentity();
  // gts-obry.1: queueDelayMs (execution start vs. the client's own
  // initiatedAt, when the caller sends one) distinguishes "this request sat
  // queued a while before running" from "something re-dispatched it" --
  // read alongside op/parentOp (started above), a second execution sharing
  // this same parentOp is the platform re-dispatching ONE client call, not
  // two independent calls.
  GasLogger.log('webapp.request', {
    action:       payload.action || '(unknown)',
    eu:           _id.eu,
    au:           _id.au,
    caller:       payload.caller || {},
    version:      BUILD_INFO.version,
    initiatedAt:  payload.initiatedAt || null,
    queueDelayMs: payload.initiatedAt ? (Date.now() - payload.initiatedAt) : null
  });

  // Static-portal / add-on clients stamp the build they are running on every POST (see
  // static-portal/src/index.html's postJson; GAS-Core best-practices/gas-static-frontend
  // "The static page interface contract" req 6). Logged HERE -- alongside webapp.request and
  // ahead of every auth gate -- rather than after the WEBAPP_SECRET check where it used to
  // sit: the portal routes (list_my_teams, list_team_actions, get_document_actions, ...) all
  // bypass that gate deliberately, so a stale portal client never reached the old call site.
  // This is the observability half of the contract: without it, stale clients surface in
  // support calls instead of in logs.
  if (payload.clientVersion && payload.clientVersion !== BUILD_INFO.version) {
    GasLogger.log('webapp.version.mismatch', { client: payload.clientVersion, server: BUILD_INFO.version });
  }

  // [PROBE] — gated only on probe_run presence; bypasses secret gate intentionally.
  if (payload.action === 'probe' && payload.probe_run) {
    PROBE_setRunId(payload.probe_run);
    PROBE_log(payload.probe_surface || 'doPost', {
      action:        'probe',
      senderVersion: payload.probe_version || ''
    });
    return _jsonResponse({ probe: 'ok', version: BUILD_INFO.version }, 200);
  }

  // ---------------------------------------------------------------------
  // gts-8v8w (review-260910.md stage route-table): table-driven dispatch.
  // Every route below this point used to be a hand-ordered chain of
  // `if (payload.action === ...)` checks, where a route's auth gate was
  // whatever gate check it happened to sit textually below or above (F1's
  // root cause). WEBAPP_ROUTE_TABLE declares each route's gate as data;
  // lookup is by exact action-name-string equality, so a route's gate can
  // no longer depend on dispatch order. See WEBAPP_ROUTE_TABLE's own
  // comment block (below doPost) for the gate-class vocabulary and the
  // enumerated-before-converting fidelity trace.
  // ---------------------------------------------------------------------
  var route = WEBAPP_ROUTE_TABLE[payload.action];
  if (route && (!route.enabledCheck || route.enabledCheck())) {
    var gateError = _checkRouteGate(route.gate, payload);
    if (gateError) return gateError;
    var routeResult = route.handler(payload);
    // Uniform trailing flush for every table-dispatched route: a safe no-op
    // when a handler already flushed internally (flush() returns immediately
    // when the buffer is empty), and the fix for the three routes
    // (upsert_action_rows, sync_action_rows, mark_doc_not_found) that
    // previously relied on a shared trailing flush at the end of the old
    // WEBAPP_SECRET-gated if/else chain and would otherwise have lost it in
    // this conversion.
    GasLogger.flush();
    return routeResult;
  }

  // No matching route, or a matched route whose enabledCheck failed (a
  // SPIKE_ENABLED/PROD-exclusion flag currently off) -- falls through to the
  // exact same WEBAPP_SECRET-then-unknown-action path a nonexistent action
  // name always hit before this conversion (verified: see review-260910.md
  // stage 5 handoff's fidelity trace).
  var gateError2 = _checkWebappSecret(payload);
  if (gateError2) return gateError2;
  // gts-c7fp: an unrecognized action name that passed the WEBAPP_SECRET gate must fail
  // loudly, not mutate the bound spreadsheet. This used to be a legacy-POC fallthrough that
  // appended a row to whatever sheet happened to be active -- a typo'd or not-yet-deployed
  // action name was silently written as data instead of erroring, and a retried call (the
  // caller couldn't tell the plain-text 'ok' body from real success) multiplied the damage
  // 5x per retry. Reject before any sheet write happens.
  return _jsonResponse({ ok: false, error: 'unknown action: ' + (payload.action || '(none)') }, 200);
}

// Deployment health-check route handler — called by manage-deployments.js after deploy:test.
// No testDocId field: GAS holds no script property for any doc ID
// (ADR-0006 §4) — the master template ID lives only in local.settings.json.
function _handleGetTestConfig(payload) {
  var props = PropertiesService.getScriptProperties();
  return _jsonResponse({
    testSheetId:      props.getProperty('TEST_SHEET_ID')        || '',
    gasLoggerFolderId: props.getProperty('GAS_LOGGER_FOLDER_ID') || '',
    webappUrl:        props.getProperty('WEBAPP_URL')           || '',
    version:          BUILD_INFO.version,
    // gts-pfyx: non-null when the most recent Axiom ingest POST came back
    // non-2xx (e.g. dataset column-limit hit) -- lets the test harness
    // distinguish "event never fired" from "Axiom ingest is broken" instead
    // of only discovering the latter as an unexplained 60s timeout.
    axiomIngestDegraded: GasLogger.getAxiomHealth()
  }, 200);
}

// gts-g4ax (review-260910.md stage route-table): registers WEBAPP_URL at deploy
// time (manage-deployments.js's postDeploy hook, scripts/deploy-hooks.js's
// registerWebappUrl) instead of doGet self-registering it as a side effect of
// every anonymous hit. WEBAPP_SECRET-gated like every other deploy-time config
// setter (set_axiom_config, set_export_config).
function _handleSetWebappUrl(payload) {
  var url = payload.webappUrl || '';
  if (!url) {
    return _jsonResponse({ error: 'webappUrl required' });
  }
  PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', url);
  GasLogger.log('webapp.url.set', { url: url });
  GasLogger.flush();
  return _jsonResponse({ ok: true });
}

// gts-8v8w: bootstrap's typeof guard predates the route table and returns a
// custom "(test-only route, not in this build)" message distinct from the
// generic "unknown action: <x>" text a disabled/excluded route falls through
// to elsewhere in the table (see WEBAPP_ROUTE_TABLE's enabledCheck handling
// below) -- kept as its own small wrapper, gated 'secret' like before, rather
// than folded into the generic enabledCheck mechanism, specifically to
// preserve that exact response text unchanged.
function _dispatchBootstrap(payload) {
  // typeof, not a bare reference: bootstrap() (TestFixtures.js) hardcodes the
  // TEST sheet ID and the developer's own TEST_ASSIGNEE_EMAIL -- excluded from
  // the PROD push by gts-q0a2 along with the rest of that file. Guarded the
  // same way as run_fixture/spike_comment_position above rather than crash
  // with ReferenceError on a secret-holder hitting this action against PROD.
  if (typeof bootstrap !== 'function') {
    return _jsonResponse({ ok: false, error: 'unknown action: bootstrap (test-only route, not in this build)' }, 200);
  }
  bootstrap();
  GasLogger.flush();
  return _jsonResponse({ ok: true, version: BUILD_INFO.version }, 200);
}

// gts-8v8w: patch_action_status and delete_action_row are each backed by TWO
// distinct implementations sharing one action name -- a testToken-authenticated
// ATDD variant (snake_case fields, per ContractSchema.js messages §16.11 #3)
// and a WEBAPP_SECRET-authenticated production variant, selected today by
// WHICH of two separate if-blocks matched first. The route table has exactly
// one entry per action name, so these two tiny dispatch wrappers preserve the
// existing selection logic (testToken present -> ATDD variant; else -> the
// production variant, reached only after the table's 'testTokenOrSecret' gate
// already required a valid secret) as the table's single handler function.
function _dispatchPatchActionStatus(payload) {
  return payload.testToken ? _handlePatchActionStatusAtdd(payload) : _handlePatchActionStatus(payload);
}
function _dispatchDeleteActionRow(payload) {
  return payload.testToken ? _handleDeleteActionRowAtdd(payload) : _handleDeleteActionRow(payload);
}

// ---------------------------------------------------------------------------
// WEBAPP_ROUTE_TABLE — gts-8v8w (review-260910.md stage route-table)
// ---------------------------------------------------------------------------
//
// F1's root cause: verify_action_rows/verify_chip_integrity dispatched above
// the WEBAPP_SECRET gate purely because of WHERE their `if` sat relative to
// the gate checks -- implicit, undocumented, untested. Every route below
// names its own gate as DATA; a route's gate can no longer depend on where
// its entry happens to sit in this file, because lookup is by exact action-
// name-string equality into a flat object, not sequential if/else matching.
//
// Gate classes (the bead's AC names 'secret'|'testToken'|'open'; the other
// three below are this file's actual auth model, once every route --
// including the ones that intentionally bypass WEBAPP_SECRET/TEST_TOKEN by
// design -- is enumerated honestly; documented departure from the AC's
// literal three-value list, per review-260910.md's stage 5 handoff):
//   'open'              — the dispatcher enforces no credential at all.
//   'testToken'         — TEST_TOKEN required (_checkTestToken).
//   'secret'            — WEBAPP_SECRET required.
//   'testTokenOrSecret' — EITHER credential accepted (verify_action_rows,
//                         patch_action_status, delete_action_row -- the three
//                         routes with a genuine dual production+ATDD path).
//   'secretOrSignedAssertion' — EITHER WEBAPP_SECRET OR a signed assertion
//                         accepted (gc_format_document, gts-atpv.14;
//                         gc_format_run_stage, gts-atpv.18): the add-on-side
//                         proxy call carries `secret`; the browser-served
//                         configurator page carries `assertion` instead (a
//                         secret cannot live in a browser, ADR-0032). Absent
//                         both, fails closed at the dispatcher; present an
//                         assertion, the handler itself re-verifies it via
//                         _resolveDocAccessTier (gts-atpv.16, doc-scoped --
//                         not team/DocData) before running -- same split
//                         responsibility as 'signedAssertion' below.
//   'adminSecret'       — gated by Admin.js's OWN ADMIN_SECRET, checked
//                         INSIDE _handleAdminAction, never by this dispatcher.
//   'signedAssertion'   — gated by a GIS-verified ID token / signed NUUC-
//                         Dispatch HMAC assertion, checked INSIDE the handler
//                         (AccessControl.js / AdminDocScan.js), never by this
//                         dispatcher. ADR-0021's third identity (see gts-wxz1,
//                         docs/security-architecture.md).
//
// `enabledCheck` (optional): a route reachable only when a flag/typeof guard
// passes (SPIKE_ENABLED, the PROD-exclusion typeof guards from gts-q0a2). When
// present and false, the route is treated as UNMATCHED -- falls through to
// the same WEBAPP_SECRET-then-unknown-action path a nonexistent action name
// hits today, exactly reproducing current behaviour for a disabled/excluded
// route (verified: see review-260910.md stage 5 handoff's fidelity trace).
//
// Every route present here was enumerated by reading the pre-conversion
// doPost/doGet bodies line by line (not inferred) -- the fidelity proof this
// bead's AC requires is: identical request/response behaviour for every
// action name, before and after, confirmed by redeploying and re-running
// stage 1's auth-gate probes against this table (tests/test_auth_gate_verify_routes.py,
// tests/test_doget_command_gates.py) plus a new full-table probe
// (tests/test_route_table_contract_conformance.py).
var WEBAPP_ROUTE_TABLE = {
  // Note: 'version' and 'probe' are NOT dispatched through this table --
  // both are hard-coded early-returns in doPost, exactly as before this
  // conversion, because both must run ahead of GasLogger.startOp/webapp.request
  // logging with zero other side effects (the deploy pipeline polls 'version'
  // before WEBAPP_SECRET/TEST_TOKEN/ADMIN_SECRET are even bootstrapped).
  // Listed here anyway so this table is a COMPLETE map of every doPost action
  // for gts-avan/gts-otmu's purposes, not just the ones the table itself
  // executes.
  version: { gate: 'open', handler: _handleVersionRequest,
    note: 'dispatched via an early-return ahead of this table, not through it' },
  probe: { gate: 'open',
    note: 'dispatched via an early-return ahead of this table, gated only on '
      + 'payload.probe_run being truthy, not a credential' },

  // [SPIKE] gts-79dw.2/gts-6ls9 — inert in real deployments (flag/typeof
  // guarded); bypass WEBAPP_SECRET intentionally when enabled. See SPIKE.js /
  // SPIKE-CommentPosition.js.
  spike_check_access:      { gate: 'open', handler: _handleSpikeCheckAccess,
    enabledCheck: function () { return SPIKE_ENABLED; } },
  spike_seed_access:       { gate: 'open', handler: _handleSpikeSeedAccess,
    enabledCheck: function () { return SPIKE_ENABLED; } },
  spike_comment_position:  { gate: 'open',
    // Wrapped, not a bare `_handleSpikeCommentPosition` reference: that
    // function lives in SPIKE-CommentPosition.js, which gts-q0a2 excludes
    // from the PROD push. A bare reference here would be evaluated the
    // instant this table literal is built (i.e. on every single script
    // load, not just when this route is hit) and throw ReferenceError in
    // EVERY PROD request, not just spike_comment_position ones. Wrapping in
    // a function body defers the name lookup to call time, by which point
    // enabledCheck() has already confirmed the flag (and therefore the file)
    // exists -- same typeof-guard discipline as gts-q0a2's other PROD-
    // exclusion guards, applied here because an object-literal property
    // value is eager where an `if` condition is not.
    handler: function (payload) { return _handleSpikeCommentPosition(payload); },
    enabledCheck: function () {
      return typeof SPIKE_COMMENT_POSITION_ENABLED !== 'undefined' && SPIKE_COMMENT_POSITION_ENABLED;
    } },

  // ADR-0021 verified-portal identity boundary (gts-79dw.4.x) — the signed
  // assertion / GIS ID token IS the authentication; see AccessControl.js,
  // TeamSync.js, DocView.js, TeamActionWrite.js, AdminDocScan.js.
  verify_and_resolve_access: { gate: 'signedAssertion', handler: _handleVerifyAndResolveAccess },
  list_team_actions:         { gate: 'signedAssertion', handler: _handleListTeamActions },
  admin_scan_start:          { gate: 'signedAssertion', handler: _handleAdminScanStart },
  admin_scan_status:         { gate: 'signedAssertion', handler: _handleAdminScanStatus },
  admin_scan_resume:         { gate: 'signedAssertion', handler: _handleAdminScanResume },
  admin_scan_track:          { gate: 'signedAssertion', handler: _handleAdminScanTrack },
  list_my_teams:             { gate: 'signedAssertion', handler: _handleListMyTeams },
  team_sync_document:        { gate: 'signedAssertion', handler: _handleTeamSyncDocument },
  get_document_actions:      { gate: 'signedAssertion', handler: _handleGetDocumentActions },
  team_edit_action:          { gate: 'signedAssertion', handler: _handleTeamEditAction },
  team_patch_status:         { gate: 'signedAssertion', handler: _handleTeamPatchStatus },
  gc_format_get_context:     { gate: 'signedAssertion', handler: _handleGcFormatGetContext },

  // Admin routes (gts-79dw.4.18) — Admin.js's OWN ADMIN_SECRET, a distinct,
  // higher-privilege credential never reachable via TEST_TOKEN or
  // WEBAPP_SECRET.
  bootstrapSecret:      { gate: 'adminSecret', handler: _handleAdminAction },
  setScriptProperties:  { gate: 'adminSecret', handler: _handleAdminAction },

  // Test-token-gated routes — TestWebApp.js/AtddContracts.js/ContractSchema.js
  // webApp.testRouteNames.
  run_fixture:                  { gate: 'testToken', handler: _handleRunFixture,
    enabledCheck: function () { return typeof setupTestFixtures === 'function'; } },
  edit_action_row:               { gate: 'testToken', handler: _handleEditActionRow },
  find_sheet_actions:            { gate: 'testToken', handler: _handleFindSheetActions },
  read_team_actions:             { gate: 'testToken', handler: _handleReadTeamActions },
  dump_doc_paragraphs:           { gate: 'testToken', handler: _handleDumpDocParagraphs },
  dump_raw_docs_api:             { gate: 'testToken', handler: _handleDumpRawDocsApi },
  dump_drive_comments:           { gate: 'testToken', handler: _handleDumpDriveComments },
  export_document_json:          { gate: 'testToken', handler: _handleExportDocumentJson },
  import_fixture_docx:           { gate: 'testToken', handler: _handleImportFixtureDocx },
  clone_fixture_doc:              { gate: 'testToken', handler: _handleCloneFixtureDoc },
  run_export_for_dialog_test:    { gate: 'testToken', handler: _handleRunExportForDialogTest },
  get_export_progress_for_dialog_test: { gate: 'testToken', handler: _handleGetExportProgressForDialogTest },
  seed_doc_content:               { gate: 'testToken', handler: _handleSeedDocContent },
  rename_doc_for_test:            { gate: 'testToken', handler: _handleRenameDocForTest },
  dump_export_index_for_test:     { gate: 'testToken', handler: _handleDumpExportIndexForTest },
  create_doc_comment:             { gate: 'testToken', handler: _handleCreateDocComment },
  begin_journey_session:          { gate: 'testToken', handler: _handleJourneySession },
  end_journey_session:            { gate: 'testToken', handler: _handleJourneySession },
  append_doc_paragraph:           { gate: 'testToken', handler: _handleAppendDocParagraph },
  verify_logerror_redaction:      { gate: 'testToken', handler: _handleVerifyLogErrorRedaction },
  import_selected_for_test:       { gate: 'testToken', handler: _handleImportSelectedForTest },
  forward_action_rows_test:       { gate: 'testToken', handler: _handleForwardActionRowsAtdd },
  verify_chip_integrity:          { gate: 'testToken', handler: _handleVerifyChipIntegrity },

  // Dual-gated (gts-u8eg, stage auth-gate-close): testToken OR WEBAPP_SECRET.
  verify_action_rows:  { gate: 'testTokenOrSecret', handler: _handleVerifyActionRows },
  patch_action_status: { gate: 'testTokenOrSecret', handler: _dispatchPatchActionStatus },
  delete_action_row:   { gate: 'testTokenOrSecret', handler: _dispatchDeleteActionRow },

  // WEBAPP_SECRET-gated — production routes plus deploy-time config setters.
  set_test_token:        { gate: 'secret', handler: _handleSetTestToken },
  set_axiom_config:      { gate: 'secret', handler: _handleSetAxiomConfig },
  set_export_config:     { gate: 'secret', handler: _handleSetExportConfig },
  set_webapp_url:        { gate: 'secret', handler: _handleSetWebappUrl },
  axiom_probe:           { gate: 'secret', handler: _handleAxiomProbe },
  flush_access_cache:    { gate: 'secret', handler: _handleFlushAccessCache },
  get_test_config:       { gate: 'secret', handler: _handleGetTestConfig },
  bootstrap:             { gate: 'secret', handler: _dispatchBootstrap },
  upsert_action_rows:    { gate: 'secret', handler: _handleUpsertActionRows },
  sync_action_rows:      { gate: 'secret', handler: _handleSyncActionRows },
  sync_document:         { gate: 'secret', handler: _handleSyncDocument },
  insert_tracker_table:  { gate: 'secret', handler: _handleInsertTrackerTable },
  // Dual-gated (gts-atpv.14, ADR-0032): the add-on-side proxy (GcFormat.js's
  // _gcFmtDispatch, ADR-0030) sends `secret`; the WebApp-served configurator
  // page (no secret can live in a browser) sends `assertion` instead,
  // verified inside the handler via _resolveDocAccessTier (gts-atpv.16,
  // doc-scoped -- not team/DocData/_authorizeDocWrite).
  gc_format_document:    { gate: 'secretOrSignedAssertion', handler: _handleGcFormatDocument },
  gc_format_get_saved_operations: { gate: 'secret', handler: _handleGcFormatGetSavedOperations },
  gc_format_get_dialog_context: { gate: 'secret', handler: _handleGcFormatGetDialogContext },
  gc_format_run_stage:   { gate: 'secretOrSignedAssertion', handler: _handleGcFormatRunStage },
  // gts-v4d7: single-invocation collapse of the four-round-trip flow above.
  // gc_format_run_stage is UNCHANGED and still reachable — nothing currently depends on it
  // besides the dialog this bead repoints, but removing a working route on the strength of
  // "nothing else calls it today" is exactly the kind of scope-narrowing this project's own
  // CLAUDE.md backstop rules warn against; it stays until something explicitly retires it.
  gc_format_run:         { gate: 'secret', handler: _handleGcFormatRun },
  mark_doc_not_found:    { gate: 'secret', handler: _handleMarkDocNotFound },
  list_importable_actions: { gate: 'secret', handler: _handleListImportableActions },
  forward_action_rows:   { gate: 'secret', handler: _handleForwardActionRows }
};

/**
 * Checks a route's declared gate against the incoming payload. Returns null
 * when the gate passes (dispatch may proceed); returns the exact response
 * object to send back otherwise -- same shapes doPost always returned for
 * these failures (JSON {ok:false,error:'unauthorized'} for a bad/missing
 * secret; TestWebApp.js's plain-text 'test-token-unauthorized'/'test-token-
 * expired' for testToken).
 */
function _checkRouteGate(gate, payload) {
  if (gate === 'testToken') {
    return _checkTestToken(payload.testToken || '');
  }
  if (gate === 'testTokenOrSecret') {
    return payload.testToken ? _checkTestToken(payload.testToken) : _checkWebappSecret(payload);
  }
  if (gate === 'secret') {
    return _checkWebappSecret(payload);
  }
  if (gate === 'secretOrSignedAssertion') {
    if (payload.secret)    return _checkWebappSecret(payload);
    if (payload.assertion) return null; // handler verifies via _resolveDocAccessTier (gts-atpv.16)
    return _jsonResponse({ ok: false, error: 'unauthorized' }, 200);
  }
  // 'open' / 'adminSecret' / 'signedAssertion' — this dispatcher enforces no
  // credential; the handler enforces its own (or, for 'open', none at all by
  // design). Declared as data here so WEBAPP_ROUTE_TABLE remains a complete
  // and honest map of every route's TRUE gate, not just the two classes this
  // shared dispatcher happens to check itself.
  return null;
}

function _checkWebappSecret(payload) {
  var expected = PropertiesService.getScriptProperties().getProperty('WEBAPP_SECRET');
  if (!expected || payload.secret !== expected) {
    // gts-pl2k: a structured JSON body (not the old plain-text 'unauthorized') so a bad-secret
    // call fails distinguishably from GAS deployment-propagation lag (non-JSON/echo-page
    // response) -- every sanctioned caller (scn.session._http_post, scripts/call_webapp.py)
    // treats a non-JSON body as propagation lag and burns ~90s retrying before giving up.
    return _jsonResponse({ ok: false, error: 'unauthorized' }, 200);
  }
  return null;
}

// ---------------------------------------------------------------------------
// set_test_token handler  (deployment script only — requires WEBAPP_SECRET)
// ---------------------------------------------------------------------------

/**
 * Stores a per-deployment test token in Script Properties.
 * Called once by the deployment script after each `npm run deploy:test`.
 * The token expires at expiresAt (ISO string); run_fixture rejects expired tokens.
 *
 * Payload shape:
 *   { secret, action: 'set_test_token', testToken: '<uuid>', expiresAt: '<ISO>' }
 *
 * Response shape:
 *   { ok: true, expiresAt }
 */
function _handleSetTestToken(payload) {
  var testToken = payload.testToken || '';
  var expiresAt = payload.expiresAt || '';
  if (!testToken) {
    return _jsonResponse({ error: 'testToken required' });
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('TEST_TOKEN', testToken);
  props.setProperty('TEST_TOKEN_EXPIRES', expiresAt);
  GasLogger.log('test.token.set', { expiresAt: expiresAt });
  GasLogger.flush();
  return _jsonResponse({ ok: true, expiresAt: expiresAt });
}

// ---------------------------------------------------------------------------
// set_axiom_config handler  (deployment script only — requires WEBAPP_SECRET)
// ---------------------------------------------------------------------------

/**
 * Stores Axiom ingest config in Script Properties so GasLogger.flush() can POST
 * server-side events there (docs/atdd/journey-logging-design.md §4.3).
 * Called once by the deployment script after each `npm run deploy:test`, same
 * pattern as set_test_token.
 *
 * Payload shape:
 *   { secret, action: 'set_axiom_config', axiomToken: '<token>', axiomDataset: '<name>' }
 *
 * Response shape:
 *   { ok: true }
 */
function _handleSetAxiomConfig(payload) {
  var axiomToken = payload.axiomToken || '';
  var axiomDataset = payload.axiomDataset || '';
  if (!axiomToken || !axiomDataset) {
    return _jsonResponse({ error: 'axiomToken and axiomDataset required' });
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('AXIOM_TOKEN', axiomToken);
  props.setProperty('AXIOM_DATASET', axiomDataset);
  GasLogger.log('axiom.config.set', { dataset: axiomDataset });
  GasLogger.flush();
  return _jsonResponse({ ok: true });
}

// ---------------------------------------------------------------------------
// set_export_config handler  (deployment script only — requires WEBAPP_SECRET)
// ---------------------------------------------------------------------------

/**
 * Stores the export-isolation root folder in Script Properties (gts-z6j0) so
 * getExportFolder_() (src/ExportFolderMap.js) can create per-document export
 * subfolders under it instead of writing into each document's own source
 * folder. Called once by the deployment script after each `npm run
 * deploy:test`, same pattern as set_axiom_config.
 *
 * Payload shape:
 *   { secret, action: 'set_export_config', exportRootFolderId: '<folderId>' }
 *
 * Response shape:
 *   { ok: true }
 */
function _handleSetExportConfig(payload) {
  var exportRootFolderId = payload.exportRootFolderId || '';
  if (!exportRootFolderId) {
    return _jsonResponse({ error: 'exportRootFolderId required' });
  }
  PropertiesService.getScriptProperties().setProperty('EXPORT_ROOT_FOLDER_ID', exportRootFolderId);
  GasLogger.log('export.config.set', { folderId: exportRootFolderId });
  GasLogger.flush();
  return _jsonResponse({ ok: true });
}

// ---------------------------------------------------------------------------
// axiom_probe handler  (test harness only — requires WEBAPP_SECRET)
// ---------------------------------------------------------------------------

/**
 * Logs a 'test.axiom_probe' entry carrying a caller-supplied sentinel id, then
 * flushes immediately. Exercises the real WebApp -> GAS -> GasLogger.flush() ->
 * UrlFetchApp -> Axiom path -- not a Python-direct-to-Axiom shortcut, which
 * would understate real latency by skipping the GAS/WebApp hop (gts-ishz.5).
 *
 * The caller measures latency by polling Axiom for data.sentinel == sentinel
 * after this responds; this route does not itself wait on Axiom.
 *
 * Payload shape:
 *   { secret, action: 'axiom_probe', sentinel: '<uuid>' }
 *
 * Response shape:
 *   { ok: true }
 */
function _handleAxiomProbe(payload) {
  var sentinel = payload.sentinel || '';
  if (!sentinel) {
    return _jsonResponse({ error: 'sentinel required' });
  }
  // gts-3y8q (review-260910.md stage route-table): optional forceAxiomFailCount
  // sets GasLogger's test-only fault-injection counter before logging, so a
  // caller can force this specific flush() to short-circuit-fail (no real
  // network call) and observe that the entry is NOT lost -- it stays buffered
  // and reaches Axiom on a later, unforced flush() instead of being discarded.
  if (payload.forceAxiomFailCount) {
    PropertiesService.getScriptProperties().setProperty(
      '_TEST_FORCE_AXIOM_POST_FAIL_COUNT', String(payload.forceAxiomFailCount));
  }
  GasLogger.log('test.axiom_probe', { sentinel: sentinel });
  var flushOk = GasLogger.flush();
  return _jsonResponse({ ok: true, flushOk: flushOk });
}

// ---------------------------------------------------------------------------
// upsert_action_rows handler
// ---------------------------------------------------------------------------

/**
 * Inserts or updates action rows in the "Actions" sheet.
 * Existing rows (matched by globalId) have assigneeEmail, assigneeName, actionText,
 * status, and dateModified updated in place when values differ. Absent rows are appended.
 *
 * Payload shape:
 *   { secret, action: 'upsert_action_rows', docUrl, docTitle, rows: [
 *     { globalId, assigneeEmail, assigneeName, actionText, status, createdDate }
 *   ] }
 * createdDate is optional — on insert, falls back to now if absent. Used by
 * import (AC-2) to preserve the original action's created_date on the clone.
 *
 * Date Created / Date Modified contract (see also DESIGN.md §ActionSheet —
 * Date Created / Date Modified contract):
 * - Date Created is a property of the ACTION, not of its current document.
 *   Importing/forwarding relocates an action to another doc; it does not
 *   modify it (text/assignee/status are unchanged), so Date Created must
 *   survive the move — hence createdDate is threaded through on insert
 *   instead of defaulting to now.
 * - Date Modified should, by the same logic, also be preserved on import
 *   (an import is not a content change). It currently is NOT — the insert
 *   branch below always stamps `now`. Known gap, not fixed here.
 *
 * Response shape:
 *   { inserted: <count>, updated: <count> }
 */
function _handleUpsertActionRows(payload) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found' });
  }

  var docUrl   = payload.docUrl   || '';
  var docTitle = payload.docTitle || 'Untitled';
  var rows     = payload.rows     || [];

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);

  var inserted = 0;
  var updated  = 0;
  var now      = new Date();

  WriteGuard.wrapPersistent(function () {
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row.globalId) continue;

      var parsed = parseGlobalId(row.globalId);
      if (isNaN(parsed.N)) continue; // malformed globalId — logged by parseGlobalId, never written

      var existing = existingMap[row.globalId];
      if (existing) {
        var r         = existing.rowIndex;
        var newId     = parsed.actionId;
        var newEmail  = row.assigneeEmail || existing.assigneeEmail;
        var newName   = row.assigneeName  || existing.assigneeName;
        var newText   = _normalizeActionText(row.actionText    || existing.action);
        var newStatus = row.status        || existing.status;
        var changed = newId    !== existing.id           ||
                      newEmail !== existing.assigneeEmail ||
                      newName  !== existing.assigneeName  ||
                      newText  !== existing.action        ||
                      newStatus !== existing.status;
        if (changed) {
          actionsSheet.getRange(r, _ACOL.action_id).setValue(newId);
          actionsSheet.getRange(r, _ACOL.assignee_email).setValue(newEmail);
          actionsSheet.getRange(r, _ACOL.assignee_name).setValue(newName);
          actionsSheet.getRange(r, _ACOL.action_text).setValue(newText);
          actionsSheet.getRange(r, _ACOL.status).setValue(newStatus);
          actionsSheet.getRange(r, _ACOL.modified_date).setValue(now);
          updated++;
        }
      } else {
        var fileId     = parsed.docId;
        var docFormula = '=HYPERLINK("' + docUrl + '","' + _escapeQuotes(docTitle) + '")';
        var createdDate = row.createdDate ? new Date(row.createdDate) : now;
        actionsSheet.appendRow([
          row.globalId,
          fileId,
          parsed.actionId,
          row.assigneeEmail || '',
          row.assigneeName  || '',
          _normalizeActionText(row.actionText) || '',
          row.status        || 'Open',
          docFormula,
          createdDate,
          now,
          ''  // Sync Status — blank on insert
        ]);
        inserted++;
      }
    }
  });

  GasLogger.log('upsert.complete', { inserted: inserted, updated: updated, rows: rows.map(function(r) { return { globalId: r.globalId, status: r.status }; }) });
  return _jsonResponse({ inserted: inserted, updated: updated });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns { globalId: { id, ... } } for every non-blank row in actionsSheet.
 *
 * When two or more physical rows share the same globalId (gts-binf — a race,
 * manual sheet edit, or bug can leave duplicates behind), this keeps only the
 * LAST-scanned row per globalId (top-to-bottom sheet order) as canonical —
 * pre-existing last-write-wins behavior, unchanged for backward compatibility
 * with every read-only/single-row-lookup caller.
 *
 * Callers that need to detect and collapse those duplicates (currently only
 * the syncAll regular-sweep entry point, _handleSyncActionRows) pass an
 * optional `duplicatesOut` object; this function populates
 * `duplicatesOut[globalId] = [rowIndex, ...]` with every EARLIER-scanned
 * rowIndex for a globalId that turned out to have more than one row, so the
 * caller can collapse them. Omitted/undefined `duplicatesOut` is a no-op —
 * every other call site is unaffected.
 */
function _loadExistingRowsByGlobalId(actionsSheet, duplicatesOut) {
  // gts-5kyu Stage 1: routed through the per-execution snapshot -- this is
  // the function every single-globalId caller (TeamActionWrite.js,
  // patch/delete/edit/forward routes, etc.) goes through, so caching it once
  // collapses every one of them for free without touching each call site.
  // Falls back to the original inline read if the snapshot builder throws.
  var snap = _actionsSnapshot(actionsSheet.getParent());
  if (!snap) return _loadExistingRowsByGlobalIdInline(actionsSheet, duplicatesOut);
  if (snap.numRows === 0) return {};

  return _extractExistingRowsByGlobalId(snap.data, duplicatesOut);
}

/** Original inline read, kept as the fallback path when the snapshot errors. */
function _loadExistingRowsByGlobalIdInline(actionsSheet, duplicatesOut) {
  var lastRow = actionsSheet.getLastRow();
  if (lastRow < 2) return {};

  var data = actionsSheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.length).getValues();
  _countActionsRead('getValues');

  return _extractExistingRowsByGlobalId(data, duplicatesOut);
}

/**
 * Shared per-row extraction, unchanged from the pre-gts-5kyu implementation
 * (AC3: byte-identical output) -- only WHERE `data` comes from moved, never
 * HOW it is turned into the result.
 */
function _extractExistingRowsByGlobalId(data, duplicatesOut) {
  var result = {};

  for (var i = 0; i < data.length; i++) {
    var globalId = data[i][0];
    if (!globalId) continue;
    if (duplicatesOut && result[globalId]) {
      if (!duplicatesOut[globalId]) duplicatesOut[globalId] = [];
      duplicatesOut[globalId].push(result[globalId].rowIndex);
    }
    result[globalId] = {
      rowIndex:      i + 2,
      fileId:        data[i][_ACOL.file_id        - 1],
      id:            data[i][_ACOL.action_id      - 1],
      assigneeEmail: data[i][_ACOL.assignee_email - 1],
      assigneeName:  data[i][_ACOL.assignee_name  - 1] || '',
      action:        data[i][_ACOL.action_text    - 1],
      status:        data[i][_ACOL.status         - 1],
      dateModified:  data[i][_ACOL.modified_date  - 1] instanceof Date ? data[i][_ACOL.modified_date - 1] : null,
      syncStatus:    data[i][_ACOL.sync_status    - 1] || '',
      // gts-u0kh: raw JSON string as stored, not parsed — every comparison
      // site treats this as an opaque diff key against the freshly-encoded
      // JSON.stringify(row.customFields) from the incoming docState.
      customFieldsJson: data[i][_ACOL.custom_fields - 1] || ''
    };
  }

  return result;
}

// parseGlobalId() / _extractActionId() / _normalizeActionText() moved to
// GlobalId.js (gts-qfd7, review-260910.md stage webapp-util-extract).

function _rowIdentityKey(assigneeEmail, action, status) {
  return [
    assigneeEmail || '',
    action || '',
    status || 'Open'
  ].join('\u0001');
}

/**
 * Bidirectional sync handler.  Compares the doc state snapshot against the
 * current ActionSheet rows using the last-sync timestamp as the conflict anchor.
 *
 * Payload shape:
 *   { secret, action: 'sync_action_rows', docUrl, docTitle, scanned,
 *     docState: [{ globalId, assigneeEmail, assigneeName, actionText, status }] }
 *
 * `scanned: true` is the caller's explicit assertion that the document was
 * actually scanned and docState/allDocGlobalIds reflect its real contents
 * (SyncManager.js's _syncActionRows always sets it, including for a
 * legitimately empty document). Without it, orphan detection — which marks
 * every row missing from docState 'Deleted' — is skipped, so a payload that
 * simply omits docState/allDocGlobalIds (e.g. a hand-made maintenance call
 * sending only {action, docId, secret}) cannot be misread as "document is
 * empty, delete everything" (gts-aiaz).
 *
 * Response shape:
 *   { upserted, updated, sheetWins: [{ globalId, action, status, assigneeEmail }] }
 */
function _handleSyncActionRows(payload) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found' });
  }

  // §16.11 #4: drain ACTION_SHEET_QUEUE before reconciliation so all pending
  // chip-click upserts are applied before the sync response is returned.
  var queueDrained = 0;
  (function () {
    var props = PropertiesService.getScriptProperties();
    var lock  = LockService.getScriptLock();
    var snapshot;
    lock.waitLock(5000);
    try {
      snapshot = JSON.parse(props.getProperty('ACTION_SHEET_QUEUE') || '[]');
      props.setProperty('ACTION_SHEET_QUEUE', '[]');
    } finally {
      lock.releaseLock();
    }
    for (var qi = 0; qi < snapshot.length; qi++) {
      var q = snapshot[qi];
      _handleUpsertActionRows({
        action:   'upsert_action_rows',
        docUrl:   q.docUrl,
        docTitle: q.docTitle,
        rows: [{ globalId: q.globalId, actionText: q.actionText,
                 assigneeEmail: q.assigneeEmail, assigneeName: q.assigneeName,
                 status: q.status }]
      });
    }
    queueDrained = snapshot.length;
  })();

  var docUrl              = payload.docUrl   || '';
  var docTitle            = payload.docTitle || 'Untitled';
  var docId               = payload.docId    || '';
  var docState            = payload.docState || [];
  var allDocGlobalIds = payload.allDocGlobalIds || [];
  var scanned              = payload.scanned === true;

  // Build a set for O(1) membership checks.
  var activeGlobalIdSet = {};
  for (var ai = 0; ai < allDocGlobalIds.length; ai++) {
    activeGlobalIdSet[allDocGlobalIds[ai]] = true;
  }

  var sameGlobalIdDuplicates = {};
  var existingMap = _loadExistingRowsByGlobalId(actionsSheet, sameGlobalIdDuplicates);
  var now         = new Date();
  var upserted    = 0;
  var updated     = 0;
  var sheetWins   = [];
  var docStateByGlobalId  = {};
  var docStateIdentitySet = {};

  for (var dsi = 0; dsi < docState.length; dsi++) {
    var docRow = docState[dsi];
    docStateByGlobalId[docRow.globalId] = true;
    docStateIdentitySet[_rowIdentityKey(docRow.assigneeEmail, docRow.actionText, docRow.status)] = true;
  }

  // Load document-formula column for orphan detection (need docId to match rows to this doc).
  // gts-5kyu Stage 1: reuses the snapshot _loadExistingRowsByGlobalId already
  // built above (same execution, no write has happened yet) instead of a
  // second getFormulas() round trip on the Actions sheet -- this was exactly
  // the kind of same-execution repeated read AC1 exists to collapse, just
  // inside one handler rather than across N callers. Falls back to the
  // original inline read if the snapshot is unavailable or its row count
  // does not match the sheet's current lastRow (defensive; should not
  // diverge since nothing has written between the two reads).
  var lastRow      = actionsSheet.getLastRow();
  var _syncSnap    = _actionsSnapshot(actionsSheet.getParent());
  var formulasCol7;
  if (lastRow < 2) {
    formulasCol7 = [];
  } else if (_syncSnap && _syncSnap.formulas && _syncSnap.numRows === lastRow - 1) {
    formulasCol7 = _syncSnap.formulas;
  } else {
    formulasCol7 = actionsSheet.getRange(2, _ACOL.document_formula, lastRow - 1, 1).getFormulas();
    _countActionsRead('getFormulas');
  }
  var duplicateRowIndexes = [];

  WriteGuard.wrapPersistent(function () {
    for (var i = 0; i < docState.length; i++) {
      var row      = docState[i];
      var existing = existingMap[row.globalId];

      // gts-zocq: normalize actionText and its inline bold/italic runs
      // together (offsets must shift/clip in lockstep with the same
      // normalize+trim _normalizeActionText applies) before any sheet write.
      var shiftedForWrite = _shiftRunsForNormalize(row.actionText, row.runs);
      var normalizedActionText = shiftedForWrite.text;
      var richTextForWrite = _buildRichTextValueForActionText(normalizedActionText, shiftedForWrite.runs);
      // gts-u0kh: JSON-encode customFields for the custom_fields column
      // (ContractSchema.js sheetAction.columnsByField.custom_fields:12),
      // same additive/optional contract as runs above.
      var newCustomFieldsJson = JSON.stringify(row.customFields || {});

      if (!existing) {
        var syncFileId = parseGlobalId(row.globalId).docId;
        var docFormula = '=HYPERLINK("' + docUrl + '","' + _escapeQuotes(docTitle) + '")';
        actionsSheet.appendRow([
          row.globalId,
          syncFileId,
          _extractActionId(row.globalId),
          row.assigneeEmail || '',
          row.assigneeName  || '',
          normalizedActionText || '',
          row.status        || 'Open',
          docFormula,
          now,
          now,
          ''  // Sync Status — blank on insert
        ]);
        // RichTextValue can't be passed through appendRow's plain-values array
        // — apply it as a follow-up write to the just-appended row (gts-zocq).
        // Always issue this follow-up write, even for the plain-text (null)
        // case: appendRow's plain values array only sets the cell's content,
        // not necessarily its per-character text style, so a physical row
        // recycled from an earlier occupant that carried bold/italic could
        // otherwise leak that styling forward onto unrelated plain text
        // (gts-a8yh.2). Live probes did not reproduce this specific path,
        // but it is the defensive fix the plan prescribes and costs nothing
        // in the common (plain-text) case.
        actionsSheet.getRange(actionsSheet.getLastRow(), _ACOL.action_text).setRichTextValue(
          richTextForWrite || SpreadsheetApp.newRichTextValue().setText(normalizedActionText || '').build()
        );
        // gts-u0kh: appendRow's plain-values array only carries columns 1-11
        // (SHEET_HEADERS through sync_status) — custom_fields (col 12) is a
        // follow-up write, same pattern as the RichTextValue follow-up above.
        actionsSheet.getRange(actionsSheet.getLastRow(), _ACOL.custom_fields).setValue(newCustomFieldsJson);
        upserted++;
      } else if (existing.syncStatus === 'Dirty') {
        // Sheet was edited (onActionSheetEdit set Sync Status = 'Dirty') — sheet wins.
        // SyncManager will apply the sheet values back to the doc floating action.
        sheetWins.push({
          globalId:      row.globalId,
          assigneeEmail: existing.assigneeEmail,
          assigneeName:  existing.assigneeName,
          action:        existing.action,
          status:        existing.status,
          // gts-zocq: read back from the cell's own RichTextValue so a
          // sheet-authored bold/italic edit also survives the flush this
          // sheetWins result drives.
          runs:          _richTextRunsForCell(actionsSheet.getRange(existing.rowIndex, _ACOL.action_text))
        });
        // Row synced successfully — clear any prior Sync Status.
        actionsSheet.getRange(existing.rowIndex, _ACOL.sync_status).setValue('');
      } else {
        // Doc is authoritative — update sheet row only when content values differ.
        var rowIdx     = existing.rowIndex;
        var docFormula = '=HYPERLINK("' + docUrl + '","' + _escapeQuotes(docTitle) + '")';
        var correctId = _extractActionId(row.globalId);
        if (existing.id !== correctId) {
          actionsSheet.getRange(rowIdx, _ACOL.action_id).setValue(correctId);
        }
        if (existing.assigneeEmail !== row.assigneeEmail ||
            existing.assigneeName !== row.assigneeName ||
            existing.action !== row.actionText ||
            existing.status !== row.status ||
            // gts-u0kh: a customFields-only edit (no assignee/text/status
            // change) must still produce a write, or a second sync after a
            // field-line-only doc edit would report no diff when it should.
            (existing.customFieldsJson || '{}') !== newCustomFieldsJson) {
          actionsSheet.getRange(rowIdx, _ACOL.assignee_email).setValue(row.assigneeEmail || '');
          actionsSheet.getRange(rowIdx, _ACOL.assignee_name).setValue(row.assigneeName  || '');
          // gts-a8yh.2: setValue() does not reliably clear a cell's prior
          // RichTextValue run formatting (bold/italic survives on read-back)
          // — always route through setRichTextValue, using a plain builder
          // for the no-runs case, same fix as the appendRow follow-up above.
          actionsSheet.getRange(rowIdx, _ACOL.action_text).setRichTextValue(
            richTextForWrite || SpreadsheetApp.newRichTextValue().setText(normalizedActionText || '').build()
          );
          actionsSheet.getRange(rowIdx, _ACOL.status).setValue(row.status || 'Open');
          actionsSheet.getRange(rowIdx, _ACOL.modified_date).setValue(now);
          actionsSheet.getRange(rowIdx, _ACOL.custom_fields).setValue(newCustomFieldsJson);
          updated++;
        }
        var fIdx = rowIdx - 2;
        var existingFormula = (fIdx >= 0 && fIdx < formulasCol7.length) ? formulasCol7[fIdx][0] : '';
        if (existingFormula !== docFormula) {
          actionsSheet.getRange(rowIdx, _ACOL.document_formula).setFormula(docFormula);
        }
        if (existing.syncStatus !== '') {
          actionsSheet.getRange(rowIdx, _ACOL.sync_status).setValue('');
        }
      }
    }

    // Detect orphaned rows: rows for this doc whose globalId is gone from the doc.
    // Gated on `scanned` (gts-aiaz) — without an explicit assertion that the
    // document was actually scanned, docState=[]/allDocGlobalIds=[] is
    // indistinguishable from "caller omitted these fields" and must NOT be
    // read as "every row is orphaned".
    if (docId && !scanned) {
      GasLogger.log('sync.orphanDetection.skipped', {
        msg: 'sync_action_rows payload missing scanned:true; orphan detection skipped', docId: docId
      });
    }
    if (docId && scanned) {
      for (var gId in existingMap) {
        if (docStateByGlobalId[gId]) continue;
        var entry = existingMap[gId];
        var fIdx  = entry.rowIndex - 2; // formulasCol7 is 0-based from row 2
        var formula = (fIdx >= 0 && fIdx < formulasCol7.length) ? formulasCol7[fIdx][0] : '';
        if (formula.indexOf(docId) === -1) continue; // belongs to a different doc

        // If the current doc still has the same action state under a different
        // globalId, this row is a stale duplicate left behind by a re-anchor.
        var identityKey = _rowIdentityKey(entry.assigneeEmail, entry.action, entry.status);
        if (docStateIdentitySet[identityKey]) {
          duplicateRowIndexes.push(entry.rowIndex);
          continue;
        }

        if (activeGlobalIdSet[gId]) continue; // still in the doc

        actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('Deleted');
        GasLogger.log('sync.info', { msg: 'Sync Status — Deleted', row: entry.rowIndex, globalId: gId });
      }

      // Collapse pre-existing duplicate-globalId rows (gts-binf): two or more
      // physical rows sharing one globalId (race/manual edit/bug) are invisible
      // to the update-in-place branch above, which always resolves
      // existingMap[globalId] to the LAST-scanned physical row and silently
      // ignores any earlier duplicate. _loadExistingRowsByGlobalId reports
      // those earlier rowIndexes via sameGlobalIdDuplicates; collapse to the
      // single canonical (last-scanned, already kept up to date above) row by
      // removing the rest. Gated on `scanned` — same rationale as the orphan
      // pass above: a destructive delete requires the explicit-scan assertion.
      for (var dupGlobalId in sameGlobalIdDuplicates) {
        if (parseGlobalId(dupGlobalId).docId !== docId) continue; // belongs to a different doc
        var dupRows = sameGlobalIdDuplicates[dupGlobalId];
        for (var dri2 = 0; dri2 < dupRows.length; dri2++) {
          duplicateRowIndexes.push(dupRows[dri2]);
        }
        var keptEntry = existingMap[dupGlobalId];
        GasLogger.log('sync.dedup', {
          msg: 'Collapsed duplicate globalId rows', globalId: dupGlobalId, docId: docId,
          removedCount: dupRows.length,
          keptRowIndex: keptEntry ? keptEntry.rowIndex : null
        });
      }

      // De-dupe rowIndexes (belt-and-suspenders — the orphan/identity pass
      // above and the same-globalId pass above populate duplicateRowIndexes
      // from disjoint sources, but deleteRow() on a repeated index would
      // corrupt the sheet if that ever changed) before deleting descending.
      //
      // ORDERING CAVEAT (gts-tz3j static review, AC4-1; see gts-hztp): this
      // deleteRow loop MUST stay textually last among rowIndex-addressed
      // writes in this wrapPersistent body. Every entry.rowIndex write above
      // (status/sync_status/action_text stamps) was captured from the SAME
      // pre-delete snapshot as duplicateRowIndexes; deleteRow() shifts every
      // row below it, so any rowIndex-addressed write placed AFTER this loop
      // would silently target the wrong row (WriteGuard's snapshot
      // invalidation only protects the NEXT execution's reads, not a second
      // write later in this same body — see the CAVEAT on WriteGuard.wrap).
      // If you add a new rowIndex-addressed write to this function, put it
      // before this loop, not after.
      var seenDupIdx = {};
      var uniqueDupIndexes = [];
      for (var udi = 0; udi < duplicateRowIndexes.length; udi++) {
        var idx = duplicateRowIndexes[udi];
        if (seenDupIdx[idx]) continue;
        seenDupIdx[idx] = true;
        uniqueDupIndexes.push(idx);
      }
      uniqueDupIndexes.sort(function (a, b) { return b - a; });
      for (var dri = 0; dri < uniqueDupIndexes.length; dri++) {
        actionsSheet.deleteRow(uniqueDupIndexes[dri]);
      }
    }

    // Refresh DocData.action_count / resolved_count from the just-reconciled
    // Actions sheet (gts-zc21) — counts exclude rows orphaned from this
    // doc (Deleted/Doc Not Found) so they track the document's live floating
    // actions, preserving doc_name/last_sync_time/team_id/sync_status.
    if (docId) {
      var dcLastRow = actionsSheet.getLastRow();
      var dcActionCount   = 0;
      var dcResolvedCount = 0;
      if (dcLastRow >= 2) {
        var dcData = actionsSheet.getRange(2, 1, dcLastRow - 1, SHEET_HEADERS.length).getValues();
        var _DCF   = CONTRACT_SCHEMA.sheetAction.columnsByField;
        for (var dci = 0; dci < dcData.length; dci++) {
          var dcGlobalId = String(dcData[dci][_DCF.global_id - 1] || '');
          if (dcGlobalId.indexOf(docId + '/') !== 0) continue;
          var dcSyncStatus = dcData[dci][_DCF.sync_status - 1];
          if (dcSyncStatus === 'Deleted' || dcSyncStatus === 'Doc Not Found') continue;
          dcActionCount++;
          if (isResolved(dcData[dci][_DCF.status - 1])) dcResolvedCount++;
        }
      }
      var dcExisting = _readDocDataRow(ss, docId);
      _getOrUpsertDocDataRow(
        ss, docId,
        // gts-pz8o: a blank docName must not be sticky -- fall back to the
        // real title from this request's own doc access instead of
        // permanently propagating an empty string from a row that was
        // minted without one (e.g. seed_row's empty Document column).
        (dcExisting && dcExisting.docName) ? dcExisting.docName : (docTitle || ''),
        dcExisting ? dcExisting.lastSyncTime : now,
        dcExisting ? dcExisting.teamId : '',
        dcExisting ? dcExisting.syncStatus : '',
        dcActionCount, dcResolvedCount
      );
    }
  });

  return _jsonResponse({ ok: true, upserted: upserted, updated: updated, sheetWins: sheetWins, queueDrained: queueDrained });
}

/**
 * Returns ActionSheet rows for a single document without mutating any data.
 * Also checks DocData.teamId against the live Drive teamScope appProperty —
 * the one place that pays for ground truth, now that _syncTeamScope (gts-
 * j8cn) trusts the DocData mirror on every sync instead of re-reading Drive.
 * A mismatch means a prior sync's Drive write and DocData write fell out of
 * step (e.g. a crashed execution between the two) — surfaced as a violation
 * here instead of silently going unnoticed forever.
 *
 * Payload shape:
 *   { secret, action: 'verify_action_rows', docUrl }
 *
 * Response shape:
 *   { rows: [...], violations: [{ docId, issue }] }
 */
/**
 * Core of verify_action_rows, factored out so in-process callers (the add-on
 * homepage card, verifyDocumentSync) can get the same answer without a
 * round-trip through UrlFetchApp to this script's own /exec deployment
 * (gts-8py3 — that self-call was measured taking 35-40+s from inside a GAS
 * execution vs. 3-4s for the identical HTTP call issued externally, which
 * blew buildHomepageCard's ~44s platform timeout most of the time). Returns
 * the plain response object; _handleVerifyActionRows wraps it for HTTP
 * callers (the ATDD harness, which has no in-process access).
 *
 * @param {{docId:?string, docUrl:?string}} payload
 * @return {{error:?string, rows:Array, violations:?Array}}
 */
function _verifyActionRowsCore(payload) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return { error: 'Actions sheet not found', rows: [] };
  }
  // testToken path sends docId; WEBAPP_SECRET path sends docUrl — normalise to URL form
  var docId = payload.docId || _extractDocIdFromString(payload.docUrl || '');
  var docUrl = payload.docUrl ||
    (docId ? 'https://docs.google.com/document/d/' + docId + '/edit' : '');

  var violations = [];
  if (docId) {
    var docDataRow = _readDocDataRow(ss, docId);
    if (docDataRow && docDataRow.syncStatus !== 'UpdateDoc') {
      var token = ScriptApp.getOAuthToken();
      var driveTeamScope = _getDocAppProperty(docId, 'teamScope', token) || '';
      var mirroredTeamId = docDataRow.teamId || '';
      if (driveTeamScope !== mirroredTeamId) {
        violations.push({
          docId: docId,
          issue: 'teamScope drift: DocData.teamId=' + JSON.stringify(mirroredTeamId) +
                 ' != Drive teamScope=' + JSON.stringify(driveTeamScope)
        });
        GasLogger.log('verify.teamScope.drift', { docId: docId, docDataTeamId: mirroredTeamId, driveTeamScope: driveTeamScope });
      }
    }
  }

  return {
    rows: _loadRowsForDocUrl(actionsSheet, docUrl),
    violations: violations
  };
}

/**
 * gts-ywbm test-support route (review-260910.md stage lint-baseline): drives
 * GasLogger.logError() with a synthetic Error whose message carries a
 * caller-supplied marker string, flushes, and returns the marker so the
 * Python test can poll Axiom/the log file (tests/helpers/gas_log.py) for the
 * flushed entry and assert the marker is ABSENT from it -- logError() is
 * safe by construction only if this actually holds for a real exception
 * object, not just by code inspection.
 *
 * Payload: { testToken, action: 'verify_logerror_redaction', sensitiveText? }
 * Response: { ok: true, tag, marker }
 */
function _handleVerifyLogErrorRedaction(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var marker = payload.sensitiveText || ('logerror-probe-' + Utilities.getUuid());
  // A second, non-sensitive id -- distinct from `marker` -- so the Python
  // test can find exactly the entry THIS call produced without a fragile
  // wall-clock fence: GAS's own clock can read a handful of seconds behind
  // the test runner's, which starved a tight `after` fence in practice
  // (review-260910.md stage 3 handoff). Safe to echo back in the response
  // AND the log payload since it carries no document content.
  var probeId = Utilities.getUuid();
  var tag = 'test.logError.redaction';
  var err = new Error('Exception fetching document content: ' + marker);
  GasLogger.logError(tag, err, { probe: true, probeId: probeId });
  GasLogger.flush();
  return _jsonResponse({ ok: true, tag: tag, marker: marker, probeId: probeId });
}

function _handleVerifyActionRows(payload) {
  // Shared by both the testToken-gated dispatch (WebApp.js doPost, before the
  // WEBAPP_SECRET gate) and the secret-gated add-on path further down doPost
  // (which never sends testToken) -- only validate the token when one was
  // actually sent, so the secret path is untouched.
  if (payload.testToken) {
    var tokenError = _checkTestToken(payload.testToken);
    if (tokenError) return tokenError;
  }

  return _jsonResponse(_verifyActionRowsCore(payload));
}

/**
 * Walks every paragraph in the Docs REST JSON for the given doc.
 * For each AI-N: paragraph checks:
 *   1. Leading inlineObjectElement sourceUri matches a brand-NUUTS status image.
 *   2. AI-N: textRun link.url contains the expected globalId.
 *   3. Trailing (Status) token is consistent with the icon status.
 *
 * Payload: { testToken, action: 'verify_chip_integrity', docId }
 * Response: { violations: [{ paragraph, issue }], checked_count: number }
 */
function _handleVerifyChipIntegrity(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required', violations: [] });

  var token = ScriptApp.getOAuthToken();
  var baseUrl = 'https://docs.googleapis.com/v1/documents/';

  var resp = UrlFetchApp.fetch(
    baseUrl + docId + '?fields=body.content(paragraph/elements(inlineObjectElement,textRun)),inlineObjects',
    { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }
  );
  if (resp.getResponseCode() !== 200) {
    return _jsonResponse({ error: 'Docs API error: ' + resp.getResponseCode(), violations: [] });
  }

  var doc = JSON.parse(resp.getContentText());
  var content = (doc.body || {}).content || [];
  var inlineObjects = doc.inlineObjects || {};

  // Build reverse map: imageUrl → status label (lowercase)
  var urlToStatus = {};
  var statusKeys = Object.keys(_ACTION_STATUS_IMAGES);
  for (var si = 0; si < statusKeys.length; si++) {
    urlToStatus[_ACTION_STATUS_IMAGES[statusKeys[si]]] = statusKeys[si].toLowerCase();
  }
  urlToStatus[_ACTION_DEFAULT_IMAGE] = 'other'; // status-other.png = any non-standard status (matches the 'other' exemption in Check 3 below)

  var violations = [];
  var checkedCount = 0;

  for (var i = 0; i < content.length; i++) {
    var para = content[i].paragraph;
    if (!para) continue;
    var elements = para.elements || [];

    // Build plain text from textRuns only to detect the ACT-N:/AI-N: token
    var builtText = '';
    for (var j = 0; j < elements.length; j++) {
      if (elements[j].textRun) builtText += elements[j].textRun.content || '';
    }
    var plainText = builtText.replace(/\n$/, '');
    var tokenMatch = _matchActionTokenPrefixed(plainText);
    if (!tokenMatch || !/\s/.test(plainText.charAt(tokenMatch.match.length))) continue;

    var N = tokenMatch.N;
    var tokenLabel = tokenMatch.prefix + '-' + N;
    checkedCount++;
    var expectedGlobalId = docId + '/' + tokenLabel;

    // Check 1: leading element must be inlineObjectElement with brand-NUUTS sourceUri
    var firstEl = elements[0] || {};
    if (!firstEl.inlineObjectElement) {
      violations.push({ paragraph: tokenLabel, issue: 'no leading inlineObjectElement' });
      continue;
    }
    var inlineObjId = firstEl.inlineObjectElement.inlineObjectId || '';
    var inlineObj = inlineObjects[inlineObjId] || {};
    var sourceUri = (((inlineObj.inlineObjectProperties || {}).embeddedObject || {}).imageProperties || {}).sourceUri || '';
    var iconStatus = Object.prototype.hasOwnProperty.call(urlToStatus, sourceUri) ? urlToStatus[sourceUri] : null;
    if (iconStatus === null) {
      violations.push({ paragraph: tokenLabel, issue: 'sourceUri not a brand-NUUTS image: ' + sourceUri });
    }

    // Check 2: token textRun (element[1]) link.url must resolve to the
    // expected globalId — via either the current docId+ain params or the
    // legacy globalId= param (_globalIdFromChipUrl accepts both).
    var tokenEl = elements[1] || {};
    var linkUrl = (((tokenEl.textRun || {}).textStyle || {}).link || {}).url || '';
    var actualGlobalId = linkUrl ? _globalIdFromChipUrl(linkUrl) : null;
    if (actualGlobalId !== expectedGlobalId) {
      violations.push({ paragraph: tokenLabel, issue: 'token link.url globalId mismatch — expected ' + expectedGlobalId + ', got: ' + linkUrl });
    }

    // Check 3: trailing (Status) token must be consistent with icon
    if (iconStatus !== null) {
      var statusMatch = plainText.match(/\(([^)]*)\)\s*$/);
      if (statusMatch) {
        var docStatus = statusMatch[1].trim().toLowerCase();
        if (iconStatus !== 'other' && iconStatus !== docStatus) {
          violations.push({
            paragraph: tokenLabel,
            issue: 'icon status "' + iconStatus + '" != doc status "' + docStatus + '"'
          });
        }
        // iconStatus === 'other' accepts any non-standard status (e.g. 'backlog')
      }
    }
  }

  GasLogger.log('verify.chipIntegrity.done', { docId: docId, checked: checkedCount, violations: violations.length });
  return _jsonResponse({ violations: violations, checked_count: checkedCount });
}

function _loadRowsForDocUrl(actionsSheet, docUrl) {
  // gts-5kyu Stage 1: routed through the per-execution snapshot. Falls back
  // to the original inline read if the snapshot builder throws.
  var snap = _actionsSnapshot(actionsSheet.getParent());
  if (!snap) return _loadRowsForDocUrlInline(actionsSheet, docUrl);
  if (snap.numRows === 0) return [];

  return _extractRowsForDocUrl(snap.data, snap.formulas, docUrl);
}

/** Original inline read, kept as the fallback path when the snapshot errors. */
function _loadRowsForDocUrlInline(actionsSheet, docUrl) {
  var lastRow = actionsSheet.getLastRow();
  if (lastRow < 2) {
    return [];
  }

  var numRows = lastRow - 1;
  var data = actionsSheet.getRange(2, 1, numRows, SHEET_HEADERS.length).getValues();
  _countActionsRead('getValues');
  var formulas = actionsSheet.getRange(2, _ACOL.document_formula, numRows, 1).getFormulas();
  _countActionsRead('getFormulas');

  return _extractRowsForDocUrl(data, formulas, docUrl);
}

/**
 * Shared per-row extraction, unchanged from the pre-gts-5kyu implementation
 * (AC3: byte-identical output) -- only WHERE data/formulas come from moved,
 * never HOW they are turned into the result.
 */
function _extractRowsForDocUrl(data, formulas, docUrl) {
  var targetDocId = _extractDocIdFromString(docUrl);
  var rows = [];

  for (var i = 0; i < data.length; i++) {
    var docFormula = formulas[i][0] || '';
    if (docUrl && _extractDocIdFromString(docFormula) !== targetDocId) {
      continue;
    }

    rows.push({
      globalId:     data[i][_ACOL.global_id      - 1] || '',
      fileId:       data[i][_ACOL.file_id         - 1] || '',
      id:           data[i][_ACOL.action_id       - 1] || '',
      assigneeEmail:data[i][_ACOL.assignee_email  - 1] || '',
      assigneeName: data[i][_ACOL.assignee_name   - 1] || '',
      action:       data[i][_ACOL.action_text     - 1] || '',
      status:       data[i][_ACOL.status          - 1] || 'Open'
    });
  }

  return rows;
}

/**
 * sync_document — WEBAPP_SECRET-gated document sync, with an opt-in force flush
 * (gts-366c, stage `act-force-refresh` of knowledge-base/staging/apt-oracle.md).
 *
 * syncDocument(docId, {force:true}) re-renders every canonical action paragraph
 * to the current rendering style even when sheet and doc already agree
 * (SyncManager.js's force block). Before this route that path was reachable only
 * from the Docs menu (menuForceRefreshActiveDoc, MenuHandler.js) and from the
 * GAS-side test fixture — i.e. only from a browser. This route makes it callable
 * by scripts/call_webapp.py and the pytest harness, which is what a corpus repair
 * (stage `apt-repair`) needs.
 *
 * `force` is compared strictly against `true`, mirroring _handleSyncActionRows'
 * `scanned === true` gate: a JSON string "true" — the shape a hand-rolled shell
 * caller most easily produces — must not silently re-render a whole document.
 *
 * Payload shape:  { secret, action: 'sync_document', docId, force }
 * Response shape: { ok, docId, forced, result }
 *   `result` is syncDocument()'s own return: 'locked-skip' when it lost the
 *   per-doc lock to a concurrent execution and deliberately did nothing, else
 *   null. Surfaced rather than swallowed so a caller can tell "forced" apart
 *   from "raced and no-opped" — the distinction TestFixtures.js's sync_document
 *   fixture retries on (gts-kkm7).
 *   Completion signal: sync.complete {docId, upserted, updated, forced};
 *   sync.forceFlush {docId, count} additionally when force flushed >= 1;
 *   sync.indentDrift {docId, count} additionally when indent-only drift
 *   flushed >= 1 (gts-ttns).
 *
 * ADR-0031: this route is the ONE shared seam every document-context sync
 * goes through — menuSyncActiveDoc and menuForceRefreshActiveDoc
 * (MenuHandler.js's _menuProxyAction), the sidebar's onSyncNow
 * (WorkspaceAddonCard.js's _callWebAppProxy), and the team portal/web UI doc
 * sync all call this same handler with a real docId, which is exactly what
 * "document context" means. That is why `conform: true` is passed
 * unconditionally below rather than threaded from the payload: every caller
 * of THIS route already qualifies, and the payload carries no field for it.
 * `force` stays independently gated on the payload's own explicit opt-in —
 * conformance and force are orthogonal (a Document Sync conforms without
 * rewriting everything; Force Refresh does both).
 */
function _handleSyncDocument(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }
  var force = payload.force === true;
  var result = syncDocument(docId, { force: force, conform: true });
  GasLogger.flush();
  return _jsonResponse({
    ok:     true,
    docId:  docId,
    forced: force,
    result: result || null
  });
}

/**
 * insert_tracker_table — WEBAPP_SECRET-gated proxy target for
 * insertTrackerTable(docId) (TrackerTable.js), the document-mutation half of
 * ADR-0030 (knowledge-base/adr/0030-addon-entry-points-proxy-through-webapp.md)
 * not already covered by sync_document. Mirrors _handleSyncDocument's shape
 * (gts-6vzm).
 *
 * Payload shape:  { secret, action: 'insert_tracker_table', docId }
 * Response shape: { ok, docId, result }
 *   `result` is always null — insertTrackerTable() has no return value.
 *   Completion signal: tracker.insert.complete {docId, rowCount}, or
 *   tracker.skip {docId, ...} when the rendered table already matches
 *   (TrackerTable.js) — either way GasLogger.flush() below ships it.
 */
function _handleInsertTrackerTable(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }
  insertTrackerTable(docId);
  GasLogger.flush();
  return _jsonResponse({ ok: true, docId: docId, result: null });
}

/**
 * gc_format_document — GC formatting enforcement over a caller-selected set
 * of operations (gts-atpv.14; contract §2, amended 2026-09-13 by this bead).
 * Dual-gated ('secretOrSignedAssertion', WEBAPP_ROUTE_TABLE above): the
 * add-on-side proxy call carries `secret` (already verified by the
 * dispatcher before this handler runs); the WebApp-served configurator page
 * carries `assertion` instead, verified HERE via _resolveDocAccessTier
 * (gts-atpv.16, doc-scoped — a secret cannot live in a browser, ADR-0032).
 * Thin proxy otherwise, same shape as _handleSyncDocument/
 * _handleInsertTrackerTable: payload validation, auth, error envelopes, and
 * the completion log live here; every rule's actual logic lives in
 * src/GcFormatRules.js, which this handler calls into.
 *
 * Started as a Slice (gts-atpv.2, ADR-0013) that mutated nothing. gts-atpv.3/
 * .5/.7/.9 wired in the five rule groups; gts-atpv.14 re-partitioned them
 * behind a required, non-empty `operations` list (contract §2 amendment) —
 * each group runs only when its operation id is present, in the SAME
 * relative order the original combined call used (document_styles,
 * page_setup, structure, format's four sub-steps, report) — a re-partition,
 * not a behavior change (AC3). ORDER REMAINS LOAD-BEARING when both
 * `structure` and `format` are requested: classification must run before
 * strip/lead-in — see _gcFormatApplyClassification's/_gcFormatApplyStrip's
 * own header comments for why.
 * `resolvedRange.elements[]` still carries each element's Docs API
 * startIndex/endIndex AND its text, so the round trip stays checkable by a
 * human (the menu alert) and by the harness (scripts/call_webapp.py)
 * independent of whether any rule fired.
 *
 * Payload shape:  { secret|assertion, teamId?, action: 'gc_format_document',
 *                    docId, operations, range, options }
 *   `operations` — required, non-empty array drawn from the closed set
 *     ['document_styles','page_setup','structure','format','report']
 *     (contract §2). No default, ever; absent/empty/unrecognized returns
 *     {ok:false, error} and mutates nothing (AC1).
 *   `range` absent  => whole body, front matter excluded (contract §1/§3).
 *   `range` present => honored as explicit, even across front matter.
 *     Ignored entirely by document_styles/page_setup/report's Tier-C half
 *     (AC4) — only structure/format (and report's change-report half) look
 *     at it.
 * Response shape: { ok, docId, operations, applied, findings, changeReport,
 *                    resolvedRange, staleRange, version }
 *   `operations` echoes back exactly which ids ran (provenance, AC7/gts-atpv.15) —
 *   a user-selectable subset means two people can "format" one document
 *   differently, so the result records which operations actually ran.
 *   Mirrors _handleSyncDocument/_handleInsertTrackerTable's {ok, docId, ...};
 *   failures are {ok:false, error} — never a bare top-level `error` key
 *   (the collision review-260910.md/gts-gwyg already paid for once).
 *   Completion signal: GasLogger 'gcformat.complete' {docId, operations, applied, findingCount}.
 */
function _handleGcFormatDocument(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }

  var validation = _gcFormatValidateOperations(payload.operations);
  if (!validation.ok) {
    return _jsonResponse({ ok: false, error: validation.error });
  }

  // Browser-page callers (no secret) re-verify identity + doc-scoped EDIT
  // here, every call (R8) — no trust-on-first-use. Add-on-proxy callers
  // (secret present) already passed the dispatcher's WEBAPP_SECRET gate
  // above and skip this block entirely.
  //
  // Doc-scoped, NOT the team/DocData model (gts-atpv.16): a GC Format
  // document has no relationship to the Action-Item team/folder concept, so
  // _resolveDocAccessTier asks Drive directly whether this identity has
  // EDIT on THIS docId rather than resolving via DocData.teamId ->
  // TeamData folder walk -> _authorizeDocWrite, which fails closed on any
  // docId never synced into DocData.
  if (!payload.secret && payload.assertion) {
    var identity = _getIdentity();
    var resolved = _resolveDocAccessTier(payload.assertion, docId);
    if (!resolved.verified || resolved.tier !== 'EDIT') {
      var authOutcome = !resolved.verified ? 'rejected-unverified' : 'rejected-doc-scope';
      GasLogger.log('gcformat.auth', { eu: identity.eu, au: resolved.email, docId: docId, outcome: authOutcome });
      GasLogger.flush();
      return _jsonResponse({ ok: false, error: 'unauthorized: ' + authOutcome });
    }
  }

  return _jsonResponse(_gcFormatExecute(docId, validation, payload.range, payload.options));
}

/**
 * The rule-dispatch core of gc_format_document, split out of the handler above
 * (gts-atpv.17) so a second route can run exactly the same operations without a
 * second copy of the dispatch. Everything caller-shaped — docId presence,
 * `operations` validation, the browser-caller identity gate, and the
 * TextOutput envelope — stays in _handleGcFormatDocument; everything
 * document-shaped is here. Nothing about the behaviour changed in the split:
 * the operation branches, their order, their error strings, the AC6 save and
 * the 'gcformat.complete' log are byte-for-byte what the handler ran before.
 *
 * Returns a PLAIN OBJECT, never a TextOutput — its two callers wrap it
 * differently (_handleGcFormatDocument in _jsonResponse; _handleGcFormatRunStage
 * nests it under `result`).
 *
 * @param {string} docId
 * @param {{set:Object<string,boolean>, list:Array<string>}} validation  the
 *        already-validated operations (_gcFormatValidateOperations's success shape).
 * @param {?Object} range    contract §3 descriptor, or absent for whole body.
 * @param {?Object} options  {dryRun}.
 * @param {Array<string>=} saveOperations  what to persist as the document's
 *        "last saved" set (AC6), when that differs from the operations this
 *        call ran. Defaults to validation.list. gc_format_run_stage passes the
 *        user's WHOLE selection here: the saved set answers "what was this
 *        document formatted with", and a staged run's answer is the selection,
 *        not whichever subset happened to be in the final stage. Without this
 *        a four-stage run would leave the document recorded as formatted with
 *        only 'format,report' — under-reporting it in the "Applied last run"
 *        tags and, worse, silently narrowing what "Re-apply (GC)" re-runs.
 * @param {Object=} sharedDoc  gts-v4d7: a Docs.Documents.get() result the
 *        CALLER already fetched and wants every stage of a multi-stage run to
 *        share, instead of this function fetching its own copy. Passed by
 *        _handleGcFormatRun (single-invocation collapse) across its internal
 *        stage loop — the whole point of that route is ONE
 *        Docs.Documents.get for the entire run, not one per stage. Omitted by
 *        every other caller (gc_format_document, gc_format_run_stage), which
 *        keep fetching their own doc exactly as before — no behavior change
 *        for either of those routes.
 * @param {function(Object)=} onRuleApplied  gts-v4d7: called with a
 *        `{ruleId: count}` fragment immediately after each rule group's
 *        batchUpdate is built (whether or not dryRun), so a caller running
 *        multiple rule groups in one invocation can publish live progress
 *        between them. No-op default — gc_format_document/gc_format_run_stage
 *        don't pass one and see no behavior change.
 * @param {boolean=} skipSave  gts-v4d7: when true, skip the AC6 persistence
 *        call even on a real (non-dryRun) success. _handleGcFormatRun passes
 *        true for every internal stage but the last — the value being saved
 *        (saveOperations || validation.list, always the caller's WHOLE
 *        selection) is identical on every stage, so persisting it after each
 *        of 3-4 internal stages instead of once is pure waste, not a
 *        different outcome. gc_format_document/gc_format_run_stage never
 *        pass this — unchanged.
 * @return {Object} the gc_format_document response body (ok true or false).
 */
function _gcFormatExecute(docId, validation, range, options, saveOperations, sharedDoc, onRuleApplied, skipSave) {
  var ops      = validation.set;
  var progress = onRuleApplied || function () {};

  var doc = sharedDoc;
  if (!doc) {
    try {
      doc = Docs.Documents.get(docId);
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'document not readable: ' + err.message });
    }
  }

  var resolvedRange;
  try {
    resolvedRange = _gcFormatResolveRange(doc, range);
  } catch (err) {
    GasLogger.logError('gcformat.error', err, { docId: docId });
    GasLogger.flush();
    return ({ ok: false, error: err.message });
  }

  _gcFormatDebugLogSelection(doc, docId, range);

  var dryRun   = !!(options && options.dryRun);
  var applied  = {};
  var findings = [];

  // gts-atpv.49 (owner live-review finding, 2026-09-21): if `docStatus` is
  // requested alongside `format` in the SAME call, the direct-formatting
  // strip (below) normalizes foregroundColor to black before the Doc Status
  // scan would otherwise run -- blinding it to the very color-markup findings
  // it exists to report. Capture the full multi-tab snapshot the scan needs
  // UP FRONT, before any mutating operation in this call touches the source
  // tabs, so Doc Status always reports this call's PRE-mutation markup state
  // regardless of which other operations are bundled into the same request.
  //
  // wantDocStatus (owner live-review finding, 2026-09-21, second pass):
  // `format` is "apply formatting to the whole document" from the operator's
  // point of view -- the Doc Format Status report is now generated on every
  // `format` run, not only when a caller explicitly opts in via
  // options.docStatus. Explicit options.docStatus still works standalone
  // (e.g. a `report`-only call) for callers that want the index refreshed
  // without reformatting. Missing "Doc Format Status" tab is created rather
  // than a no-op as of gts-xe1w (2026-09-22) -- see
  // _gcFormatBuildDocStatusReport/_gcFmtCreateDocStatusTab.
  //
  // gts-xe1w (2026-09-22): an explicit `options.docStatus === false` now
  // overrides `ops.format` -- the dialog's new "Update the Doc Format
  // Status tab" checkbox (default checked) must be able to turn this off
  // even while other formatting operations run. Every existing caller that
  // omits options.docStatus is unaffected (still implied by `ops.format`).
  var docStatusOption = options && options.docStatus;
  var wantDocStatus    = (docStatusOption === false) ? false : !!(ops.format || docStatusOption === true);
  var docStatusApiDoc = null;
  if (wantDocStatus) {
    try {
      docStatusApiDoc = withGasRetry('GcFormatRules._gcFormatExecute:docStatusPreFetch', function () {
        return Docs.Documents.get(docId, { includeTabsContent: true });
      });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'Doc Status tab pre-fetch failed: ' + err.message });
    }
  }

  // `document_styles` -- named-style definitions (rules 3/4/4a/4b/5/6a/7/8,
  // contract §1). Whole-document, ignores the resolved range entirely (no
  // rule in this group is paragraph-level).
  if (ops.document_styles) {
    try {
      var styleResult = _gcFormatApplyDocumentStyles(doc, docId, dryRun);
      _gcFmtMergeApplied(applied, styleResult.applied);
      findings = findings.concat(styleResult.findings);
      progress(styleResult.applied);
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'document_styles enforcement failed: ' + err.message });
    }
  }

  // `page_setup` -- margins + footer pagination (rules 2/9, contract §1).
  // Whole-document; spec's "Front matter exclusion" is explicit these are
  // NOT subject to the exclusion.
  if (ops.page_setup) {
    try {
      var pageResult = _gcFormatApplyPageSetup(doc, docId, dryRun);
      _gcFmtMergeApplied(applied, pageResult.applied);
      findings = findings.concat(pageResult.findings);
      progress(pageResult.applied);
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'page_setup enforcement failed: ' + err.message });
    }

    // gts-atpv.27 -- TOC entry spacing. Grouped with page_setup, not `format`:
    // like margins/footer pagination above, this is a targeted exception to
    // the front-matter exclusion rather than a range-scoped `format` rule
    // (_gcFormatApplyTocSpacing's own header explains the carve-out).
    try {
      var tocResult = _gcFormatApplyTocSpacing(doc, docId, range, dryRun);
      applied['toc_spacing'] = tocResult.applied;
      progress({ toc_spacing: tocResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'TOC spacing enforcement failed: ' + err.message });
    }
  }

  // `structure` -- heading classification (rule 6/6a/6b, contract §1) over
  // the resolved range. ORDER IS LOAD-BEARING relative to `format` below:
  // this must run BEFORE any strip/lead-in call -- see
  // _gcFormatApplyClassification's own header comment for why (the size
  // fallback reads direct formatting the strip would remove, and a
  // Policy/Procedure pattern must win over the lead-in bolding it could also
  // match).
  if (ops.structure) {
    try {
      var classifyResult = _gcFormatApplyClassification(doc, docId, range, dryRun);
      applied['6'] = classifyResult.applied;
      progress({ '6': classifyResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'heading classification failed: ' + err.message });
    }
  }

  // `format` -- lead-in/strip/list-spacing/cleanup over the resolved range
  // (contract §1, rules 8a/8b + the direct-formatting strip + blank-
  // paragraph cleanup). ORDER IS LOAD-BEARING among these four (this bead's
  // own note, GcFormatRules.js's function headers repeat it at each call
  // site): strip runs BEFORE the lead-in bolding (otherwise the lead-in's
  // own bold run gets stripped in the same pass). List spacing and cleanup
  // have no ordering dependency on the others and run last.
  var stripped = [];
  if (ops.format) {
    try {
      var stripResult = _gcFormatApplyStrip(doc, docId, range, dryRun, options);
      applied['strip'] = stripResult.applied;
      stripped         = stripResult.stripped;
      progress({ strip: stripResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'direct-formatting strip failed: ' + err.message });
    }

    try {
      var leadInResult = _gcFormatApplyLeadIns(doc, docId, range, dryRun);
      applied['8a'] = leadInResult.applied;
      progress({ '8a': leadInResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'bold lead-in failed: ' + err.message });
    }

    try {
      var listResult = _gcFormatApplyListSpacing(doc, docId, range, dryRun);
      applied['8b'] = listResult.applied;
      progress({ '8b': listResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'numbered-list spacing failed: ' + err.message });
    }

    try {
      var cleanupResult = _gcFormatApplyCleanup(doc, docId, range, dryRun);
      applied['cleanup'] = cleanupResult.applied;
      // gts-atpv.31: section-terminal candidates are preserved, never deleted -- surfaced as
      // findings (same shape rule 9's "not enforced" disposition uses) rather than dropped from
      // the count. See _gcFormatApplyCleanup's own header for why this exclusion is permanent.
      findings = findings.concat(cleanupResult.findings || []);
      progress({ cleanup: cleanupResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'blank-paragraph cleanup failed: ' + err.message });
    }

    // gts-atpv.25 -- Policy Statement paragraph (boxed-paragraph structural
    // match, contract §8). No ordering dependency on strip/lead-in/list-
    // spacing/cleanup above: the gts-atpv.25 carve-out in _gcFormatApplyStrip
    // means the two rules never assert the same field, so this can run
    // anywhere in the `format` block.
    try {
      var policyResult = _gcFormatApplyPolicyStatement(doc, docId, range, dryRun);
      applied['policy'] = policyResult.applied;
      progress({ policy: policyResult.applied });
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'Policy Statement paragraph failed: ' + err.message });
    }
  }

  // `report` -- Tier C audits (rules 10/11/11a, whole document) + the
  // strip's change report (range-scoped; empty unless `format` also ran
  // this same call -- the report documents what THIS call did, not a
  // hypothetical). Nothing here mutates: it reads the same `doc` snapshot
  // already in hand.
  var changeReport = [];
  var docStatus    = null;
  if (ops.report) {
    try {
      findings     = findings.concat(_gcFormatBuildTierCReport(doc));
      changeReport = _gcFormatBuildChangeReport(stripped);
      progress({}); // no rule-count delta (report never mutates) — signals "report stage reached"
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'Tier C report failed: ' + err.message });
    }
  }

  // Doc Format Status tab (gts-atpv.49) -- the one path in this function
  // that writes outside the resolved range, and only to the separate
  // "Doc Format Status" tab, never the source tabs. Independent of
  // `ops.report`: gated on `wantDocStatus` above (any `format` call, or an
  // explicit options.docStatus opt-in) so it runs whether or not the Tier C
  // checkboxes were also selected -- the section-level content findings
  // (color/strikethrough/comments/broken links) it interleaves are scanned
  // directly off docStatusApiDoc, not off the `findings` list above.
  if (wantDocStatus) {
    try {
      docStatus = _gcFormatBuildDocStatusReport(docId, dryRun, docStatusApiDoc);
    } catch (err) {
      GasLogger.logError('gcformat.error', err, { docId: docId });
      GasLogger.flush();
      return ({ ok: false, error: 'Doc Format Status tab report failed: ' + err.message });
    }
  }

  // Persist this call's operations as the document's "last saved" set
  // (AC6) -- a real mutation call only, never dryRun. "Re-apply (GC)"
  // (gc_format_get_saved_operations) reads this back; the configurator page
  // submitting a new selection overwrites it, exactly like clicking Format
  // (GC)… again would. See _gcFormatSaveOperations's own header for why this
  // is a Drive file property, not literally PropertiesService.getDocumentProperties()
  // (contract §4 amendment note).
  if (!dryRun && !skipSave) {
    _gcFormatSaveOperations(docId, saveOperations || validation.list);
  }

  GasLogger.log('gcformat.complete', {
    docId:             docId,
    operations:        validation.list,
    applied:           applied,
    findingCount:      findings.length,
    docStatusWritten:  docStatus ? docStatus.written : undefined
  });
  GasLogger.flush();

  return ({
    ok:            true,
    docId:         docId,
    operations:    validation.list,
    applied:       applied,
    findings:      findings,
    changeReport:  changeReport,
    docStatus:     docStatus,
    resolvedRange: resolvedRange,
    staleRange:    resolvedRange.staleRange,
    version:       BUILD_INFO.version
  });
}

/**
 * gc_format_get_saved_operations — WEBAPP_SECRET-gated read of a document's
 * last-saved GC Format operations set (gts-atpv.14). Backs the add-on-side
 * "Re-apply (GC)" entry points (GcFormat.js): the add-on cannot itself read
 * the Drive file property (see _gcFormatLoadSavedOperations's header), so it
 * asks this route, then calls gc_format_document with the returned list —
 * gc_format_document's own `operations` requirement (AC1) is never relaxed
 * by this route; an empty result here means "nothing saved yet," which the
 * add-on surfaces as "use Format (GC)… first," not as a default operation set.
 *
 * Payload shape:  { secret, action: 'gc_format_get_saved_operations', docId }
 * Response shape: { ok, docId, operations }  -- operations: [] if none saved.
 */
function _handleGcFormatGetSavedOperations(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }
  return _jsonResponse({ ok: true, docId: docId, operations: _gcFormatLoadSavedOperations(docId) });
}

/**
 * gc_format_get_dialog_context — WEBAPP_SECRET-gated read backing the classic
 * Docs menu's self-contained GC Format dialog (gts-atpv.17,
 * src/GcFormatDialog.html via GcFormat.js's gcFmtDialogGetContext).
 *
 * WHY THIS EXISTS RATHER THAN THE DIALOG READING _GC_FORMAT_OPERATION_CATALOG
 * DIRECTLY: the dialog's HTML and its google.script.run handlers are add-on-
 * bound code, which runs at the MARKETPLACE-PINNED deployment version
 * (ADR-0030). A catalog read from there would be as stale as the pin, and
 * adding a sixth formatting operation would once again need an Application
 * Configuration bump — the exact churn ADR-0032 closed off. Fetching the
 * catalog over the add-on→WebApp proxy reads it from the clasp-repointed,
 * over-the-wire-verified TEST/PROD deployment instead, so the dialog renders
 * whatever operations the CURRENT build defines.
 *
 * The sibling of this route is gc_format_get_context (below), which serves the
 * same catalog to the browser-page surface over the signed-assertion gate;
 * this one serves the add-on surface over WEBAPP_SECRET. Response shape is
 * deliberately the same {ok, docId, ...} envelope every other route here uses
 * — never a bare top-level `error` key.
 *
 * Payload shape:  { secret, action: 'gc_format_get_dialog_context', docId }
 * Response shape: { ok, docId, operations, pickerRows, pickerGroups, savedOperations, ruleLabels, version }
 *   `operations`      — the full catalog [{id,label,desc,rangeScoped}] (engine's five ops;
 *                       kept for callers/tests still reading the flat shape).
 *   `pickerRows`      — (gts-atpv.28) [{id,group,operations,ruleIds,label,desc,locked?,
 *                       scopeTag?,hazard?}] the outcome-grouped checkbox rows the dialog
 *                       renders. The dialog derives the request's `operations` as the union of
 *                       every CHECKED row's own `operations` — it never picks operations itself.
 *   `pickerGroups`    — (gts-atpv.28) [{id,label,note}] in display order, keyed by pickerRows'
 *                       `group`.
 *   `savedOperations` — ids from this document's last real (non-dryRun) run,
 *                       pre-checked by the dialog; [] when never configured.
 *   `ruleLabels`      — (gts-v4d7) {ruleId: phrase} for every rule id the `applied`/
 *                       `findings` shapes can carry (_GC_FORMAT_RULE_LABELS, GcFormatRules.js),
 *                       so the dialog's per-rule LIVE PROGRESS list (during a run) renders a
 *                       human phrase instead of a bare rule id — same ADR-0032 "read it from
 *                       the current deployment, never hardcode it in add-on-bound code"
 *                       reasoning as `operations` above.
 */
function _handleGcFormatGetDialogContext(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }
  return _jsonResponse({
    ok:              true,
    docId:           docId,
    operations:      _GC_FORMAT_OPERATION_CATALOG,
    pickerRows:      _GC_FORMAT_PICKER_ROWS,
    pickerGroups:    _GC_FORMAT_PICKER_GROUPS,
    savedOperations: _gcFormatLoadSavedOperations(docId),
    ruleLabels:      _GC_FORMAT_RULE_LABELS,
    version:         BUILD_INFO.version
  });
}

/**
 * gc_format_run_stage — one stage of a multi-operation GC Format run
 * (gts-atpv.17). Backs the classic-menu dialog's progress UI, which calls it
 * with stageIndex 0, 1, 2… until stageIndex + 1 === totalStages.
 *
 * Dual-gated ('secretOrSignedAssertion', WEBAPP_ROUTE_TABLE above; widened
 * from WEBAPP_SECRET-only by gts-atpv.18): the add-on-side proxy call
 * (GcFormat.js's gcFmtDialogRunStage) carries `secret`, already verified by
 * the dispatcher before this handler runs; the WebApp-served configurator
 * page (static-portal/src/gcformat.html) carries `assertion` instead,
 * verified HERE via _resolveDocAccessTier exactly like
 * _handleGcFormatDocument does — see that handler's own comment for why this
 * is doc-scoped rather than the team/DocData model. Before gts-atpv.18 the
 * configurator page could not reach this route at all (a browser-held secret
 * is not a secret, ADR-0032) and instead called gc_format_document once per
 * stage directly, which meant every stage's own AC6 persistence overwrote the
 * previous stage's — the LAST stage's operations were left as the document's
 * whole recorded set. This route already passes the caller's WHOLE selection
 * as `saveOperations` (below), which is exactly the fix.
 *
 * The stage PLAN is computed here, not by the caller
 * (_gcFormatBuildRunStages, GcFormatRules.js), for the same pinning reason
 * gc_format_get_dialog_context exists: the ordering constraints between
 * operations (structure before format; format+report inseparable) are part of
 * the current build's knowledge, and neither caller may carry its own copy of
 * them — gts-atpv.18 retires static-portal/src/gcformat.html's mirrored copy
 * of buildRunStages in favor of this route's `stages` response field, the
 * same way the classic-menu dialog already does.
 *
 * Each stage is a separate call so the user sees progress and so no single
 * request has to carry every operation; the actual work is delegated to
 * _gcFormatExecute, the SAME core gc_format_document runs (no second copy of
 * the rule dispatch), which means each stage re-fetches the live document and
 * therefore sees what the previous stage persisted.
 *
 * Payload shape:  { secret|assertion, action: 'gc_format_run_stage', docId,
 *                    operations, stageIndex, range?, options? }
 * Response shape: { ok, docId, stageIndex, totalStages, stages, stage, result }
 *   `stages` — [{id,label}] for the whole plan, so the caller can draw every
 *              row up front from the first response.
 *   `result` — the gc_format_document response body for THIS stage's
 *              operations; its own `ok:false` is surfaced by the caller as a
 *              failed stage, distinct from this envelope's `ok:false` (a
 *              malformed request).
 *   Completion signal: GasLogger 'gcformat.complete' per stage, exactly as the
 *   single-call route emits — plus 'gcformat.stage' {docId, stageIndex,
 *   totalStages, stage, dryRun} for the run's own shape.
 */
function _handleGcFormatRunStage(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }

  var validation = _gcFormatValidateOperations(payload.operations);
  if (!validation.ok) {
    return _jsonResponse({ ok: false, error: validation.error });
  }

  // Browser-page callers (no secret) re-verify identity + doc-scoped EDIT
  // here, every call (R8) — no trust-on-first-use. Add-on-proxy callers
  // (secret present) already passed the dispatcher's WEBAPP_SECRET gate
  // above and skip this block entirely. Same check as
  // _handleGcFormatDocument (gts-atpv.16), doc-scoped rather than
  // team/DocData-scoped for the same reason.
  if (!payload.secret && payload.assertion) {
    var runStageIdentity = _getIdentity();
    var runStageResolved = _resolveDocAccessTier(payload.assertion, docId);
    if (!runStageResolved.verified || runStageResolved.tier !== 'EDIT') {
      var runStageOutcome = !runStageResolved.verified ? 'rejected-unverified' : 'rejected-doc-scope';
      GasLogger.log('gcformat.auth', {
        eu: runStageIdentity.eu, au: runStageResolved.email, docId: docId, outcome: runStageOutcome
      });
      GasLogger.flush();
      return _jsonResponse({ ok: false, error: 'unauthorized: ' + runStageOutcome });
    }
  }

  var stages = _gcFormatBuildRunStages(validation.list);
  if (!stages.length) {
    return _jsonResponse({ ok: false, error: 'operations produced no runnable stage' });
  }

  var stageIndex = Number(payload.stageIndex);
  if (!(stageIndex >= 0) || stageIndex >= stages.length || Math.floor(stageIndex) !== stageIndex) {
    return _jsonResponse({
      ok: false,
      error: 'stageIndex out of range: ' + payload.stageIndex + ' (plan has ' + stages.length + ' stage(s))'
    });
  }

  var stage  = stages[stageIndex];
  var dryRun = !!(payload.options && payload.options.dryRun);

  GasLogger.log('gcformat.stage', {
    docId:       docId,
    stageIndex:  stageIndex,
    totalStages: stages.length,
    stage:       stage.id,
    dryRun:      dryRun
  });

  // Re-validated rather than passed through: stage.ops is a SUBSET of the
  // caller's list, and _gcFormatExecute's contract is an already-validated
  // {set, list} pair. Cheap, and it keeps the "no unvalidated ids ever reach
  // the rule dispatch" rule true on this path too (AC1).
  var stageValidation = _gcFormatValidateOperations(stage.ops);

  var labels = [];
  for (var i = 0; i < stages.length; i++) labels.push({ id: stages[i].id, label: stages[i].label });

  return _jsonResponse({
    ok:          true,
    docId:       docId,
    stageIndex:  stageIndex,
    totalStages: stages.length,
    stages:      labels,
    stage:       { id: stage.id, label: stage.label, ops: stage.ops },
    // validation.list (the user's whole selection), not stage.ops, is what gets persisted
    // as this document's saved set — see _gcFormatExecute's saveOperations parameter.
    result:      _gcFormatExecute(docId, stageValidation, payload.range, payload.options, validation.list)
  });
}

/**
 * GC Format progress cache key + TTL (gts-v4d7). Keyed on the caller's opId (the same
 * correlation id _callWebAppProxy already threads through every add-on-bound call via
 * GasLogger.getParentOp()/getCurrentOp() — no new id scheme). TTL comfortably covers a
 * whole-document run at the observed ~26-30s/stage cost (contract's own measured numbers)
 * plus polling slack; CacheService.getScriptCache()'s own ceiling is 21600s (6h), so 600s is
 * nowhere near it.
 */
var _GC_FORMAT_PROGRESS_TTL_S = 600;
function _gcFormatProgressCacheKey(opId) { return 'gcFormatProgress:' + opId; }

/**
 * gc_format_run — WEBAPP_SECRET-gated, the WHOLE multi-operation GC Format run in ONE
 * invocation (gts-v4d7, collapsing the four-round-trip gc_format_run_stage flow the
 * classic-menu dialog used). Measured motivation: per-stage server time was FLAT at 26-30s
 * regardless of work done — the cost is per-invocation overhead + Docs.Documents.get(docId)
 * fetching the WHOLE document body every time, not the rule work itself — so four round trips
 * imposed a ~2-minute floor on any document and four independent chances to hit the GAS
 * echo-page transport failure gts-bl4e/gts-0mo0 already had to mitigate.
 *
 * ONE Docs.Documents.get for the whole run, shared across every internal stage
 * (_gcFormatBuildRunStages remains the SINGLE authority on ordering — this handler does not
 * re-decide it). Because there is now only one fetch, a later stage no longer sees an earlier
 * stage's persisted mutation via a fresh re-fetch the way gc_format_run_stage's per-call
 * Docs.Documents.get used to guarantee; the one rule that actually depends on that
 * (_gcFormatApplyLeadIns' "never bold a lead-in on a heading" check, rule 8a, reading a
 * namedStyleType _gcFormatApplyClassification's `structure` stage just decided) is handled by
 * having classification forward-propagate its own write into the shared in-memory snapshot
 * (_gcFormatApplyClassification, GcFormatRules.js) — audited: no other rule pair has this
 * dependency (strip's removal of direct textStyle.fontSize happens in the LATER `format`
 * stage, after `structure`'s own read of it already completed; cleanup's index-shifting
 * DeleteContentRangeRequest already runs last within `format`, unchanged).
 *
 * Per-rule progress (the second half of this bead): after each rule group's batchUpdate is
 * built (_gcFormatExecute's `onRuleApplied` callback), this handler publishes a JSON snapshot
 * to CacheService.getScriptCache() keyed by opId — `{opId, docId, stageIndex, totalStages,
 * stages, ruleProgress, operations, done, ok, error, failedStage}`. This does double duty
 * exactly as designed: live progress for whoever polls it, AND a durable record of which
 * rules actually applied if the invocation dies mid-run (Apps Script execution-time limit, an
 * uncaught exception, the user closing the dialog) — the LAST snapshot written before a crash
 * is still sitting in the cache with everything that finished. On a stage failure this handler
 * itself returns the same partial record in its response body (`applied`/`findings` populated
 * with everything that succeeded before the failing stage, not an all-or-nothing envelope) —
 * see the dialog's renderFailure, which must render "these rules completed, these did not"
 * rather than the old "Nothing was changed by this stage" message.
 *
 * How progress is READ (gts-v4d7 A1 finding — see the bead's own probe note): [FILLED IN
 * BELOW, keep in sync with GcFormat.js's poll wiring].
 *
 * Payload shape:  { secret, action: 'gc_format_run', docId, operations, range?, options?, opId? }
 * Response shape (success): the same {ok:true, docId, operations, applied, findings,
 *   resolvedRange, staleRange, version} contract §2 documents for gc_format_document, plus
 *   `stages` (the plan, for a client that wants to render the same stage list the old
 *   per-stage flow drew) and `opId` (so a caller that generated its own progress key can
 *   confirm it matches).
 * Response shape (failure, i.e. one internal stage's own ok:false): {ok:false, error,
 *   failedStage, stages, applied, findings, operations, opId} — the partial record above,
 *   never a bare {ok:false,error} the way a single-operation failure was allowed to be.
 */
function _handleGcFormatRun(payload) {
  var docId = payload.docId || '';
  if (!docId) {
    return _jsonResponse({ ok: false, error: 'docId required' });
  }

  var validation = _gcFormatValidateOperations(payload.operations);
  if (!validation.ok) {
    return _jsonResponse({ ok: false, error: validation.error });
  }

  var stages = _gcFormatBuildRunStages(validation.list);
  if (!stages.length) {
    return _jsonResponse({ ok: false, error: 'operations produced no runnable stage' });
  }

  var opId   = payload.opId || Utilities.getUuid();
  var dryRun = !!(payload.options && payload.options.dryRun);
  var cache  = CacheService.getScriptCache();
  var cacheKey = _gcFormatProgressCacheKey(opId);

  var labels = [];
  for (var i = 0; i < stages.length; i++) labels.push({ id: stages[i].id, label: stages[i].label });

  var mergedApplied  = {};
  var mergedFindings = [];
  var mergedOps      = [];

  function publish(stageIndex, done, failure) {
    var snapshot = {
      opId:        opId,
      docId:       docId,
      stageIndex:  stageIndex,
      totalStages: stages.length,
      stages:      labels,
      ruleProgress: mergedApplied,
      operations:  mergedOps,
      done:        !!done,
      ok:          !failure,
      error:       failure ? failure.error : undefined,
      failedStage: failure ? failure.stageId : undefined
    };
    try { cache.put(cacheKey, JSON.stringify(snapshot), _GC_FORMAT_PROGRESS_TTL_S); } catch (e) {
      // Best-effort — a cache outage must not fail the run itself, only its progress UI.
      GasLogger.logError('gcformat.error', e, { docId: docId, context: 'progress-publish' });
    }
  }

  publish(-1, false, null); // nothing run yet — lets an immediate first poll see a real record

  var doc;
  try {
    doc = Docs.Documents.get(docId);
  } catch (err) {
    GasLogger.logError('gcformat.error', err, { docId: docId });
    GasLogger.flush();
    var unreadableFailure = { error: 'document not readable: ' + err.message, stageId: null };
    publish(-1, true, unreadableFailure);
    return _jsonResponse({ ok: false, error: unreadableFailure.error, opId: opId });
  }

  var stageResult;
  for (var s = 0; s < stages.length; s++) {
    var stage           = stages[s];
    var stageValidation = _gcFormatValidateOperations(stage.ops);
    var isLastStage     = (s === stages.length - 1);

    GasLogger.log('gcformat.stage', {
      docId: docId, stageIndex: s, totalStages: stages.length, stage: stage.id, dryRun: dryRun
    });

    // gts-xe1w: this single gc_format_run call still loops internally, one
    // _gcFormatExecute per engine stage (same shared `doc` snapshot) -- an
    // explicit `options.docStatus === true` (the dialog's default-checked
    // "Update the Doc Format Status tab" row) would otherwise fire on EVERY
    // stage that reaches _gcFormatExecute's wantDocStatus check, rebuilding
    // the tab once per stage instead of once for the whole run. Pin it to
    // fire on the LAST stage only in that case. An explicit `false` and the
    // implicit (omitted) ops.format-only fallback both pass through
    // unchanged -- neither has this multi-fire risk, and callers that never
    // set options.docStatus (every pre-existing one) see no behavior change.
    var stageOptions = payload.options;
    if (stageOptions && stageOptions.docStatus === true) {
      stageOptions = Object.assign({}, stageOptions, { docStatus: isLastStage });
    }

    stageResult = _gcFormatExecute(
      docId, stageValidation, payload.range, stageOptions, validation.list,
      doc, // shared snapshot — one Docs.Documents.get for the whole run
      function (delta) {
        for (var k in delta) { if (Object.prototype.hasOwnProperty.call(delta, k)) mergedApplied[k] = delta[k]; }
        publish(s, false, null);
      },
      !isLastStage // skipSave — persist the AC6 selection once, after the last stage
    );

    if (stageResult.ok !== true) {
      var failure = { error: stageResult.error, stageId: stage.id };
      publish(s, true, failure);
      GasLogger.log('gcformat.run.partial_failure', {
        docId: docId, failedStage: stage.id, applied: mergedApplied, error: stageResult.error, opId: opId
      });
      GasLogger.flush();
      return _jsonResponse({
        ok:          false,
        error:       stageResult.error,
        docId:       docId,
        failedStage: stage.id,
        stages:      labels,
        applied:     mergedApplied,
        findings:    mergedFindings,
        operations:  mergedOps,
        opId:        opId
      });
    }

    var stageOps = stageResult.operations || stage.ops;
    for (var oi = 0; oi < stageOps.length; oi++) mergedOps.push(stageOps[oi]);
    mergedFindings = mergedFindings.concat(stageResult.findings || []);
    publish(s, isLastStage, null);
  }

  GasLogger.log('gcformat.run.complete', {
    docId: docId, operations: validation.list, applied: mergedApplied,
    findingCount: mergedFindings.length, opId: opId
  });
  GasLogger.flush();

  return _jsonResponse({
    ok:            true,
    docId:         docId,
    operations:    validation.list,
    applied:       mergedApplied,
    findings:      mergedFindings,
    stages:        labels,
    resolvedRange: stageResult.resolvedRange,
    staleRange:    stageResult.staleRange,
    version:       BUILD_INFO.version,
    opId:          opId
  });
}

/**
 * gc_format_get_context — signed-assertion-gated read backing the GC Format
 * configurator page (static-portal/src/gcformat.html, gts-atpv.14). Tier is
 * resolved doc-scoped (gts-atpv.16, _resolveDocAccessTier) -- NOT via the
 * team/DocData model _handleGetDocumentActions (DocView.js) uses: a GC
 * Format document has no relationship to the Action-Item team/folder
 * concept, and that model fails closed on any docId never synced into
 * DocData even when the caller has ordinary Drive EDIT on the document
 * itself. Re-verifies the caller's tier fresh on every call (R8), and never
 * leaks document content -- only the metadata the page needs to render (doc
 * name, current tier, previously saved operations). VIEW tier is enough to
 * load the page (so a viewer can see what would run); EDIT tier is enforced
 * separately, inside gc_format_document itself, when the page actually
 * submits.
 *
 * `operations` (gts-atpv.17) is the same _GC_FORMAT_OPERATION_CATALOG the
 * classic-menu dialog reads via gc_format_get_dialog_context. The page used to
 * carry its own hand-maintained copy of the labels/descriptions with a comment
 * asking the next editor to keep it in sync with the server enum; serving it
 * from here instead means a new operation is one server-side catalog entry and
 * no client edit at all. Returned regardless of tier — it is the public shape
 * of the capability, not document-derived content.
 *
 * Payload shape:  { assertion, action: 'gc_format_get_context', docId }
 * Response shape: { ok, docId, tier, docName, docUrl, operations, pickerRows, pickerGroups,
 *                    ruleLabels, savedOperations }
 *   `pickerRows`/`pickerGroups`/`ruleLabels` — (gts-atpv.28) same outcome-grouped picker
 *   catalog served to the classic-menu dialog (gc_format_get_dialog_context) — see that
 *   route's docstring for field shapes. Kept identical between the two surfaces so a new row
 *   is one server-side edit (GcFormatRules.js), never a per-surface one (ADR-0032).
 */
function _handleGcFormatGetContext(payload) {
  var assertion = payload.assertion || '';
  var docId     = payload.docId     || '';

  var docDataRow = docId ? _readDocDataRow(_openActionSheetSpreadsheet(), docId) : null;
  var resolved    = _resolveDocAccessTier(assertion, docId);

  GasLogger.log('gcformat.context', { sub: resolved.sub, tier: resolved.tier, docId: docId });
  GasLogger.flush();

  return _jsonResponse({
    ok:              true,
    docId:           docId,
    tier:            resolved.tier,
    docName:         docDataRow ? (docDataRow.docName || '') : '',
    docUrl:          docId ? ('https://docs.google.com/document/d/' + encodeURIComponent(docId) + '/edit') : '',
    operations:      _GC_FORMAT_OPERATION_CATALOG,
    pickerRows:      _GC_FORMAT_PICKER_ROWS,
    pickerGroups:    _GC_FORMAT_PICKER_GROUPS,
    ruleLabels:      _GC_FORMAT_RULE_LABELS,
    savedOperations: resolved.tier !== 'NONE' ? _gcFormatLoadSavedOperations(docId) : []
  }, 200);
}

/**
 * Marks all Actions rows whose Document formula references any of docIds as
 * 'Doc Not Found' in the Sync Status column. One sheet read + one batched
 * write regardless of how many docIds are passed (gts-kkm7.1) — a
 * syncAll() sweep that finds N missing docs sends them all in a single call
 * instead of N separate ones, each of which used to re-read the whole Actions
 * sheet and write matched rows one cell at a time.
 *
 * Payload shape: { secret, action: 'mark_doc_not_found', docIds: string[] }
 */
function _handleMarkDocNotFound(payload) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found', marked: 0 });
  }

  var docIds  = payload.docIds || (payload.docId ? [payload.docId] : []);
  var lastRow = actionsSheet.getLastRow();
  if (docIds.length === 0) {
    return _jsonResponse({ marked: 0 });
  }

  // gts-avvl: no early return when Actions has zero data rows. A tracked doc
  // can have a DocData row and no Actions rows at all (registered by the Team
  // Portal scan-and-track flow, or simply containing no floating actions --
  // ADR-0031 amendment 2026-09-01), and the DocData mirror below is the ONLY
  // thing that ever stamps "Doc Not Found" on such a row. Returning here left
  // that class permanently unmarked, and therefore -- once eviction is
  // correctly gated on "Doc Not Found" again -- permanently un-evictable.
  var numRows       = lastRow >= 2 ? lastRow - 1 : 0;
  var formulasCol7  = numRows > 0
    ? actionsSheet.getRange(2, _ACOL.document_formula, numRows, 1).getFormulas()
    : [];
  var syncStatusCol = numRows > 0
    ? actionsSheet.getRange(2, _ACOL.sync_status, numRows, 1).getValues()
    : [];

  // One pass over the sheet's in-memory snapshot to find every row matching
  // any docId, instead of repeating the scan once per docId.
  var statusA1s     = [];
  var modifiedA1s    = [];
  var markedByDocId = {};
  for (var i = 0; i < formulasCol7.length; i++) {
    var formula = formulasCol7[i][0] || '';
    var matchedDocId = null;
    for (var di = 0; di < docIds.length; di++) {
      if (formula.indexOf(docIds[di]) !== -1) { matchedDocId = docIds[di]; break; }
    }
    if (!matchedDocId) continue;
    if (syncStatusCol[i][0] === 'Doc Not Found') continue;
    var rowNum = i + 2;
    statusA1s.push(actionsSheet.getRange(rowNum, _ACOL.sync_status).getA1Notation());
    modifiedA1s.push(actionsSheet.getRange(rowNum, _ACOL.modified_date).getA1Notation());
    markedByDocId[matchedDocId] = (markedByDocId[matchedDocId] || 0) + 1;
  }

  var totalMarked   = statusA1s.length;
  var _mdnfMirrored = 0;

  WriteGuard.wrapPersistent(function () {
    // Stamp the same detection-time timestamp on every row across every docId
    // in this batch so they age out of ArchiveManager's 24h Doc Not Found
    // threshold together, not independently (gts-4tnr) — a doc going
    // missing is a per-doc event, not a per-row one. Only stamp on the actual
    // transition into Doc Not Found: syncAll() already keeps a permanently-
    // missing docId out of this path on later sweeps (its own
    // alreadyDocNotFound skip-list), but syncDocument() is also called
    // directly from doc-context entry points (Document Sync menu item,
    // sidebar Sync button — MenuHandler.js, WorkspaceAddonCard.js) with no
    // such guard.
    // Without this check, re-confirming an already-marked row on every direct
    // re-sync would keep resetting Date Modified to now, so the 24h grace
    // period would never actually elapse for a persistently missing doc
    // someone keeps clicking Sync on — and it would violate the "Date
    // Modified only changes on a real content change" invariant, since "still
    // missing" isn't one.
    //
    // getRangeList(...).setValue(...) writes the same value to every listed
    // (possibly non-contiguous) cell in one call — this is what collapses the
    // old per-row setValue() loop into a single write per column.
    if (totalMarked > 0) {
      var now = new Date();
      actionsSheet.getRangeList(statusA1s).setValue('Doc Not Found');
      actionsSheet.getRangeList(modifiedA1s).setValue(now);
    }

    // Mirror the Doc Not Found status to DocData (gts-zc21) for every
    // affected docId, preserving any existing Team Id / counts so the row
    // stays a consistent record of the document even after it becomes
    // unreachable. Still one upsert per docId (a sheet op, not a network
    // round trip) — only the Actions-sheet read/write collapsed above.
    //
    // gts-avvl: the mirror is driven by the REQUESTED docIds, not by
    // markedByDocId (which only ever contains docIds that had at least one
    // Actions row to stamp). A tracked doc with zero Actions rows is exactly
    // the case that never reached this loop, so its DocData row never learned
    // the document was gone -- and, once eviction is correctly gated on
    // "Doc Not Found" again, would never become evictable. It is mirrored only
    // when a DocData row already exists: a docId with neither Actions nor
    // DocData rows is unknown to this spreadsheet, and marking it would
    // fabricate a registry row for a document nothing tracks (gts-qkev AC3 --
    // swept, not fabricated).
    for (var mi2 = 0; mi2 < docIds.length; mi2++) {
      var dk = docIds[mi2];
      var existingDocDataRow = _readDocDataRow(ss, dk);
      if (!existingDocDataRow && !markedByDocId[dk]) continue;
      _getOrUpsertDocDataRow(
        ss, dk,
        existingDocDataRow ? existingDocDataRow.docName : '',
        existingDocDataRow ? existingDocDataRow.lastSyncTime : new Date(),
        existingDocDataRow ? existingDocDataRow.teamId : '',
        'Doc Not Found',
        existingDocDataRow ? existingDocDataRow.actionCount : 0,
        existingDocDataRow ? existingDocDataRow.resolvedCount : 0
      );
      _mdnfMirrored++;
    }
  });

  // Log aggregate counts only, not markedByDocId itself (still returned below,
  // full detail, to the HTTP caller) -- a dict keyed by docId would mint a new
  // Axiom column per document ever seen, unbounded (gts-pfyx follow-up).
  GasLogger.log('sync.docNotFound.confirmed', {
    msg: 'Doc not found', docIds: docIds, uniqueDocsMarked: Object.keys(markedByDocId).length,
    totalMarked: totalMarked, docDataMirrored: _mdnfMirrored
  });
  return _jsonResponse({ marked: totalMarked, markedByDocId: markedByDocId });
}

/**
 * Permanently deletes the ActionSheet row whose globalId matches
 * payload.globalId.  Called by sidebarDeleteAction after the doc-side
 * paragraph has been removed.
 *
 * Payload shape:
 *   { secret, action: 'delete_action_row', globalId }
 *
 * Response shape:
 *   { deleted: 0|1 }
 */
function _handleDeleteActionRow(payload) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found', deleted: 0 });
  }

  var globalId = payload.globalId || '';
  if (!globalId) {
    return _jsonResponse({ error: 'globalId required', deleted: 0 });
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var entry       = existingMap[globalId];
  if (!entry) {
    return _jsonResponse({ deleted: 0 });
  }

  WriteGuard.wrapPersistent(function () {
    actionsSheet.deleteRow(entry.rowIndex);
  });

  GasLogger.log('sidebar.delete.row', { globalId: globalId, rowIndex: entry.rowIndex });
  return _jsonResponse({ deleted: 1 });
}

/**
 * Updates Status and Date Modified for a single ActionSheet row, identified by
 * globalId.  Also clears Sync Status so a stale 'Dirty' flag cannot cause
 * the next bidirectional sync to overwrite the change.
 *
 * Called by sidebarSetStatus instead of the full syncDocument — avoids the
 * sheet-wins revert bug and is ~10× faster (no doc scan, no full sheet scan).
 *
 * Payload shape:
 *   { secret, action: 'patch_action_status', globalId, newStatus }
 *
 * Response shape:
 *   { patched: 0|1 }
 */
function _handlePatchActionStatus(payload) {
  var globalId  = payload.globalId  || '';
  var newStatus = payload.newStatus || '';

  var result = _patchActionStatusCore(globalId, newStatus);
  if (!result.ok) {
    return _jsonResponse({ error: result.error, patched: 0 });
  }
  if (!result.found) {
    return _jsonResponse({ patched: 0 });
  }

  GasLogger.log('sidebar.status.patched', { globalId: globalId, newStatus: newStatus, row: result.rowIndex });
  return _jsonResponse({ patched: 1 });
}

/**
 * Core mutation behind patch_action_status (sidebar fast path) and
 * gts-79dw.4.14's GIS-tier-gated team_patch_status -- factored out so both
 * routes write Status/Date-Modified/cleared-Sync-Status via the SAME path
 * (plan §11 reuse constraint) instead of team_patch_status re-implementing
 * the status write. Callers are responsible for their OWN authorization gate
 * before calling this -- it performs the write unconditionally once a row is
 * found.
 *
 * @param {string} globalId
 * @param {string} newStatus
 * @returns {{ok:boolean, error?:string, found?:boolean, rowIndex?:number}}
 */
function _patchActionStatusCore(globalId, newStatus) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return { ok: false, error: 'Actions sheet not found' };
  }
  if (!globalId || !newStatus) {
    return { ok: false, error: 'globalId and newStatus required' };
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var entry       = existingMap[globalId];
  if (!entry) {
    return { ok: true, found: false };
  }

  var now = new Date();
  WriteGuard.wrapPersistent(function () {
    actionsSheet.getRange(entry.rowIndex, _ACOL.status).setValue(newStatus);
    actionsSheet.getRange(entry.rowIndex, _ACOL.modified_date).setValue(now);
    actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('');
  });

  return { ok: true, found: true, rowIndex: entry.rowIndex };
}

// ---------------------------------------------------------------------------
// list_importable_actions handler  (production route, WEBAPP_SECRET-gated,
// gts-eore — EPIC-D AC-1 import list)
// ---------------------------------------------------------------------------

/**
 * Lists OPEN actions from documents OTHER than docId that share docId's
 * Team Id, for the Import tab's read+render (AC-1). Read-only.
 *
 * Reuse (per epic-d-e-reuse-inventory): Team Id resolution via
 * _readDocDataRow's docId -> DocData join; assertTeamAccess(teamId, ss) as
 * the security gate (TeamNotFound:/TeamAccessDenied: -> zero rows, never a
 * leak); isResolved(status) for the open-actions filter.
 *
 * Excludes rows whose source is gone (gts-wdh0): an ActionSheet row
 * with sync_status 'Deleted' (action removed from its doc) or 'Doc Not
 * Found', or whose source doc's DocData row has sync_status 'Deleted'/'Doc
 * Not Found' (doc trashed/inaccessible).
 *
 * Response rows are pre-sorted by doc_name ASC then AI-N ASC so callers/tests
 * can assert order, though the renderer groups/sorts again regardless
 * (epic-d-import-contract-seams).
 *
 * Payload: { action:'list_importable_actions', docId, secret, clientVersion, caller }
 * Response: { ok:true, teamId, rows:[ {global_id, action_id, action_text,
 *   assignee_email, assignee_name, status, doc_id, doc_name, doc_url,
 *   created_date(ISO)} ] }
 */
function _handleListImportableActions(payload) {
  var data = _listImportableActionsData(payload.docId || '');
  GasLogger.flush();
  return _jsonResponse({ ok: true, teamId: data.teamId, rows: data.rows });
}

/**
 * Core row-building for list_importable_actions (gts-8qe5) — extracted
 * so the import_selected_for_test route can re-derive the same team-scoped
 * importable rows without going through a second HTTP round trip / response
 * wrapper.
 *
 * Since gts-79dw.4.11 slice 1 this is a thin gate-plus-delegate wrapper over
 * _readTeamActions: it resolves docId -> teamId, applies assertTeamAccess as
 * the security gate, and asks the shared reader for open actions from other
 * documents in the same team, projected to the frozen
 * list_importable_actions row schema. Behaviour is unchanged.
 *
 * @param {string} docId
 * @returns {{teamId: string, rows: Array<Object>}}
 */
function _listImportableActionsData(docId) {
  var ss = _openActionSheetSpreadsheet();

  var teamId = _resolveTeamIdForDoc(ss, docId);
  if (!teamId) {
    return { teamId: teamId, rows: [] };
  }

  try {
    assertTeamAccess(teamId, ss);
  } catch (e) {
    GasLogger.log('importList.access_denied', { docId: docId, teamId: teamId, err: e.message });
    return { teamId: teamId, rows: [] };
  }

  var rows = _readTeamActions(teamId, {
    statusFilter:  'open',
    excludeDocId:  docId,
    fields:        IMPORTABLE_ACTION_FIELDS,
    ss:            ss
  });

  var docIds = {};
  for (var j = 0; j < rows.length; j++) docIds[rows[j].doc_id] = true;

  GasLogger.log('importList.done', { teamId: teamId, count: rows.length, docCount: Object.keys(docIds).length });
  return { teamId: teamId, rows: rows };
}

// ---------------------------------------------------------------------------
// _readTeamActions — the one team-scoped action reader (gts-79dw.4.11)
// ---------------------------------------------------------------------------

/**
 * Every field _readTeamActions can emit, in canonical order. A caller that
 * needs a narrower/frozen projection passes a subset as opts.fields.
 */
var TEAM_ACTION_FIELDS = Object.freeze([
  'global_id', 'action_id', 'action_text', 'assignee_email', 'assignee_name',
  // status is the literal the user typed; the three status_* fields are
  // getStatusDisplay()'s answer for it (SyncManager.js). They travel with the
  // row so a surface never re-derives the bucketing — see gts-79dw.4.7.
  'status', 'status_bucket', 'status_resolved', 'status_icon',
  'doc_id', 'doc_name', 'doc_url', 'created_date', 'modified_date'
]);

/**
 * team_id is deliberately NOT in TEAM_ACTION_FIELDS (gts-zm8w) — every
 * existing caller's frozen projection (TEAM_ACTION_FIELDS,
 * IMPORTABLE_ACTION_FIELDS) is unaffected. Only the multi-team
 * ('list_team_actions' teamId:'ALL') caller opts into this wider field to
 * label which team each aggregated row belongs to.
 */
var TEAM_ACTION_FIELDS_WITH_TEAM = Object.freeze(TEAM_ACTION_FIELDS.concat(['team_id']));

/**
 * The frozen list_importable_actions row projection (ContractSchema.js
 * messages.list_importable_actions). Kept explicit so a new field added to
 * TEAM_ACTION_FIELDS cannot silently widen that contract.
 */
var IMPORTABLE_ACTION_FIELDS = Object.freeze([
  'global_id', 'action_id', 'action_text', 'assignee_email', 'assignee_name',
  'status', 'doc_id', 'doc_name', 'doc_url', 'created_date'
]);

/** Default age limit, in days, on resolved rows returned by 'closed'/'all'. */
var TEAM_ACTIONS_DEFAULT_WINDOW_DAYS = 60;

/**
 * Resolves a document's Team Id via its DocData row. '' when the document is
 * untracked or has no team.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} docId
 * @returns {string}
 */
function _resolveTeamIdForDoc(ss, docId) {
  var docDataRow = docId ? _readDocDataRow(ss, docId) : null;
  return docDataRow ? (docDataRow.teamId || '') : '';
}

/**
 * Reads every Actions-sheet row belonging to a document in teamId's scope.
 * Read-only, and deliberately UNGATED — authorization is the caller's job
 * (assertTeamAccess for the add-on routes, the GIS access tier for the
 * portal), because the two surfaces authorize differently over the same data.
 *
 * Always excluded, on every filter:
 *   - action rows whose sync_status is 'Deleted' or 'Doc Not Found'
 *     (the action is gone from its document)
 *   - actions whose source document's DocData row is 'Deleted' or
 *     'Doc Not Found' (the document itself is trashed/inaccessible) — R13b
 *
 * opts:
 *   statusFilter  'open' (default, excludes isResolved() rows) | 'closed'
 *                 (only resolved rows) | 'all' (both). Resolved rows are
 *                 additionally limited to those modified within windowDays.
 *   windowDays    age limit on resolved rows; default
 *                 TEAM_ACTIONS_DEFAULT_WINDOW_DAYS.
 *   excludeDocId  omit rows sourced from this document.
 *   assigneeEmail omit rows not assigned to this address (case-insensitive).
 *   fields        subset of TEAM_ACTION_FIELDS to project; default all.
 *   ss            already-open spreadsheet to read from; opened if absent.
 *   teamIds       (gts-zm8w) array of teamIds to match instead of the single
 *                 positional `teamId` -- used by the 'ALL teams' aggregate
 *                 view (list_team_actions, teamId:'ALL') to return every
 *                 visible team's actions from ONE full-sheet scan rather than
 *                 one scan per team. When present and non-empty, `teamId` is
 *                 ignored for matching purposes (pass null/''). Each returned
 *                 row's `team_id` names which team it belongs to -- only
 *                 emitted when explicitly requested via opts.fields (e.g.
 *                 TEAM_ACTION_FIELDS_WITH_TEAM); existing single-team callers
 *                 are unaffected.
 *
 * Rows are sorted by doc_name ASC then AI-N ASC.
 *
 * @param {string} teamId
 * @param {Object} [opts]
 * @returns {Array<Object>}
 */
function _readTeamActions(teamId, opts) {
  opts = opts || {};
  if (!teamId && !(opts.teamIds && opts.teamIds.length)) return [];

  var statusFilter  = opts.statusFilter || 'open';
  var windowDays    = Number(opts.windowDays) > 0 ? Number(opts.windowDays)
                                                  : TEAM_ACTIONS_DEFAULT_WINDOW_DAYS;
  var excludeDocId  = opts.excludeDocId || '';
  var assigneeEmail = (opts.assigneeEmail || '').toLowerCase();
  var fields        = opts.fields || TEAM_ACTION_FIELDS;
  var ss            = opts.ss || _openActionSheetSpreadsheet();
  var teamIdSet     = null;
  if (opts.teamIds && opts.teamIds.length) {
    teamIdSet = {};
    for (var ti = 0; ti < opts.teamIds.length; ti++) teamIdSet[opts.teamIds[ti]] = true;
  }

  // Snapshot the window cutoff before the (corpus-size-scaling, gts-kkm7)
  // DocData/Actions reads below, not after — those getValues() calls can
  // take multiple seconds against a large TEST corpus, and computing the
  // cutoff post-read pushes it later than "now" was when the caller's
  // request actually landed, silently narrowing the retention window.
  var cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;

  var docDataByFileId = {};
  var docDataRows = _readDocDataRows(ss);
  for (var d = 0; d < docDataRows.length; d++) {
    docDataByFileId[docDataRows[d].fileId] = docDataRows[d];
  }

  var actionsSheet = ss.getSheetByName('Actions');
  var lastRow = actionsSheet ? actionsSheet.getLastRow() : 0;
  if (!actionsSheet || lastRow < 2) return [];

  var data = actionsSheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.length).getValues();
  var rows = [];

  for (var i = 0; i < data.length; i++) {
    var row = data[i];

    var rowSyncStatus = row[_ACOL.sync_status - 1] || '';
    if (rowSyncStatus === 'Deleted' || rowSyncStatus === 'Doc Not Found') continue;

    var fileId = row[_ACOL.file_id - 1] || '';
    if (!fileId || fileId === excludeDocId) continue;

    var docData = docDataByFileId[fileId];
    if (!docData) continue;
    if (teamIdSet ? !teamIdSet[docData.teamId] : docData.teamId !== teamId) continue;
    if (docData.syncStatus === 'Deleted' || docData.syncStatus === 'Doc Not Found') continue;

    if (assigneeEmail &&
        String(row[_ACOL.assignee_email - 1] || '').toLowerCase() !== assigneeEmail) continue;

    var status = row[_ACOL.status - 1] || '';
    var modifiedRaw = row[_ACOL.modified_date - 1];
    if (isResolved(status)) {
      if (statusFilter === 'open') continue;
      var modifiedMs = modifiedRaw instanceof Date ? modifiedRaw.getTime() : -1;
      if (modifiedMs < cutoffMs) continue;
    } else if (statusFilter === 'closed') {
      continue;
    }

    var createdRaw = row[_ACOL.created_date - 1];
    var display    = getStatusDisplay(status);
    rows.push({
      global_id:      row[_ACOL.global_id      - 1] || '',
      action_id:      row[_ACOL.action_id      - 1] || '',
      action_text:    row[_ACOL.action_text    - 1] || '',
      assignee_email: row[_ACOL.assignee_email - 1] || '',
      assignee_name:  row[_ACOL.assignee_name  - 1] || '',
      status:         status,
      status_bucket:  display.bucket,
      status_resolved: display.resolved,
      status_icon:    display.icon,
      doc_id:         fileId,
      doc_name:       docData.docName || '',
      doc_url:        'https://docs.google.com/document/d/' + fileId + '/edit',
      team_id:        docData.teamId || '',
      created_date:   createdRaw  instanceof Date ? createdRaw.toISOString()  : (createdRaw  || ''),
      modified_date:  modifiedRaw instanceof Date ? modifiedRaw.toISOString() : (modifiedRaw || '')
    });
  }

  // Sort before projecting — the sort keys are not necessarily in `fields`.
  rows.sort(function (a, b) {
    if (a.doc_name !== b.doc_name) return a.doc_name < b.doc_name ? -1 : 1;
    return parseGlobalId(a.global_id).N - parseGlobalId(b.global_id).N;
  });

  return rows.map(function (row) { return _projectFields(row, fields); });
}

/**
 * Returns a copy of row carrying only `fields`, in `fields` order.
 *
 * @param {Object} row
 * @param {Array<string>} fields
 * @returns {Object}
 */
function _projectFields(row, fields) {
  var projected = {};
  for (var f = 0; f < fields.length; f++) {
    projected[fields[f]] = row[fields[f]];
  }
  return projected;
}

// ---------------------------------------------------------------------------
// import_selected_for_test handler  (testToken-gated, gts-8qe5 —
// interactive-test-entry-point, EPIC gts-pw5x)
// ---------------------------------------------------------------------------

/**
 * Drives _importSelectedRows (the same AC-2/AC-3 core as _submitImport) with
 * an explicit globalIds selection, inserting new floating actions at the end
 * of testDocId's body instead of at a CardService cursor. Unblocks
 * gts-4gsx: the Import tab's CHECK_BOX SelectionInput cannot be driven
 * via Playwright (clicking the widget toggles the underlying <input>'s
 * checked state, but the add-on host iframe's form-state bridge to
 * e.formInputs does not pick it up).
 *
 * Payload shape: { action: 'import_selected_for_test', testToken, testDocId, globalIds }
 * Response shape: { ok: true, inserted, baseN } | { error }
 */
function _handleImportSelectedForTest(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId     = payload.testDocId || '';
  var globalIds = payload.globalIds || [];
  if (!docId) {
    return _jsonResponse({ error: 'testDocId required for import_selected_for_test' });
  }
  if (globalIds.length === 0) {
    return _jsonResponse({ ok: true, inserted: 0, baseN: null });
  }

  var listData    = _listImportableActionsData(docId);
  var selectedSet = {};
  for (var s = 0; s < globalIds.length; s++) selectedSet[globalIds[s]] = true;
  var importRows = (listData.rows || []).filter(function (row) {
    return selectedSet[row.global_id];
  });

  if (importRows.length === 0) {
    GasLogger.flush();
    return _jsonResponse({ ok: true, inserted: 0, baseN: null });
  }

  var doc   = withGasRetry('WebApp._handleImportSelectedForTest:DocumentApp.openById',
    function () { return DocumentApp.openById(docId); });
  var token = ScriptApp.getOAuthToken();

  var indexResult = _resolveEndIndex(docId, token);
  if (indexResult.index === null) {
    GasLogger.flush();
    return _jsonResponse({ error: indexResult.error });
  }

  var result = _importSelectedRows(doc, docId, token, indexResult.index, importRows);
  GasLogger.flush();
  if (!result.ok) {
    return _jsonResponse({ error: result.error });
  }
  return _jsonResponse({ ok: true, inserted: result.inserted, baseN: result.baseN });
}

// ---------------------------------------------------------------------------
// forward_action_rows handler  (production route, WEBAPP_SECRET-gated,
// gts-st24 — EPIC-D AC-3 forward source actions)
// ---------------------------------------------------------------------------

/**
 * Marks each SOURCE action (addressed by global_id, like patch_action_status)
 * as Forwarded — it leaves the open/import pool ('forwarded' is already a
 * isDelegated word, so isResolved() treats it as resolved with no further
 * change needed) and records where it went.
 *
 * Per row: Status = 'Forwarded'; append ' [Forward:<targetDocName> ACT-<n>]'
 * (the new action's actual token — ACT-<n> canonical per gts-mmyc, or legacy
 * AI-<n> if the target doc's globalId assignment predates centralization)
 * to the Action text (newAiToken parsed from newGlobalId); sync_status =
 * 'Dirty' so the source document reflects 'Forwarded' on the next
 * sync_action_rows. The Dirty stamp is written in the same WriteGuard batch
 * as the other field writes (gts-wdh0) rather than via a separate
 * post-loop _remarkRowDirty pass, so an error between the two passes can't
 * leave a forwarded row un-flagged.
 *
 * Rows already resolved (e.g. status already 'Forwarded' — a duplicate
 * forward from a stale Import-tab selection or a repeated sourceGlobalId in
 * the same payload) are skipped and omitted from the response's `forwarded`
 * list (gts-wdh0) — re-forwarding would append a second
 * '[Forward:...]' suffix to the action text.
 *
 * Payload shape (ContractSchema.js messages.forward_action_rows):
 *   { secret, action: 'forward_action_rows',
 *     forwards: [ { sourceGlobalId, newGlobalId } ], targetDocName }
 *
 * Response shape:
 *   { ok: true, forwarded: [sourceGlobalId, ...] }
 */
function _handleForwardActionRows(payload) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found', forwarded: [] });
  }

  var forwards      = payload.forwards      || [];
  var targetDocName = payload.targetDocName || '';
  if (forwards.length === 0) {
    return _jsonResponse({ ok: true, forwarded: [] });
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var now         = new Date();
  var forwarded   = [];
  var seen        = {};

  WriteGuard.wrapPersistent(function () {
    for (var i = 0; i < forwards.length; i++) {
      var f      = forwards[i];
      var entry  = existingMap[f.sourceGlobalId];
      if (!entry) continue;
      if (seen[f.sourceGlobalId]) continue;       // duplicate within this payload
      if (isResolved(entry.status)) continue;     // already forwarded/resolved — no re-forward
      seen[f.sourceGlobalId] = true;

      var newAiToken = parseGlobalId(f.newGlobalId).actionId; // e.g. 'ACT-N' or legacy 'AI-N'
      var newText    = entry.action + ' [Forward:' + targetDocName + ' ' + newAiToken + ']';

      actionsSheet.getRange(entry.rowIndex, _ACOL.action_text).setValue(newText);
      actionsSheet.getRange(entry.rowIndex, _ACOL.status).setValue('Forwarded');
      actionsSheet.getRange(entry.rowIndex, _ACOL.modified_date).setValue(now);
      actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('Dirty');
      forwarded.push(f.sourceGlobalId);
    }
  });

  // Cross-execution read visibility (same pattern as _syncTeamScope's
  // SpreadsheetApp.flush() — SyncManager.js): the test harness's next
  // find_sheet_actions runs as a separate doPost execution and would not
  // otherwise see these writes.
  SpreadsheetApp.flush();

  GasLogger.log('forwardRows.done', { count: forwarded.length });
  GasLogger.flush();
  return _jsonResponse({ ok: true, forwarded: forwarded });
}

// ---------------------------------------------------------------------------
// edit_action_row handler  (testRouteNames — testToken-gated, bead .9)
// ---------------------------------------------------------------------------

/**
 * Simulates a user editing one or more ActionSheet fields over the API path.
 * Addressed by globalId (§16.11 #3). Replicates onActionSheetEdit's Dirty +
 * Date-Modified stamp because doPost writes run as the deployer in a separate
 * execution and do not fire the installable trigger (§16.11 #2; §Programmatic
 * Write Suppression). The row's Sync Status = 'Dirty' makes it sheet-wins on
 * the next sync_action_rows call.
 *
 * Payload shape (ContractSchema.js messages.edit_action_row):
 *   { action: 'edit_action_row', testToken, global_id,
 *     fields: { assignee_email?, assignee_name?, action_text?, status? } }
 *
 * Response shape:
 *   { ok: true, global_id, row: <SheetAction fields> }
 */
function _handleEditActionRow(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var globalId = payload.global_id || '';
  var fields   = payload.fields    || {};

  var result = _editActionRowCore(globalId, fields);

  // Logged as globalId (camelCase), matching every other call site's Axiom
  // field name -- payload.global_id (snake_case) is this route's own wire
  // contract, unrelated and untouched; the divergence otherwise mints a
  // duplicate near-identical column (gts-pfyx follow-up).
  if (result.ok) {
    GasLogger.log('test.edit_action_row', { globalId: globalId, fields: Object.keys(fields) });
  }
  GasLogger.flush();
  return _jsonResponse(result);
}

/**
 * Core mutation behind edit_action_row (bead .9) and gts-79dw.4.14's
 * GIS-tier-gated team_edit_action -- factored out so both routes replicate
 * onActionSheetEdit's Dirty + Date-Modified stamp via the SAME write path
 * rather than each route re-implementing it (plan §11 reuse constraint).
 * Callers are responsible for their OWN authorization gate before calling
 * this -- it performs the write unconditionally once a row is found.
 *
 * @param {string} globalId
 * @param {Object} fields { assignee_email?, assignee_name?, action_text?, status? }
 * @returns {{ok:boolean, global_id?:string, error?:string, row?:Object}}
 *   Same shape edit_action_row's HTTP response has always returned.
 */
function _editActionRowCore(globalId, fields) {
  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return { ok: false, error: 'Actions sheet not found' };
  }
  if (!globalId) {
    return { ok: false, error: 'global_id required' };
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var entry       = existingMap[globalId];
  if (!entry) {
    return { ok: false, error: 'row not found', global_id: globalId };
  }

  var now    = new Date();
  var rowIdx = entry.rowIndex;

  WriteGuard.wrapPersistent(function () {
    if (fields.assignee_email !== undefined) {
      actionsSheet.getRange(rowIdx, _ACOL.assignee_email).setValue(fields.assignee_email);
    }
    if (fields.assignee_name !== undefined) {
      actionsSheet.getRange(rowIdx, _ACOL.assignee_name).setValue(fields.assignee_name);
    }
    if (fields.action_text !== undefined) {
      actionsSheet.getRange(rowIdx, _ACOL.action_text).setValue(fields.action_text);
    }
    if (fields.status !== undefined) {
      actionsSheet.getRange(rowIdx, _ACOL.status).setValue(fields.status);
    }
    // Replicate onActionSheetEdit: stamp Date Modified + Sync Status = 'Dirty'.
    actionsSheet.getRange(rowIdx, _ACOL.modified_date).setValue(now);
    actionsSheet.getRange(rowIdx, _ACOL.sync_status).setValue('Dirty');
  });

  // Re-read the row to return authoritative post-write state.
  var updated = _loadExistingRowsByGlobalId(actionsSheet)[globalId] || {};
  return {
    ok:        true,
    global_id: globalId,
    row: {
      global_id:      globalId,
      action_id:      updated.id            || '',
      assignee_email: updated.assigneeEmail || '',
      assignee_name:  updated.assigneeName  || '',
      action_text:    updated.action        || '',
      status:         updated.status        || '',
      modified_date:  updated.dateModified  ? updated.dateModified.toISOString() : '',
      sync_status:    updated.syncStatus    || ''
    }
  };
}

// ---------------------------------------------------------------------------
// dump_doc_paragraphs handler  (testRouteNames — testToken-gated)
// ---------------------------------------------------------------------------

/**
 * Read-only structural dump of a document's body: one entry per structural
 * element with its index range, list/bullet status, and text. Strictly a
 * Docs API GET — mutates nothing.
 *
 * Exists to diagnose paragraph-boundary defects (an action merging with the
 * following paragraph or list item after a flush), where the question is
 * exactly which index range a rewrite spanned and whether a paragraph's
 * trailing newline survived. `verify_chip_integrity` answers "are the chips
 * right"; this answers "what is the document's shape".
 *
 * Payload: { action:'dump_doc_paragraphs', testToken, docId }
 * Response: { ok, docId, elements:[{i, start, end, isListItem, nestingLevel,
 *   text}] }
 */
function _handleDumpDocParagraphs(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required', elements: [] });

  var pElems = 'paragraph(bullet,elements(startIndex,endIndex,textRun/content))';
  var fields = 'body.content(startIndex,endIndex,' + pElems +
    ',table/tableRows/tableCells/content(startIndex,endIndex,' + pElems + '))';
  var resp = UrlFetchApp.fetch(
    'https://docs.googleapis.com/v1/documents/' + docId + '?fields=' + encodeURIComponent(fields),
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
  );
  if (resp.getResponseCode() !== 200) {
    return _jsonResponse({ error: 'Docs API error: ' + resp.getResponseCode(), elements: [] });
  }

  var content  = ((JSON.parse(resp.getContentText()).body) || {}).content || [];
  var elements = [];

  // Walk body content and table-cell content alike — the flush's occurrence
  // scan recurses into tables, so a structural dump that stopped at the body
  // would be blind to exactly the paragraphs it rewrites.
  function walk(items, path) {
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.paragraph) {
        var els  = item.paragraph.elements || [];
        var text = '';
        for (var j = 0; j < els.length; j++) {
          if (els[j].textRun) text += els[j].textRun.content || '';
        }
        elements.push({
          i:            path + i,
          start:        item.startIndex,
          end:          item.endIndex,
          isListItem:   !!item.paragraph.bullet,
          nestingLevel: item.paragraph.bullet ? (item.paragraph.bullet.nestingLevel || 0) : null,
          text:         text
        });
      }
      if (item.table) {
        var rows = item.table.tableRows || [];
        for (var r = 0; r < rows.length; r++) {
          var cells = rows[r].tableCells || [];
          for (var c = 0; c < cells.length; c++) {
            walk(cells[c].content || [], path + i + '.r' + r + 'c' + c + '.');
          }
        }
      }
    }
  }
  walk(content, '');

  GasLogger.log('test.dump_doc_paragraphs', { docId: docId, count: elements.length });
  GasLogger.flush();
  return _jsonResponse({ ok: true, docId: docId, elements: elements });
}

// ---------------------------------------------------------------------------
// dump_raw_docs_api handler  (testRouteNames — testToken-gated, gts-283i.1)
// ---------------------------------------------------------------------------

/**
 * Unfiltered Docs.Documents.get() JSON dump — no `fields` mask, so the full
 * response shape (inlineObjects, positionedObjects, tables, suggestions,
 * tabs) comes back verbatim. Exists solely to seed the gts-283i.1 design
 * spike's raw-capture asset (embedded-image inlineObjectProperties shape,
 * box/table-cell structure) — unlike dump_doc_paragraphs (a curated,
 * fields-masked structural view for paragraph-boundary diagnosis), this
 * route intentionally returns everything so a human/agent can inspect
 * structure not yet known to matter. Read-only: a Docs API GET, mutates
 * nothing.
 *
 * Payload: { action:'dump_raw_docs_api', testToken, docId,
 *   includeTabsContent? (default true) }
 * Response: { ok, docId, document } | { error }
 */
function _handleDumpRawDocsApi(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  var includeTabsContent = payload.includeTabsContent !== false;
  var url = 'https://docs.googleapis.com/v1/documents/' + docId +
    '?suggestionsViewMode=SUGGESTIONS_INLINE' +
    '&includeTabsContent=' + includeTabsContent;
  var resp = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (resp.getResponseCode() !== 200) {
    return _jsonResponse({
      error: 'Docs API error: ' + resp.getResponseCode(),
      body: resp.getContentText()
    });
  }

  var document = JSON.parse(resp.getContentText());
  GasLogger.log('test.dump_raw_docs_api', { docId: docId });
  GasLogger.flush();
  return _jsonResponse({ ok: true, docId: docId, document: document });
}

/**
 * Raw Drive comments dump (testToken-gated) — sibling to dump_raw_docs_api,
 * for diagnosing the Doc Format Status tab's comment-anchoring match
 * (gts-atpv.49/.51/.53). Returns getDriveComments_'s own shape verbatim
 * (Procedure-Exporter.js), including each comment's quoted_text, so a
 * mismatch between a comment's quote and the live document text can be
 * inspected directly instead of guessed at from aggregate counts. Read-only.
 *
 * Payload: { action:'dump_drive_comments', testToken, docId }
 * Response: { ok, docId, comments, diagnostics } | { error }
 */
function _handleDumpDriveComments(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  var out = { diagnostics: {} };
  var comments = getDriveComments_(docId, out);
  GasLogger.log('test.dump_drive_comments', { docId: docId, count: comments.length });
  GasLogger.flush();
  return _jsonResponse({ ok: true, docId: docId, comments: comments, diagnostics: out.diagnostics });
}

// ---------------------------------------------------------------------------
// export_document_json handler  (testToken-gated, gts-2glm)
// ---------------------------------------------------------------------------

/**
 * Headless call-site into src/Procedure-Exporter.js's exportDocument_(),
 * for the [TST] twin (gts-2glm) of the document-exporter feature
 * (gts-ipoy). exportDocument_ only accepted DocumentApp.getActiveDocument()
 * (add-on-UI-session-only) before this bead added the options.docId seam —
 * this route is the seam's only caller; the real UI entry points
 * (onDocumentExportMenu/onDocumentExportAndPdfMenu, the Extensions-menu
 * universalActions in Procedure-Exporter.js) never pass docId and always
 * resolve the active document, unchanged. The Extensions-menu Export dialog
 * (runExportForDialog, gts-s7ut) also never passes onProgress through this
 * route — it calls exportDocument_ directly via google.script.run.
 *
 * Does NOT write the JSON/PDF file to Drive-as-observable-state beyond what
 * exportDocument_ itself always does (it writes a Drive file as a side
 * effect regardless of caller) — this route additionally returns the JSON
 * body inline so a test can assert against it without a second Drive round
 * trip.
 *
 * Payload: { action:'export_document_json', testToken, docId,
 *   exportPdf? (default false), includeWholeDocumentViews? (default false) }
 * Response: { ok, json, jsonFileId, exportFolderId, pdfFileId? } | { error }
 *
 * exportFolderId (gts-z6j0) is the Drive folder the JSON/PDF were actually
 * written into -- getExportFolder_()'s per-document isolated export folder
 * when EXPORT_ROOT_FOLDER_ID is configured, or the source document's own
 * parent folder as a fallback otherwise. Exposed so tests can assert export
 * isolation without a direct Drive API call.
 */
function _handleExportDocumentJson(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  try {
    var result = exportDocument_({
      docId: docId,
      exportPdf: !!payload.exportPdf,
      includeWholeDocumentViews: !!payload.includeWholeDocumentViews
    });
    var response = { ok: true, json: result.json, jsonFileId: result.jsonFile.getId() };
    var parents = result.jsonFile.getParents();
    if (parents.hasNext()) response.exportFolderId = parents.next().getId();
    if (result.pdfFile) response.pdfFileId = result.pdfFile.getId();
    return _jsonResponse(response);
  } catch (ex) {
    GasLogger.log('test.export_document_json.error', { docId: docId, msg: ex.message });
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * import_fixture_docx handler (gts-atpv.41).
 *
 * Converts a committed .docx fixture (e.g.
 * tests/fixtures/gcformat/gc-master.docx) into a native Google Doc with no
 * human step, replacing the manual "upload to Drive, open, let it convert"
 * procedure gts-atpv.35 documented in docs/OPERATIONS.md.
 *
 * Payload: { action:'import_fixture_docx', testToken, docxBase64, name,
 *   folderId? (default: Drive root) }
 * Response: { ok: true, docId, mimeType } | { error }
 *
 * CONVERSION ROUTE (owner decision, 2026-09-20): Drive v3's
 * DriveV3.Files.create(resource, mediaBlob) with the resource's mimeType set
 * to the native-Doc target -- v3 converts implicitly when the requested
 * metadata mimeType differs from the uploaded media's mimeType, no separate
 * "convert" flag exists or is needed in v3. Drive v2's
 * Files.insert(..., {convert:true}) was considered and rejected: v2's
 * `convert` parameter has been progressively deprecated across the Drive API
 * and its current behaviour in the GAS advanced service is not something to
 * build fixture tooling on. Do not "simplify" this back onto v2.
 *
 * SELF-VERIFICATION (AC3, replaces the twin [TST] gts-atpv.43 that the owner
 * closed instead of filing): Drive will silently open a .docx in the Docs
 * editor's "Office editing mode" and leave the file's mimeType as
 * application/vnd.openxmlformats-officedocument.wordprocessingml.document --
 * that is NOT a native Google Doc, DocumentApp.openById() throws on it, and
 * the difference is invisible in the Docs UI. So this handler re-reads the
 * mimeType Drive actually recorded (a fresh DriveV3.Files.get call, not just
 * trusting the create() response) and throws a named
 * FixtureDocxConversionError unless it is exactly
 * application/vnd.google-apps.document. That makes a conversion failure
 * unskippable and diagnosable at the point of cause instead of surfacing much
 * later as a confusing DocumentApp.openById() exception in an unrelated test.
 *
 * NO-LEAK IMPORT (AC5): re-running this route with the same name/folderId
 * (e.g. re-importing after a corpus.py change) trashes any existing file of
 * that name in the target folder first, the same DriveApp
 * .setTrashed(true) idiom TestFixtures.js's trash_doc case and
 * _handleJourneySession's end-of-session cleanup already use -- so repeated
 * imports replace the fixture Doc instead of accumulating orphans.
 */
// Shared by _handleImportFixtureDocx and _handleCloneFixtureDoc (gts-atpv.36)
// -- see that bead's comment for why the two routes take the same bytes-in
// shape but differ on trash-sweep/naming policy.
var FIXTURE_DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
var FIXTURE_GDOC_MIME = 'application/vnd.google-apps.document';

/**
 * Resolves the Drive folder a fixture-upload route should create its file
 * in: the explicit folderId if given, else the TEST_SHEET_ID's own parent
 * folder (the harness convention every fixture doc follows -- see
 * _handleListTestDocs / clone_doc_with_test_id). NEVER falls back to
 * DriveApp.getRootFolder(): these routes run as USER_DEPLOYING against a
 * real person's Drive, so a root default risks colliding with (or, for the
 * import route's trash-sweep case, destroying) an unrelated personal file.
 * Returns { folder } or { error } -- callers wrap the error in _jsonResponse.
 */
function _resolveFixtureFolder(explicitFolderId, routeLabel) {
  if (explicitFolderId) {
    return { folder: DriveApp.getFolderById(explicitFolderId) };
  }
  var sheetId = PropertiesService.getScriptProperties().getProperty('TEST_SHEET_ID');
  if (!sheetId) {
    return {
      error: routeLabel + ': no folderId given and TEST_SHEET_ID is unset -- refusing to ' +
             'default to Drive root.'
    };
  }
  var parents = DriveApp.getFileById(sheetId).getParents();
  if (!parents.hasNext()) {
    return {
      error: routeLabel + ': TEST_SHEET_ID ' + sheetId + ' has no parent folder -- ' +
             'refusing to default to Drive root.'
    };
  }
  return { folder: parents.next() };
}

/**
 * Uploads base64-encoded .docx bytes into `folder` as `name`, requesting
 * Drive v3 convert it to a native Google Doc on create, then re-reads the
 * mimeType Drive actually recorded and throws a named
 * FixtureDocxConversionError unless it is exactly FIXTURE_GDOC_MIME.
 *
 * CONVERSION ROUTE (owner decision, 2026-09-20): Drive v3's
 * DriveV3.Files.create(resource, mediaBlob) with the resource's mimeType set
 * to the native-Doc target -- v3 converts implicitly when the requested
 * metadata mimeType differs from the uploaded media's mimeType, no separate
 * "convert" flag exists or is needed in v3. Drive v2's
 * Files.insert(..., {convert:true}) was considered and rejected: v2's
 * `convert` parameter has been progressively deprecated across the Drive API
 * and its current behaviour in the GAS advanced service is not something to
 * build fixture tooling on. Do not "simplify" this back onto v2.
 *
 * SELF-VERIFICATION: Drive will silently open a .docx in the Docs editor's
 * "Office editing mode" and leave the file's mimeType as
 * FIXTURE_DOCX_MIME -- that is NOT a native Google Doc, DocumentApp
 * .openById() throws on it, and the difference is invisible in the Docs UI.
 * So this re-reads the mimeType Drive actually recorded (a fresh
 * DriveV3.Files.get call, not just trusting the create() response) rather
 * than trusting create()'s own response.
 *
 * @return {{docId: string, mimeType: string}}
 */
function _uploadAndConvertFixtureDocx(docxBase64, name, folder) {
  var bytes = Utilities.base64Decode(docxBase64);
  var blob  = Utilities.newBlob(bytes, FIXTURE_DOCX_MIME, name);

  var created = DriveV3.Files.create(
    { name: name, parents: [folder.getId()], mimeType: FIXTURE_GDOC_MIME },
    blob,
    // supportsAllDrives: DriveApp resolves a Shared Drive folder
    // transparently, but Drive v3 rejects a shared-drive parent with a bare
    // 'File not found: <folderId>' unless this flag is set -- observed
    // exactly that against this project's TEST folder, 2026-09-20. The
    // misleading error names the PARENT, not the file being created.
    { fields: 'id,mimeType,name', supportsAllDrives: true }
  );

  var verify = DriveV3.Files.get(created.id, { fields: 'mimeType', supportsAllDrives: true });
  if (verify.mimeType !== FIXTURE_GDOC_MIME) {
    var err = new Error(
      'FixtureDocxConversionError: expected mimeType ' +
      FIXTURE_GDOC_MIME + ' but Drive recorded ' + verify.mimeType +
      ' for docId ' + created.id +
      ' -- the .docx likely opened in Office editing mode instead of converting to a native Doc.'
    );
    err.name = 'FixtureDocxConversionError';
    throw err;
  }

  return { docId: created.id, mimeType: verify.mimeType };
}

function _handleImportFixtureDocx(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docxBase64 = payload.docxBase64 || '';
  var name = payload.name || '';
  if (!docxBase64) return _jsonResponse({ error: 'docxBase64 required' });
  if (!name) return _jsonResponse({ error: 'name required' });

  try {
    var resolved = _resolveFixtureFolder(payload.folderId, 'import_fixture_docx');
    if (resolved.error) return _jsonResponse({ error: resolved.error });
    var folder = resolved.folder;

    // Replace, don't accumulate -- see NO-LEAK IMPORT above. Scoped to the
    // resolved fixture folder, which the guard above guarantees is never
    // Drive root.
    var existing = folder.getFilesByName(name);
    while (existing.hasNext()) {
      existing.next().setTrashed(true);
    }

    var created = _uploadAndConvertFixtureDocx(docxBase64, name, folder);

    return _jsonResponse({ ok: true, docId: created.docId, mimeType: created.mimeType });
  } catch (ex) {
    GasLogger.log('test.import_fixture_docx.error', { name: name, msg: ex.message });
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * clone_fixture_doc handler (gts-atpv.36).
 *
 * DECISION (bd comment, gts-atpv.36, 2026-09-21): the bead's original
 * pre-code contract described a Drive-copy keyed on a fixtureDocId, which
 * contradicts the later AMENDED note (upload-and-convert from committed
 * .docx bytes) -- GAS cannot read the repo's local .docx bytes itself, so
 * an upload-and-convert route must take the bytes, not a Drive id. This
 * handler shares _resolveFixtureFolder/_uploadAndConvertFixtureDocx with
 * _handleImportFixtureDocx above but differs in exactly two ways:
 *   1. No name-matched trash sweep -- every call gets a fresh
 *      _testDocSuffix()-suffixed name (src/TestFixtures.js:64, the same
 *      uniqueness helper used across this codebase) so N calls produce N
 *      distinct clones. This is run-isolation, not accumulation-as-leak:
 *      each test run's clone is independently trashed via
 *      end_journey_session (see ScenarioSession.from_fixture_doc /
 *      _deferred_trash on the Python side).
 *   2. sourceId is a caller-supplied label (e.g. the fixture's filename or
 *      sha256) carried into the fixture.clone log tag's sourceDocId field
 *      for correlation -- there is no real Drive source id in this design,
 *      since the "source" is local .docx bytes, not an existing Drive file.
 *
 * Payload: { action: 'clone_fixture_doc', testToken, docxBase64, name,
 *   sourceId? }
 * Response: { ok: true, docId, mimeType } | { error }
 * (Matches _handleImportFixtureDocx's response shape exactly.)
 *
 * Per gts-bvap (Axiom ingest 403 as of 2026-09-17), nothing here depends on
 * the fixture.clone log event reaching Axiom -- the JSON response below is
 * the completion oracle (AC5).
 */
function _handleCloneFixtureDoc(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docxBase64 = payload.docxBase64 || '';
  var name = payload.name || '';
  if (!docxBase64) return _jsonResponse({ error: 'docxBase64 required' });
  if (!name) return _jsonResponse({ error: 'name required' });

  // Fresh, distinct name per call -- see DECISION above. Built before the
  // try block so it is available in the catch's error log even if folder
  // resolution or upload fails.
  var cloneName = name + '-' + _testDocSuffix();

  try {
    var resolved = _resolveFixtureFolder(payload.folderId, 'clone_fixture_doc');
    if (resolved.error) return _jsonResponse({ error: resolved.error });

    var created = _uploadAndConvertFixtureDocx(docxBase64, cloneName, resolved.folder);

    GasLogger.log('fixture.clone', { sourceDocId: payload.sourceId || name, docId: created.docId });
    GasLogger.flush();

    return _jsonResponse({ ok: true, docId: created.docId, mimeType: created.mimeType });
  } catch (ex) {
    GasLogger.log('test.clone_fixture_doc.error', { name: cloneName, msg: ex.message });
    return _jsonResponse({ error: ex.message });
  }
}

// ---------------------------------------------------------------------------
// run_export_for_dialog_test / get_export_progress_for_dialog_test handlers
// (testToken-gated, gts-0002 — [TST] twin of gts-s7ut)
// ---------------------------------------------------------------------------

/**
 * Headless call-site into src/Procedure-Exporter.js's runExportForDialog(),
 * the google.script.run entry point ExportProgressDialog.html invokes to
 * start a classic-menu export. runExportForDialog is a plain function (not
 * CardService/Ui-bound), so it is directly callable here the same way
 * exportDocument_ is via export_document_json (gts-2glm) — no dialog/UI
 * session needed.
 *
 * Payload: { action:'run_export_for_dialog_test', testToken, docId, exportPdf? }
 * Response: { ok, jsonFileId, pdfFileId?, jsonContent, pdfBase64? } | { error }
 * jsonContent/pdfBase64 (gts-283i.2) pass through runExportForDialog's own
 * return value unchanged — the same bytes/string the classic-menu dialog's
 * client-side Blob download now uses, exposed here so a headless caller can
 * download the export artifacts locally without a second Drive round trip.
 *
 * Mirrors runExportForDialog's own contract: on failure it writes the
 * EXPORT_STATUS_ 'error' state and rethrows — this route lets that
 * exception surface as {error} for the caller, while the durable
 * EXPORT_STATUS_ property is asserted separately via
 * get_export_progress_for_dialog_test.
 */
function _handleRunExportForDialogTest(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  try {
    var result = runExportForDialog(docId, !!payload.exportPdf);
    return _jsonResponse({
      ok: true,
      jsonFileId: result.jsonFileId,
      pdfFileId: result.pdfFileId,
      jsonContent: result.jsonContent,
      pdfBase64: result.pdfBase64
    });
  } catch (ex) {
    GasLogger.log('test.run_export_for_dialog.error', { docId: docId, msg: ex.message });
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * Headless call-site into src/Procedure-Exporter.js's
 * getExportProgressForDialog() — the google.script.run poll target
 * ExportProgressDialog.html calls every ~1.5s. Plain EXPORT_STATUS_<docId>
 * ScriptProperty read, so directly callable here without a dialog/UI
 * session, letting a test read the same durable state runExportForDialog
 * wrote without racing the real ~1.5s poll interval.
 *
 * Payload: { action:'get_export_progress_for_dialog_test', testToken, docId }
 * Response: { ok, status } | { error }  (status is null if no export has
 *   ever run for this docId)
 */
function _handleGetExportProgressForDialogTest(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  return _jsonResponse({ ok: true, status: getExportProgressForDialog(docId) });
}

/**
 * Generic Docs-API batchUpdate passthrough (testToken-gated, gts-2glm).
 * Lets a test build arbitrary formatted seed content — headings, tables,
 * explicit page breaks, manual highlight colors, bold-colon labels — using
 * the standard Docs API request shape directly, rather than this file
 * growing a bespoke GAS-side builder function per test scenario. Read-only
 * elsewhere in this file's philosophy does not apply here: this route
 * exists ONLY to construct fixture documents, never called by production
 * code or by the exporter itself.
 *
 * Payload: { action:'seed_doc_content', testToken, docId, requests:[...] }
 *   (requests is passed verbatim to Docs.Documents.batchUpdate's body)
 * Response: { ok, replies } | { error }
 */
function _handleSeedDocContent(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });
  if (!payload.requests || !payload.requests.length) {
    return _jsonResponse({ error: 'requests (non-empty array) required' });
  }

  try {
    var result = Docs.Documents.batchUpdate({ requests: payload.requests }, docId);
    return _jsonResponse({ ok: true, replies: result.replies || [] });
  } catch (ex) {
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * Test-only rename (gts-es3l). begin_journey_session titles always include a
 * random hex suffix (TestFixtures.js's bjsHex) precisely so two journey docs
 * never collide by accident -- but the export-folder-isolation hardening
 * test (gts-z6j0's docId-keyed-not-name-keyed index) needs a deliberate
 * title collision between two different docIds, which the Docs API's
 * batchUpdate (seed_doc_content, above) cannot produce: title is a Drive
 * file property, not part of document body content. Never called by
 * production code or by the exporter itself.
 *
 * Payload: { action:'rename_doc_for_test', testToken, docId, title }
 * Response: { ok, docId, title } | { error }
 */
function _handleRenameDocForTest(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  var title = payload.title || '';
  if (!docId || !title) return _jsonResponse({ error: 'docId and title required' });

  try {
    DriveApp.getFileById(docId).setName(title);
    return _jsonResponse({ ok: true, docId: docId, title: title });
  } catch (ex) {
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * Test-only diagnostic (gts-es3l) — see dumpExportIndexRowsForTest_'s
 * docstring (src/ExportFolderMap.js). Never called by production code.
 *
 * Payload: { action:'dump_export_index_for_test', testToken, docId }
 * Response: { ok, rows } | { error }
 */
function _handleDumpExportIndexForTest(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });

  try {
    return _jsonResponse({ ok: true, rows: dumpExportIndexRowsForTest_(docId) });
  } catch (ex) {
    return _jsonResponse({ error: ex.message });
  }
}

/**
 * Drive-comment seeding passthrough (testToken-gated, gts-2glm). The
 * document exporter's comment-to-document traceability (associate
 * CommentsToBlocks_) needs real Drive comments with quoted_text to test
 * against — DriveV3.Comments.create (unlike Docs suggested-edits, which the
 * public API cannot create) is fully supported, so this is a direct
 * passthrough rather than a synthetic fixture.
 *
 * Payload: { action:'create_doc_comment', testToken, docId,
 *   content, quotedText? }
 * Response: { ok, commentId } | { error }
 */
function _handleCreateDocComment(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.docId || '';
  if (!docId) return _jsonResponse({ error: 'docId required' });
  if (!payload.content) return _jsonResponse({ error: 'content required' });

  try {
    var comment = { content: payload.content };
    if (payload.quotedText) {
      comment.quotedFileContent = { mimeType: 'text/plain', value: payload.quotedText };
    }
    var created = DriveV3.Comments.create(comment, docId, { fields: 'id' });
    return _jsonResponse({ ok: true, commentId: created.id });
  } catch (ex) {
    return _jsonResponse({ error: ex.message });
  }
}

// ---------------------------------------------------------------------------
// read_team_actions handler  (testRouteNames — testToken-gated,
// gts-79dw.4.11 slice 1)
// ---------------------------------------------------------------------------

/**
 * Exposes _readTeamActions' full parameter surface so the harness can capture
 * a real fixture for every filter state (open / closed / all / mine / window
 * boundary) that gts-79dw.4.7's View A review needs. Read-only.
 *
 * This exists so the PRODUCTION list_importable_actions contract does not
 * grow optional filter parameters that only a fixture capture would ever
 * send. It is testToken-gated, not WEBAPP_SECRET-gated, and applies no
 * team-access gate of its own — holding the per-deployment test token IS the
 * authorization, as with the other testRouteNames routes.
 *
 * Payload shape (ContractSchema.js messages.read_team_actions):
 *   { action:'read_team_actions', testToken, teamId | docId, statusFilter,
 *     windowDays, excludeDocId, assigneeEmail }
 * `docId` is an alternative to `teamId`: the team is resolved from its
 * DocData row, the same join list_importable_actions performs.
 *
 * Response shape: { ok:true, teamId, rows:[<TEAM_ACTION_FIELDS>], statusOptions }
 * Each row already carries getStatusDisplay()'s answer for its status, so no
 * consumer re-derives the bucketing. `statusOptions` is getStatusIconButtons()
 * — the same canonical picker list the sidebar's status control offers.
 */
function _handleReadTeamActions(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var ss     = _openActionSheetSpreadsheet();
  var teamId = payload.teamId || _resolveTeamIdForDoc(ss, payload.docId || '');

  var rows = _readTeamActions(teamId, {
    statusFilter:  payload.statusFilter,
    windowDays:    payload.windowDays,
    excludeDocId:  payload.excludeDocId,
    assigneeEmail: payload.assigneeEmail,
    ss:            ss
  });

  GasLogger.log('teamActions.read', {
    teamId:       teamId,
    statusFilter: payload.statusFilter || 'open',
    count:        rows.length
  });
  GasLogger.flush();

  return _jsonResponse({
    ok:            true,
    teamId:        teamId,
    rows:          rows,
    statusOptions: getStatusIconButtons()
  });
}

// ---------------------------------------------------------------------------
// find_sheet_actions handler  (testRouteNames — testToken-gated, bead .9)
// ---------------------------------------------------------------------------

/**
 * Returns the current ActionSheet rows scoped to a single document, in the
 * authoritative SheetAction shape (ContractSchema.js sheetAction.fields).
 * Read-only — no mutation. doc_id / doc_name are DERIVED from the
 * document_formula (col 7), not stored columns (Coordination Log .1 §7 #1).
 *
 * Payload shape (ContractSchema.js messages.find_sheet_actions):
 *   { action: 'find_sheet_actions', testToken, docId }
 *
 * Response shape:
 *   { ok: true, docId, rows: [<SheetAction>] }
 */
function _handleFindSheetActions(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found', rows: [] });
  }

  var docId = payload.docId || '';
  var rows  = _findSheetActionsForDoc(ss, docId);

  GasLogger.log('test.find_sheet_actions', { docId: docId, count: rows.length });
  GasLogger.flush();
  return _jsonResponse({ ok: true, docId: docId, rows: rows });
}

/**
 * Core docId-scoped Actions reader shared by _handleFindSheetActions
 * (TEST_TOKEN-gated, bead .9) and _handleGetDocumentActions (GIS-assertion-
 * gated View B, gts-79dw.4.13) -- the reuse constraint (plan §11) is that
 * View B adds a THIRD gate over this SAME reader rather than a second
 * implementation. Read-only, no mutation. doc_id / doc_name are DERIVED from
 * the document_formula (col 7), not stored columns (Coordination Log .1 §7
 * #1). Returns [] (never throws) when the Actions sheet has no header row
 * yet -- callers needing to distinguish "sheet missing" from "no rows" must
 * check sheet presence themselves before calling (see
 * _handleFindSheetActions above).
 *
 * @param {Spreadsheet} ss
 * @param {string} docId
 * @returns {Array<Object>} SheetAction-shaped rows (ContractSchema.js
 *   sheetAction.fields), filtered to docId when non-empty.
 */
function _findSheetActionsForDoc(ss, docId) {
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) return [];

  // gts-5kyu Stage 1: routed through the per-execution snapshot. Falls back
  // to the original inline read if the snapshot builder throws.
  var snap = _actionsSnapshot(ss);
  if (!snap) return _findSheetActionsForDocInline(actionsSheet, docId);
  if (snap.numRows === 0) return [];

  return _extractSheetActionsForDoc(snap.data, snap.formulas, docId);
}

/** Original inline read, kept as the fallback path when the snapshot errors. */
function _findSheetActionsForDocInline(actionsSheet, docId) {
  var lastRow = actionsSheet.getLastRow();
  if (lastRow < 2) return [];

  var numRows  = lastRow - 1;
  var data     = actionsSheet.getRange(2, 1, numRows, SHEET_HEADERS.length).getValues();
  _countActionsRead('getValues');
  var formulas = actionsSheet.getRange(2, _ACOL.document_formula, numRows, 1).getFormulas();
  _countActionsRead('getFormulas');

  return _extractSheetActionsForDoc(data, formulas, docId);
}

/**
 * Shared per-row extraction, unchanged from the pre-gts-5kyu implementation
 * (AC3: byte-identical output) -- only WHERE data/formulas come from moved,
 * never HOW they are turned into the result.
 */
function _extractSheetActionsForDoc(data, formulas, docId) {
  var rows = [];

  for (var i = 0; i < data.length; i++) {
    var formula = formulas[i][0] || '';
    if (!formula) continue;
    var formulaDocId = _extractDocIdFromString(formula);
    if (docId && formulaDocId !== docId) continue;

    var docName     = _extractDocNameFromFormula(formula);
    var createdRaw  = data[i][_ACOL.created_date  - 1];
    var modifiedRaw = data[i][_ACOL.modified_date  - 1];

    rows.push({
      global_id:        data[i][_ACOL.global_id      - 1] || '',
      file_id:          data[i][_ACOL.file_id         - 1] || '',
      action_id:        data[i][_ACOL.action_id       - 1] || '',
      assignee_email:   data[i][_ACOL.assignee_email  - 1] || '',
      assignee_name:    data[i][_ACOL.assignee_name   - 1] || '',
      action_text:      data[i][_ACOL.action_text     - 1] || '',
      status:           data[i][_ACOL.status          - 1] || '',
      document_formula: formula,
      doc_id:           formulaDocId,
      doc_name:         docName,
      created_date:     createdRaw  instanceof Date ? createdRaw.toISOString()  : (createdRaw  || ''),
      modified_date:    modifiedRaw instanceof Date ? modifiedRaw.toISOString() : (modifiedRaw || ''),
      sync_status:      data[i][_ACOL.sync_status    - 1] || ''
    });
  }

  return rows;
}

// ---------------------------------------------------------------------------
// ATDD wrappers for production routes (testToken-gated, snake_case fields)
// ---------------------------------------------------------------------------

/**
 * ATDD-path patch_action_status: updates Status for a row addressed by global_id.
 * Field names follow ContractSchema.js messages.patch_action_status (§16.11 #3):
 * request { action, testToken, global_id, status }; response { ok, global_id }.
 *
 * The production add-on calls the same route with WEBAPP_SECRET + camelCase fields
 * (globalId / newStatus). Both paths share _handlePatchActionStatus logic via
 * this thin adapter rather than duplicating the sheet-write code.
 */
function _handlePatchActionStatusAtdd(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found' });
  }

  var globalId  = payload.global_id || '';
  var newStatus = payload.status    || '';
  if (!globalId || !newStatus) {
    return _jsonResponse({ error: 'global_id and status required' });
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var entry       = existingMap[globalId];
  if (!entry) {
    return _jsonResponse({ error: 'row not found', global_id: globalId });
  }

  var now = new Date();
  WriteGuard.wrapPersistent(function () {
    actionsSheet.getRange(entry.rowIndex, _ACOL.status).setValue(newStatus);
    actionsSheet.getRange(entry.rowIndex, _ACOL.modified_date).setValue(now);
    actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('Dirty');
  });

  GasLogger.log('test.patch_action_status', { globalId: globalId, status: newStatus });
  GasLogger.flush();
  return _jsonResponse({ ok: true, global_id: globalId });
}

/**
 * ATDD-path forward_action_rows_test: same seen[]/isResolved(entry.status)
 * guard loop as the production _handleForwardActionRows, testToken-gated
 * instead of secret-gated (gts-apcu, UC-E AC4). Lets a test pass an
 * explicit forwards[] entry whose sourceGlobalId is already Forwarded/
 * resolved — a state the production import flow's own
 * _listImportableActionsData filter would never let through, so the guard
 * is otherwise unreachable from any test entry point.
 *
 * Payload shape: { action, testToken, forwards: [{sourceGlobalId, newGlobalId}], targetDocName }
 * Response shape: { ok: true, forwarded: [sourceGlobalId, ...] } — entries
 * skipped by the duplicate/already-resolved guard are simply absent.
 */
function _handleForwardActionRowsAtdd(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found', forwarded: [] });
  }

  var forwards      = payload.forwards      || [];
  var targetDocName = payload.targetDocName || '';
  if (forwards.length === 0) {
    return _jsonResponse({ ok: true, forwarded: [] });
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var now         = new Date();
  var forwarded   = [];
  var seen        = {};

  WriteGuard.wrapPersistent(function () {
    for (var i = 0; i < forwards.length; i++) {
      var f      = forwards[i];
      var entry  = existingMap[f.sourceGlobalId];
      if (!entry) continue;
      if (seen[f.sourceGlobalId]) continue;       // duplicate within this payload
      if (isResolved(entry.status)) continue;     // already forwarded/resolved — no re-forward
      seen[f.sourceGlobalId] = true;

      var newAiToken = parseGlobalId(f.newGlobalId).actionId; // e.g. 'ACT-N' or legacy 'AI-N'
      var newText    = entry.action + ' [Forward:' + targetDocName + ' ' + newAiToken + ']';

      actionsSheet.getRange(entry.rowIndex, _ACOL.action_text).setValue(newText);
      actionsSheet.getRange(entry.rowIndex, _ACOL.status).setValue('Forwarded');
      actionsSheet.getRange(entry.rowIndex, _ACOL.modified_date).setValue(now);
      actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('Dirty');
      forwarded.push(f.sourceGlobalId);
    }
  });

  SpreadsheetApp.flush();

  GasLogger.log('forwardRowsTest.done', { count: forwarded.length });
  GasLogger.flush();
  return _jsonResponse({ ok: true, forwarded: forwarded });
}

/**
 * ATDD-path delete_action_row: stamps Sync Status='Deleted' on the row addressed
 * by global_id. Does NOT physically remove the row (contrast with the production
 * sidebar path which physically deletes after removing the doc paragraph).
 *
 * Field names follow ContractSchema.js messages.delete_action_row (§16.11 #3):
 * request { action, testToken, global_id }; response { ok, global_id }.
 *
 * After this call, the next sync() that scans the doc will see the doc paragraph
 * still present and apply doc-wins (clearing Deleted). The 'Deleted+removed' AC
 * is verified at the HTTP layer by asserting the stamp immediately after the call
 * (before the next sync). Removal from doc via the full production flow is covered
 * by the Playwright/UI path (§15 test_12).
 */
function _handleDeleteActionRowAtdd(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var ss           = SpreadsheetApp.getActiveSpreadsheet();
  var actionsSheet = ss.getSheetByName('Actions');
  if (!actionsSheet) {
    return _jsonResponse({ error: 'Actions sheet not found' });
  }

  var globalId = payload.global_id || '';
  if (!globalId) {
    return _jsonResponse({ error: 'global_id required' });
  }

  var existingMap = _loadExistingRowsByGlobalId(actionsSheet);
  var entry       = existingMap[globalId];
  if (!entry) {
    return _jsonResponse({ error: 'row not found', global_id: globalId });
  }

  WriteGuard.wrapPersistent(function () {
    actionsSheet.getRange(entry.rowIndex, _ACOL.sync_status).setValue('Deleted');
  });

  GasLogger.log('test.delete_action_row', { globalId: globalId });
  GasLogger.flush();
  return _jsonResponse({ ok: true, global_id: globalId });
}

// ---------------------------------------------------------------------------
// append_doc_paragraph handler  (ATDD doc-seeding route — testToken-gated)
// ---------------------------------------------------------------------------

/**
 * Appends a single paragraph to a journey doc over the API path.
 * Implements the session.py append_paragraph() act (§16.9).
 * The text is inserted as a plain paragraph (no chip, no list item).
 *
 * Payload shape:
 *   { action: 'append_doc_paragraph', testToken, testDocId, text }
 * Response shape:
 *   { ok: true, docId }
 */
function _handleAppendDocParagraph(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var docId = payload.testDocId || '';
  var text  = payload.text      || '';
  if (!docId) {
    return _jsonResponse({ error: 'testDocId required for append_doc_paragraph' });
  }
  if (!text) {
    return _jsonResponse({ error: 'text required for append_doc_paragraph' });
  }

  // Idempotency guard (gts-f3me.1): scn/session.py's _http_post retries on HTTP
  // 404 / a non-JSON echo-page response, on the assumption the first attempt
  // never reached this handler. When it DID reach the handler and only the
  // *response* was lost to the /exec -> script.googleusercontent.com routing
  // glitch, a bare retry re-appends the same paragraph a second time (observed
  // as a duplicated Actions row after sync). Dedupe on the client-supplied
  // opId, which _http_post reuses across every retry attempt of one logical
  // call. Cache TTL only needs to cover the retry loop's worst case
  // (_HTTP_POST_MAX_ATTEMPTS=3 * _HTTP_POST_RETRY_DELAY_S=3s + handler time);
  // 120s is a comfortable margin over that.
  var opId = payload.opId || '';
  var cache = opId ? CacheService.getScriptCache() : null;
  var cacheKey = opId ? ('append_doc_paragraph:' + opId) : null;
  if (cache) {
    var cached = cache.get(cacheKey);
    if (cached) {
      return _jsonResponse(JSON.parse(cached));
    }
  }

  var doc = withGasRetry('WebApp._handleAppendDocParagraph:DocumentApp.openById',
    function () { return DocumentApp.openById(docId); });
  doc.getBody().appendParagraph(text);
  doc.saveAndClose();

  var response = { ok: true, docId: docId };
  if (cache) {
    cache.put(cacheKey, JSON.stringify(response), 120);
  }

  GasLogger.log('test.append_doc_paragraph', { docId: docId, textLen: text.length });
  GasLogger.flush();
  return _jsonResponse(response);
}

// ---------------------------------------------------------------------------
// begin/end_journey_session handler  (AtddContracts — testToken-gated, bead .8/.9)
// ---------------------------------------------------------------------------

/**
 * Creates or trashes an ATDD journey doc (§16.11 #1 empty-create).
 * Addressed by testToken; no WEBAPP_SECRET required.
 *
 * begin_journey_session payload:
 *   { action: 'begin_journey_session', testToken }
 * Response:
 *   { ok: true, docId, docName, docUrl }    — session.py reads result.get("docId")
 *
 * end_journey_session payload:
 *   { action: 'end_journey_session', testToken, docId }
 * Response:
 *   { ok: true, trashed: docId }
 */
function _handleJourneySession(payload) {
  var tokenError = _checkTestToken(payload.testToken || '');
  if (tokenError) return tokenError;

  var props = PropertiesService.getScriptProperties();

  if (payload.action === 'begin_journey_session') {
    var docName   = _testDocName('journey');

    var sheetId    = props.getProperty('TEST_SHEET_ID') || '';
    var folderIter = sheetId
      ? withGasRetry('WebApp._handleJourneySession.begin:DriveApp.getFileById',
          function () { return DriveApp.getFileById(sheetId).getParents(); })
      : null;
    var parent     = (folderIter && folderIter.hasNext())
                     ? folderIter.next()
                     : DriveApp.getRootFolder();

    var bjsDoc = DocumentApp.create(docName);
    withGasRetry('WebApp._handleJourneySession.begin:DriveApp.getFileById.moveTo',
      function () { DriveApp.getFileById(bjsDoc.getId()).moveTo(parent); });

    GasLogger.log('journey.begin', { docId: bjsDoc.getId(), docName: docName });
    GasLogger.flush();
    return _jsonResponse({
      ok:     true,
      docId:  bjsDoc.getId(),
      docName: docName,
      docUrl: bjsDoc.getUrl()
    });
  }

  if (payload.action === 'end_journey_session') {
    var docId = payload.docId || '';
    if (!docId) {
      return _jsonResponse({ error: 'docId required for end_journey_session' });
    }
    withGasRetry('WebApp._handleJourneySession.end:DriveApp.getFileById.setTrashed',
      function () { DriveApp.getFileById(docId).setTrashed(true); });
    GasLogger.log('journey.end', { docId: docId });
    GasLogger.flush();
    return _jsonResponse({ ok: true, trashed: docId });
  }

  return _jsonResponse({ error: 'unknown journey action: ' + (payload.action || '') });
}

/**
 * Extracts the display name (second argument) from a HYPERLINK formula.
 * =HYPERLINK("url","name") → "name"
 * Returns '' when the formula does not match or has no name.
 */
function _extractDocNameFromFormula(formula) {
  var m = formula.match(/HYPERLINK\s*\(\s*"[^"]*"\s*,\s*"([^"]*)"/i);
  return m ? m[1] : '';
}

// _extractDocIdFromString() moved to Util.js (gts-ks25, NUUTS Phase 6 design §F row F1).
// _escapeQuotes() / _jsonResponse() moved to Util.js (gts-qfd7, review-260910.md stage webapp-util-extract).
