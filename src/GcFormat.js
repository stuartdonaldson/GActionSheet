/**
 * GcFormat.js — GC Format add-on-side entry points.
 *
 * Contract: docs/interfaces/gc-format.md (frozen, gts-atpv.1; §2/§4/§5
 * amended by gts-atpv.14). This file is the add-on-side half only: menu/
 * card/universal-action surfaces. Two permanent entries per surface
 * (gts-atpv.14, ADR-0032):
 *   "Format (GC)…"  -- picks an operation set and runs it. The SHAPE of this
 *                       entry differs by surface, because only one of them can
 *                       show a modal (gts-atpv.17):
 *                         * classic Docs menu (menuGcFormatActiveDoc) -- a
 *                           single self-contained modal dialog inside the
 *                           document (src/GcFormatDialog.html), talking to the
 *                           WebApp over google.script.run + _callWebAppProxy.
 *                           No second window, no Google Sign-In: Apps Script
 *                           already has the identity of the person with the doc
 *                           open.
 *                         * universal action / homepage card -- CardService
 *                           cannot open a modal, so these still OpenLink to the
 *                           WebApp-served configurator page (doGet
 *                           ?cmd=gcformat_config -> static-portal gcformat.html),
 *                           which picks the set and submits it itself
 *                           (identity-gated, see WebApp.js's
 *                           _handleGcFormatConfigPage/_handleGcFormatDocument).
 *   "Re-apply (GC)"  -- re-runs the document's last saved operation set with
 *                       no page: reads it via gc_format_get_saved_operations
 *                       (WEBAPP_SECRET proxy, same trust level ADR-0030
 *                       already established for every other add-on-bound
 *                       mutation), then calls gc_format_document directly.
 *
 * The manifest should never need to change again for a new formatting
 * capability — a new operation costs one entry in GcFormatRules.js's
 * _GC_FORMAT_OPERATION_CATALOG and one branch in _gcFormatExecute, and appears
 * on every selection surface automatically, because all of them read the
 * catalog from the current WebApp deployment rather than carrying their own
 * copy. Never a new menu entry or card widget.
 *
 * GAS has a flat global scope — every internal helper here is prefixed
 * _gcFmt*.
 */

/** Front-matter/no-selection sentinel used in the result surfaces below. */
var _GC_FMT_WHOLE_BODY_LABEL = 'whole body (front matter excluded)';

/* ========================================================================== *
 * ENTRY POINTS -- "Format (GC)…" (opens the configurator page)
 * ========================================================================== */

/** Primary surface — appsscript.json addOns.common.universalActions. */
function onGcFormatUniversalAction(e) { // eslint-disable-line no-unused-vars
  return CardService.newUniversalActionResponseBuilder()
    .setOpenLink(_gcFmtConfigOpenLink())
    .build();
}

/** Fallback surface — homepage card button (contract §4). */
function onGcFormatCard(e) { // eslint-disable-line no-unused-vars
  return CardService.newActionResponseBuilder()
    .setOpenLink(_gcFmtConfigOpenLink())
    .build();
}

/**
 * Classic Docs menu surface — 'Action Sync > Format (GC)…' (MenuHandler.js).
 *
 * ONE WINDOW (gts-atpv.17). This used to be a launcher: a 360x130 modal holding
 * a link that opened the configurator page in a second browser window, which
 * then ran Google Sign-In to re-establish an identity Apps Script already had.
 * Two user-visible bugs were structural to that second window rather than
 * incidental to it, and both are gone with it:
 *   - gts-1po4, "reload loses state": the popup intermittently re-executed its
 *     top-level script mid/post-run, so initAuth() resumed the cached session,
 *     re-fetched context and re-rendered the checkbox screen over the user's
 *     result. Nothing in the run path had asked for that; it was a browser-level
 *     reload of a tab this code did not own.
 *   - "the dialog doesn't close": the launcher's self-close depended on a
 *     postMessage from the popup's pagehide plus win.closed polling across a
 *     nested sandboxed iframe. When either signal was missed the launcher was
 *     stranded behind the popup with no way to dismiss itself.
 * A single modal with no second context cannot reload out from under its own
 * result and has nothing to close but itself (google.script.host.close()).
 *
 * Same idiom as Procedure-Exporter.js's export dialog (showDocumentExportDialog_/
 * runExportForDialog, gts-s7ut): createTemplateFromFile + showModalDialog +
 * google.script.run. This menu is the only one of GC Format's three surfaces
 * that can call showModalDialog at all — CardService action handlers cannot —
 * so onGcFormatUniversalAction/onGcFormatCard above still OpenLink to the
 * configurator page and are untouched by this bead.
 *
 * WHAT THE DIALOG IS NOT: it is not a client-side copy of the operation list.
 * src/GcFormatDialog.html contains no operation id, label or ordering rule; it
 * renders whatever gcFmtDialogGetContext/gcFmtDialogRunStage hand it, and those
 * read from the current WebApp deployment rather than this add-on-bound,
 * Marketplace-pinned code. ADR-0032's guarantee is therefore intact: a sixth
 * formatting operation is still one server-side catalog entry, with no manifest
 * change, no CardService widget and no Application Configuration bump.
 */
function menuGcFormatActiveDoc() {
  var doc = _gcFmtGetActiveDocOrNull();
  if (!doc) {
    DocumentApp.getUi().alert('GC Format', 'No active document. Open a Google Doc first.', DocumentApp.getUi().ButtonSet.OK);
    return;
  }
  // Capture the current selection NOW, at menu-click time, and hand it to the dialog as data.
  // Still captured here rather than read later from the dialog's own server calls: this execution
  // is the one the user's click actually happened in, and it is the proven capture point (same
  // descriptor shape/builder the "Re-apply (GC)" surfaces use, _gcFmtDispatch). Contract §3.
  var range;
  try { range = _gcFmtBuildRangeDescriptor(doc); } catch (err) { range = null; }

  var template          = HtmlService.createTemplateFromFile('GcFormatDialog');
  template.docId        = doc.getId();
  template.range        = range;
  template.buildVersion = BUILD_INFO.version;
  DocumentApp.getUi().showModalDialog(template.evaluate().setWidth(560).setHeight(520), 'GC Format');
}

/* ========================================================================== *
 * DIALOG RPC (google.script.run entry points for src/GcFormatDialog.html)
 *
 * Both are thin proxies, deliberately: no rule logic, no operation list, no
 * stage ordering lives on this side of the wire. They exist only to carry the
 * dialog's requests over _callWebAppProxy — the WEBAPP_SECRET add-on→WebApp
 * trust level ADR-0030 established and every other add-on-bound mutation in
 * this file already uses — so the answers come from the current deployment
 * rather than from this Marketplace-pinned copy of the code (ADR-0032).
 *
 * Neither ever throws outward: google.script.run's withFailureHandler exists,
 * but a thrown GAS exception reaches the client as an opaque message, so a
 * transport failure is returned as {ok:false, error} the dialog can render in
 * the same place it renders a route-level failure.
 * ========================================================================== */

/**
 * Loads what the dialog needs to draw its checkbox list: the operation catalog
 * (labels, descriptions, which ones honor a selection) and the ids this
 * document was last formatted with, for pre-checking.
 *
 * @param {string} docId
 * @return {{ok:boolean, operations:Array<Object>, pickerRows:Array<Object>,
 *           pickerGroups:Array<Object>, savedOperations:Array<string>,
 *           ruleLabels:Object, error:(string|undefined)}}
 */
function gcFmtDialogGetContext(docId) { // eslint-disable-line no-unused-vars
  if (!docId) return { ok: false, error: 'No document id.' };
  // gc_format_get_dialog_context is read-only, so _callWebAppProxy's two
  // transport-failure states collapse to one user-facing message here: unlike
  // gcFmtDialogRunStage below, there is no mutation whose fate needs
  // distinguishing — 'unreachable' and 'unknown' both just mean "try again."
  var resp = _callWebAppProxy('gc_format_get_dialog_context', { docId: docId }, 'gcformat.error');
  if (!resp) {
    return { ok: false, error: 'Could not reach the GC Format service. Try again in a moment.' };
  }
  if (resp.ok !== true) {
    return { ok: false, error: resp.error || 'The GC Format service rejected the request. Try again in a moment.' };
  }
  return {
    ok:              true,
    operations:      resp.operations      || [],
    pickerRows:      resp.pickerRows      || [],
    pickerGroups:    resp.pickerGroups    || [],
    savedOperations: resp.savedOperations || [],
    // gts-atpv.28: was dropped here before this bead — resp.ruleLabels existed server-side
    // but this proxy never copied it, so the dialog's ruleLabels stayed permanently {} and
    // every per-rule progress/results line silently fell back to "rule <id>".
    ruleLabels:      resp.ruleLabels      || {},
    version:         resp.version         || BUILD_INFO.version
  };
}

/**
 * Runs one stage of the plan the server computes from `operations`. The dialog
 * calls this with stageIndex 0 and keeps going until stageIndex + 1 reaches the
 * totalStages the first response reported — it never decides for itself how the
 * operations split or in what order they run.
 *
 * @param {{docId:string, operations:Array<string>, stageIndex:number,
 *          range:?Object, dryRun:boolean}} request
 * @return {Object} the gc_format_run_stage envelope, or {ok:false, error}.
 */
function gcFmtDialogRunStage(request) { // eslint-disable-line no-unused-vars
  request = request || {};
  if (!request.docId) return { ok: false, error: 'No document id.' };

  var payload = {
    docId:      request.docId,
    operations: request.operations || [],
    stageIndex: request.stageIndex || 0,
    options:    { dryRun: !!request.dryRun }
  };
  if (request.range) payload.range = request.range;

  var resp = _callWebAppProxy('gc_format_run_stage', payload, 'gcformat.error');

  GasLogger.log('gcformat.dialog', {
    docId:          request.docId,
    surface:        'menuDialog',
    stageIndex:     payload.stageIndex,
    dryRun:         payload.options.dryRun,
    ok:             !!(resp && resp.ok === true),
    transportState: (resp && resp.transportState) || undefined
  });
  GasLogger.flush();

  // _callWebAppProxy never returns null/undefined any more (it always synthesizes
  // an {ok:false,...} envelope on transport failure) — this guard stays only in
  // case a future edit reintroduces that, so this dialog fails safe rather than
  // throwing on `resp.ok`.
  if (!resp) {
    return { ok: false, error: 'Could not reach the GC Format service. Nothing was changed by this stage.' };
  }
  if (resp.ok !== true) {
    // gc_format_run_stage is in _WEBAPP_PROXY_RETRYABLE_ACTIONS (documented
    // idempotent, docs/interfaces/gc-format.md §Idempotency), so distinguish
    // what actually happened server-side instead of collapsing every failure
    // into one message — see gts bead filed for this fix for the incident that
    // showed "Nothing was changed by this stage" printed after the stage HAD
    // already run _gcFormatApplyClassification/_gcFormatSaveOperations.
    if (resp.transportState === 'unreachable') {
      return { ok: false, error: 'Could not reach the GC Format service. Nothing was changed by this stage.' };
    }
    if (resp.transportState === 'unknown') {
      return {
        ok:    false,
        error: 'The GC Format service ran this stage, but its reply was lost after retrying. ' +
               'Whether this stage’s changes were applied is UNKNOWN — check the document ' +
               'before re-running or re-opening this dialog.'
      };
    }
    // Route answered normally with its own ok:false — a real stage failure,
    // not a transport problem.
    return { ok: false, error: resp.error || 'The GC Format service rejected the request.' };
  }
  return resp;
}

/**
 * Runs the WHOLE selected operation set in ONE gc_format_run call (gts-v4d7), collapsing
 * gcFmtDialogRunStage's four-round-trip flow above. Measured motivation (this bead's own
 * finding): per-stage server time was FLAT at 26-30s regardless of work done — the cost is
 * per-invocation overhead + Docs.Documents.get(docId), not the rule work — so four round
 * trips imposed a ~2-minute floor on every run and four independent chances to hit the GAS
 * echo-page transport failure gts-bl4e/gts-0mo0 already mitigate. gcFmtDialogRunStage is left
 * in place, unused by the dialog after this change but still a working, gc_format_run_stage-
 * backed path for anything else that might call it later.
 *
 * `request.opId` is generated CLIENT-SIDE (GcFormatDialog.html) before this call starts, not
 * here — the dialog needs the id to start polling gcFmtDialogPollProgress *while* this call is
 * still in flight (it can block for the whole run), and a synchronous google.script.run
 * handler cannot hand its caller an id before it returns. _callWebAppProxy's own opId
 * (GasLogger.getParentOp()/getCurrentOp(), used for log correlation) is deliberately
 * overridden by `payload.opId` here — see _callWebAppProxy's merge order — so the SAME id
 * threads through the write side (this call, WebApp.js's _handleGcFormatRun publishing to
 * CacheService.getScriptCache()) and the read side (gcFmtDialogPollProgress below).
 *
 * @param {{docId:string, operations:Array<string>, range:?Object, dryRun:boolean, opId:string}} request
 * @return {Object} the gc_format_run envelope (success or the partial-failure shape), or
 *   {ok:false, error, transportState} on a transport failure.
 */
function gcFmtDialogRun(request) { // eslint-disable-line no-unused-vars
  request = request || {};
  if (!request.docId) return { ok: false, error: 'No document id.' };
  if (!request.opId)  return { ok: false, error: 'No opId.' };

  var payload = {
    docId:      request.docId,
    operations: request.operations || [],
    opId:       request.opId,
    // gts-xe1w: request.options carries any `optionKey`-derived checkbox
    // state from the dialog (today only docStatus) — merged after dryRun so
    // it can never accidentally clobber it, though the two keys don't
    // collide today.
    options:    Object.assign({ dryRun: !!request.dryRun }, request.options || {})
  };
  if (request.range) payload.range = request.range;

  var resp = _callWebAppProxy('gc_format_run', payload, 'gcformat.error');

  GasLogger.log('gcformat.dialog', {
    docId:          request.docId,
    surface:        'menuDialog',
    mode:           'singleInvocation',
    dryRun:         payload.options.dryRun,
    ok:             !!(resp && resp.ok === true),
    transportState: (resp && resp.transportState) || undefined
  });
  GasLogger.flush();

  if (!resp) {
    return { ok: false, error: 'Could not reach the GC Format service. Nothing was changed.' };
  }
  if (resp.ok !== true) {
    // Same three-way distinction gcFmtDialogRunStage makes above (gts-0mo0) — gc_format_run
    // is in _WEBAPP_PROXY_RETRYABLE_ACTIONS too.
    if (resp.transportState === 'unreachable') {
      return { ok: false, error: 'Could not reach the GC Format service. Nothing was changed.' };
    }
    if (resp.transportState === 'unknown') {
      return {
        ok:    false,
        error: 'The GC Format service ran, but its reply was lost after retrying. Whether any ' +
               'changes were applied is UNKNOWN — check the document, or poll progress ' +
               '(the last-known rule counts are shown above) before re-running.'
      };
    }
    // Route answered normally with its own ok:false — a real (partial) run failure. The
    // response still carries `applied`/`findings`/`failedStage` for whatever completed before
    // the failing stage — see _handleGcFormatRun's own header.
    return resp;
  }
  return resp;
}

/**
 * Cheap, read-only poll of a gc_format_run's live progress (gts-v4d7). Reads
 * CacheService.getScriptCache() DIRECTLY in THIS add-on-trigger execution context —
 * empirically confirmed (gts-v4d7's A1 probe, twice, across two deployment versions) to see
 * values a concurrent WebApp-process execution of the SAME script wrote to the same cache, so
 * this never goes over HTTP/_callWebAppProxy at all: no second echo-page exposure, and cheap
 * enough to poll every 2s from the dialog while gcFmtDialogRun (above) is still in flight in a
 * separate, concurrent google.script.run call.
 *
 * @param {string} opId  the same id passed to gcFmtDialogRun's `request.opId`.
 * @return {{ok:boolean, found:boolean, progress:?Object, error:(string|undefined)}}
 *   `progress` (when found) is the JSON snapshot _handleGcFormatRun publishes:
 *   {opId, docId, stageIndex, totalStages, stages, ruleProgress, operations, done, ok, error,
 *   failedStage} — see that handler's own header for the shape.
 */
function gcFmtDialogPollProgress(opId) { // eslint-disable-line no-unused-vars
  if (!opId) return { ok: false, error: 'No opId.' };
  try {
    var raw = CacheService.getScriptCache().get('gcFormatProgress:' + opId);
    if (!raw) return { ok: true, found: false };
    return { ok: true, found: true, progress: JSON.parse(raw) };
  } catch (err) {
    // Never let a progress-poll failure surface as a dialog error — the authoritative
    // outcome is gcFmtDialogRun's own return value; this is a live-progress convenience only.
    return { ok: false, error: err.message };
  }
}

/** Builds the CardService OpenLink for the active document's configurator page. */
function _gcFmtConfigOpenLink() {
  var doc = _gcFmtGetActiveDocOrNull();
  var range = null;
  if (doc) { try { range = _gcFmtBuildRangeDescriptor(doc); } catch (err) { range = null; } }
  var url = doc ? _gcFmtConfigUrl(doc.getId(), range) : getWebAppUrl() + '?cmd=gcformat_config';
  return CardService.newOpenLink().setUrl(url).setOpenAs(CardService.OpenAs.FULL_SIZE);
}

/**
 * WebApp doGet URL for the configurator landing page (WebApp.js §"gcformat_config").
 * @param {string} docId
 * @param {?Object} range  Optional range descriptor (contract §3, _gcFmtBuildRangeDescriptor) —
 *   the selection captured at open time, forwarded opaquely through doGet's landing page to
 *   gcformat.html (see _handleGcFormatConfigPage). Omitted entirely when there is no selection,
 *   matching the contract's own "absent range = whole body" default.
 */
function _gcFmtConfigUrl(docId, range) {
  var url = getWebAppUrl() + '?cmd=gcformat_config&docId=' + encodeURIComponent(docId);
  if (range) url += '&range=' + encodeURIComponent(JSON.stringify(range));
  return url;
}

/* ========================================================================== *
 * ENTRY POINTS -- "Re-apply (GC)" (no page; last saved operation set)
 * ========================================================================== */

function onGcFormatReapplyUniversalAction(e) { // eslint-disable-line no-unused-vars
  var result = _gcFmtDispatchReapply('universalAction');
  return CardService.newUniversalActionResponseBuilder()
    .displayAddOnCards([_gcFmtBuildResultCard(result)])
    .build();
}

function onGcFormatReapplyCard(e) { // eslint-disable-line no-unused-vars
  var result = _gcFmtDispatchReapply('card');
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(_gcFmtBuildResultCard(result)))
    .build();
}

function menuGcFormatReapplyActiveDoc() {
  var result = _gcFmtDispatchReapply('menu');
  try {
    DocumentApp.getUi().alert('GC Format — Re-apply', _gcFmtAlertText(result), DocumentApp.getUi().ButtonSet.OK);
  } catch (err) {
    // No live UI session (the fixture bridge drives these menu wrappers headlessly).
  }
  return result;
}

/**
 * Reads the document's last saved operation set (gc_format_get_saved_operations,
 * WEBAPP_SECRET proxy) and, if non-empty, runs gc_format_document with it.
 * An empty saved set (never configured via "Format (GC)…") is reported as an
 * error, never silently defaulted — gc_format_document's own "operations
 * required, no default, ever" rule (contract §2 AC1) is not something this
 * entry point works around.
 */
function _gcFmtDispatchReapply(surface) {
  var doc = _gcFmtGetActiveDocOrNull();
  if (!doc) {
    return { ok: false, surface: surface, error: 'No active document. Open a Google Doc first.' };
  }
  var docId = doc.getId();

  var savedResp = _callWebAppProxy('gc_format_get_saved_operations', { docId: docId }, 'gcformat.error');
  var saved = (savedResp && savedResp.ok && savedResp.operations) ? savedResp.operations : [];
  if (!saved.length) {
    return {
      ok: false, surface: surface, docId: docId,
      error: 'No saved GC Format selection for this document yet — use "Format (GC)…" first.'
    };
  }

  return _gcFmtDispatch(surface, { operations: saved });
}

/* ========================================================================== *
 * DISPATCH (gc_format_document proxy — used only by Re-apply now; the
 * configurator page submits gc_format_document itself, over its own
 * identity-gated call, never through this add-on-bound proxy)
 * ========================================================================== */

/** @return {?GoogleAppsScript.Document.Document} the active doc, or null. */
function _gcFmtGetActiveDocOrNull() {
  try {
    return DocumentApp.getActiveDocument();
  } catch (err) {
    return null;
  }
}

/**
 * Shared by the Re-apply surfaces: resolve the active doc, build the range
 * descriptor from its selection, POST gc_format_document with the given
 * operations, return the parsed response annotated with the locally-observed
 * selection counts so the result surface can show both sides of the round
 * trip.
 *
 * @param {string} surface  'universalAction' | 'card' | 'menu' — log field only.
 * @param {Object} options  { operations: Array<string> } — contract §2's
 *                          required, non-empty operations list.
 * @return {Object} { ok, surface, docId, selected, response, error }
 */
function _gcFmtDispatch(surface, options) {
  var t0 = Date.now();
  GasLogger.log('gcformat.trigger.start', { surface: surface, operations: (options && options.operations) || [] });

  var doc = _gcFmtGetActiveDocOrNull();
  if (!doc) {
    GasLogger.logError('gcformat.error', new Error('no active document'), { surface: surface });
    GasLogger.flush();
    return { ok: false, surface: surface, error: 'No active document. Open a Google Doc first.' };
  }

  var docId = doc.getId();
  var descriptor;
  try {
    descriptor = _gcFmtBuildRangeDescriptor(doc);
  } catch (err) {
    GasLogger.logError('gcformat.error', err, { docId: docId, surface: surface });
    GasLogger.flush();
    return { ok: false, surface: surface, docId: docId, error: 'Could not read the selection: ' + err.message };
  }

  var payload = { docId: docId, operations: options.operations };
  if (descriptor) payload.range = descriptor;

  var resp = _callWebAppProxy('gc_format_document', payload, 'gcformat.error');

  var selectedCount = descriptor ? descriptor.elements.length : 0;
  GasLogger.log('gcformat.trigger.done', {
    docId:            docId,
    surface:          surface,
    selectedElements: selectedCount,
    routeOk:          !!(resp && resp.ok === true),
    ms:               Date.now() - t0
  });
  GasLogger.flush();

  if (!resp || resp.ok !== true) {
    return {
      ok:       false,
      surface:  surface,
      docId:    docId,
      selected: selectedCount,
      response: resp || null,
      error:    (resp && resp.error) ? resp.error : 'The GC Format route did not respond.'
    };
  }

  return { ok: true, surface: surface, docId: docId, selected: selectedCount, response: resp };
}

/* ========================================================================== *
 * RANGE DESCRIPTOR (contract §3)
 * ========================================================================== */

/**
 * Builds the contract §3 ordinal+offset descriptor from doc.getSelection().
 *
 * Returns null when there is no selection — the contract's own default for
 * that case is "whole body, front matter excluded", expressed by OMITTING
 * `range` from the request rather than by synthesising a whole-body
 * descriptor here (one place decides the default: the route).
 *
 * `bodyContentIndex` is the index of the selected element's top-level BODY
 * ancestor within body.getChild(i) ordering. The route re-derives the same
 * ordering from Docs.Documents.get()'s body.content[] (skipping its leading
 * sectionBreak, which DocumentApp does not expose as a body child). That
 * correspondence is the unprobed design decision this Slice exists to
 * confirm — contract §3/§7, and the reason the route echoes resolved text
 * back rather than just a count.
 *
 * `revisionId` is null in the Slice: the only add-on-side source for Docs
 * API's Document.revisionId is a full Docs.Documents.get(), which costs the
 * whole document body on a surface that must stay responsive. The route
 * reports the revisionId it read instead, so the staleness mechanism has a
 * value to compare against once the hardening bead decides where to capture
 * it. See the bead's close note.
 */
function _gcFmtBuildRangeDescriptor(doc) {
  var selection = doc.getSelection();
  if (!selection) return null;

  var body           = doc.getBody();
  var rangeElements  = selection.getRangeElements();
  var byIndex        = {};
  var order          = [];

  for (var i = 0; i < rangeElements.length; i++) {
    var rangeElement = rangeElements[i];
    var topLevel     = _gcFmtTopLevelAncestor(rangeElement.getElement());
    if (!topLevel) continue;

    var bodyIndex;
    try {
      bodyIndex = body.getChildIndex(topLevel);
    } catch (err) {
      continue; // Not a body child (header/footer/footnote selection).
    }

    var partial = rangeElement.isPartial();
    var start   = partial ? rangeElement.getStartOffset() : -1;
    var end     = partial ? rangeElement.getEndOffsetInclusive() : -1;

    var existing = byIndex[bodyIndex];
    if (!existing) {
      byIndex[bodyIndex] = {
        bodyContentIndex:   bodyIndex,
        startOffset:        start,
        endOffsetInclusive: end,
        partial:            partial
      };
      order.push(bodyIndex);
      continue;
    }
    // Same top-level element touched by more than one range element (several
    // runs of one paragraph): widen to their union, and a single full hit
    // makes the whole element non-partial.
    if (!partial || !existing.partial) {
      existing.partial            = false;
      existing.startOffset        = -1;
      existing.endOffsetInclusive = -1;
    } else {
      if (start < existing.startOffset) existing.startOffset = start;
      if (end   > existing.endOffsetInclusive) existing.endOffsetInclusive = end;
    }
  }

  if (order.length === 0) return null;
  order.sort(function (a, b) { return a - b; });

  var elements = [];
  for (var j = 0; j < order.length; j++) elements.push(byIndex[order[j]]);

  return { elements: elements, revisionId: null };
}

/** Walks up to the direct child of the document BODY, or null if unreachable. */
function _gcFmtTopLevelAncestor(element) {
  var current = element;
  var guard   = 0;
  while (current && guard++ < 50) {
    var parent = current.getParent();
    if (!parent) return null;
    if (parent.getType() === DocumentApp.ElementType.BODY_SECTION) return current;
    current = parent;
  }
  return null;
}

/* ========================================================================== *
 * RESULT SURFACES (Re-apply only — "Format (GC)…" leaves the add-on
 * entirely via OpenLink, so it never reaches these)
 * ========================================================================== */

/** Plain-text summary — the classic-menu alert. */
function _gcFmtAlertText(result) {
  if (!result.ok) return 'GC Format failed.\n\n' + (result.error || 'Unknown error.');

  var resp     = result.response || {};
  var resolved = resp.resolvedRange || {};
  var lines    = [];

  lines.push('Operations run: ' + (resp.operations || []).join(', '));
  lines.push(result.selected > 0
    ? 'Selection: ' + result.selected + ' top-level element(s) sent.'
    : 'No selection — sent as ' + _GC_FMT_WHOLE_BODY_LABEL + '.');
  lines.push('Server resolved: ' + (resolved.paragraphCount || 0) + ' paragraph(s).');
  if (resolved.textPreview) lines.push('First resolved paragraph: "' + resolved.textPreview + '"');
  lines.push('');
  lines.push(resp.version || BUILD_INFO.version);
  return lines.join('\n');
}

/** Card equivalent of _gcFmtAlertText, for the two CardService Re-apply surfaces. */
function _gcFmtBuildResultCard(result) {
  var section = CardService.newCardSection();
  var text    = _gcFmtAlertText(result).replace(/\n/g, '<br>');
  section.addWidget(CardService.newTextParagraph().setText(text));

  return CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(_NORTHLAKE_UU_SUITE_NAME)
        .setSubtitle('GC Format')
        .setImageUrl(_NORTHLAKE_UU_EMBLEM_URL)
    )
    .addSection(section)
    .build();
}
