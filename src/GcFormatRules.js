/**
 * GcFormatRules.js — GC Format rule engine (gts-atpv.3, .5, .7, .9; skeleton
 * from gts-atpv.2; re-partitioned into selectable `operations` by gts-atpv.14).
 *
 * Contract: docs/interfaces/gc-format.md (frozen, gts-atpv.1; §2/§4/§5
 * amended by gts-atpv.14). This is the WebApp-side implementation
 * `_handleGcFormatDocument` (src/WebApp.js) delegates to — mirrors this
 * project's own established shape: WebApp.js's handlers are thin proxies
 * (`_handleSyncDocument` -> `syncDocument()` in SyncManager.js,
 * `_handleInsertTrackerTable` -> `insertTrackerTable()` in TrackerTable.js),
 * never the rule logic itself. GAS has a flat global scope, so nothing here
 * needs exporting — every helper is prefixed `_gcFormat*`/`_gcFmt*` and
 * callable from WebApp.js exactly as it was before this file existed.
 *
 * Distinct from src/GcFormat.js, which is the add-on-side entry points only
 * (menu/card/universal-action surfaces that build the range descriptor and
 * proxy to the WEBAPP_SECRET-gated route) — this file is everything that
 * route calls once the request reaches the WebApp process.
 *
 * Rule groups implemented here, each now its own `operations[]` entry
 * (contract §2, gts-atpv.14):
 *   - Range resolution shared by every rule (contract §3).
 *   - `document_styles` (gts-atpv.3) — named-style definitions, rules
 *     3/4/4a/4b/5/6a/7/8.
 *   - `page_setup` (gts-atpv.3) — margins + footer pagination, rules 2/9.
 *   - `structure` (gts-atpv.5) — heading classification over selection,
 *     rule 6/6a/6b.
 *   - `format` (gts-atpv.7) — lead-in/strip/list-spacing/cleanup over
 *     selection, rules 8a/8b + the direct-formatting strip + blank-paragraph
 *     cleanup.
 *   - `report` (gts-atpv.9) — Tier C audits (10/11/11a) + the strip's change
 *     report.
 * `_gcFormatValidateOperations` (below) is the route's own gate on this list.
 */

/**
 * Re-resolves a contract §3 range descriptor (or its absence) against a
 * Docs.Documents.get() document.
 *
 * Ordinal correspondence, the thing the Slice is testing: DocumentApp's
 * body.getChild(i) ordering and Docs API's document.body.content[] are NOT the
 * same list — body.content[0] is a sectionBreak, which DocumentApp does not
 * expose as a body child. _gcFormatBodyChildren() drops that leading
 * sectionBreak so index i means the same element on both sides. If this
 * correspondence turns out to be wrong for some document shape, the echoed
 * `text` below is what shows it, not a silent misformat later.
 *
 * @param {Object} doc    Docs API Document resource.
 * @param {Object} range  Contract §3 descriptor, or undefined/null.
 * @return {Object} resolvedRange
 */
function _gcFormatResolveRange(doc, range) {
  var pick                = _gcFormatPickElements(doc, range);
  var frontMatterEndIndex = _gcFormatFrontMatterEnd(doc);

  var elements       = [];
  var paragraphCount = 0;
  for (var k = 0; k < pick.picked.length; k++) {
    var entry = pick.picked[k];
    var text  = _gcFormatElementText(entry.element);
    if (entry.element.paragraph) paragraphCount++;
    elements.push({
      bodyContentIndex: entry.ordinal,
      startIndex:       entry.element.startIndex || 0,
      endIndex:         entry.element.endIndex || 0,
      kind:             _gcFormatElementKind(entry.element),
      text:             text.slice(0, 200)
    });
  }

  return {
    source:              pick.source,
    paragraphCount:      paragraphCount,
    elementCount:        elements.length,
    frontMatterEndIndex: frontMatterEndIndex,
    revisionId:          doc.revisionId || null,
    staleRange:          pick.staleRange,
    textPreview:         elements.length ? elements[0].text : '',
    elements:            elements
  };
}

/**
 * Shared range-resolution walk: picks the doc.body.content[] elements
 * (minus the leading sectionBreak, see _gcFormatBodyChildren) an explicit
 * range descriptor (contract §3) addresses, or -- absent a range -- the
 * whole body with front matter excluded (contract §1's front-matter rule).
 *
 * Factored out of _gcFormatResolveRange (which only needed a text-preview
 * summary) so gts-atpv.5's classification pass, which needs the raw
 * paragraph elements themselves, walks the SAME picked set rather than
 * re-deriving "what's in range" a second, potentially divergent way (I12).
 *
 * LOAD-BEARING INVARIANT (gts-v4d7): every `element` in the returned `picked` array is a LIVE
 * REFERENCE into `doc.body.content[]` (via `_gcFormatBodyChildren`, which slices the array but
 * never clones its members) — NOT a copy. `_gcFormatExecute` (WebApp.js) relies on this to
 * share one document snapshot across all of gc_format_run's internal stages: a rule that
 * mutates a field of `element` in place (e.g. `_gcFormatApplyClassification` writing
 * `namedStyleType`) makes that write visible to every LATER call of this function against the
 * SAME `doc` object, without a re-fetch. If this function is ever changed to return copies
 * (a defensive clone, a map/filter that rebuilds plain objects, a projected/flattened shape),
 * that in-place propagation silently stops working — no exception, no log line, just rule 8a
 * ("classification always wins") quietly failing on exactly the paragraphs classification just
 * touched. See _gcFormatApplyClassification's write and _gcFormatApplyLeadIns' read for the
 * concrete case this protects.
 *
 * gts-atpv.23: container descent. By default (no `options`, every existing
 * call site) behavior is byte-for-byte unchanged — tables and the TOC are
 * only ever seen as their opaque top-level container element (kind 'table' /
 * 'tableOfContents'), exactly as before, and the TOC container stays excluded
 * as front matter. Passing `options.descendTables` and/or
 * `options.descendTOC` additionally appends the LIVE paragraph elements found
 * inside table cells / the TOC's own content to `picked`, each tagged with a
 * `container` field ({kind:'table', row, cell} or {kind:'tableOfContents'})
 * so a rule can tell a descended entry apart from a true top-level one. This
 * is PER-CONTAINER POLICY, not blanket exposure: a rule opts in to exactly
 * the container(s) it is allowed to touch (e.g. TOC-spacing opts into
 * descendTOC only) rather than every rule suddenly reaching into every
 * container. The container element itself is still never reported as kind
 * 'paragraph' — only its genuine nested `element.paragraph` entries are
 * pushed, so `_gcFormatElementKind` continues to see it as a paragraph
 * correctly, not as a special case.
 *
 * @param {Object} doc    Docs API Document resource.
 * @param {Object} range  Contract §3 descriptor, or undefined/null.
 * @param {Object=} options  {descendTables: boolean, descendTOC: boolean} — both default false.
 * @return {Object} { picked: [{ordinal, element, descriptor, container?}], source, staleRange }
 */
function _gcFormatPickElements(doc, range, options) {
  var children            = _gcFormatBodyChildren(doc);
  var frontMatterEndIndex = _gcFormatFrontMatterEnd(doc);
  var opts                = options || {};
  var descendTables       = !!opts.descendTables;
  var descendTOC          = !!opts.descendTOC;

  var picked     = [];
  var source;
  var staleRange = false;

  function pickChild(ordinal, element, descriptor) {
    picked.push({ ordinal: ordinal, element: element, descriptor: descriptor });
    _gcFormatDescendContainer(element, ordinal, descriptor, descendTables, descendTOC, picked);
  }

  if (range && range.elements && range.elements.length) {
    source = 'selection';
    for (var i = 0; i < range.elements.length; i++) {
      var descriptor = range.elements[i];
      var child      = children[descriptor.bodyContentIndex];
      if (!child) {
        // The descriptor addresses an ordinal the current document no longer
        // has. Contract §3: best-effort re-resolve and flag, never fail
        // outright — editing is live and users select, then click.
        staleRange = true;
        continue;
      }
      pickChild(descriptor.bodyContentIndex, child, descriptor);
    }
    if (picked.length === 0) {
      throw new Error('range resolved to no content in the current document');
    }
  } else {
    source = 'wholeBody';
    for (var j = 0; j < children.length; j++) {
      var element = children[j];
      if (element.endIndex <= frontMatterEndIndex) {
        // Front-matter exclusion (contract §1) still holds: the TOC container
        // never enters `picked` here, so every existing/other rule keeps
        // seeing exactly what it saw before gts-atpv.23. Only a caller that
        // explicitly opted into descendTOC gets its inner paragraphs.
        if (descendTOC && element.tableOfContents) {
          _gcFormatDescendContainer(element, j, null, false, true, picked);
        }
        continue;
      }
      pickChild(j, element, null);
    }
  }

  if (range && range.revisionId && doc.revisionId && range.revisionId !== doc.revisionId) {
    staleRange = true;
  }

  return { picked: picked, source: source, staleRange: staleRange };
}

/**
 * Appends LIVE nested paragraph references found inside `element` (a table
 * or tableOfContents structural element) to `picked`, per the descend flags.
 * Nested tables-within-cells are not descended (no rule needs it yet, no
 * in-repo precedent for it either — see Procedure-Exporter.js's own
 * cell walk). `ordinal`/`descriptor` are inherited from the container so a
 * caller can still tell which top-level slot a descended paragraph came
 * from; a distinct `container` field marks it as nested.
 */
function _gcFormatDescendContainer(element, ordinal, descriptor, descendTables, descendTOC, picked) {
  if (descendTables && element.table) {
    var rows = element.table.tableRows || [];
    for (var r = 0; r < rows.length; r++) {
      var cells = rows[r].tableCells || [];
      for (var c = 0; c < cells.length; c++) {
        var cellContent = cells[c].content || [];
        for (var k = 0; k < cellContent.length; k++) {
          var cellElement = cellContent[k];
          if (!cellElement.paragraph) continue;
          picked.push({
            ordinal:    ordinal,
            element:    cellElement,
            descriptor: descriptor,
            container:  { kind: 'table', row: r, cell: c }
          });
        }
      }
    }
  }

  if (descendTOC && element.tableOfContents) {
    var tocContent = element.tableOfContents.content || [];
    for (var t = 0; t < tocContent.length; t++) {
      var tocElement = tocContent[t];
      if (!tocElement.paragraph) continue;
      picked.push({
        ordinal:    ordinal,
        element:    tocElement,
        descriptor: descriptor,
        container:  { kind: 'tableOfContents' }
      });
    }
  }
}

/**
 * document.body.content[] minus the leading sectionBreak, so ordinals line up
 * with DocumentApp's body.getChild(i) (see _gcFormatResolveRange).
 */
function _gcFormatBodyChildren(doc) {
  var content  = (doc.body && doc.body.content) || [];
  var children = [];
  for (var i = 0; i < content.length; i++) {
    if (i === 0 && content[i].sectionBreak) continue;
    children.push(content[i]);
  }
  return children;
}

/**
 * Front-matter end = the end index of the table-of-contents structural
 * element, when one exists (contract §1's front-matter rule; Docs API models a
 * TOC as its own `tableOfContents` structural element, so no fldChar hunt is
 * needed). 0 when there is no TOC.
 */
function _gcFormatFrontMatterEnd(doc) {
  var content = (doc.body && doc.body.content) || [];
  for (var i = 0; i < content.length; i++) {
    if (content[i].tableOfContents) return content[i].endIndex || 0;
  }
  return 0;
}

/** Concatenated visible text of a structural element (paragraphs only). */
function _gcFormatElementText(element) {
  if (!element.paragraph || !element.paragraph.elements) return '';
  var parts = [];
  var els   = element.paragraph.elements;
  for (var i = 0; i < els.length; i++) {
    if (els[i].textRun && els[i].textRun.content) parts.push(els[i].textRun.content);
  }
  return parts.join('').replace(/\n+$/, '');
}

/** 'paragraph' | 'table' | 'tableOfContents' | 'sectionBreak' | 'unknown'. */
function _gcFormatElementKind(element) {
  if (element.paragraph)       return 'paragraph';
  if (element.table)           return 'table';
  if (element.tableOfContents) return 'tableOfContents';
  if (element.sectionBreak)    return 'sectionBreak';
  return 'unknown';
}

/**
 * gts-atpv.29: rare, manually-set diagnostic toggle for understanding current
 * paragraph/run formatting (e.g. bylaws hanging indents) before it is enumerated
 * in a PRESERVE register. A script property rather than a dialog checkbox --
 * this project's existing convention for occasional dev-only flags (see the
 * _TEST_* properties in MenuHandler.js/WorkspaceAddonCard.js) -- since it is
 * flipped rarely and only by whoever has script-editor access, not end users.
 */
var _GC_FORMAT_DEBUG_LOG_PROP = 'GC_FORMAT_DEBUG_LOG';

function _gcFormatDebugLogEnabled() {
  return !!PropertiesService.getScriptProperties().getProperty(_GC_FORMAT_DEBUG_LOG_PROP);
}

/**
 * Logs every selected element's paragraph and run-level style properties via
 * GasLogger (tag 'gcformat.debug.element'), gated on _gcFormatDebugLogEnabled.
 * No-op (single property read, no traversal) when the flag is unset.
 *
 * Logs FORMATTING PROPERTIES ONLY -- never textRun.content or any other
 * document text. GasLogger.log ships its payload to Axiom verbatim (no
 * scrubbing); shipping fetched document content through a log sink is exactly
 * the gts-gwyg exportError incident this function must not repeat.
 *
 * Reuses _gcFormatPickElements for the selection walk (I12) rather than a
 * second traversal of doc.body.content[].
 *
 * @param {Object} doc    Docs API Document resource.
 * @param {string} docId
 * @param {?Object} range  contract §3 descriptor, or absent for whole body.
 */
function _gcFormatDebugLogSelection(doc, docId, range) {
  if (!_gcFormatDebugLogEnabled()) return;

  var picked = _gcFormatPickElements(doc, range).picked;
  for (var i = 0; i < picked.length; i++) {
    var element = picked[i].element;
    if (!element.paragraph) continue;

    var pStyle = element.paragraph.paragraphStyle || {};
    var runs   = (element.paragraph.elements || []).map(function (run) {
      var ts = (run.textRun && run.textRun.textStyle) || {};
      return {
        bold:            ts.bold || false,
        italic:          ts.italic || false,
        underline:       ts.underline || false,
        strikethrough:   ts.strikethrough || false,
        smallCaps:       ts.smallCaps || false,
        baselineOffset:  ts.baselineOffset || null,
        fontSize:        (ts.fontSize && ts.fontSize.magnitude) || null,
        fontFamily:      (ts.weightedFontFamily && ts.weightedFontFamily.fontFamily) || null,
        foregroundColor: ts.foregroundColor || null,
        backgroundColor: ts.backgroundColor || null,
        link:            !!ts.link
      };
    });

    GasLogger.log('gcformat.debug.element', {
      docId:           docId,
      ordinal:         picked[i].ordinal,
      namedStyleType:  pStyle.namedStyleType || null,
      alignment:       pStyle.alignment || null,
      indentStart:     (pStyle.indentStart && pStyle.indentStart.magnitude) || null,
      indentEnd:       (pStyle.indentEnd && pStyle.indentEnd.magnitude) || null,
      indentFirstLine: (pStyle.indentFirstLine && pStyle.indentFirstLine.magnitude) || null,
      spaceAbove:      (pStyle.spaceAbove && pStyle.spaceAbove.magnitude) || null,
      spaceBelow:      (pStyle.spaceBelow && pStyle.spaceBelow.magnitude) || null,
      lineSpacing:     pStyle.lineSpacing || null,
      spacingMode:     pStyle.spacingMode || null,
      keepWithNext:    pStyle.keepWithNext || false,
      shading:         pStyle.shading || null,
      borderTop:       pStyle.borderTop || null,
      borderBottom:    pStyle.borderBottom || null,
      borderLeft:      pStyle.borderLeft || null,
      borderRight:     pStyle.borderRight || null,
      borderBetween:   pStyle.borderBetween || null,
      runs:            runs
    });
  }
  GasLogger.flush();
}

/** Merges `source`'s own-enumerable keys into `target` in place. */
function _gcFmtMergeApplied(target, source) {
  for (var key in source) {
    if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
  }
}

/**
 * Submits `requests` to Docs.Documents.batchUpdate for `docId` as ONE atomic
 * call, after validating that every request can actually be serialized.
 *
 * Every rule-group call site in this file goes through this helper rather than
 * calling Docs.Documents.batchUpdate directly, so the payload guard and the
 * failure logging apply uniformly to all of them.
 *
 * NOT CHUNKED, deliberately (gts-a0t2, owner decision 2026-09-19). A 200-request
 * chunking loop lived here and was removed. It was introduced on the theory that
 * the failure it was meant to address was a request-COUNT limit -- `strip` built
 * 2091 requests for one document and the call failed -- but chunking did not fix
 * that failure, and the count theory was then disproved outright: the same error
 * reproduced on a 29-request, 5.5KB batch. The real cause was a NaN in a request
 * payload (see _gcFmtAssertSerializable), unrelated to batch size in either
 * direction.
 *
 * Chunking therefore addressed no known failure while costing a real guarantee:
 * N sequential calls mean a mid-sequence failure leaves the document PARTIALLY
 * modified, where a single batchUpdate is atomic -- all requests apply or none
 * do. Atomicity is worth more than insurance against a limit no evidence says
 * exists. If a genuine size or count limit ever does surface, reintroduce
 * chunking THEN, and note that doing so reopens the partial-application question
 * for any request set that shifts indices (cleanup's DeleteContentRangeRequest).
 *
 * withGasRetry still wraps the call for the genuinely transient Google-side
 * shapes listed in RetryUtil.js. Note that the Apiary property-access shape is
 * NOT one of them and was removed from that list -- it is deterministic.
 *
 * Caller contract: only call this when `requests.length` is nonzero (every call
 * site already guards with `if (!dryRun && requests.length)`).
 *
 * @param {string} docId
 * @param {Array<Object>} requests  non-empty.
 */
function _gcFmtBatchUpdate(docId, requests) {
  _gcFmtAssertSerializable(docId, requests);

  try {
    withGasRetry('GcFormatRules._gcFmtBatchUpdate:Docs.Documents.batchUpdate', function () {
      Docs.Documents.batchUpdate({ requests: requests }, docId);
    });
  } catch (batchErr) {
    // gts-a0t2: the thrown message alone carries no position or size, so every
    // diagnosis before this had to infer them from applied counts. Record them,
    // then rethrow unchanged so the route's own error contract is untouched.
    GasLogger.logError('gcformat.batch.failed', batchErr, {
      docId: docId,
      total: requests.length
    });
    GasLogger.flush();
    throw batchErr;
  }
}

/**
 * Reports anything in `value` that Apps Script's Advanced-Service marshaller
 * cannot put on the wire: undefined, NaN/Infinity, functions, Date objects.
 *
 * gts-a0t2 (2026-09-19): a NaN reaching Docs.Documents.batchUpdate does NOT
 * surface as a GoogleJsonResponseException the way a well-formed-but-rejected
 * request does. It surfaces as a bare Exception carrying the generic wrapper
 * message "Unexpected error while getting the method or property batchUpdate on
 * object Apiary.docs.documents" -- which names a PROPERTY ACCESS and so reads as
 * an infrastructure or quota fault. It cost four investigation sessions, three
 * wrong root causes (request count, payload size, Google-side transience) and a
 * deployed chunking change that fixed nothing.
 *
 * JSON.stringify cannot be used to find these: it DROPS undefined and
 * function-valued keys and silently rewrites NaN/Infinity to null, so both a
 * byte count and a dump of the payload look entirely healthy.
 *
 * @param {*} value
 * @param {string} path  dotted path of `value` within the request, for the report.
 * @param {Array<string>} out  accumulator of 'path: reason' strings.
 * @param {number} depth  recursion guard.
 */
function _gcFmtScanUnserializable(value, path, out, depth) {
  if (depth > 12 || out.length >= 20) return;

  var t = typeof value;

  if (value === undefined)                { out.push(path + ': undefined'); return; }
  if (t === 'function')                   { out.push(path + ': function');  return; }
  if (t === 'number' && !isFinite(value)) {
    out.push(path + ': ' + (value !== value ? 'NaN' : 'Infinity'));
    return;
  }
  if (value === null || t !== 'object') return;

  if (Object.prototype.toString.call(value) === '[object Date]') {
    out.push(path + ': Date');
    return;
  }

  for (var k in value) {
    if (Object.prototype.hasOwnProperty.call(value, k)) {
      _gcFmtScanUnserializable(value[k], path + '.' + k, out, depth + 1);
    }
  }
}

/**
 * Fails a batch BEFORE submission if any request carries a value the marshaller
 * cannot serialize, naming the exact field path.
 *
 * This is a permanent guard, not investigation scaffolding (owner decision,
 * 2026-09-19). It exists because the failure it replaces is actively
 * misleading: Apps Script reports an unserializable payload as a generic
 * property-access error on Apiary.docs.documents, giving no indication that the
 * cause is a value this code put in the request. Any future gap of the same
 * class -- a style id missing from a lookup table, an arithmetic result on an
 * undefined operand -- now fails at first occurrence with the offending field
 * path attached, instead of presenting as an opaque infrastructure fault.
 *
 * The scan is O(fields) over a batch that is about to make a network round trip,
 * so its cost is not material against the call it guards.
 *
 * @param {string} docId
 * @param {Array<Object>} requests
 * @throws {Error} naming the first offending request index and field paths.
 */
function _gcFmtAssertSerializable(docId, requests) {
  for (var i = 0; i < requests.length; i++) {
    var findings = [];
    _gcFmtScanUnserializable(requests[i], 'requests[' + i + ']', findings, 0);
    if (!findings.length) continue;

    GasLogger.log('gcformat.batch.unserializable', {
      docId: docId, requestIndex: i, total: requests.length, findings: findings
    });
    GasLogger.flush();
    throw new Error(
      'unserializable batchUpdate request at index ' + i + ' of ' + requests.length +
      ' -- ' + findings.join('; ') +
      ' (a value this code produced cannot be sent to the Docs API; Apps Script would ' +
      'otherwise report this as "Unexpected error while getting the method or property ' +
      'batchUpdate on object Apiary.docs.documents" -- see gts-a0t2)'
    );
  }
}

/**
 * The closed, frozen set of `operations` the `gc_format_document` route accepts
 * (gts-atpv.14, contract §2), with the presentation metadata every selection
 * surface needs to render a row for it. No default is ever synthesized here or
 * at the call site — an accidental whole-document restyle is precisely what an
 * implicit default would cause (AC1).
 *
 * THIS IS THE SINGLE SOURCE OF TRUTH (gts-atpv.17). `label`/`desc`/`rangeScoped`
 * used to be duplicated by hand in static-portal/src/gcformat.html's own
 * OPERATIONS const, with a comment asking the next editor to keep the two in
 * sync — the shape ADR-0032 is about escaping. Every surface now READS this
 * list over the wire instead:
 *   - the configurator page, via gc_format_get_context's `operations`
 *   - the classic-menu modal dialog (src/GcFormatDialog.html), via
 *     gc_format_get_dialog_context
 * Both fetch it from the CURRENT WebApp deployment, never from an add-on-bound
 * (Marketplace-pinned) copy, so adding a sixth operation stays a one-file,
 * server-side change with no Application Configuration bump (ADR-0032).
 *
 * `rangeScoped: true` marks the operations contract §2 honors a `range` for —
 * everything else always runs whole-document regardless of what is selected.
 */
var _GC_FORMAT_OPERATION_CATALOG = [
  { id: 'document_styles', label: 'Document styles', rangeScoped: false,
    desc: 'Named-style definitions for Normal Text and Heading 1-4 (font, size, bold, color, spacing).' },
  { id: 'page_setup',      label: 'Page setup',      rangeScoped: false,
    desc: 'Margins and footer pagination from page 2.' },
  { id: 'structure',       label: 'Structure',       rangeScoped: true,
    desc: 'Heading classification (Policy/Procedure titles → Heading 3/4).' },
  { id: 'format',          label: 'Format',          rangeScoped: true,
    desc: 'Bold lead-ins, direct-formatting strip, numbered-list spacing, blank-paragraph cleanup.' },
  { id: 'report',          label: 'Report',          rangeScoped: false,
    desc: 'Bibliography order, footnotes, broken internal links — never mutates.' }
];

/** Ids only, derived — the closed set _gcFormatValidateOperations checks against. */
var _GC_FORMAT_OPERATIONS = _GC_FORMAT_OPERATION_CATALOG.map(function (op) { return op.id; });

/**
 * Rule id -> human-readable phrase, for the per-rule progress UI (gts-v4d7). Server-side,
 * single source of truth, same ADR-0032 reasoning as _GC_FORMAT_OPERATION_CATALOG above: the
 * classic-menu dialog is add-on-bound/Marketplace-pinned code, so it must read these phrases
 * over the wire (gc_format_get_dialog_context's `ruleLabels`) rather than hardcode them.
 * Wording is taken verbatim from the rule's own headline sentence in
 * knowledge-base/references/gc-formatting-spec.md (the authoritative source for rule meaning,
 * per that file's own front matter) and docs/interfaces/gc-format.md §1 — not invented here.
 * Keys match exactly the `applied`/`findings` rule ids this file's rule-apply and report
 * functions already emit (contract §2's `applied` shape; some are the spec's own rule numbers, some are
 * this code's internal group names for a spec rule with no single number: 'strip' is the
 * Direct-formatting strip scope structural rule, 'cleanup' is the Blank-paragraph cleanup
 * structural rule).
 */
var _GC_FORMAT_RULE_LABELS = {
  '2':      'Margins (1" top/bottom, 0.75" left/right)',
  '3':      'Left-justified, ragged right',
  '4':      'Headings bold',
  '4a':     'Heading color: black',
  '4b':     'Headings centered',
  '5':      'Body text: 12pt Times New Roman',
  '6':      'Titles reclassified to Heading 3/4 (13-14pt Times New Roman)',
  '6a':     'Heading 1/Heading 2 sizing',
  '7':      'Single-spaced within a paragraph',
  '8':      'Double-spaced between paragraphs',
  '8a':     'Bold lead-in',
  '8b':     'Numbered-list spacing (zero above/below, single line after last item)',
  'strip':  'Direct-formatting strip',
  'cleanup': 'Blank-paragraph cleanup',
  'policy': 'Policy Statement paragraph (bold, centered, Normal Text)',
  '9':      'Footer pagination from page 2',
  'toc_spacing': 'Table of Contents entry spacing',
  '10':     'Bibliography alphabetized',
  '11':     'Footnotes not used',
  '11a':    'Broken internal links'
};

/**
 * Outcome-grouped checkbox rows for the picker (gts-atpv.28, owner-approved
 * variant B — docs/mockups/gc-format-checkbox-picker-b.html). SINGLE SOURCE OF
 * TRUTH, same ADR-0032 reasoning as _GC_FORMAT_OPERATION_CATALOG/_GC_FORMAT_RULE_LABELS
 * above: both the classic-menu dialog (add-on-bound, Marketplace-pinned) and the
 * configurator page read this over the wire, so a new row (gts-atpv.25, gts-atpv.27)
 * is a server-only addition to this array, never a client edit.
 *
 * `operations` is the CLOSED set of engine operations (contract §2) this row
 * contributes when checked — already including 'format' for any row whose effect
 * depends on the direct-formatting strip (AC4 on gts-atpv.28: the strip is implied,
 * never independently selectable). A client derives the request's whole `operations`
 * array as the union of every checked, non-locked row's `operations`; the 'always'
 * group's row(s) are informational only (`operations: []`) and never add to that
 * union themselves — group membership is what marks a row locked/non-togglable, not
 * a client-side special case.
 *
 * `optionKey` (gts-xe1w, 2026-09-22): marks a row that does NOT contribute to
 * `operations` at all (`operations: []`) but instead sets `options[optionKey]`
 * on the request to the row's checked state — today only 'doc_status' ->
 * `options.docStatus`. `defaultChecked: true` is this row's own initial state
 * (independent of `state.savedOperations` history, unlike every other row's
 * "applied last run" default) — it is a report toggle, not part of the set of
 * document-mutating operations "Re-apply (GC)" replays.
 *
 * `ruleIds` are keys into _GC_FORMAT_RULE_LABELS — used for the label-provenance
 * invariant (gts-atpv.30 AC5): the union of every row's ruleIds must equal
 * _GC_FORMAT_RULE_LABELS's key set minus ids intentionally covered by no row,
 * with no id claimed by two rows. (There is no client-side "show spec wording"
 * UI affordance — 2026-09-17 correction: that was never a real feature request,
 * see GcFormatDialog.html's removal of the #specBox toggle.)
 *
 * `group` keys into _GC_FORMAT_PICKER_GROUPS. `locked: true` marks the row
 * always-checked and non-interactive (only 'strip' today). `scopeTag: true` marks a
 * row rangeScoped the same way _GC_FORMAT_OPERATION_CATALOG entries are (renders
 * "selection"/"whole doc" per contract §3). `hazard` is a short user-facing phrase
 * for a row with a non-obvious consequence (destructive, may-degrade-to-report-only).
 */
var _GC_FORMAT_PICKER_GROUPS = [
  { id: 'whole_document', label: 'Whole document', note: 'page and style definitions' },
  { id: 'selected_text',  label: 'Selected text',  note: 'paragraph by paragraph' },
  { id: 'always',         label: 'Always, when anything above is selected', note: '' },
  { id: 'report_only',    label: 'Report',         note: 'read-only' }
];

var _GC_FORMAT_PICKER_ROWS = [
  { id: 'page_margins', group: 'whole_document', operations: ['page_setup'], ruleIds: ['2'],
    label: 'Page margins', desc: '1" top and bottom, 0.75" left and right.' },
  { id: 'footer_pagination', group: 'whole_document', operations: ['page_setup'], ruleIds: ['9'],
    label: 'Page numbers in the footer, starting at page 2',
    desc: 'Only if the document already has a footer with a page-number field — the Docs API ' +
          'cannot create one. Otherwise this is reported, not fixed.',
    hazard: 'may report only' },
  { id: 'toc_spacing', group: 'whole_document', operations: ['page_setup'], ruleIds: ['toc_spacing'],
    label: 'Remove extra space around Table of Contents entries',
    desc: 'Zero space above and below each TOC entry line. Reverts if the Table of Contents is ' +
          'manually refreshed in Google Docs — Docs regenerates its own entry formatting on ' +
          'refresh — so re-running the format command fixes it again, the same as any other ' +
          'manual edit.' },
  // Dark-text correction (owner decision, 2026-09-24): near-black text is
  // forced to true black as part of the style rows below, not Doc Format
  // Status. `optionKey` alongside `operations` -- the row still contributes
  // its operations, and its checked state gates the correction per paragraph
  // style (options.darkTextNormal / options.darkTextHeadings, read by
  // _gcFormatApplyStrip) so e.g. a lead-in-only run never recolors text.
  { id: 'body_text_style', group: 'whole_document', operations: ['document_styles', 'format'],
    optionKey: 'darkTextNormal',
    ruleIds: ['3', '5', '7', '8'], label: 'Normal Text style',
    desc: '12pt Times New Roman, left-aligned with a ragged right edge, single line spacing, ' +
          '12pt of space after each paragraph. Redefines Normal Text for the whole document. ' +
          'Forces dark / near-black text to black.' },
  { id: 'heading_style', group: 'whole_document', operations: ['document_styles', 'format'],
    optionKey: 'darkTextHeadings',
    ruleIds: ['4', '4a', '4b', '6a'], label: 'Heading style',
    desc: 'Headings 1-4: bold, black, centered, Times New Roman at 16/15/14/13pt, ' +
          'single-spaced with 12pt after. Redefines the heading styles document-wide — it ' +
          'does not change which paragraphs are headings. Forces dark / near-black text to black.' },

  { id: 'promote_titles', group: 'selected_text', operations: ['structure'], ruleIds: ['6'],
    label: 'Promote Policy / Procedure titles to headings', scopeTag: true,
    desc: 'A paragraph reading "... Policy 12: ..." becomes Heading 3; "... Procedure 12-3 ..." ' +
          'becomes Heading 4. Its appearance then comes from the heading style above. Existing ' +
          'Heading 1 and 2 paragraphs are never reclassified.' },
  { id: 'policy_statement', group: 'selected_text', operations: ['format'], ruleIds: ['policy'],
    label: 'Format the Policy Statement paragraph', scopeTag: true,
    desc: 'A paragraph inside a shaded, bordered box (the "blue policy box" callout) converges ' +
          'to Normal Text, bold, and centered. Detected structurally by its own shading and ' +
          'border, not by matching its text. The box\'s background and border are left alone.' },
  { id: 'bold_leadin', group: 'selected_text', operations: ['format'], ruleIds: ['8a'],
    label: 'Bold the lead-in words before a colon', scopeTag: true,
    desc: 'Up to five words at the start of a paragraph, ending in a colon — "Purpose:", ' +
          '"Scope of this policy:". Skipped on paragraphs that are headings.' },
  { id: 'list_spacing', group: 'selected_text', operations: ['format'], ruleIds: ['8b'],
    label: 'Tighten spacing inside numbered lists', scopeTag: true,
    desc: 'Removes the space after every item but the last in a run of list items.' },
  { id: 'cleanup', group: 'selected_text', operations: ['format'], ruleIds: ['cleanup'],
    label: 'Delete stray empty paragraphs', scopeTag: true,
    desc: 'Removes content. Empty paragraphs used deliberately for spacing will go too.',
    hazard: 'deletes text' },

  { id: 'strip', group: 'always', operations: [], ruleIds: ['strip'], locked: true,
    label: 'Remove manual formatting overrides',
    // Colour/strikethrough correction (gts-atpv.59, 2026-09-22): this row
    // previously claimed colour was cleared -- it hasn't been since
    // gts-atpv.49's owner direction (color/strikethrough are preserved as
    // editorial review markup, now surfaced with a #RRGGBB hex in the Doc
    // Format Status tab, gts-atpv.57). Stale user-facing text corrected to
    // match.
    desc: 'Clears hand-applied font, size and bold overrides so the styles above actually take ' +
          'effect. Colour (apart from the near-black correction above) and strikethrough are left ' +
          'alone — they\'re editorial review markup, ' +
          'flagged instead in the Doc Format Status tab. Italic, underline, superscript, links, ' +
          'highlighting and box borders are also kept. Not optional: without it, "Normal Text ' +
          'style" and "Heading style" report as applied while the document does not visibly ' +
          'change.' },

  // gts-xe1w (2026-09-22): the three former 'checks_only' rows (bibliography/
  // footnotes/internal_links) are gone as checkboxes -- those checks (rules
  // 10/11/11a) always run as part of the Doc Format Status tab, one finding
  // per section where the issue is found, instead of being independently
  // selectable. This row is what turns that reporting on; it does not map to
  // an engine `operations` id (operations: [] — see `optionKey` below), it
  // maps directly to the request's `options.docStatus`. `defaultChecked`
  // (not `locked`) means an operator CAN turn it off, unlike 'strip'.
  { id: 'doc_status', group: 'report_only', operations: [], optionKey: 'docStatus',
    ruleIds: ['10', '11', '11a'], defaultChecked: true,
    label: 'Update the "Doc Format Status" tab',
    desc: 'Refreshes the "Doc Format Status" tab with a per-section index: bibliography ' +
          'alphabetical order, footnotes, broken internal links, plus the existing colored-text/' +
          'strikethrough/comment/table/bordered-paragraph review flags. Creates the tab if it ' +
          'does not already exist.' }
];

/**
 * Splits a validated operations list into the sequential gc_format_document
 * calls it must be run as, one visible progress step per call. Lifted verbatim
 * (gts-atpv.17) from static-portal/src/gcformat.html's client-side
 * buildRunStages so that the ordering knowledge lives once, server-side, where
 * both the configurator page and the classic-menu dialog read it from the
 * current deployment rather than each carrying their own copy.
 *
 * Splitting changes nothing about what an individual call does
 * (_handleGcFormatDocument, contract §2). Two constraints from that handler
 * drove the grouping instead of one-call-per-operation:
 *  - ORDER IS LOAD-BEARING: `structure` must run (and persist, via its own
 *    batchUpdate) before `format`'s strip/lead-in step reads the document
 *    again. Separate calls are safe for that because each call re-fetches the
 *    live doc — the classification a structure-stage call just wrote is on
 *    Drive by the time the format-stage call's Docs.Documents.get runs.
 *  - `format` + `report` must stay in ONE call: report's changeReport is built
 *    from `stripped`, an in-memory result of THAT SAME call's format step
 *    (_gcFormatExecute) — it is never persisted, so a separate report-only call
 *    would silently produce an empty changeReport even though format ran
 *    moments before. Keeping them paired when both are requested preserves it.
 *
 * @param {Array<string>} operations  validated ids (any order).
 * @return {Array<{id:string, label:string, ops:Array<string>}>} in run order.
 */
function _gcFormatBuildRunStages(operations) {
  var has = function (id) { return operations.indexOf(id) !== -1; };
  var stages = [];
  if (has('document_styles')) stages.push({ id: 'document_styles', label: 'Document styles', ops: ['document_styles'] });
  if (has('page_setup'))      stages.push({ id: 'page_setup',      label: 'Page setup',       ops: ['page_setup'] });
  if (has('structure'))       stages.push({ id: 'structure',       label: 'Structure',        ops: ['structure'] });
  if (has('format') && has('report')) stages.push({ id: 'format_report', label: 'Format + report', ops: ['format', 'report'] });
  else if (has('format'))             stages.push({ id: 'format',        label: 'Format',          ops: ['format'] });
  else if (has('report'))             stages.push({ id: 'report',        label: 'Report',          ops: ['report'] });
  return stages;
}

/**
 * Validates a request's `operations` list against the closed set above.
 * Required and non-empty (AC1): absent, empty, non-array, or containing any
 * id outside `_GC_FORMAT_OPERATIONS` all fail — never silently ignored, and
 * never defaulted to "run everything."
 *
 * @param {*} operations  `payload.operations`, unvalidated.
 * @return {{ok:true, set:Object<string,boolean>, list:Array<string>}|{ok:false, error:string}}
 */
function _gcFormatValidateOperations(operations) {
  if (!operations || Object.prototype.toString.call(operations) !== '[object Array]' || operations.length === 0) {
    return { ok: false, error: 'operations is required and must be a non-empty array' };
  }
  var set = {};
  for (var i = 0; i < operations.length; i++) {
    var id = operations[i];
    if (_GC_FORMAT_OPERATIONS.indexOf(id) === -1) {
      return { ok: false, error: 'unrecognized operation: ' + id };
    }
    set[id] = true;
  }
  return { ok: true, set: set, list: operations };
}

/**
 * Persistence for "the document's last saved operation set" (gts-atpv.14
 * AC6: "Persist the selection in DocumentProperties, not user properties").
 *
 * IMPLEMENTATION NOTE — deviates from the AC's literal API name, documented
 * here and in the contract §4 amendment: `PropertiesService.getDocumentProperties()`
 * is only reachable from code running IN an editor add-on's own bound
 * execution context for the active document (Google's own restriction). This
 * route runs in the WebApp process (executeAs USER_DEPLOYING), reached both
 * from the add-on's proxy call AND from an anonymous browser page with no
 * add-on execution context at all — neither can call
 * PropertiesService.getDocumentProperties() for an arbitrary docId. Drive
 * file custom properties (DriveV3.Files.update/.get, already an enabled
 * advanced service, `drive` scope already granted) are the mechanism that
 * actually satisfies the AC's INTENT — "the document's own persisted
 * formatting profile, not one person's preference" — from every caller
 * context this route is reached from. Never throws outward: a persistence
 * failure here must not fail an otherwise-successful format call.
 */
var _GC_FORMAT_OPS_PROPERTY_KEY = 'gcFormatOperations';

/** @return {Array<string>} the saved operations list, or [] if none/unreadable. */
function _gcFormatLoadSavedOperations(docId) {
  try {
    // supportsAllDrives required or this 404s (silently, into the catch below -> []) for any
    // docId in a Shared Drive -- SyncManager.js's _DRIVE_ITEM_PARAMS documents the same gotcha
    // for every other per-item Drive call in this codebase; this one and the update below
    // (gts-atpv-followup, 2026-09-15) were missed when gts-atpv.14 added them.
    var file = DriveV3.Files.get(docId, { fields: 'properties', supportsAllDrives: true });
    var raw  = (file.properties || {})[_GC_FORMAT_OPS_PROPERTY_KEY] || '';
    if (!raw) return [];
    var ids = raw.split(',');
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      if (_GC_FORMAT_OPERATIONS.indexOf(ids[i]) !== -1) out.push(ids[i]);
    }
    return out;
  } catch (err) {
    return [];
  }
}

/** Best-effort save; a failure here is logged, never thrown. */
function _gcFormatSaveOperations(docId, operations) {
  try {
    // supportsAllDrives required -- see _gcFormatLoadSavedOperations's header. This was the
    // GoogleJsonResponseException/not_found seen on every real run against a Shared Drive doc.
    DriveV3.Files.update({ properties: { gcFormatOperations: operations.join(',') } }, docId,
      null, { supportsAllDrives: true });
  } catch (err) {
    GasLogger.logError('gcformat.error', err, { docId: docId, context: 'save-operations' });
  }
}

/* ========================================================================== *
 * DOCUMENT-SCOPED STYLES (gts-atpv.3, re-partitioned by gts-atpv.14)
 * Contract: docs/interfaces/gc-format.md §1, rules 3/4/4a/4b/5/6a/7/8 —
 * `document_styles` operation: named-style DEFINITIONS for Normal Text and
 * Heading 1-4. Rule 2 (margins) and rule 9 (footer pagination) moved to
 * _gcFormatApplyPageSetup below (`page_setup` operation) — this is a
 * re-partition of the code that used to be one function, not a behavior
 * change (gts-atpv.14 AC3): both still run unconditionally, whole-document,
 * regardless of the resolved range, and `_handleGcFormatDocument` still
 * calls them in the same relative order as the original combined call when
 * both operations are requested.
 * Values: knowledge-base/references/gc-formatting-spec.md rules 3-8.
 * Mirrors document_format/styles.py (values only, not API -- this project's
 * Docs API mechanism is UpdateNamedStyleRequest, confirmed by gts-atpv.1's
 * spike, contract §6).
 * ========================================================================== */

/** Rule 2 margins in points (1in=72pt, 0.75in=54pt — spec §Margins). */
var _GC_FMT_MARGIN_PT = { top: 72, bottom: 72, left: 54, right: 54 };

/** Rule 6a heading sizes in points (house style) — atpv.3's own scope note
 *  forces all four levels, not just Heading 1/2. */
var _GC_FMT_HEADING_SIZE_PT = { HEADING_1: 16, HEADING_2: 15, HEADING_3: 14, HEADING_4: 13 };

var _GC_FMT_HEADING_STYLES = ['HEADING_1', 'HEADING_2', 'HEADING_3', 'HEADING_4'];

/**
 * Rule 8 spaceAbove/spaceBelow, in points, per style. Revised 2026-09-22
 * (owner decision, supersedes both the original gts-atpv.20 half-above/
 * full-below split AND this same session's earlier symmetric-half-line
 * formula): explicit per-style literals, not a font-size-derived formula —
 * each heading level's gap was tuned by eye against a real document rather
 * than computed from a line-height multiplier. `NORMAL_TEXT` uses the same
 * key as `_GC_FMT_HEADING_SIZE_PT`'s implicit default (12pt body text).
 */
var _GC_FMT_SPACING_PT = {
  NORMAL_TEXT: { above: 12, below: 7 },
  HEADING_1:   { above: 20, below: 6 },
  HEADING_2:   { above: 18, below: 6 },
  HEADING_3:   { above: 16, below: 4 },
  HEADING_4:   { above: 14, below: 4 }
};

/**
 * Desired named-style definition for `styleId` — SINGLE SOURCE OF TRUTH
 * consumed by both _gcFormatApplyDocumentStyles (asserts these as the
 * style's own DEFINITION) and _gcFormatApplyStrip (asserts these on each
 * ELEMENT resolving to that style, gts-atpv.20/.22's per-element convergence
 * walk, contract §8). One table means a style's intended values can never
 * drift between "what the named style says" and "what an individual
 * paragraph is corrected to."
 *
 * `bold`/`foregroundColor` are given explicit values for NORMAL_TEXT too
 * (false / black) even though the NORMAL_TEXT UpdateNamedStyleRequest below
 * never asserts them at the named-style level (contract §1: only heading
 * styles carry a bold/color rule, 4/4a) — the per-element walk still needs
 * NORMAL_TEXT's own desired run values to correct a stray direct override on
 * body text back to the document's actual rendered default, matching what
 * the old unconditional strip achieved by clearing to inherit.
 *
 * @param {string} styleId  'NORMAL_TEXT' or one of _GC_FMT_HEADING_STYLES.
 * @return {Object} desired style values.
 */
function _gcFmtStyleSpec(styleId) {
  // gts-a0t2: _gcFmtIsHeadingStyle is a PREFIX test ('HEADING_'), so HEADING_5
  // and HEADING_6 read as headings here while _GC_FMT_HEADING_SIZE_PT defines
  // only HEADING_1-4. That gap made sizePt undefined, so _gcFmtLineHeightPt
  // returned Math.round(undefined * 1.15) === NaN and every spacing value below
  // became NaN -- emitted into a real batchUpdate request, where Apps Script
  // reported it as an opaque Apiary property-access error rather than anything
  // naming a bad value. Falling back to the body size keeps this function TOTAL:
  // finite output for any input, independent of whether a caller filtered first.
  //
  // This is DEFENCE IN DEPTH, not the policy. Which paragraphs should be
  // formatted at all is gts-atpv.32's decision (unmanaged styles -- TITLE,
  // SUBTITLE, HEADING_5, HEADING_6 -- are to be left alone and reported as
  // ignored, enforced upstream in _gcFormatPickElements). Until that lands, an
  // unmanaged heading converges to the body spec here rather than corrupting the
  // request. Do not delete this guard when .32 lands: _gcFormatApplyDocumentStyles
  // also calls this function on a path the picker does not gate.
  var isHeading  = _gcFmtIsHeadingStyle(styleId);
  var sizePt     = isHeading ? _GC_FMT_HEADING_SIZE_PT[styleId] : 12;
  if (typeof sizePt !== 'number' || !isFinite(sizePt)) {
    GasLogger.log('gcformat.spec.unmanagedStyle', { styleId: String(styleId), fallbackSizePt: 12 });
    sizePt    = 12;
    isHeading = false;
  }
  var spacing = _GC_FMT_SPACING_PT[styleId] || _GC_FMT_SPACING_PT.NORMAL_TEXT;
  return {
    fontSize:        sizePt,
    fontFamily:      'Times New Roman',
    fontWeight:      isHeading ? 700 : 400,
    bold:            isHeading,
    foregroundColor: { red: 0, green: 0, blue: 0 },
    alignment:       isHeading ? 'CENTER' : 'START',
    // Rule 7, revised 2026-09-22 (owner decision, superseded same day): Docs
    // API expresses line spacing as a percentage of single (100=Single,
    // 150=1.5, 200=Double). Normal text reverts to 100 (single/1.0) -- the
    // 115 ("1.15" preset) experiment from earlier the same day is kept for
    // headings only, where it was never in question.
    lineSpacing:     isHeading ? 115 : 100,
    spaceAbovePt:    spacing.above,
    spaceBelowPt:    spacing.below,
    // Rule 4c (house style, 2026-09-22): headings are never indented --
    // `null` for NORMAL_TEXT means "don't touch," same convention as every
    // other heading-only field on this object (indent is left to inherit or
    // to whatever direct formatting body text already carries).
    indentStartPt:     isHeading ? 0 : null,
    indentFirstLinePt: isHeading ? 0 : null
  };
}

/** `doc.namedStyles.styles[]` entry for `styleId`, or null if absent. */
function _gcFmtNamedStyleEntry(doc, styleId) {
  var styles = (doc.namedStyles && doc.namedStyles.styles) || [];
  for (var i = 0; i < styles.length; i++) {
    if (styles[i].namedStyleType === styleId) return styles[i];
  }
  return null;
}

/**
 * Builds and (unless dryRun) executes the document-scoped batchUpdate
 * requests for rules 3/4/4a/4b/5/6a/7/8 (`document_styles` operation,
 * gts-atpv.14). Rule 2 (margins) and rule 9 (footer pagination) moved to
 * _gcFormatApplyPageSetup below — a re-partition of what used to be one
 * combined function, not a behavior change (AC3): both still run
 * unconditionally, whole-document, ignoring the resolved selection entirely
 * (bead's own scope note; no rule in this group is paragraph-scoped).
 *
 * DIFF-BASED (gts-atpv.20/.22, contract §8, supersedes this function's
 * former "would touch" counts): reads the document's CURRENT
 * `namedStyles.styles[]` entry for NORMAL_TEXT and each heading, diffs it
 * field-by-field against the desired values (_gcFmtStyleSpec), and emits an
 * UpdateNamedStyleRequest naming only the mismatched fields — only when at
 * least one field differs for that style. `applied[ruleId]` is the real
 * count of styles that needed a change on this call (0-N, always present
 * even at 0 — contract §2: "0 is a valid, expected value"), not a fixed
 * constant. A converged document reports 0 for every document_styles rule on
 * a second run.
 *
 * @param {Object}  doc    Docs.Documents.get() result — read for the
 *                         document's current named-style definitions.
 * @param {string}  docId
 * @param {boolean} dryRun When true, builds requests/findings but never
 *                         calls Docs.Documents.batchUpdate.
 * @return {Object} { applied: {ruleId: count}, findings: [{rule, message, locator}] }
 */
function _gcFormatApplyDocumentStyles(doc, docId, dryRun) {
  var requests = [];
  var applied  = {};
  var findings = [];
  var styleIds = ['NORMAL_TEXT'].concat(_GC_FMT_HEADING_STYLES);

  for (var s = 0; s < styleIds.length; s++) {
    var styleId   = styleIds[s];
    var isHeading = _gcFmtIsHeadingStyle(styleId);
    var spec      = _gcFmtStyleSpec(styleId);
    var current   = _gcFmtNamedStyleEntry(doc, styleId) || {};
    var curText   = current.textStyle || {};
    var curPara   = current.paragraphStyle || {};

    var fields    = [];
    var textStyle = {};
    var paraStyle = {};
    var hitRules  = {};

    // Font family + size — rule 5 (Normal) / rule 6a (heading).
    var curFamily = curText.weightedFontFamily && curText.weightedFontFamily.fontFamily;
    var curWeight = curText.weightedFontFamily && curText.weightedFontFamily.weight;
    if (curFamily !== spec.fontFamily || curWeight !== spec.fontWeight) {
      fields.push('textStyle.weightedFontFamily');
      textStyle.weightedFontFamily = { fontFamily: spec.fontFamily, weight: spec.fontWeight };
      hitRules[isHeading ? '6a' : '5'] = true;
    }
    var curSize = curText.fontSize && curText.fontSize.magnitude;
    if (curSize !== spec.fontSize) {
      fields.push('textStyle.fontSize');
      textStyle.fontSize = { magnitude: spec.fontSize, unit: 'PT' };
      hitRules[isHeading ? '6a' : '5'] = true;
    }

    // Bold — rule 4, heading only (contract §1: NORMAL_TEXT never asserts
    // bold at the named-style level).
    if (isHeading && !!curText.bold !== spec.bold) {
      fields.push('textStyle.bold');
      textStyle.bold = spec.bold;
      hitRules['4'] = true;
    }

    // Foreground color — rule 4a, heading only.
    if (isHeading) {
      var curColor = (curText.foregroundColor && curText.foregroundColor.color &&
                       curText.foregroundColor.color.rgbColor) || {};
      var wantColor  = spec.foregroundColor;
      var colorMatch = (curColor.red || 0) === wantColor.red &&
                        (curColor.green || 0) === wantColor.green &&
                        (curColor.blue || 0) === wantColor.blue;
      if (!colorMatch) {
        fields.push('textStyle.foregroundColor');
        textStyle.foregroundColor = { color: { rgbColor: wantColor } };
        hitRules['4a'] = true;
      }
    }

    // Alignment — rule 3 (Normal, reset to inherited default per the D5
    // spike finding: name the field, leave it unset) / rule 4b (heading,
    // literal CENTER).
    var curAlignment = curPara.alignment || 'START';
    if (curAlignment !== spec.alignment) {
      fields.push('paragraphStyle.alignment');
      if (isHeading) paraStyle.alignment = spec.alignment;
      hitRules[isHeading ? '4b' : '3'] = true;
    }

    // Line spacing — rule 7, both.
    if (curPara.lineSpacing !== spec.lineSpacing) {
      fields.push('paragraphStyle.lineSpacing');
      paraStyle.lineSpacing = spec.lineSpacing;
      hitRules['7'] = true;
    }

    // Space above/below — rule 8, both, per-style values (gts-atpv.20).
    var curSpaceAbove = (curPara.spaceAbove && curPara.spaceAbove.magnitude) || 0;
    if (curSpaceAbove !== spec.spaceAbovePt) {
      fields.push('paragraphStyle.spaceAbove');
      paraStyle.spaceAbove = { magnitude: spec.spaceAbovePt, unit: 'PT' };
      hitRules['8'] = true;
    }
    var curSpaceBelow = (curPara.spaceBelow && curPara.spaceBelow.magnitude) || 0;
    if (curSpaceBelow !== spec.spaceBelowPt) {
      fields.push('paragraphStyle.spaceBelow');
      paraStyle.spaceBelow = { magnitude: spec.spaceBelowPt, unit: 'PT' };
      hitRules['8'] = true;
    }

    // Indent — rule 4c (house style, 2026-09-22), heading only: never indented.
    if (isHeading) {
      var curIndentStart = (curPara.indentStart && curPara.indentStart.magnitude) || 0;
      if (curIndentStart !== spec.indentStartPt) {
        fields.push('paragraphStyle.indentStart');
        paraStyle.indentStart = { magnitude: spec.indentStartPt, unit: 'PT' };
        hitRules['4c'] = true;
      }
      var curIndentFirstLine = (curPara.indentFirstLine && curPara.indentFirstLine.magnitude) || 0;
      if (curIndentFirstLine !== spec.indentFirstLinePt) {
        fields.push('paragraphStyle.indentFirstLine');
        paraStyle.indentFirstLine = { magnitude: spec.indentFirstLinePt, unit: 'PT' };
        hitRules['4c'] = true;
      }
    }

    if (fields.length) {
      requests.push({
        updateNamedStyle: {
          namedStyle: {
            namedStyleType: styleId,
            textStyle:      textStyle,
            paragraphStyle: paraStyle
          },
          fields: 'namedStyleType,' + fields.join(',')
        }
      });
    }

    for (var ruleId in hitRules) {
      if (Object.prototype.hasOwnProperty.call(hitRules, ruleId)) {
        applied[ruleId] = (applied[ruleId] || 0) + 1;
      }
    }
  }

  // Every rule this operation owns is present in `applied`, even at 0 — a
  // converged document must report 0, not omit the key (gts-atpv.22 AC).
  var ownedRuleIds = ['3', '4', '4a', '4b', '4c', '5', '6a', '7', '8'];
  for (var r = 0; r < ownedRuleIds.length; r++) {
    if (!(ownedRuleIds[r] in applied)) applied[ownedRuleIds[r]] = 0;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: applied, findings: findings };
}

/**
 * Builds and (unless dryRun) executes the document-scoped batchUpdate
 * requests for rules 2/9 (`page_setup` operation, gts-atpv.14 — split out of
 * the combined function _gcFormatApplyDocumentStyles used to be). Same
 * unconditional/whole-document/ignores-selection shape as that function; see
 * its header for why. Contract §1's front-matter row is explicit that
 * margins/footer pagination are NOT subject to the front-matter exclusion.
 *
 * @param {Object}  doc    Docs.Documents.get() result — read for
 *                         documentStyle (rule 9's pre-existing-footer check).
 * @param {string}  docId
 * @param {boolean} dryRun When true, builds requests/findings but never
 *                         calls Docs.Documents.batchUpdate.
 * @return {Object} { applied: {ruleId: count}, findings: [{rule, message, locator}] }
 */
function _gcFormatApplyPageSetup(doc, docId, dryRun) {
  var requests = [];
  var applied  = {};
  var findings = [];
  var docStyle = doc.documentStyle || {};

  // Rule 2 — margins. Section-level; NOT subject to the front-matter
  // exclusion (contract §1 / spec §"Front matter exclusion").
  //
  // DIFF-BASED (gts-atpv.22 follow-up fix, 2026-09-17 — live-run regression):
  // this used to push the updateDocumentStyle request and set applied['2']=1
  // UNCONDITIONALLY, every call, regardless of whether the document's current
  // margins already matched. That is exactly the "force-every-time" behavior
  // contract §8 retired for every other rule — observed live as applied['2']
  // staying flat at 1 across repeated runs on an already-converged document,
  // instead of falling to 0. A margin field is now only named in the request
  // (and only counts toward `applied`) when the document's CURRENT value is
  // missing or actually differs from the desired point value.
  var marginFields = [];
  var marginStyle  = {};
  function _gcFmtMarginMismatch(current, desiredPt) {
    var mag = current && current.magnitude;
    return mag === undefined || Math.round(mag) !== desiredPt;
  }
  if (_gcFmtMarginMismatch(docStyle.marginTop, _GC_FMT_MARGIN_PT.top)) {
    marginFields.push('marginTop');
    marginStyle.marginTop = { magnitude: _GC_FMT_MARGIN_PT.top, unit: 'PT' };
  }
  if (_gcFmtMarginMismatch(docStyle.marginBottom, _GC_FMT_MARGIN_PT.bottom)) {
    marginFields.push('marginBottom');
    marginStyle.marginBottom = { magnitude: _GC_FMT_MARGIN_PT.bottom, unit: 'PT' };
  }
  if (_gcFmtMarginMismatch(docStyle.marginLeft, _GC_FMT_MARGIN_PT.left)) {
    marginFields.push('marginLeft');
    marginStyle.marginLeft = { magnitude: _GC_FMT_MARGIN_PT.left, unit: 'PT' };
  }
  if (_gcFmtMarginMismatch(docStyle.marginRight, _GC_FMT_MARGIN_PT.right)) {
    marginFields.push('marginRight');
    marginStyle.marginRight = { magnitude: _GC_FMT_MARGIN_PT.right, unit: 'PT' };
  }
  if (marginFields.length) {
    requests.push({
      updateDocumentStyle: {
        documentStyle: marginStyle,
        fields:        marginFields.join(',')
      }
    });
    applied['2'] = 1;
  } else {
    applied['2'] = 0;
  }

  // Rule 9 — footer pagination from page 2. Toggle-only mechanism (contract
  // §1/§6): ENFORCED when the document already has a first-page/default
  // footer split (common Google Docs export artifact, present but
  // inactive); REPORT-ONLY otherwise — this route never fabricates a
  // footer/page-number field (Docs API v1 has no request that creates one
  // from nothing).
  //
  // DIFF-BASED (same gts-atpv.22 follow-up fix as rule 2 above): only emit
  // the request and count `applied['9']` when `useFirstPageHeaderFooter` is
  // not already true — previously unconditional, so a converged document
  // never reported 0.
  var hasFooterSplit = !!docStyle.defaultFooterId && !!docStyle.firstPageFooterId;
  if (hasFooterSplit) {
    if (docStyle.useFirstPageHeaderFooter !== true) {
      requests.push({
        updateDocumentStyle: {
          documentStyle: { useFirstPageHeaderFooter: true },
          fields: 'useFirstPageHeaderFooter'
        }
      });
      applied['9'] = 1;
    } else {
      applied['9'] = 0;
    }
  } else {
    findings.push({
      rule:    '9',
      message: 'footer pagination not enforced: no first-page/default footer split exists in this document (requires manual setup)',
      locator: null
    });
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: applied, findings: findings };
}

/**
 * House-style TOC entry spacing (gts-atpv.27). TOC entry paragraphs converge
 * to spaceAbove=0/spaceBelow=0. A TARGETED exception carved into the
 * front-matter exclusion (spec "Front matter exclusion",
 * gc-formatting-spec.md:135-141): only this rule opts into `descendTOC`
 * (`_gcFormatPickElements`'s `options.descendTOC`, gts-atpv.23) to reach the
 * TOC's own nested paragraph entries. No other rule's front-matter exclusion
 * changes — everything else continues to see the TOC only as its opaque
 * top-level container, exactly as before.
 *
 * gts-atpv.26's spike found this reverts when a human manually refreshes the
 * TOC in the Docs UI (Google regenerates TOC entry paragraph styles from its
 * own internal layout logic on refresh, discarding direct formatting). Per
 * the owner's 2026-09-17 reopen decision: that is not disqualifying under
 * the convergence model (gts-atpv.20/.22) — a refresh is just another "the
 * document changed since the last run" case, same as any manual edit
 * elsewhere, and the next `format` run reapplies it. No future-convergence
 * guarantee is claimed beyond "the next run fixes it again."
 *
 * PROTO3 ZERO-OMISSION (flagged by gts-atpv.26's spike comment): a Dimension
 * whose magnitude equals 0 serializes with NO magnitude key present —
 * `{unit:'PT'}`, not `{magnitude:0, unit:'PT'}`. A field that is ENTIRELY
 * ABSENT (no key at all) means "still inheriting the TOC's own un-zeroed
 * default spacing" and DOES need the request; a field PRESENT with no
 * magnitude key means "already zeroed, converged" and must NOT be
 * reapplied. See `_gcFmtTocDimConverged`. Conflating the two is exactly the
 * failure mode that would keep this rule's applied count from ever reaching
 * 0 — the same class of bug gts-atpv.22's live-run fixes addressed for
 * margins/footer pagination/numbered-list spacing this session.
 *
 * @return {Object} { applied: <count> }
 */
function _gcFormatApplyTocSpacing(doc, docId, range, dryRun) {
  var picked = _gcFormatPickElements(doc, range, { descendTOC: true }).picked;

  var requests = [];
  var count    = 0;

  for (var i = 0; i < picked.length; i++) {
    var entry = picked[i];
    if (!entry.container || entry.container.kind !== 'tableOfContents') continue;
    var element = entry.element;
    if (!element.paragraph) continue;

    var style   = element.paragraph.paragraphStyle || {};
    var aboveOK = _gcFmtTocDimConverged(style.spaceAbove);
    var belowOK = _gcFmtTocDimConverged(style.spaceBelow);
    if (aboveOK && belowOK) continue; // already converged

    requests.push({
      updateParagraphStyle: {
        range:          { startIndex: element.startIndex, endIndex: element.endIndex },
        paragraphStyle: {
          spaceAbove: { magnitude: 0, unit: 'PT' },
          spaceBelow: { magnitude: 0, unit: 'PT' }
        },
        fields: 'spaceAbove,spaceBelow'
      }
    });
    count++;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count };
}

/**
 * True when a paragraphStyle spacing Dimension (spaceAbove/spaceBelow) is
 * already converged to 0 — see `_gcFormatApplyTocSpacing`'s header for the
 * proto3 zero-omission reasoning this exists to get right.
 */
function _gcFmtTocDimConverged(dim) {
  if (dim === undefined) return false;
  return dim.magnitude === undefined || dim.magnitude === 0;
}

/* ========================================================================== *
 * STRUCTURE RULES — HEADING CLASSIFICATION OVER SELECTION (gts-atpv.5)
 * Contract: docs/interfaces/gc-format.md §1, rule 6/6a/6b.
 * Values: knowledge-base/references/gc-formatting-spec.md rule 6/6b.
 * Mirrors document_format/classify.py's classify_style — ported verbatim
 * per the contract's own note that the regex is language-agnostic. Docs API
 * expresses font size directly in points ({magnitude, unit:'PT'}), unlike
 * OOXML's half-points, so the fallback thresholds here are 14/13, not
 * classify.py's 28/26 half-point constants.
 *
 * ORDERING (load-bearing — this bead's own note, from the Python plan's D8
 * and pipeline order): classification MUST run before the bold lead-in
 * (gts-atpv.7) — a line matching both the Heading 3 pattern and the
 * ≤5-token lead-in pattern (e.g. "GC Policy 02:") must become a heading, not
 * get bolded as a lead-in — and MUST run before the direct-formatting strip
 * (gts-atpv.7) — the 13/14pt size fallback below reads the direct
 * `textStyle.fontSize` a strip would otherwise have already removed.
 * _handleGcFormatDocument calls this before any strip/lead-in call is ever
 * added; keep it that way when gts-atpv.7 lands.
 * ========================================================================== */

// D3 rule 1: "<authority> Policy ##: <name>", alone on the paragraph. The
// authority is required to sit directly at the start of the paragraph (1-4
// Title-Case words) so a paragraph that only *mentions* a policy mid-sentence
// does not match — ^ anchors to the very first character.
var _GC_FMT_AUTHORITY_RE_SRC = '[A-Z][A-Za-z]*(?:\\s+[A-Z][A-Za-z]*){0,3}';
var _GC_FMT_POLICY_RE    = new RegExp('^' + _GC_FMT_AUTHORITY_RE_SRC + '\\s+Policy\\s+\\d+\\s*:\\s*\\S[\\s\\S]*$');
// D3 rule 2: "Procedure ##-##", same authority-prefix anchoring. Deliberately
// the literal singular "Procedure" — "Procedures" (plural) does not match.
var _GC_FMT_PROCEDURE_RE = new RegExp('^' + _GC_FMT_AUTHORITY_RE_SRC + '\\s+Procedure\\s+\\d+-\\d+\\b[\\s\\S]*$');

/** Paragraphs already styled Heading 1/2 are never *reclassified* (AC5;
 *  spec's owner decision 2026-09-11, mirrored from classify.py's
 *  EXCLUDED_STYLES). */
var _GC_FMT_EXCLUDED_HEADING_STYLES = { HEADING_1: true, HEADING_2: true };

/**
 * Pure D3 classification (mirrors classify.py's classify_style): given a
 * paragraph's full text and the point size of its first direct run
 * formatting (or null), returns the namedStyleType it should be assigned,
 * or null if nothing warrants a heading assignment. Text pattern outranks
 * size (rule 6b); empty/whitespace-only text never classifies.
 *
 * @param {string} text
 * @param {?number} directSizePt
 * @return {?string} 'HEADING_3' | 'HEADING_4' | null
 */
function _gcFmtClassifyStyle(text, directSizePt) {
  var stripped = (text || '').replace(/^\s+|\s+$/g, '');
  if (!stripped) return null;
  if (_GC_FMT_POLICY_RE.test(stripped))    return 'HEADING_3';
  if (_GC_FMT_PROCEDURE_RE.test(stripped)) return 'HEADING_4';
  if (directSizePt === 14) return 'HEADING_3';
  if (directSizePt === 13) return 'HEADING_4';
  return null;
}

/** First direct-run fontSize (points) found on a paragraph element's runs,
 *  or null (mirrors classify.py's _direct_size_half_pt, minus the
 *  half-point conversion — Docs API's TextStyle.fontSize is already PT). */
function _gcFmtDirectSizePt(paragraphElement) {
  var els = (paragraphElement.paragraph && paragraphElement.paragraph.elements) || [];
  for (var i = 0; i < els.length; i++) {
    var ts = els[i].textRun && els[i].textRun.textStyle;
    if (ts && ts.fontSize && typeof ts.fontSize.magnitude === 'number') {
      return ts.fontSize.magnitude;
    }
  }
  return null;
}

/**
 * Builds and (unless dryRun) executes UpdateParagraphStyleRequests
 * reclassifying every in-range paragraph rule 6/6a/6b's textual-pattern or
 * size fallback identifies — never reclassifying an existing Heading 1/2,
 * never touching paragraphs outside the resolved range (AC6), and never
 * classifying a list item (numbered or bulleted, owner decision 2026-09-21).
 *
 * @param {Object} doc    Docs API Document resource.
 * @param {string} docId
 * @param {Object} range  Contract §3 descriptor, or undefined/null.
 * @param {boolean} dryRun
 * @return {Object} { applied: <count> }
 */
function _gcFormatApplyClassification(doc, docId, range, dryRun) {
  var picked   = _gcFormatPickElements(doc, range).picked;
  var requests = [];
  var count    = 0;

  for (var i = 0; i < picked.length; i++) {
    var element = picked[i].element;
    if (!element.paragraph) continue;
    // gts-atpv.50: any bordered paragraph is hands-off for every rule except
    // the Policy Statement label's own dedicated rule (see
    // _gcFmtParagraphHasBorder's header) -- classification never reclassifies one.
    if (_gcFmtParagraphHasBorder(element)) continue;

    var currentStyle = (element.paragraph.paragraphStyle &&
                         element.paragraph.paragraphStyle.namedStyleType) || null;
    if (_GC_FMT_EXCLUDED_HEADING_STYLES[currentStyle]) continue; // AC5: never reclassify H1/H2
    // Owner decision 2026-09-21: list content (numbered OR bulleted --
    // `paragraph.bullet` is present for both) is never classified. A list
    // item's rendered number/bullet is Docs-generated metadata, not part of
    // the paragraph's own text, so a coincidental "<Authority> Policy ##:"/
    // "<Authority> Procedure ##-##" text match inside a list item must not
    // turn it into a Heading 3/4 (mirrors gcformat_spec/classify.py's
    // _is_list_item guard).
    if (element.paragraph.bullet) continue;

    var text     = _gcFormatElementText(element);
    var newStyle = _gcFmtClassifyStyle(text, _gcFmtDirectSizePt(element));
    if (!newStyle || newStyle === currentStyle) continue;

    requests.push({
      updateParagraphStyle: {
        range:          { startIndex: element.startIndex, endIndex: element.endIndex },
        paragraphStyle: { namedStyleType: newStyle },
        fields:         'namedStyleType'
      }
    });
    // Forward-propagate into the in-memory snapshot (gts-v4d7): `element` is a LIVE REFERENCE
    // into `doc.body.content[]` (_gcFormatPickElements's own header names this an invariant --
    // it returns the actual child, never a copy), so this write is visible to any LATER stage
    // that reads the same shared `doc` object -- specifically _gcFormatApplyLeadIns' read of
    // this exact field below (rule 8a: "classification always wins", never bold a lead-in on a
    // heading). Before the single-invocation collapse, each stage re-fetched the live document
    // via its own Docs.Documents.get, so a structure-stage's persisted batchUpdate was
    // naturally visible to the next stage's fresh fetch; with one shared snapshot across all
    // stages there is no second fetch, so the mutation this rule is ABOUT to persist must also
    // be applied here, in memory, or a paragraph promoted to a heading this same call would
    // still read as unclassified to every subsequent stage in this invocation (dryRun
    // included: the preview must show the same cascade a real run would produce, even though
    // nothing is persisted). UNENFORCED INVARIANT: this line only works because `element` is
    // shared by reference with what _gcFormatApplyLeadIns iterates -- if _gcFormatPickElements
    // (or _gcFormatBodyChildren underneath it) ever changes to return clones/copies, this write
    // becomes invisible to that later read with no error of any kind. Do not "simplify" this to
    // build a new object here.
    element.paragraph.paragraphStyle = element.paragraph.paragraphStyle || {};
    element.paragraph.paragraphStyle.namedStyleType = newStyle;
    count++;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count };
}

/* ========================================================================== *
 * FORMAT RULES — LEAD-IN, STRIP, LIST SPACING, CLEANUP (gts-atpv.7)
 * Contract: docs/interfaces/gc-format.md §1, rules 8a/8b, "Direct-formatting
 * strip scope", "Blank-paragraph cleanup".
 * Values: knowledge-base/references/gc-formatting-spec.md rules 8a/8b and the
 * "Direct-formatting strip scope"/"Blank-paragraph cleanup" structural rules.
 * Mirrors document_format/strip.py, lists.py, cleanup.py, and the lead-in
 * half of transform.py.
 *
 * ORDERING (load-bearing, this bead's own note from the Python plan's D8 and
 * pipeline order): strip runs AFTER classification (gts-atpv.5) — the 13/14pt
 * size fallback there reads direct textStyle.fontSize the strip would
 * otherwise have already removed — and BEFORE the bold lead-in, otherwise the
 * lead-in's own bold run gets stripped again in the same pass.
 * _handleGcFormatDocument calls these in that order; keep it that way.
 * ========================================================================== */

/** Rule 8a URL-scheme exclusion list (spec §8a). */
var _GC_FMT_URL_SCHEMES = {
  http: 1, https: 1, ftp: 1, ftps: 1, mailto: 1, file: 1, ssh: 1, tel: 1, data: 1
};

// Up to 5 leading alphabetic tokens + colon (colon followed by whitespace or
// end-of-paragraph); optional single leading '*' tolerated in the bolded span.
var _GC_FMT_LEADIN_RE = /^(\*)?([A-Za-z]+(?:\s+[A-Za-z]+){0,4}):(\s|$)/;

// gts-atpv.52: up to 5 leading alphabetic tokens immediately followed by the
// literal word 'means' (whitespace on both sides, or end-of-paragraph after
// it) — the bylaws' definitions-section pattern ("Fiscal Year means ...").
// Sibling to the colon lead-in above: the label is bolded, 'means' and the
// rest of the paragraph are not (contrast with the colon case, where the
// colon itself is part of the bolded span).
var _GC_FMT_DEFINITION_RE = /^([A-Za-z]+(?:\s+[A-Za-z]+){0,4})\s+means(\s|$)/;

/**
 * Returns the character length of the bold span for a lead-in match, or null
 * if `text` matches neither lead-in pattern. Tries the colon pattern first
 * (span = leading '*' + tokens + ':', trailing whitespace/EOP excluded;
 * excludes a single-token URL-scheme false match, rule 8a), then the
 * 'means'-definition pattern (span = the label tokens only — 'means' itself
 * and the separating whitespace are never part of the bolded span).
 */
function _gcFmtLeadInSpanLength(text) {
  text = text || '';
  var m = _GC_FMT_LEADIN_RE.exec(text);
  if (m) {
    var tokens = m[2].split(/\s+/);
    if (tokens.length === 1 && _GC_FMT_URL_SCHEMES[tokens[0].toLowerCase()]) return null;
    return m[0].length - m[3].length;
  }
  var d = _GC_FMT_DEFINITION_RE.exec(text);
  if (d) return d[1].length;
  return null;
}

/** True for any of the four heading named styles (rule 8a: never applied to
 *  a paragraph carrying any Heading style — classification always wins). */
function _gcFmtIsHeadingStyle(namedStyleType) {
  return !!namedStyleType && namedStyleType.indexOf('HEADING_') === 0;
}

/** True when every text run overlapping [spanStart, spanEnd) in `element`
 *  already has `textStyle.bold === true` — i.e. rule 8a's lead-in bolding is
 *  already converged for this span and re-applying it would be a no-op.
 *  A span with no overlapping runs (shouldn't happen for a real lead-in
 *  match) is treated as NOT converged, so it still gets a request. */
function _gcFmtSpanIsBold(element, spanStart, spanEnd) {
  var runs = element.paragraph.elements || [];
  var sawRun = false;
  for (var r = 0; r < runs.length; r++) {
    var run = runs[r];
    if (!run.textRun) continue;
    if (run.endIndex <= spanStart || run.startIndex >= spanEnd) continue;
    sawRun = true;
    if (!(run.textRun.textStyle && run.textRun.textStyle.bold === true)) return false;
  }
  return sawRun;
}

/** True when `run` is a text run consisting solely of the paragraph mark — the
 *  trailing '\n' Docs reports as the last element of every paragraph. Such a
 *  run renders no glyph, so no run-level text property on it is visible.
 *  See _gcFormatApplyStrip's gts-nijw carve-out for why strip skips them. */
function _gcFmtRunIsParagraphMark(run) {
  return !!(run && run.textRun && run.textRun.content === '\n');
}

/**
 * Builds and (unless dryRun) executes UpdateTextStyleRequests bolding each
 * in-range paragraph's lead-in span (rule 8a). Skips headings and paragraphs
 * with no lead-in match.
 *
 * @return {Object} { applied: <count> }
 */
function _gcFormatApplyLeadIns(doc, docId, range, dryRun) {
  var picked   = _gcFormatPickElements(doc, range).picked;
  var requests = [];
  var count    = 0;

  for (var i = 0; i < picked.length; i++) {
    var element = picked[i].element;
    if (!element.paragraph) continue;
    // gts-atpv.50: bordered paragraph -- hands off, see _gcFmtParagraphHasBorder.
    if (_gcFmtParagraphHasBorder(element)) continue;

    // LOAD-BEARING READ (gts-v4d7): in a single gc_format_run invocation (one shared `doc`
    // across all internal stages, no re-fetch between them), this namedStyleType can be a
    // value _gcFormatApplyClassification's `structure` stage wrote to this SAME element just
    // moments ago, in the same call -- see that write site's own comment. It is visible here
    // only because _gcFormatPickElements hands back live references, not copies (that
    // function's own header names this invariant). If that ever stops being true, this check
    // silently reads stale/unclassified styles and rule 8a ("classification always wins")
    // starts bolding lead-ins on paragraphs classification just promoted to headings.
    var namedStyle = (element.paragraph.paragraphStyle &&
                       element.paragraph.paragraphStyle.namedStyleType) || null;
    if (_gcFmtIsHeadingStyle(namedStyle)) continue;

    var text     = _gcFormatElementText(element);
    var spanLen  = _gcFmtLeadInSpanLength(text);
    if (!spanLen) continue;

    var spanStart = element.startIndex;
    var spanEnd   = element.startIndex + spanLen;
    if (_gcFmtSpanIsBold(element, spanStart, spanEnd)) continue; // already converged

    requests.push({
      updateTextStyle: {
        range:     { startIndex: spanStart, endIndex: spanEnd },
        textStyle: { bold: true },
        fields:    'bold'
      }
    });
    count++;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count };
}

/** True when `styleId` is NORMAL_TEXT or a known heading style; anything
 *  else (TITLE/SUBTITLE, or a value this project has no spec for) falls
 *  back to NORMAL_TEXT's spec, matching Docs API's own "defaults to
 *  NORMAL_TEXT" resolution when a paragraph carries no namedStyleType. */
function _gcFmtResolvedSpecStyleId(namedStyleType) {
  if (_gcFmtIsHeadingStyle(namedStyleType) || namedStyleType === 'NORMAL_TEXT') return namedStyleType;
  return 'NORMAL_TEXT';
}

/**
 * Structural "boxed paragraph" signature (gts-atpv.25): a paragraph carrying
 * both a background shading and a border on at least one side is the
 * policy-box pattern confirmed against the real document corpus
 * (knowledge-base/references/gts-283i-raw-capture/README.md — paragraph-level
 * `paragraphStyle.shading.backgroundColor` + `border{Top,Bottom,Left,Right}`,
 * NOT a table cell; this document set has no tables). Generalized as a
 * structural match rather than a literal text match on "Policy Statement"
 * (this bead's own AC: "generalise the matching mechanism rather than
 * hardcoding one string") — any future box-based semantic paragraph rule
 * reuses this same detector rather than inventing its own.
 *
 * @param {Object} element  a body content child (picked element).
 * @return {boolean}
 */
function _gcFmtParagraphIsBoxed(element) {
  if (!element.paragraph) return false;
  var pStyle     = element.paragraph.paragraphStyle || {};
  var hasShading = !!(pStyle.shading && pStyle.shading.backgroundColor);
  return hasShading && _gcFmtStyleHasBorder(pStyle);
}

/** Shared primitive: true when a raw `paragraphStyle` object (either a
 *  main-doc `element.paragraph.paragraphStyle` or a Doc Format Status
 *  tab's own raw `paragraph.paragraphStyle`) carries a VISIBLE border on any
 *  side. Both `_gcFmtParagraphIsBoxed`/`_gcFmtParagraphHasBorder` (rule-engine,
 *  element-wrapped) and `_gcFmtDocStatusBorderGroupFindings` (Doc Format
 *  Status scan, raw paragraph) share this rather than duplicating the same
 *  four-field OR (gts-atpv.50/gts-atpv.51).
 *
 *  Bug fix 2026-09-21: the Docs API always resolves and returns a
 *  `borderTop`/etc. object once a paragraph's style is resolved, even when
 *  no border is drawn -- an unset/zero-width border serializes as
 *  `{width: {unit: 'PT'}}` with no `magnitude` key (proto3 JSON omits the
 *  zero value), vs. a real border's `{width: {magnitude: 1, unit: 'PT'}}`.
 *  Checking mere key presence (the old `!!pStyle.borderTop`) therefore
 *  false-positived on most paragraphs in a doc -- confirmed against
 *  `knowledge-base/references/gts-283i-raw-capture/`: 108 of 3083 paragraphs
 *  carried a `borderTop` object, but only the actually-boxed ones had
 *  `width.magnitude > 0`. Must check the resolved magnitude, not presence. */
function _gcFmtStyleHasBorder(pStyle) {
  pStyle = pStyle || {};
  function visible(b) {
    return !!(b && b.width && b.width.magnitude > 0);
  }
  return visible(pStyle.borderTop) || visible(pStyle.borderBottom) ||
         visible(pStyle.borderLeft) || visible(pStyle.borderRight);
}

/**
 * Border-only structural signature (gts-atpv.50, owner decision 2026-09-22):
 * a paragraph carrying a border on ANY side — independent of shading, a
 * superset of `_gcFmtParagraphIsBoxed`'s shading+border pair — gets NO GC
 * Format rule applied to it at all: not strip, not structure/heading
 * classification, not the 8a lead-in bold, not 8b list spacing, not blank-
 * paragraph cleanup. The sole exception is the Policy Statement LABEL
 * paragraph (`_gcFmtParagraphIsPolicyStatementLabel`), which is always boxed
 * (shading+border) and gets its own dedicated rule (`_gcFormatApplyPolicyStatement`)
 * instead — every rule below that isn't that one rule must skip it exactly
 * like any other bordered paragraph.
 *
 * @param {Object} element  a body content child (picked element).
 * @return {boolean}
 */
function _gcFmtParagraphHasBorder(element) {
  if (!element.paragraph) return false;
  return _gcFmtStyleHasBorder(element.paragraph.paragraphStyle);
}

/**
 * True when `element` is specifically the "Policy Statement" LABEL paragraph
 * — the boxed structural signature (`_gcFmtParagraphIsBoxed`) PLUS the
 * paragraph's own trimmed text reading exactly "Policy Statement".
 *
 * CORRECTED SCOPE (owner live-review finding, 2026-09-17 — see gts-atpv.25's
 * bd comment): the box/shading+border signature alone matches EVERY
 * paragraph inside a Policy Statement callout (the label line and every body
 * paragraph beneath it — raw capture confirms all of them individually carry
 * the same shading+border, knowledge-base/references/gts-283i-raw-capture/
 * README.md §"Box/table-cell structural confirmation"). Applying the desired
 * state (NORMAL_TEXT + bold + centered, all other direct formatting cleared)
 * to the WHOLE box was visually confirmed wrong: only the single paragraph
 * whose text literally reads "Policy Statement" gets that treatment; every
 * other paragraph in the same box is a normal body paragraph and must fall
 * through to whatever generic rules (strip, etc.) would otherwise apply —
 * this is why the structural signature alone is insufficient and a text
 * check is required in addition to it, not instead of it (the bead's own AC
 * "generalise the matching mechanism rather than hardcoding one string" is
 * satisfied by keeping `_gcFmtParagraphIsBoxed` as the reusable structural
 * primitive future box-based rules can share; this function is this ONE
 * rule's own additional text criterion layered on top, the same way a future
 * box-based rule would define its own).
 *
 * @param {Object} element  a body content child (picked element).
 * @return {boolean}
 */
function _gcFmtParagraphIsPolicyStatementLabel(element) {
  if (!_gcFmtParagraphIsBoxed(element)) return false;
  var text = (_gcFormatElementText(element) || '').replace(/^\s+|\s+$/g, '');
  return text === 'Policy Statement';
}

/**
 * Per-element convergence walk — REPLACES the former D5 direct-formatting
 * strip entirely (gts-atpv.20/.22, contract §8; "Direct-formatting strip
 * scope" row is SUPERSEDED, not this function's name/rule id, which stay
 * 'strip' for external-shape compatibility — same `applied`/`stripped`
 * return shape, same contract §5 change-report feed).
 *
 * For every in-range paragraph, resolves which named style currently
 * governs it (_gcFmtResolvedSpecStyleId) and asserts only
 * fontSize/weightedFontFamily/bold/foregroundColor (run, excluding
 * hyperlink-styled runs) and alignment/spaceAbove/spaceBelow/indentStart/
 * indentFirstLine (paragraph, the last two heading-only per rule 4c) to
 * match that style's desired values (_gcFmtStyleSpec) — and only where a
 * DIRECT OVERRIDE is present and its VALUE differs. No separate strip step:
 * a property is only ever set to the style's specific value, never cleared
 * to "inherit" — visually identical to the old clear-to-inherit result once
 * `document_styles` has asserted the named style itself, but this is what
 * makes a second run's applied count fall to zero (an override already
 * matching the desired value is left alone, not re-touched) instead of
 * re-emitting a reset for every present property on every call.
 *
 * A property absent from the run/paragraph is never touched here — it is
 * already inheriting from the named style, which `document_styles` is
 * responsible for keeping correct (contract §8's per-element walk runs
 * AFTER `document_styles`, same call, when both are requested).
 *
 * Preserved by construction, exactly as before: italic/underline/
 * superscript/paragraph shading/paragraph border/everything not named above
 * — never referenced by any field mask this function builds — and any run
 * whose `textStyle.link` is set (hyperlink appearance).
 *
 * @param {?Object} options  {darkTextNormal, darkTextHeadings} -- false turns
 *   the near-black -> black correction off for that paragraph class; omitted
 *   means on.
 * @return {Object} { applied: <count>, stripped: [{property, locator}] }
 *   `stripped` feeds gts-atpv.9's change report (OD1 visibility requirement).
 */
function _gcFormatApplyStrip(doc, docId, range, dryRun, options) {
  var picked   = _gcFormatPickElements(doc, range).picked;
  var darkNormal   = !(options && options.darkTextNormal === false);
  var darkHeadings = !(options && options.darkTextHeadings === false);
  var requests = [];
  var stripped = [];
  var count    = 0;

  for (var i = 0; i < picked.length; i++) {
    var ordinal = picked[i].ordinal;
    var element = picked[i].element;
    if (!element.paragraph) continue;
    // gts-atpv.50: bordered paragraph -- hands off entirely, including the
    // Policy Statement label (its own rule, _gcFormatApplyPolicyStatement, is
    // the sole thing that still touches it; strip is not that rule). This
    // supersedes the former partial alignment/bold-only carve-out below.
    if (_gcFmtParagraphHasBorder(element)) continue;

    var namedStyleType = (element.paragraph.paragraphStyle &&
                           element.paragraph.paragraphStyle.namedStyleType) || 'NORMAL_TEXT';
    var spec = _gcFmtStyleSpec(_gcFmtResolvedSpecStyleId(namedStyleType));

    // Rule 8a carve-out (gts-atpv.20 owner decision, 2026-09-16): "bold => STRIP
    // across NORMAL_TEXT paragraphs, EXCEPT the 'Label:' lead-in span." Strip's
    // spec.bold is a single per-STYLE value (false for NORMAL_TEXT), but the
    // lead-in span within an otherwise-Normal paragraph has its own desired
    // bold=true carried by rule 8a (_gcFormatApplyLeadIns). Without this
    // exclusion strip and 8a fight over the same span every call: strip reads
    // the lead-in span as "bold=true, wrong for this style" and unbolds it via
    // batchUpdate, while 8a (reading the same pre-call doc snapshot, not
    // strip's not-yet-visible write) sees "already bold" and skips — so the
    // paragraph ends each run unbolded and the mismatch reappears next run,
    // never converging (observed live: 'strip' held at a constant non-zero
    // count across repeated real runs on an already-formatted document).
    // Excluding the span here removes the two-rule race entirely: strip never
    // asserts bold within it, so 8a is the sole authority for that span's bold
    // state, exactly matching the owner's "compute the paragraph's bold desired
    // state once ... the strip-before-lead-in ordering requirement dissolves"
    // decision.
    var leadInStart = -1, leadInEnd = -1;
    if (!_gcFmtIsHeadingStyle(namedStyleType)) {
      var pText    = _gcFormatElementText(element);
      var spanLen  = _gcFmtLeadInSpanLength(pText);
      if (spanLen) {
        leadInStart = element.startIndex;
        leadInEnd   = element.startIndex + spanLen;
      }
    }

    // gts-atpv.22 follow-up carve-out (2026-09-17, live-run regression; widened
    // to spaceAbove 2026-09-21, owner decision -- numbered-list items get NO
    // space before or after any line, except a single line of space after the
    // list's last item): same race class as the rule 8a and gts-atpv.25
    // carve-outs above, this time over `spaceAbove`/`spaceBelow`. A
    // numbered-list item's desired spacing (spaceAbove=0 always, spaceBelow=0
    // between consecutive items of the same list / 12pt on the list's last
    // item — _gcFormatApplyListSpacing, rule 8b) never matches NORMAL_TEXT's
    // own spec.spaceAbovePt/spaceBelowPt (fixed per-style line-height values).
    // Without this exclusion strip and list-spacing fight over the same
    // fields every call exactly like strip/8a used to: observed live as
    // 'strip' and '8b' both oscillating (neither monotonically converging)
    // across three consecutive real runs on the same document instead of
    // settling once list-spacing's own value stuck. _gcFormatApplyListSpacing
    // is the sole authority for a numbered-list item's spaceAbove/spaceBelow;
    // strip still normalizes its alignment/fontSize/fontFamily/foregroundColor
    // as usual, since those never conflict with list-spacing.
    var isNumberedListItem = _gcFmtParagraphIsNumberedListItem(doc, element);

    var pStyle     = element.paragraph.paragraphStyle || {};
    var paraFields = [];
    var paraStyle  = {};
    var pPresent   = [];

    if (pStyle.alignment !== undefined && pStyle.alignment !== spec.alignment) {
      paraFields.push('alignment');
      paraStyle.alignment = spec.alignment;
      pPresent.push('alignment');
    }
    // gts-atpv.22 follow-up (2026-09-22, owner decision): lineSpacing was
    // asserted only via document_styles' named-style default (rule 7) --
    // strip never checked it, so a direct per-paragraph lineSpacing override
    // (different from the named style) survived strip untouched even though
    // font/alignment on the same paragraph converged. Same present-and-
    // differs pattern as alignment above, no isNumberedListItem carve-out
    // needed (list-spacing, rule 8b, only owns spaceAbove/spaceBelow).
    if (pStyle.lineSpacing !== undefined && pStyle.lineSpacing !== spec.lineSpacing) {
      paraFields.push('lineSpacing');
      paraStyle.lineSpacing = spec.lineSpacing;
      pPresent.push('lineSpacing');
    }
    // PROTO3 ZERO-OMISSION (2026-09-22, same gotcha _gcFormatApplyListSpacing
    // already works around, lines ~2129-2136 -- never ported to strip until
    // now): a converged/direct-override Dimension whose magnitude is 0
    // serializes as {unit:'PT'} with NO magnitude key. Reading `.magnitude`
    // directly made a genuine spaceAbove=0/spaceBelow=0 direct override read
    // as `undefined`, which the `!== undefined` presence guard then treated
    // as "field absent / inheriting" -- so a paragraph whose spacing was
    // DIRECTLY overridden to exactly 0 (the wrong value, spec wants 12/7 for
    // NORMAL_TEXT) was silently skipped forever instead of corrected. The
    // Dimension object's presence (not its magnitude) is still what signals
    // a direct override, exactly as elsewhere in this function.
    var spaceAboveDim = pStyle.spaceAbove;
    var curSpaceAbove = spaceAboveDim
      ? (spaceAboveDim.magnitude === undefined ? 0 : spaceAboveDim.magnitude)
      : undefined;
    if (!isNumberedListItem && curSpaceAbove !== undefined && curSpaceAbove !== spec.spaceAbovePt) {
      paraFields.push('spaceAbove');
      paraStyle.spaceAbove = { magnitude: spec.spaceAbovePt, unit: 'PT' };
      pPresent.push('spaceAbove');
    }
    var spaceBelowDim = pStyle.spaceBelow;
    var curSpaceBelow = spaceBelowDim
      ? (spaceBelowDim.magnitude === undefined ? 0 : spaceBelowDim.magnitude)
      : undefined;
    if (!isNumberedListItem && curSpaceBelow !== undefined && curSpaceBelow !== spec.spaceBelowPt) {
      paraFields.push('spaceBelow');
      paraStyle.spaceBelow = { magnitude: spec.spaceBelowPt, unit: 'PT' };
      pPresent.push('spaceBelow');
    }
    // Rule 4c (house style, 2026-09-22), heading only: a direct indent
    // override (e.g. a manual "Increase indent") is reset to 0, same
    // present-and-differs convergence pattern as alignment/spaceAbove/
    // spaceBelow above. spec.indentStartPt is null for NORMAL_TEXT, so this
    // never touches body text.
    if (spec.indentStartPt !== null) {
      var curIndentStart = pStyle.indentStart && pStyle.indentStart.magnitude;
      if (curIndentStart !== undefined && curIndentStart !== spec.indentStartPt) {
        paraFields.push('indentStart');
        paraStyle.indentStart = { magnitude: spec.indentStartPt, unit: 'PT' };
        pPresent.push('indentStart');
      }
      var curIndentFirstLine = pStyle.indentFirstLine && pStyle.indentFirstLine.magnitude;
      if (curIndentFirstLine !== undefined && curIndentFirstLine !== spec.indentFirstLinePt) {
        paraFields.push('indentFirstLine');
        paraStyle.indentFirstLine = { magnitude: spec.indentFirstLinePt, unit: 'PT' };
        pPresent.push('indentFirstLine');
      }
    }

    if (paraFields.length) {
      requests.push({
        updateParagraphStyle: {
          range:          { startIndex: element.startIndex, endIndex: element.endIndex },
          paragraphStyle: paraStyle,
          fields:         paraFields.join(',')
        }
      });
      for (var pi = 0; pi < pPresent.length; pi++) {
        stripped.push({ property: pPresent[pi], locator: { paragraphIndex: ordinal } });
      }
      count++;
    }

    var runs = element.paragraph.elements || [];
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r];
      if (!run.textRun) continue;
      var ts = run.textRun.textStyle || {};
      if (ts.link) continue; // hyperlink styling preserved (contract §1)

      // gts-nijw carve-out (2026-09-21, live-diagnosed): a run consisting only
      // of the paragraph mark ('\n') is excluded from every run-level
      // assertion below. Docs does not reliably persist an updateTextStyle
      // write whose range covers nothing but the paragraph mark -- the write
      // returns ok, the value reads back unchanged on the next fetch, and the
      // diff re-detects it forever. Observed live on the governance manual:
      // four HEADING paragraphs whose '\n' run carried an explicit
      // bold:false while the heading spec wants bold:true (the heading's
      // VISIBLE runs correctly had no override at all and were already
      // skipped by the `!== undefined` guards). strip held at a constant 4
      // across three consecutive real runs; raw Docs-API dump at those four
      // offsets showed each target run's entire textStyle was {"bold": false}
      // on a '\n'-only run.
      //
      // Scope of the skip is the WHOLE run, not just bold, deliberately: the
      // paragraph mark renders no glyph, so bold/foregroundColor/
      // weightedFontFamily on it are invisible by construction, and the
      // non-persistence is a property of the RANGE, not of the field -- a
      // field-by-field carve-out here would just queue up the next
      // never-converging property. TRADEOFF, stated rather than hidden:
      // fontSize on a paragraph mark DOES affect an empty paragraph's rendered
      // height, so strip no longer normalizes that one case. If Docs does not
      // persist the write there either, nothing is lost; if it does, a blank
      // paragraph with an oversized mark keeps its height. Revisit here if
      // that surfaces -- do not reintroduce a per-field exception.
      if (_gcFmtRunIsParagraphMark(run)) continue;

      var runFields = [];
      var textStyle = {};
      var rPresent  = [];

      // gts-nijw carve-out (same race class as the rule 8a / gts-atpv.25 /
      // gts-atpv.22 carve-outs above, this time over weightedFontFamily.weight):
      // the Docs API couples weightedFontFamily.weight to the run's bold state
      // (a bold run reports weight:700), and bold is independently asserted
      // below — with its own carve-outs (the 8a lead-in span, the Policy
      // Statement label) where the desired bold value legitimately differs
      // from spec.bold. Asserting weight:spec.fontWeight here fought whichever
      // rule owns that run's bold state: for a lead-in span rule 8a keeps
      // bold=true, strip read weight:700 vs spec.fontWeight:400 as a mismatch,
      // wrote weight:400, which cannot stick while the run is still bold, so
      // weight read back 700 next run and was re-detected forever (observed
      // live: 'strip' held at a constant non-zero weightedFontFamily count
      // across repeated real runs). Fix: strip only asserts fontFamily here;
      // weight is not independently assertable while bold ownership is
      // per-span, so the write carries the run's CURRENT weight forward
      // unchanged instead of forcing spec.fontWeight.
      var curFamily = ts.weightedFontFamily && ts.weightedFontFamily.fontFamily;
      var curWeight = ts.weightedFontFamily && ts.weightedFontFamily.weight;
      if (ts.weightedFontFamily !== undefined && curFamily !== spec.fontFamily) {
        runFields.push('weightedFontFamily');
        textStyle.weightedFontFamily = {
          fontFamily: spec.fontFamily,
          weight: curWeight !== undefined ? curWeight : spec.fontWeight
        };
        rPresent.push('weightedFontFamily');
      }
      var curSize = ts.fontSize && ts.fontSize.magnitude;
      if (ts.fontSize !== undefined && curSize !== spec.fontSize) {
        runFields.push('fontSize');
        textStyle.fontSize = { magnitude: spec.fontSize, unit: 'PT' };
        rPresent.push('fontSize');
      }
      var inLeadInSpan = leadInStart >= 0 &&
                         run.endIndex > leadInStart && run.startIndex < leadInEnd;
      if (!inLeadInSpan && ts.bold !== undefined && !!ts.bold !== spec.bold) {
        runFields.push('bold');
        textStyle.bold = spec.bold;
        rPresent.push('bold');
      }
      // foregroundColor is intentionally NOT normalized here (owner
      // direction, 2026-09-21, gts-atpv.49 live review): colored text and
      // strikethrough are editorial review markup the Doc Status tab exists
      // to surface, and `format` forcing color to the style spec (this
      // strip rule) or removing strikethrough would destroy that markup
      // before it could ever be read -- whether or not docStatus is
      // requested in the same call. Strikethrough was never touched by
      // strip to begin with (Docs' direct-formatting override model has no
      // per-style "strikethrough spec" to strip against); this removes the
      // one place color WAS being forced.
      //
      // Exception (owner decision, 2026-09-24): a near-black-but-non-zero
      // color (_gcFmtIsNearBlack -- e.g. export rounding leaving #010101)
      // is not editorial markup; it is forced to true black, gated per
      // paragraph style by the "Normal Text style"/"Heading style" rows
      // (options.darkTextNormal/darkTextHeadings; omitted = on). A genuine
      // color is still never touched. Moved here from the Doc Format Status
      // report, which is read-only again.
      var darkWanted = _gcFmtIsHeadingStyle(namedStyleType) ? darkHeadings : darkNormal;
      if (darkWanted && _gcFmtIsNearBlack(ts.foregroundColor)) {
        runFields.push('foregroundColor');
        textStyle.foregroundColor = { color: { rgbColor: { red: 0, green: 0, blue: 0 } } };
        rPresent.push('foregroundColor');
      }

      if (!runFields.length) continue;

      requests.push({
        updateTextStyle: {
          range:     { startIndex: run.startIndex, endIndex: run.endIndex },
          textStyle: textStyle,
          fields:    runFields.join(',')
        }
      });
      for (var ri = 0; ri < rPresent.length; ri++) {
        stripped.push({
          property: rPresent[ri],
          locator:  { paragraphIndex: ordinal, startIndex: run.startIndex, endIndex: run.endIndex }
        });
      }
      count++;
    }
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count, stripped: stripped };
}

/**
 * Builds and (unless dryRun) executes requests converging the in-range
 * "Policy Statement" LABEL paragraph — box structural signature
 * (`_gcFmtParagraphIsBoxed`) AND exact trimmed text "Policy Statement"
 * (`_gcFmtParagraphIsPolicyStatementLabel`) — to the Policy Statement desired
 * state (gts-atpv.20 AC #4, contract §8, gts-atpv.25):
 * `paragraphStyle.namedStyleType=NORMAL_TEXT` (clearing any other
 * classification), `textStyle.bold=true` across the whole paragraph,
 * `paragraphStyle.alignment=CENTER`. Diffed against current state like every
 * other element in the walk — a paragraph already converged emits no
 * request and contributes 0 to `applied` (idempotent, gts-e37z AC2).
 *
 * SCOPE CORRECTED 2026-09-17 (owner live-review finding): originally matched
 * every paragraph sharing the box's shading+border signature — the whole
 * callout, not just its label line. Visually confirmed wrong: only the
 * single "Policy Statement" paragraph gets this treatment; every other
 * paragraph in the same box is an ordinary body paragraph.
 *
 * Unlike _gcFormatApplyStrip (which only corrects an EXISTING direct
 * override, never introducing one where a property was inheriting
 * correctly), this rule DOES introduce bold/alignment as new direct
 * formatting when absent — Docs API has no custom named style for "Policy
 * Statement," so this is an intentional, scoped exception where direct
 * formatting IS the desired end state (contract §8's own note).
 *
 * Never references shading/border fields — the box's own background and
 * border are structurally untouched by construction, same guarantee as
 * every other rule in this file (contract §8's protected-properties table;
 * this bead's own AC: "Enclosing paragraph border/shading untouched").
 *
 * _gcFormatApplyStrip carries a matching carve-out (see that function's own
 * comment, "gts-atpv.25 carve-out") excluding boxed paragraphs from its own
 * alignment/bold assertions, so the two rules never race over the same
 * field the way strip and rule 8a used to before gts-atpv.22's fix — this
 * function is the sole authority for a boxed paragraph's alignment and bold
 * state; strip still normalizes its fontSize/fontFamily/foregroundColor/
 * spacing to NORMAL_TEXT as usual, since those never conflict.
 *
 * @return {Object} { applied: <count> }
 */
function _gcFormatApplyPolicyStatement(doc, docId, range, dryRun) {
  var picked   = _gcFormatPickElements(doc, range).picked;
  var requests = [];
  var count    = 0;

  for (var i = 0; i < picked.length; i++) {
    var element = picked[i].element;
    // Scope corrected 2026-09-17 (owner live-review finding): only the
    // single LABEL paragraph ("Policy Statement" itself), not every
    // paragraph sharing the box's structural shading+border signature — see
    // _gcFmtParagraphIsPolicyStatementLabel's own comment for the full
    // rationale.
    if (!_gcFmtParagraphIsPolicyStatementLabel(element)) continue;

    var pStyle       = element.paragraph.paragraphStyle || {};
    var currentStyle = pStyle.namedStyleType || 'NORMAL_TEXT';
    var paraFields   = [];
    var paraStyle    = {};

    if (currentStyle !== 'NORMAL_TEXT') {
      paraFields.push('namedStyleType');
      paraStyle.namedStyleType = 'NORMAL_TEXT';
    }
    if (pStyle.alignment !== 'CENTER') {
      paraFields.push('alignment');
      paraStyle.alignment = 'CENTER';
    }

    var paraChanged = paraFields.length > 0;
    if (paraChanged) {
      requests.push({
        updateParagraphStyle: {
          range:          { startIndex: element.startIndex, endIndex: element.endIndex },
          paragraphStyle: paraStyle,
          fields:         paraFields.join(',')
        }
      });
    }

    var runs       = element.paragraph.elements || [];
    var runChanged = false;
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r];
      if (!run.textRun) continue;
      var ts = run.textRun.textStyle || {};
      if (ts.link) continue;      // hyperlink styling preserved (contract §1)
      if (ts.bold === true) continue; // already converged

      requests.push({
        updateTextStyle: {
          range:     { startIndex: run.startIndex, endIndex: run.endIndex },
          textStyle: { bold: true },
          fields:    'bold'
        }
      });
      runChanged = true;
    }

    if (paraChanged || runChanged) count++;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count };
}

/** True when nestingLevel is a numbered (not bulleted) level — Docs API's
 *  `glyphType` (DECIMAL/UPPER_ALPHA/etc.) is the numbered-list analogue of
 *  OOXML's `numFmt`; a bulleted level carries `glyphSymbol` instead and has
 *  no `glyphType` (contract §1's spike-confirmed mechanism). */
function _gcFmtIsNumberedNestingLevel(nestingLevel) {
  return !!(nestingLevel && nestingLevel.glyphType &&
            nestingLevel.glyphType !== 'GLYPH_TYPE_UNSPECIFIED');
}

/**
 * True when `element` is a paragraph belonging to a numbered (not bulleted)
 * list — the same test `_gcFormatApplyListSpacing` uses to select rule 8b
 * candidates, factored out so `_gcFormatApplyStrip` can carve the same
 * paragraphs out of its own spaceBelow assertion (see that carve-out's
 * comment, gts-atpv.22 follow-up fix).
 */
function _gcFmtParagraphIsNumberedListItem(doc, element) {
  if (!element.paragraph || !element.paragraph.bullet) return false;
  var bullet = element.paragraph.bullet;
  var list   = doc.lists && doc.lists[bullet.listId];
  var level  = list && list.listProperties && list.listProperties.nestingLevels &&
               list.listProperties.nestingLevels[bullet.nestingLevel || 0];
  return _gcFmtIsNumberedNestingLevel(level);
}

/**
 * Rule 8b numbered-list spacing. Zero space above AND below every item of a
 * numbered list, EXCEPT the last item of a run of the SAME list (same
 * `bullet.listId`, adjacent in the document), which still gets zero above
 * but standard after-spacing (`_gcFmtStyleSpec('NORMAL_TEXT').spaceBelowPt`,
 * rule 8 — "a single line of space") below
 * — including at a boundary where a different list starts immediately after
 * (a listId change is a real break, spec §8b). Bulleted lists untouched.
 * Widened from spaceBelow-only to spaceAbove+spaceBelow 2026-09-21 (owner
 * decision). Adjacency is checked against the WHOLE document's body
 * children, not just the picked range, so a range boundary mid-list is never
 * mistaken for the list's actual last item; only paragraphs inside the
 * resolved range get a request emitted.
 *
 * @return {Object} { applied: <count> }
 */
function _gcFormatApplyListSpacing(doc, docId, range, dryRun) {
  var children = _gcFormatBodyChildren(doc);
  var picked   = _gcFormatPickElements(doc, range).picked;
  var inRange  = {};
  for (var p = 0; p < picked.length; p++) inRange[picked[p].ordinal] = true;

  var requests = [];
  var count    = 0;

  for (var i = 0; i < children.length; i++) {
    if (!inRange[i]) continue;
    var element = children[i];
    if (!_gcFmtParagraphIsNumberedListItem(doc, element)) continue;
    // gts-atpv.50: bordered paragraph -- hands off, see _gcFmtParagraphHasBorder.
    if (_gcFmtParagraphHasBorder(element)) continue;

    var bullet = element.paragraph.bullet;
    var next            = children[i + 1];
    var continuesToNext = !!(next && next.paragraph && next.paragraph.bullet &&
                              next.paragraph.bullet.listId === bullet.listId);
    var spaceAbovePt     = 0; // every list item, no exception
    // rule 8's standard after-spacing on the last item -- derived from the
    // same single source of truth as rule 8 itself (_gcFmtStyleSpec), not a
    // separately-hardcoded literal, so the two never drift apart again.
    var spaceBelowPt     = continuesToNext ? 0 : _gcFmtStyleSpec('NORMAL_TEXT').spaceBelowPt;

    // PROTO3 ZERO-OMISSION (gts-atpv.22 follow-up fix, 2026-09-17 -- live-run
    // regression): a converged Dimension whose magnitude equals 0 serializes
    // as {unit:'PT'} with NO magnitude key (same gotcha _gcFmtTocDimConverged
    // exists to handle for TOC spacing). Reading `.magnitude` directly made
    // an already-correct spaceBelow=0 paragraph (`continuesToNext===true`,
    // the common case -- every non-last item in a list run) read as
    // `undefined`, which never `===` the desired `0`, so this rule
    // unconditionally re-emitted a request and re-counted EVERY such
    // paragraph on EVERY call, forever -- observed live as a large,
    // never-reaching-zero 'list_spacing' count across repeated real runs
    // (509/581 first pass, still 495 on an immediate second pass with no
    // manual edits in between) even though the actual document state was
    // already correct. Desired spaceBelowPt=12 (the run's last item) was
    // never affected -- 12 is never omitted, so that branch always compared
    // correctly. spaceAbovePt is ALWAYS 0, so the same zero-omission gotcha
    // applies to it on every list item, not just the common case.
    var pStyle = element.paragraph.paragraphStyle || {};
    var spaceAboveDim = pStyle.spaceAbove;
    var curSpaceAbove = spaceAboveDim
      ? (spaceAboveDim.magnitude === undefined ? 0 : spaceAboveDim.magnitude)
      : undefined; // field wholly absent -- unknown/inherited, not provably 0
    var spaceBelowDim = pStyle.spaceBelow;
    var curSpaceBelow = spaceBelowDim
      ? (spaceBelowDim.magnitude === undefined ? 0 : spaceBelowDim.magnitude)
      : undefined; // field wholly absent -- unknown/inherited, not provably 0

    var paraStyle = {};
    var fields    = [];
    if (curSpaceAbove !== spaceAbovePt) {
      paraStyle.spaceAbove = { magnitude: spaceAbovePt, unit: 'PT' };
      fields.push('spaceAbove');
    }
    if (curSpaceBelow !== spaceBelowPt) {
      paraStyle.spaceBelow = { magnitude: spaceBelowPt, unit: 'PT' };
      fields.push('spaceBelow');
    }
    if (!fields.length) continue; // already converged

    requests.push({
      updateParagraphStyle: {
        range:          { startIndex: element.startIndex, endIndex: element.endIndex },
        paragraphStyle: paraStyle,
        fields:         fields.join(',')
      }
    });
    count++;
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count };
}

/**
 * D7 guarded blank-paragraph cleanup. Removable only if the paragraph has no
 * visible text AND none of: an inline/positioned object, a horizontal rule,
 * a page/column break, a footnote reference, or a rich-link/auto-text field
 * marker — and does not terminate its enclosing section (spec §"Blank-
 * paragraph cleanup"; every guard here exists because removing it destroyed
 * something real on the Python/OOXML side).
 *
 * **Section-terminal guard (gts-atpv.31, root-caused live against the
 * testmanual doc — "Invalid requests[387].deleteContentRange: ... Cannot
 * delete the requested range"):** every section in a Docs document — the
 * body, and independently each header/footer/footnote/table-cell
 * "mini-section" — must end with a trailing paragraph mark; `deleteContentRange`
 * refuses any delete that would remove it. This function only ever walks
 * top-level `doc.body.content[]` (never descending into header/footer/
 * footnote/table-cell content, which live in separate maps/structures this
 * function never touches), so the only two ways a candidate can be a
 * section terminator here are: (a) it is the last element of the whole body
 * content array, or (b) the very next sibling in that array is a
 * `sectionBreak` (a mid-document section change — Northlake-style documents
 * with distinct page setups commonly have these, and were previously
 * unhandled: only the single whole-body-final-paragraph case was excluded).
 * Both cases are checked below via `_gcFmtParagraphEndsSection`.
 *
 * THIS EXCLUSION IS PERMANENT/STRUCTURAL, not a transient "not this run"
 * state: a paragraph that is the sole/last paragraph of a section can never
 * become deletable by a later run, because Docs enforces "every section ends
 * with a trailing paragraph mark" as an invariant of the section itself, not
 * a fact about this paragraph's current neighbors. Deleting paragraphs
 * *before* it in the same section does not change its role as the
 * terminator; the only way this paragraph stops being the terminator is if a
 * later paragraph is inserted after it (a structural document edit, not
 * something this cleanup rule performs). So there is no future-convergence
 * story here (unlike other 8b/cleanup candidates, which do converge toward 0
 * over repeated runs per gts-atpv.20) — this preserved paragraph is expected
 * to keep showing up in every future run's report, by design.
 *
 * Per this project's stated policy (a rule with no safe mechanism degrades
 * to a report finding, never a silent skip or an unsafe apply): a
 * section-terminal candidate is still counted and reported — via a
 * `{rule:'cleanup', ...}` finding, same shape rule 9's "not enforced"
 * disposition already uses — rather than silently vanishing from the
 * candidate count the way the pre-fix code silently `continue`d past the
 * body's own final paragraph with no report at all.
 *
 * **Comment-anchor guard — open seam, not implemented (contract §7,
 * recorded via `bd remember`, not silently dropped):** Docs API comments are
 * Drive-anchored, not an inline body marker the way OOXML's
 * commentRangeStart/End are, so there is no in-body signal this guard can
 * check. A paragraph holding only a comment anchor and no visible text can
 * still be removed here.
 * Bookmark guard: checked via `paragraph.bookmarkIds` defensively (Docs API
 * does not document this field on Paragraph as of this writing, but the
 * check is free and forward-compatible if it is ever populated).
 *
 * @return {Object} { applied: <count>, findings: [{rule, message, locator}] }
 *   `applied` counts paragraphs actually removed (or that would be, under
 *   dryRun) this call; `findings` carries one entry per candidate preserved
 *   because it terminates its enclosing section.
 */
function _gcFormatApplyCleanup(doc, docId, range, dryRun) {
  var children = _gcFormatBodyChildren(doc);
  var picked   = _gcFormatPickElements(doc, range).picked;
  var inRange  = {};
  for (var p = 0; p < picked.length; p++) inRange[picked[p].ordinal] = true;

  // Merge contiguous removable paragraphs into a single range instead of one
  // deleteContentRange request per paragraph. A run of several back-to-back
  // blank paragraphs (real example: this document's own front matter, five
  // in a row right after "COVER PAGE") submitted as separate adjacent
  // requests in one batchUpdate call is rejected by the Docs API --
  // "Invalid requests[N].deleteContentRange: Invalid deletion range. Cannot
  // delete the requested range" -- discovered live, gts-atpv.14 follow-up.
  // One request spanning the whole contiguous run is both what the API
  // accepts and a smaller diff, not a workaround so much as the correct
  // shape for this case.
  var ranges   = [];
  var count    = 0;
  var findings = [];

  for (var i = 0; i < children.length; i++) {
    if (!inRange[i]) continue;
    var element = children[i];
    if (!_gcFmtParagraphIsRemovable(element)) continue;

    if (_gcFmtParagraphEndsSection(children, i)) {
      // Structural exclusion (see header comment): Docs will never allow
      // deleting through this paragraph. Count/report it, never silently drop it.
      findings.push({
        rule:    'cleanup',
        message: 'blank paragraph preserved: terminates its enclosing section ' +
                  '(Docs API forbids deleting a section\'s final paragraph)',
        locator: { paragraphIndex: i }
      });
      continue;
    }

    if (_gcFmtParagraphIsTableBuffer(children, i)) {
      // Same structural class as the section-terminal guard above, newly hit
      // now that the corpus has table examples (gts-atpv.50/.51 follow-up):
      // Docs requires at least one paragraph mark between a table and its
      // neighboring block element (another table, a sectionBreak, or a body
      // boundary). Only the single paragraph actually touching the table is
      // guarded -- other blank paragraphs further from the table in the same
      // run still merge/delete normally, exactly like the sectionBreak case.
      findings.push({
        rule:    'cleanup',
        message: 'blank paragraph preserved: adjoins a table ' +
                  '(Docs API forbids deleting a table\'s buffer paragraph)',
        locator: { paragraphIndex: i }
      });
      continue;
    }

    var last = ranges.length ? ranges[ranges.length - 1] : null;
    if (last && element.startIndex === last.endIndex) {
      last.endIndex = element.endIndex; // contiguous with the previous removable paragraph -- extend it
    } else {
      ranges.push({ startIndex: element.startIndex, endIndex: element.endIndex });
    }
    count++;
  }

  if (!dryRun && ranges.length) {
    // Descending order: each deletion shifts later indices, so later ranges
    // must be built and applied from the tail of the document first.
    ranges.sort(function (a, b) { return b.startIndex - a.startIndex; });
    var requests = ranges.map(function (r) { return { deleteContentRange: { range: r } }; });
    _gcFmtBatchUpdate(docId, requests);
  }

  return { applied: count, findings: findings };
}

/**
 * True when `children[i]` is the last paragraph of its enclosing section:
 * either the last element of the whole body content array, or immediately
 * followed by a `sectionBreak` element (a mid-document section change).
 * `children` is `_gcFormatBodyChildren(doc)` — top-level `body.content[]`
 * minus the leading sectionBreak; this function never descends into
 * header/footer/footnote/table-cell content (those are never candidates
 * here in the first place — `_gcFormatApplyCleanup` only ever walks this
 * same top-level array), so those "mini-section" cases need no separate
 * check on this path.
 *
 * @param {Array} children  `_gcFormatBodyChildren(doc)` result.
 * @param {number} i        index into `children` being tested.
 * @return {boolean}
 */
function _gcFmtParagraphEndsSection(children, i) {
  if (i === children.length - 1) return true; // last paragraph of the whole body
  var next = children[i + 1];
  return !!(next && next.sectionBreak);
}

/**
 * True when `children[i]` is the sole paragraph directly touching a table —
 * either the paragraph immediately preceding a table, or the paragraph
 * immediately following one. Root-caused live (2026-09-22) against a doc with
 * a newly-added table example: a run of blank paragraphs bridging a table and
 * the next block element got merged into one `deleteContentRange` covering
 * the whole run, which Docs rejected ("Invalid deletion range. Cannot delete
 * the requested range.") because removing all of them would leave the table
 * with zero adjoining paragraph marks -- the same class of invariant as
 * `_gcFmtParagraphEndsSection`'s sectionBreak case (gts-atpv.31), just never
 * exercised before because the corpus this rule was developed against had no
 * tables (see `_gcFmtParagraphIsBoxed`'s header). Only the single element
 * actually touching the table is guarded; earlier/later blanks in the same
 * run still merge and delete normally.
 *
 * @param {Array} children  `_gcFormatBodyChildren(doc)` result.
 * @param {number} i        index into `children` being tested.
 * @return {boolean}
 */
function _gcFmtParagraphIsTableBuffer(children, i) {
  var prev = i > 0 ? children[i - 1] : null;
  var next = children[i + 1];
  return !!((prev && prev.table) || (next && next.table));
}

/** See _gcFormatApplyCleanup's header for the comment-anchor open seam.
 *  gts-atpv.50: a bordered blank paragraph is never removable -- deleting it
 *  is itself a formatting rule "applying" to a paragraph the border marks
 *  hands-off (see _gcFmtParagraphHasBorder). */
function _gcFmtParagraphIsRemovable(element) {
  if (!element.paragraph) return false;
  if (_gcFmtParagraphHasBorder(element)) return false;
  if (_gcFormatElementText(element).replace(/\s+/g, '') !== '') return false;

  var runs = element.paragraph.elements || [];
  for (var i = 0; i < runs.length; i++) {
    var pe = runs[i];
    if (pe.inlineObjectElement || pe.positionedObjectId || pe.horizontalRule ||
        pe.pageBreak || pe.columnBreak || pe.footnoteReference ||
        pe.richLink || pe.autoText || pe.person || pe.equation) {
      return false;
    }
  }
  if (element.paragraph.bookmarkIds && element.paragraph.bookmarkIds.length) return false;

  return true;
}

/* ========================================================================== *
 * TIER C REPORT (gts-atpv.9)
 * Contract: docs/interfaces/gc-format.md §1/§5, rules 10/11/11a.
 * Values: knowledge-base/references/gc-formatting-spec.md rules 10/11/11a.
 * Mirrors document_format/report.py. NOTHING HERE MUTATES THE DOCUMENT —
 * that disposition is the point of Tier C (reordering/deleting user content
 * is destructive); every function below only reads `doc` and returns
 * findings.
 * ========================================================================== */

/** Rule 10 sort key: text before the first comma (last name), or the whole
 *  entry when there is no comma (spec §10). */
function _gcFmtBiblioSortKey(text) {
  var idx = text.indexOf(',');
  return (idx >= 0 ? text.slice(0, idx) : text).replace(/^\s+|\s+$/g, '').toLowerCase();
}

/**
 * Rule 10 — bibliography entries not alphabetical. Scoped to the
 * bibliography section only: the non-blank paragraphs between a heading
 * paragraph whose text is exactly "Bibliography" (case-insensitive) and the
 * next heading paragraph (or end of body). Body only (front matter
 * excluded, spec's default). A document with no such heading produces no
 * findings. Mirrors document_format/report.py _bibliography_entries().
 * One finding per adjacent pair found out of order; never mutates.
 *
 * @return {Array} findings
 */
function _gcFmtReportBibliography(doc) {
  var children            = _gcFormatBodyChildren(doc);
  var frontMatterEndIndex = _gcFormatFrontMatterEnd(doc);
  var findings            = [];
  var prevKey             = null;
  var inSection           = false;

  for (var i = 0; i < children.length; i++) {
    var element = children[i];
    if (!element.paragraph || element.endIndex <= frontMatterEndIndex) continue;

    var style     = (element.paragraph.paragraphStyle &&
                     element.paragraph.paragraphStyle.namedStyleType) || null;
    var isHeading = _gcFmtIsHeadingStyle(style);
    var text      = _gcFormatElementText(element).replace(/^\s+|\s+$/g, '');

    if (inSection && isHeading) break;          // section ends at the next heading
    if (isHeading && text.toLowerCase() === 'bibliography') {
      inSection = true;
      continue;
    }
    if (!inSection) continue;
    if (!text) continue;                        // blank paragraphs don't participate

    var key = _gcFmtBiblioSortKey(text);
    if (prevKey !== null && key < prevKey) {
      findings.push({
        rule:    '10',
        message: 'bibliography entry out of alphabetical order: "' + text.slice(0, 80) + '"',
        locator: { paragraphIndex: i, text: text.slice(0, 200) }
      });
    }
    prevKey = key;
  }

  return findings;
}

/**
 * Rule 11 — footnotes present. Body only (front matter excluded). A single
 * finding carrying the total count when count > 0; never mutates.
 *
 * @return {Array} findings
 */
function _gcFmtReportFootnotes(doc) {
  var children            = _gcFormatBodyChildren(doc);
  var frontMatterEndIndex = _gcFormatFrontMatterEnd(doc);
  var count               = 0;

  for (var i = 0; i < children.length; i++) {
    var element = children[i];
    if (!element.paragraph || element.endIndex <= frontMatterEndIndex) continue;
    var runs = element.paragraph.elements || [];
    for (var r = 0; r < runs.length; r++) {
      if (runs[r].footnoteReference) count++;
    }
  }

  if (!count) return [];
  return [{ rule: '11', message: count + ' footnote reference(s) found in body', locator: { count: count } }];
}

/**
 * Rule 11a — broken internal links. A body hyperlink run's
 * `textStyle.link.bookmarkId`/`.headingId` with no matching target is
 * flagged, carrying the run's own visible text (spec §11a: must be findable
 * by searching the document). **The TOC's own cached entries are excluded
 * from the referencing side** by construction: this scan only walks
 * `_gcFormatBodyChildren()`'s top-level `el.paragraph` entries, never
 * descending into a `tableOfContents` element's own nested content — so a
 * TOC-cached link is never visited as a referencing run in the first place
 * (contract §1's TOC-exclusion row; empirical confirmation of this mechanism
 * against a real Docs API TOC is this rule's own `[TST]` bead's job, contract
 * §7's open seam). Bookmark *targets* are collected document-wide (including
 * front matter), per spec.
 *
 * **Mechanism not yet empirically probed against live Docs API bookmark
 * behavior (contract §1/§7 open seam)** — `document.namedRanges` is used
 * here as the best-effort target set for both bookmarkId and headingId;
 * `atpv.10`'s hardening `[TST]` bead must verify this against a real
 * fixture before this disposition is trusted further.
 *
 * @return {Array} findings
 */
function _gcFmtReportBrokenLinks(doc) {
  var targets = {};
  var namedRanges = doc.namedRanges || {};
  for (var key in namedRanges) {
    if (Object.prototype.hasOwnProperty.call(namedRanges, key)) targets[key] = true;
  }

  var children = _gcFormatBodyChildren(doc);
  var findings = [];

  for (var i = 0; i < children.length; i++) {
    var element = children[i];
    if (!element.paragraph) continue; // tableOfContents elements are never visited here
    var runs = element.paragraph.elements || [];
    for (var r = 0; r < runs.length; r++) {
      var ts = runs[r].textRun && runs[r].textRun.textStyle;
      var link = ts && ts.link;
      if (!link) continue;
      var targetId = link.bookmarkId || link.headingId;
      if (!targetId) continue; // external URL, not an internal anchor
      if (targets[targetId]) continue;

      findings.push({
        rule:    '11a',
        message: 'broken internal link: target not found',
        locator: {
          paragraphIndex: i,
          linkText:       (runs[r].textRun.content || '').replace(/\n+$/, ''),
          targetId:       targetId
        }
      });
    }
  }

  return findings;
}

/**
 * Builds the full Tier C findings list (rules 10/11/11a). Never mutates —
 * pure read over `doc` (a single Docs.Documents.get() snapshot), so calling
 * this twice on an unchanged document produces identical findings (AC7).
 *
 * @return {Array} findings
 */
function _gcFormatBuildTierCReport(doc) {
  return [].concat(
    _gcFmtReportBibliography(doc),
    _gcFmtReportFootnotes(doc),
    _gcFmtReportBrokenLinks(doc)
  );
}

/**
 * The change report (gts-atpv.9's other deliverable) — every property
 * gts-atpv.7's strip actually removed, listed for review (the OD1
 * visibility requirement the Python plan carries: the strip whitelist is an
 * accepted default precisely because a wrong default is visible here and
 * cheap to reverse). Pure formatting over the `stripped` array
 * `_gcFormatApplyStrip` already collected — no separate scan, so this can
 * never diverge from what the strip actually did (I12).
 *
 * @param {Array} stripped  `_gcFormatApplyStrip(...).stripped`.
 * @return {Array} changeReport entries: [{rule:'strip', property, locator}]
 */
function _gcFormatBuildChangeReport(stripped) {
  var report = [];
  for (var i = 0; i < (stripped || []).length; i++) {
    report.push({ rule: 'strip', property: stripped[i].property, locator: stripped[i].locator });
  }
  return report;
}

/* ========================================================================== *
 * DOC STATUS TAB (gts-atpv.49) — charter/policy/procedure governance index.
 *
 * Slice-phase implementation (ADR-0013): the exact tab layout (heading/
 * indent encoding, excerpt trimming, blue/green color classification) is a
 * perceptual oracle — reviewed live against a copy doc before the AC/format
 * is frozen. Word-count thresholds and idempotency ARE specifiable and are
 * enforced exactly as the AC states.
 *
 * Gated on `wantDocStatus` in `_gcFormatExecute` (`ops.format`, or an
 * explicit `options.docStatus`) -- independent of `ops.report`/`ops.format`
 * individually. This is one of the few paths in this file that mutates
 * outside the resolved range, and it only ever touches the separate
 * "Doc Format Status" tab, never a source tab. (The 2026-09-23 dark-text
 * correction that briefly mutated source tabs from here moved to
 * _gcFormatApplyStrip on 2026-09-24 -- owner decision, it belongs to the
 * Normal Text / Heading style rows, not this report.)
 * ========================================================================== */

// Renamed from 'Doc Status' (owner live-review finding, 2026-09-21).
// gts-xe1w (2026-09-22): the tab no longer has to be manually created first
// -- `_gcFormatBuildDocStatusReport` now creates it via the Docs API
// `addDocumentTab` batchUpdate request when missing (`_gcFmtCreateDocStatusTab`,
// unverified against the live API as of this change; falls back to the
// original soft no-op, {ok:false, reason:'no tab titled ...'}, if creation
// is rejected).
var GC_FMT_DOC_STATUS_TAB_TITLE  = 'Doc Format Status';
var GC_FMT_DOC_STATUS_THRESHOLDS = { strikethrough: 5, colored: 50, comments: 3 };
var GC_FMT_DOC_STATUS_INDENT_PT_PER_LEVEL = 18;
var GC_FMT_DOC_STATUS_EXCERPT_WORDS = 12;
// Heading-line spaceAbove (owner live-review finding, 2026-09-21), Doc
// Format Status tab only -- never applied to the source document's own
// heading named styles (those are _gcFmtStyleSpec's spaceAbovePt, a
// different, unrelated value). Keyed by the entry's Docs heading level
// (1 = Heading 1); a level with no entry here (Heading 4+) gets no
// spaceAbove assertion, same as today.
var GC_FMT_DOC_STATUS_HEADING_SPACE_ABOVE_PT = { 1: 12, 2: 9, 3: 6 };
// Dark-text threshold (owner decision, 2026-09-23, supersedes the earlier flat
// 0.1 cutoff): a channel value at or under 0x44 (68/255) is "still effectively
// black" -- above it on ANY channel, the run is a genuine "Colored Text"
// finding (preserved, never corrected). At/under it on every channel but not
// literally (0,0,0), the run is a black-ish artifact (e.g. export rounding
// leaving a run at #010101) -- not reported here; forced to true black by
// _gcFormatApplyStrip when the Normal Text / Heading style row is checked.
// See _gcFmtDocStatusIsColored/_gcFmtIsNearBlack.
var GC_FMT_DARK_TEXT_MAX_CHANNEL_HEX = 0x44;
var GC_FMT_DARK_TEXT_MAX_CHANNEL     = GC_FMT_DARK_TEXT_MAX_CHANNEL_HEX / 255;

/** Finds the tab whose tabProperties.title is exactly "Doc Format Status", anywhere
 *  in the tab tree (reuses Procedure-Exporter.js's flattenTabs_ — same
 *  script project, global scope). Returns null when absent. */
function _gcFmtFindDocStatusTab(apiDoc) {
  var all = flattenTabs_(apiDoc.tabs || []);
  for (var i = 0; i < all.length; i++) {
    var props = all[i].tabProperties;
    if (props && props.title === GC_FMT_DOC_STATUS_TAB_TITLE) return all[i];
  }
  return null;
}

/**
 * Creates the "Doc Format Status" tab when it doesn't already exist
 * (gts-xe1w, 2026-09-22 request: the checkbox that turns this report on must
 * also be able to create its own destination, not just refresh a
 * pre-existing one). Uses the Docs API `addDocumentTab` batchUpdate request
 * -- NOT used anywhere else in this codebase before this change; the only
 * prior mention of it here (this function's neighbor comment, 2026-09-21)
 * flagged it Developer-Preview-only and unrelied-upon. **Unverified against
 * the live Docs API in this session** (no deploy/live-test round trip was
 * run) -- wrapped so a rejection or an unsupported request shape degrades to
 * the pre-existing soft no-op ({ok:false, reason}) instead of failing the
 * whole GC Format run. gts-xe1w's hardening [TST] must confirm this against
 * TEST before this disposition is trusted further.
 *
 * @param {string} docId
 * @return {Object|null} the newly created tab resource (freshly re-fetched
 *   with includeTabsContent), or null if creation failed/was rejected.
 */
function _gcFmtCreateDocStatusTab(docId) {
  try {
    withGasRetry('GcFormatRules._gcFmtCreateDocStatusTab:create', function () {
      return Docs.Documents.batchUpdate({
        requests: [{ addDocumentTab: { title: GC_FMT_DOC_STATUS_TAB_TITLE } }]
      }, docId);
    });
  } catch (err) {
    GasLogger.log('gcformat.docStatus.tabCreateFailed', { docId: docId, error: err.message });
    return null;
  }

  var refetched = withGasRetry('GcFormatRules._gcFmtCreateDocStatusTab:refetch', function () {
    return Docs.Documents.get(docId, { includeTabsContent: true });
  });
  return { apiDoc: refetched, tab: _gcFmtFindDocStatusTab(refetched) };
}

/** Plain concatenated text of a paragraph's textRun elements (autoText/
 *  inlineObject/pageBreak elements contribute nothing — same simplification
 *  _gcFormatElementText makes elsewhere in this file). */
function _gcFmtDocStatusParaText(paragraph) {
  var elements = (paragraph && paragraph.elements) || [];
  var text = '';
  for (var i = 0; i < elements.length; i++) {
    if (elements[i].textRun) text += elements[i].textRun.content || '';
  }
  return text;
}

/**
 * Walks one tab's top-level body.content, splitting it into one section per
 * heading-styled paragraph (HEADING_1..HEADING_6, any depth -- headingLevel_
 * from Procedure-Exporter.js). REVISED 2026-09-21 (owner live-review finding
 * against the copy doc): the original design detected sections via
 * DOC_UNIT_PATTERNS regex matching (charter/policy/procedure kind only).
 * The owner's review redirected this to work off the document's actual
 * heading levels instead -- in this governance manual, policies ARE
 * Heading 3 and procedures ARE Heading 4, so walking every heading directly
 * reproduces the same content with a simpler, more general mechanism (and
 * sidesteps needing DOC_UNIT_PATTERNS to ever recognize this project's full
 * heading vocabulary). A section ends at the next heading paragraph of ANY
 * level -- content belongs to whichever heading most recently preceded it,
 * however deep. tableOfContents structural elements are not walked (same
 * scope _gcFormatBodyChildren's siblings already accept for Tier C). Tables
 * ARE now collected (gts-atpv.51) -- one `section.tables` entry per table
 * structural element in the section, never descended into (cell content is
 * out of scope; a table is reported as a whole unit, see
 * `_gcFmtTableHeadingWords`). A heading-styled paragraph with no visible
 * text starts no section (nothing to link/label) and is treated as ordinary
 * content of whatever section is already open.
 *
 * @return {Array<{level,title,tabId,headingId,paras:Array,tables:Array}>}
 *         `level` is the Docs heading level (1 = Heading 1). `paras` are ALL
 *         body paragraphs strictly after the heading paragraph and before
 *         the next heading (never includes the heading paragraph itself).
 *         `tables` are raw `table` resources in the same span.
 */
function _gcFmtScanTabHeadingSections(content, tabId) {
  var sections = [];
  var current  = null;

  for (var i = 0; i < (content || []).length; i++) {
    var se = content[i];

    if (se.table) {
      if (current) current.tables.push(se.table);
      continue;
    }
    if (!se.paragraph) continue;

    var p          = se.paragraph;
    var namedStyle = (p.paragraphStyle && p.paragraphStyle.namedStyleType) || 'NORMAL_TEXT';
    var level      = headingLevel_(namedStyle);
    var title      = _gcFmtDocStatusParaText(p).replace(/\n+$/, '').trim();

    if (level && title) {
      if (current) sections.push(current);
      current = {
        level:      level,
        title:      title,
        tabId:      tabId,
        headingId:  (p.paragraphStyle && p.paragraphStyle.headingId) || null,
        headingPara: p,
        paras:      [],
        tables:     []
      };
      continue;
    }

    if (current) current.paras.push(p);
  }

  if (current) sections.push(current);
  return sections;
}

/** Scans every tab except the Doc Status tab itself. `apiDoc` must be a
 *  Docs.Documents.get(docId, {includeTabsContent:true}) result. */
function _gcFmtScanDocStatusSections(apiDoc, statusTabId) {
  var tabs     = flattenTabs_(apiDoc.tabs || []);
  var sections = [];
  for (var t = 0; t < tabs.length; t++) {
    var tab   = tabs[t];
    var tabId = tab.tabProperties && tab.tabProperties.tabId;
    if (!tabId || tabId === statusTabId) continue;
    var content = (tab.documentTab && tab.documentTab.body && tab.documentTab.body.content) || [];
    sections = sections.concat(_gcFmtScanTabHeadingSections(content, tabId));
  }
  return sections;
}

/** First literal Ratified:/Approved:/Renewed:/Status: value per label, found
 *  anywhere in the section's paragraph text (AC4: verbatim value, field
 *  omitted -- not written blank -- when the label isn't present). Only the
 *  first occurrence of a given label counts. */
function _gcFmtDocStatusFields(paras) {
  var found  = {};
  var fields = [];
  var re     = /(Ratified|Approved|Renewed|Status)\s*:\s*([^\n]*)/gi;

  for (var i = 0; i < paras.length; i++) {
    var text = _gcFmtDocStatusParaText(paras[i]).replace(/\n+$/, '');
    var m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      var label = m[1];
      var key   = label.toLowerCase();
      if (found[key]) continue;
      found[key] = true;
      fields.push({ label: label.charAt(0).toUpperCase() + label.slice(1).toLowerCase(), value: m[2].trim() });
    }
  }
  return fields;
}

function _gcFmtWordCount(text) {
  var words = String(text || '').split(/\s+/).filter(Boolean);
  return words.length;
}

function _gcFmtExcerpt(text) {
  var words = String(text || '').split(/\s+/).filter(Boolean);
  var short = words.slice(0, GC_FMT_DOC_STATUS_EXCERPT_WORDS).join(' ');
  return short + (words.length > GC_FMT_DOC_STATUS_EXCERPT_WORDS ? '…' : '');
}

/**
 * Any-non-black classification of a run's foreground color (owner decision,
 * 2026-09-22, superseding the earlier blue/green-only heuristic below this
 * comment's prior text -- that version silently dropped red/orange/purple/
 * gray text from every finding regardless of word count, confirmed live
 * against a red-colored bylaws passage that never surfaced in the Doc
 * Format Status tab). A run counts as "colored" when ANY channel exceeds
 * GC_FMT_DARK_TEXT_MAX_CHANNEL (0x44/255, owner decision 2026-09-23,
 * supersedes the original 0.1 cutoff) -- i.e. not effectively black
 * (0,0,0). Returns the raw rgb object (not a symbolic name) so the caller
 * can both total the word count AND duplicate the exact color onto the
 * finding's excerpt in the report tab, rather than naming the color. Pure
 * heuristic; not a Google Docs theme-color lookup.
 *
 * At/under the threshold on every channel, the run is NOT "colored" here --
 * see _gcFmtIsNearBlack for that complementary bucket (near-black,
 * non-zero -- forced to true black by _gcFormatApplyStrip).
 */
function _gcFmtDocStatusIsColored(foregroundColor) {
  var rgb = foregroundColor && foregroundColor.color && foregroundColor.color.rgbColor;
  if (!rgb) return null;
  var r = rgb.red || 0, g = rgb.green || 0, b = rgb.blue || 0;
  if (r > GC_FMT_DARK_TEXT_MAX_CHANNEL || g > GC_FMT_DARK_TEXT_MAX_CHANNEL || b > GC_FMT_DARK_TEXT_MAX_CHANNEL) return rgb;
  return null;
}

/**
 * Complementary bucket to _gcFmtDocStatusIsColored (owner decision,
 * 2026-09-23): an explicit foreground color whose channels are all at/under
 * GC_FMT_DARK_TEXT_MAX_CHANNEL (so NOT "colored") but not literally
 * (0,0,0) either -- e.g. Docs/Word export rounding leaving a run at
 * #010101 instead of true black. Returns the raw rgb object, or null.
 * Every match is force-corrected to true black by _gcFormatApplyStrip
 * (gated by the Normal Text / Heading style rows), unlike a "colored"
 * match, which is only ever reported.
 */
function _gcFmtIsNearBlack(foregroundColor) {
  var rgb = foregroundColor && foregroundColor.color && foregroundColor.color.rgbColor;
  if (!rgb) return null;
  var r = rgb.red || 0, g = rgb.green || 0, b = rgb.blue || 0;
  if (r > GC_FMT_DARK_TEXT_MAX_CHANNEL || g > GC_FMT_DARK_TEXT_MAX_CHANNEL || b > GC_FMT_DARK_TEXT_MAX_CHANNEL) return null;
  if (r === 0 && g === 0 && b === 0) return null; // already true black -- nothing to correct
  return rgb;
}

/**
 * Docs API rgbColor channels are 0..1 floats -- converts to the '#RRGGBB'
 * form a reader actually recognizes (gts-atpv.57, owner ask 2026-09-22: show
 * the hex alongside painting the excerpt in the color itself, not instead
 * of it).
 */
function _gcFmtRgbToHex(rgb) {
  function channel(v) {
    var n = Math.max(0, Math.min(255, Math.round((v || 0) * 255)));
    var s = n.toString(16).toUpperCase();
    return s.length === 1 ? '0' + s : s;
  }
  return '#' + channel(rgb.red) + channel(rgb.green) + channel(rgb.blue);
}

/** A section's own paragraphs PLUS its heading paragraph (owner live-review
 *  finding, 2026-09-21): a heading line can itself carry color/
 *  strikethrough/a comment anchor, and that markup was previously invisible
 *  to every scan below because `_gcFmtScanTabHeadingSections` never
 *  includes the heading paragraph in `paras` (by design -- it's the
 *  section's title, not its body). Every content-finding scan (markup,
 *  broken links, comment-text matching) uses this instead of `section.paras`
 *  directly so heading-line markup surfaces the same as body markup, right
 *  after the heading it belongs to. `_gcFmtDocStatusFields` (Ratified/
 *  Approved/Renewed/Status) intentionally still reads `section.paras` alone --
 *  those labels are never expected on a heading line. */
function _gcFmtDocStatusScanParas(section) {
  return section.headingPara ? [section.headingPara].concat(section.paras) : section.paras;
}

/**
 * Sums strikethrough/colored word counts across a section's paragraphs and
 * builds the level-2 finding lines whose totals meet AC5-8's thresholds.
 * Comment-thread findings are added separately by the caller (needs the
 * whole-doc comment list, fetched once).
 *
 * The "colored" finding carries `colorStart`/`colorEnd` (offsets into its
 * own `text`, spanning just the quoted excerpt) and `color` (the source
 * run's raw rgb object) so `_gcFmtDocStatusBuildBlob`/the report writer can
 * paint the excerpt in the actual source color instead of naming it (owner
 * decision, 2026-09-22 -- "you don't need to name it").
 *
 * Near-black text (`_gcFmtIsNearBlack`) is neither counted nor reported
 * here -- its correction lives in _gcFormatApplyStrip (2026-09-24).
 *
 * @param {Array} paras
 * @return {Array} findings
 */
function _gcFmtDocStatusMarkupFindings(paras) {
  var totals   = { strikethrough: 0, colored: 0 };
  var excerpts = { strikethrough: '', colored: '' };
  var coloredRgb = null;

  for (var i = 0; i < paras.length; i++) {
    var elements = (paras[i].elements) || [];
    for (var e = 0; e < elements.length; e++) {
      var element = elements[e];
      var tr = element.textRun;
      if (!tr) continue;
      var style = tr.textStyle || {};
      var text  = (tr.content || '').replace(/\n+$/, '');
      if (!text.trim()) continue;
      var words = _gcFmtWordCount(text);

      if (style.strikethrough === true) {
        totals.strikethrough += words;
        if (!excerpts.strikethrough) excerpts.strikethrough = text;
      }

      var rgb = _gcFmtDocStatusIsColored(style.foregroundColor);
      if (rgb) {
        totals.colored += words;
        if (!excerpts.colored) { excerpts.colored = text; coloredRgb = rgb; }
      }
    }
  }

  var findings = [];
  if (totals.strikethrough >= GC_FMT_DOC_STATUS_THRESHOLDS.strikethrough) {
    findings.push({
      type: 'strikethrough',
      text: 'Strikethrough: ' + totals.strikethrough + ' word(s) — "' + _gcFmtExcerpt(excerpts.strikethrough) + '"'
    });
  }
  if (totals.colored >= GC_FMT_DOC_STATUS_THRESHOLDS.colored) {
    var prefix      = 'Colored Text: ' + totals.colored + ' word(s) — "';
    var excerptText = _gcFmtExcerpt(excerpts.colored);
    findings.push({
      type:       'colored',
      text:       prefix + excerptText + '" (' + _gcFmtRgbToHex(coloredRgb) + ')',
      colorStart: prefix.length,
      colorEnd:   prefix.length + excerptText.length,
      color:      coloredRgb
    });
  }
  return findings;
}

/**
 * Section-scoped broken-internal-link findings (owner live-review finding,
 * 2026-09-21) -- same detection rule as `_gcFmtReportBrokenLinks` (rule
 * 11a: a hyperlink run's bookmarkId/headingId with no matching entry in
 * `namedRanges`), but scanned directly off the section's own paragraphs
 * (via `_gcFmtDocStatusScanParas`, so a bad link on the heading line itself
 * is caught too) instead of `_gcFormatBodyChildren(doc)`'s single-tab,
 * separately-indexed walk -- the two snapshots use unrelated paragraph
 * indices, so correlating rule 11a's existing findings back to a Doc Format
 * Status section would require matching across two different API fetches.
 * Scanning locally here avoids that correlation problem entirely and keeps
 * Doc Format Status self-contained, the same way the markup/comment scans
 * already are. One finding line per bad link, always naming the link's own
 * visible text so it can be found by searching the document (contract
 * §11a's own requirement, reused here).
 */
function _gcFmtDocStatusBrokenLinkFindings(paras, namedRanges) {
  var targets = namedRanges || {};
  var findings = [];

  for (var i = 0; i < paras.length; i++) {
    var elements = (paras[i].elements) || [];
    for (var e = 0; e < elements.length; e++) {
      var tr = elements[e].textRun;
      var link = tr && tr.textStyle && tr.textStyle.link;
      if (!link) continue;
      var targetId = link.bookmarkId || link.headingId;
      if (!targetId) continue; // external URL, not an internal anchor
      if (targets[targetId]) continue;

      var linkText = (tr.content || '').replace(/\n+$/, '').trim();
      findings.push({
        type: 'broken_link',
        // gts-xe1w (2026-09-22, owner format): "Internal Link [<text>] target
        // does not exist." — supersedes the earlier 'Broken link: "..."' text.
        text: 'Internal Link [' + (linkText || '(no visible text)') + '] target does not exist.'
      });
    }
  }
  return findings;
}

/**
 * Section-scoped footnote findings (gts-xe1w, mirrors rule 11's doc-wide
 * `_gcFmtReportFootnotes` -- same detection, scanned off the section's own
 * paragraphs so the finding lands next to the section it's actually in,
 * same reasoning as `_gcFmtDocStatusBrokenLinkFindings` above). One finding
 * per section carrying that section's own count; never mutates.
 */
function _gcFmtDocStatusFootnoteFindings(paras) {
  var count = 0;
  for (var i = 0; i < paras.length; i++) {
    var elements = (paras[i].elements) || [];
    for (var e = 0; e < elements.length; e++) {
      if (elements[e].footnoteReference) count++;
    }
  }
  if (!count) return [];
  return [{ type: 'footnote', text: 'Footnote(s): ' + count + ' reference(s) in this section' }];
}

/**
 * Section-scoped bibliography-order findings (gts-xe1w, mirrors rule 10's
 * doc-wide `_gcFmtReportBibliography` -- same sort-key/adjacent-pair logic
 * and section boundary, reused here in the form the scanner already carries:
 * a section IS the span between one heading and the next, so "the section
 * titled Bibliography" replaces the doc-wide heading-search). Only applies
 * to a section whose title is exactly "Bibliography" (case-insensitive) --
 * every other section produces no findings.
 */
function _gcFmtDocStatusBibliographyFindings(section) {
  if (!section.title || section.title.trim().toLowerCase() !== 'bibliography') return [];

  var findings = [];
  var prevKey  = null;
  for (var i = 0; i < section.paras.length; i++) {
    var text = _gcFmtDocStatusParaText(section.paras[i]).replace(/\n+$/, '').trim();
    if (!text) continue; // blank paragraphs don't participate

    var key = _gcFmtBiblioSortKey(text);
    if (prevKey !== null && key < prevKey) {
      findings.push({
        type: 'bibliography_order',
        text: 'Bibliography entry out of alphabetical order: "' + _gcFmtExcerpt(text) + '"'
      });
    }
    prevKey = key;
  }
  return findings;
}

/**
 * gts-atpv.51 (owner decision, 2026-09-22): a border on a paragraph, like a
 * table, is a structural "hands off" signal (gts-atpv.50) -- no GC Format
 * rule touches it, which means it needs a way to be spotted and verified
 * deliberately rather than silently. One finding per CONTIGUOUS run of
 * bordered paragraphs in the section (not one per paragraph -- a whole boxed
 * callout, e.g. a Policy Statement box, is one group, one finding), named by
 * the first non-blank paragraph's excerpt in that run. A run with no
 * non-blank paragraph still gets a finding (empty excerpt) rather than being
 * silently dropped -- same "report it, never silently skip" policy this file
 * already applies to cleanup's section-terminal guard.
 *
 * @param {Array} paras  raw paragraph resources, in document order
 *        (`_gcFmtDocStatusScanParas`'s output).
 * @return {Array<{type,text}>}
 */
function _gcFmtDocStatusBorderGroupFindings(paras) {
  var findings = [];
  var i = 0;
  while (i < paras.length) {
    if (!_gcFmtStyleHasBorder(paras[i].paragraphStyle)) { i++; continue; }

    var excerptText = '';
    var j = i;
    while (j < paras.length && _gcFmtStyleHasBorder(paras[j].paragraphStyle)) {
      if (!excerptText) {
        var text = _gcFmtDocStatusParaText(paras[j]).replace(/\n+$/, '').trim();
        if (text) excerptText = text;
      }
      j++;
    }

    findings.push({ type: 'bordered_paragraph', text: 'Bordered Paragraph: "' + _gcFmtExcerpt(excerptText) + '"' });
    i = j;
  }
  return findings;
}

/** Rule 8a/8b's excerpt convention, applied to a table: the first row's
 *  cell text, cells joined by " | ", words truncated same as every other
 *  Doc Format Status excerpt (`_gcFmtExcerpt`). A table with no rows (or
 *  whose first row has no visible text) yields an empty excerpt rather than
 *  throwing -- the finding is still emitted (see
 *  `_gcFmtDocStatusTableFindings`), just unlabeled. */
function _gcFmtTableHeadingWords(table) {
  var rows = (table.tableRows || []);
  if (!rows.length) return '';
  var cells = rows[0].tableCells || [];
  var parts = [];
  for (var c = 0; c < cells.length; c++) {
    var cellContent = cells[c].content || [];
    var cellText    = [];
    for (var k = 0; k < cellContent.length; k++) {
      if (cellContent[k].paragraph) cellText.push(_gcFmtDocStatusParaText(cellContent[k].paragraph).replace(/\n+$/, ''));
    }
    var joined = cellText.join(' ').trim();
    if (joined) parts.push(joined);
  }
  return parts.join(' | ');
}

/**
 * gts-atpv.51: same "hands off, so make it verifiable" reasoning as
 * `_gcFmtDocStatusBorderGroupFindings`, for tables -- GC Format never
 * descends into a table (`_gcFormatPickElements`'s `descendTables` default),
 * so a table's presence in a section is otherwise invisible to a reviewer
 * checking why nothing in it converged. One finding per table, in document
 * order.
 *
 * @param {Array} tables  raw `table` resources (`section.tables`).
 * @return {Array<{type,text}>}
 */
function _gcFmtDocStatusTableFindings(tables) {
  return (tables || []).map(function (table) {
    return { type: 'table', text: 'Table: "' + _gcFmtExcerpt(_gcFmtTableHeadingWords(table)) + '"' };
  });
}

/** Concatenated plain text of a section's paragraphs, for comment
 *  quoted-text containment matching. */
function _gcFmtDocStatusSectionText(paras) {
  var parts = [];
  for (var i = 0; i < paras.length; i++) {
    parts.push(_gcFmtDocStatusParaText(paras[i]).replace(/\n+$/, ''));
  }
  return parts.join(' ');
}

// Live-probe finding (2026-09-21, Slice review against the copy doc): a
// naive per-section substring match false-positived a "comments" finding
// onto nearly every section, because many real Drive comments in this
// governance manual are anchored to a short, repeated label ("Purpose:",
// "Ongoing.", "CHART") that recurs as boilerplate across most sections. A
// minimum quoted-text length was tried first and rejected -- it also wiped
// out genuinely short, LOCALLY UNIQUE anchors, zeroing out every real
// match along with the false ones. The correct signal is uniqueness, not
// length: a comment only "anchors" a section when its quoted_text is found
// in exactly one section's body, document-wide. A quote matching 0 sections
// is unanchored (comment on a heading/front-matter, out of scope); a quote
// matching 2+ sections is boilerplate and cannot identify which one, so it
// counts toward none of them.
//
// @param {Array<string>} sectionTexts  normalizeForMatch_'d concatenated
//        body text per section, same order as `sections`.
// @param {Array} comments  unresolved-only Drive comments (already filtered
//        by the caller).
// @return {{bySection:Array<Array>, matchedIndex:Object}} `bySection` is one
//         matched-comments array per section index. `matchedIndex` maps
//         `comments`' own array index -> true for every comment that WAS
//         attributed to some section, so the caller can derive the leftover
//         set (gts-atpv.53 follow-up, 2026-09-22, owner decision) -- most
//         real comments on a live document carry no `quoted_text` at all
//         (confirmed live: 12 of 14 unresolved comments on the bylaws doc),
//         so they never entered this matching loop in the first place and
//         were previously just dropped with no trace anywhere in the report.
function _gcFmtDocStatusMatchCommentsToSections(sectionTexts, comments) {
  var bySection = sectionTexts.map(function () { return []; });
  var matchedIndex = {};

  comments.forEach(function (c, ci) {
    var quoted = c.quoted_text;
    if (!quoted) return;
    var normalizedQuote = normalizeForMatch_(quoted);
    if (!normalizedQuote) return;

    var sectionIdx = -1;
    var matchCount = 0;
    for (var i = 0; i < sectionTexts.length; i++) {
      if (sectionTexts[i].indexOf(normalizedQuote) === -1) continue;
      matchCount++;
      sectionIdx = i;
      if (matchCount > 1) break; // already ambiguous -- no need to keep scanning
    }
    if (matchCount === 1) {
      bySection[sectionIdx].push(c);
      matchedIndex[ci] = true;
    }
  });

  return { bySection: bySection, matchedIndex: matchedIndex };
}

/**
 * Full multi-line block for a single Drive comment (gts-atpv.57/.58, owner
 * format 2026-09-22) -- shared by BOTH the inline per-section "Comments"
 * finding and the trailing "Unattributed Comments" entry, same sharing
 * rationale as the single-line formatter this replaces (gts-atpv.56): one
 * format, not two divergent ones. Every bullet after the header is
 * optional and omitted (not printed empty) when Drive gave nothing to put
 * there -- "Assigned:" in particular is absent for the ordinary case of an
 * unassigned comment.
 *
 * Returns an ARRAY of already-trimmed line strings, one per physical line
 * (gts-atpv.58: NOT a single '\n'-joined string) -- `_gcFmtDocStatusBuildBlob`
 * needs each line as its own paragraph-range entry so keep-together
 * (paragraph-level in the Docs API) can be applied per line, and every line
 * is `.trim()`-ed so none carries stray leading/trailing whitespace.
 *
 * Header line merges date/time into the "Comment:" line itself (owner
 * format, 2026-09-22: "Comment: <local date/time> <who>") -- this replaces
 * the earlier separate "Comment from: <author>" header + "- When:" bullet.
 *
 * Assignee (gts-atpv.57): Drive API v3's Comment resource carries
 * `assigneeEmailAddress` (output-only, unset when unassigned) -- confirmed
 * against the live REST reference,
 * developers.google.com/workspace/drive/api/reference/rest/v3/comments.
 * This supersedes gts-atpv.56's "no assignee field exists" finding, which
 * was correct against this codebase's knowledge at the time but stale
 * against the live API; `getDriveComments_` now requests and maps it as
 * `assignee`.
 *
 * Timestamps are LOCAL (`_gcFmtLocalDateTime`), not the bare UTC date the
 * original version of this block truncated to.
 * @return {Array<string>}
 */
function _gcFmtDocStatusCommentBlock(c) {
  var who   = (c.author || 'Unknown').trim();
  var when  = _gcFmtLocalDateTime(c.created_at);
  var lines = [('Comment: ' + (when ? when + ' ' : '') + who).trim()];
  if (c.assignee) lines.push('- Assigned: ' + c.assignee);
  lines.push('- Comment: ' + _gcFmtExcerpt(c.content || '(no comment text)'));
  if (c.quoted_text) lines.push('- Anchor Text: ' + _gcFmtExcerpt(c.quoted_text));
  var edited = c.modified_at && c.modified_at !== c.created_at ? _gcFmtLocalDateTime(c.modified_at) : '';
  if (edited) lines.push('- Edited: ' + edited);
  if ((c.replies || []).length) lines.push('- Replies: ' + c.replies.length);
  lines.push('- Status: Unresolved'); // both callers only ever see pre-filtered unresolved comments
  return lines.map(function (line) { return line.trim(); });
}

/**
 * Interleaves a blank-line spacer finding between consecutive comment
 * blocks (owner ask, 2026-09-22) -- NOT after the last one. A spacer is an
 * ordinary finding with empty text; `_gcFmtDocStatusBuildBlob`'s existing
 * "one finding = one pushed `\n` + finding.text" loop renders an empty
 * `text` as a blank paragraph, so this needs no second mechanism.
 * `emphasize:false` on every entry here -- a full multi-line comment block
 * rendered entirely bold (the old single-line format's treatment) reads as
 * a wall of bold text, not a highlight. `keepTogether:true` (gts-atpv.58)
 * tells `_gcFmtDocStatusBuildBlob` to mark every line of the block except
 * its last with Docs' `keepWithNext` paragraph style, so a page break can
 * never fall inside the block.
 * @param {Array} comments
 * @param {string} findingType
 * @return {Array}
 */
function _gcFmtDocStatusCommentBlockFindings(comments, findingType) {
  var findings = [];
  comments.forEach(function (c, i) {
    if (i > 0) findings.push({ type: findingType + '-spacer', text: '', emphasize: false });
    findings.push({
      type: findingType,
      lines: _gcFmtDocStatusCommentBlock(c),
      emphasize: false,
      keepTogether: true
    });
  });
  return findings;
}

/**
 * AC8: >= 3 distinct comment threads anchored ANYWHERE in the section.
 * `matchedComments` is this section's slice of
 * _gcFmtDocStatusMatchCommentsToSections's output -- already resolved to
 * exactly this section by uniqueness, so no further matching happens here.
 *
 * Returns one summary finding ("Comments: N thread(s)") plus one
 * `_gcFmtDocStatusCommentBlock` finding per matched comment (gts-atpv.56/
 * .57) -- previously only the summary line existed, naming a count and the
 * first comment's quoted anchor, with the comments' own text/author/dates
 * invisible until a reviewer opened Drive directly.
 * @return {Array} possibly empty.
 */
function _gcFmtDocStatusCommentFinding(matchedComments) {
  if (matchedComments.length < GC_FMT_DOC_STATUS_THRESHOLDS.comments) return [];
  var findings = [{
    type: 'comments',
    text: 'Comments: ' + matchedComments.length + ' thread(s)'
  }];
  return findings.concat(_gcFmtDocStatusCommentBlockFindings(matchedComments, 'comments'));
}

/**
 * Builds the Doc Status tab's full plain-text content plus the per-line
 * metadata (indent level, heading link target) batchUpdate needs -- ONE
 * insertText for the whole blob, so every subsequent updateParagraphStyle/
 * updateTextStyle request addresses stable post-insert indices (no
 * incremental reflow bookkeeping needed).
 *
 * Indent scheme (owner live-review, 2026-09-21): `level` is 0-based and
 * tracks the entry's own Docs heading depth -- Heading 1 -> 0 (not
 * indented), Heading 2 -> 1, Heading 3 -> 2, Heading 4 -> 3, etc. Every
 * content line (a Ratified/Approved/Renewed/Status field OR a markup/comment
 * finding) sits ONE level deeper than its owning heading -- both kinds
 * share the same single content depth, not two separate tiers.
 *
 * @return {{text:string, lines:Array<{start,end,level,isHeading,headingId,headingTabId}>}}
 */
function _gcFmtDocStatusBuildBlob(entries, frontMatterLines) {
  var lines = [];
  var text  = '';

  (frontMatterLines || []).forEach(function (fmLine) {
    if (text) text += '\n';
    lines.push({ start: text.length, end: text.length + fmLine.length, level: 0, isHeading: false });
    text += fmLine;
  });

  entries.forEach(function (entry) {
    var headingLevel = entry.level - 1;   // Heading 1 (entry.level=1) -> indent 0
    var contentLevel = entry.level;       // one deeper than the heading itself

    if (text) text += '\n';
    lines.push({
      start: text.length, end: text.length + entry.title.length,
      level: headingLevel, isHeading: true,
      headingId: entry.headingId, headingTabId: entry.tabId
    });
    text += entry.title;

    entry.fields.forEach(function (f) {
      var line = f.label + ': ' + f.value;
      text += '\n';
      lines.push({ start: text.length, end: text.length + line.length, level: contentLevel, isHeading: false });
      text += line;
    });

    entry.findings.forEach(function (finding) {
      // Most findings are one physical line (`finding.text`); a comment
      // block (gts-atpv.58) is several -- `finding.lines`, each becoming
      // its OWN paragraph-range entry below, since Docs' keepWithNext/
      // keepLinesTogether are per-paragraph fields, not per-multi-line-span.
      var subLines = finding.lines || [finding.text];
      subLines.forEach(function (lineText, subIdx) {
        text += '\n';
        var lineEntry = {
          start: text.length, end: text.length + lineText.length,
          level: contentLevel, isHeading: false,
          // Bold marks findings by default (gts-atpv.49 original intent) --
          // opt-out via finding.emphasize === false, used by the multi-line
          // comment blocks (gts-atpv.57) so a whole block isn't rendered bold.
          emphasize: finding.emphasize !== false
        };
        // Comment block (gts-atpv.58, owner ask): never let a page break
        // fall inside the block. keepWithNext glues every line to the one
        // after it EXCEPT the block's last line -- that line must NOT be
        // forced onto the same page as whatever unrelated content follows
        // (the next comment's spacer, or an entirely different finding).
        if (finding.keepTogether) {
          lineEntry.keepLinesTogether = true;
          lineEntry.keepWithNext      = subIdx < subLines.length - 1;
        }
        // Colored-text finding (gts-atpv.52 follow-up, 2026-09-22): paint the
        // excerpt substring in the actual source color, offsets translated
        // from finding-relative to blob-absolute. Single-line findings only
        // (subLines.length === 1 whenever finding.color is set).
        if (finding.color) {
          lineEntry.colorStart = text.length + finding.colorStart;
          lineEntry.colorEnd   = text.length + finding.colorEnd;
          lineEntry.color      = finding.color;
        }
        lines.push(lineEntry);
        text += lineText;
      });
    });
  });

  return { text: text, lines: lines };
}

/**
 * Formats any timestamp reported to a human in the Doc Format Status tab as
 * LOCAL time (owner request, 2026-09-21 for the front matter, extended
 * 2026-09-22 to every comment timestamp -- gts-atpv.57). Defaults to
 * Pacific: NOT Session.getScriptTimeZone() -- that reads appsscript.json's
 * "timeZone" (America/New_York), which is the script PROJECT's timezone,
 * not the owner's actual one. Hardcoded to the owner's real zone until this
 * needs to vary per caller. An IANA zone id (not a fixed 'PDT' string), so
 * `zzz` resolves to the correct PST/PDT label across the DST boundary
 * instead of being wrong for half the year.
 * @param {string|Date} isoOrDate  Drive/Docs API timestamp string, or a Date.
 * @param {string} [format]  Utilities.formatDate pattern; defaults to a
 *   date+time display format (front matter's own longer pattern is passed
 *   explicitly by its caller below).
 * @return {string} '' if isoOrDate is falsy or unparseable.
 */
function _gcFmtLocalDateTime(isoOrDate, format) {
  if (!isoOrDate) return '';
  var d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'America/Los_Angeles', format || 'yyyy-MM-dd h:mm a zzz');
}

/**
 * Front-matter lines shown unindented at the top of the tab, above every
 * entry (owner live-review, 2026-09-21): when this report was generated and
 * which build produced it.
 * @return {Array<string>}
 */
function _gcFmtDocStatusFrontMatter() {
  var generated = _gcFmtLocalDateTime(new Date(), 'yyyy-MM-dd HH:mm:ss zzz');
  return [
    'Generated: ' + generated,
    'Software version: ' + BUILD_INFO.version
  ];
}

/**
 * Overwrites the Doc Status tab's full content (AC2/AC10: full overwrite,
 * idempotent) with one entry per heading-styled paragraph found across
 * every source tab (AC11: no headings -> empty tab, not an error). Read-only
 * against every source tab -- only the Doc Status tab's own tabId is ever
 * named in a batchUpdate request here.
 *
 * @param {string} docId
 * @param {boolean} dryRun
 * @param {Object} [preFetchedApiDoc] -- when supplied (gts-atpv.49 owner
 *   finding, 2026-09-21), used verbatim instead of a fresh fetch, so a
 *   caller bundling `format` in the same request can capture this document's
 *   markup BEFORE that call's own mutations (e.g. the direct-formatting
 *   strip's foregroundColor normalization) run. Batch-update writes below
 *   still target the live document via `docId`; only the SCAN reads from
 *   the pre-fetched snapshot.
 * @return {{ok:true, written:number, tabId:string}|{ok:false, reason:string}}
 */
function _gcFormatBuildDocStatusReport(docId, dryRun, preFetchedApiDoc) {
  var apiDoc = preFetchedApiDoc || withGasRetry('GcFormatRules._gcFormatBuildDocStatusReport:get', function () {
    return Docs.Documents.get(docId, { includeTabsContent: true });
  });

  var statusTab = _gcFmtFindDocStatusTab(apiDoc);
  var created   = false;
  if (!statusTab) {
    // gts-xe1w: the checkbox default is "create it if missing" -- dryRun
    // still creates nothing (mirrors every other mutating path in this
    // file), it just reports what would happen.
    if (dryRun) {
      return { ok: false, reason: 'no tab titled "' + GC_FMT_DOC_STATUS_TAB_TITLE +
        '" found (dry run — would be created)' };
    }
    var createResult = _gcFmtCreateDocStatusTab(docId);
    if (!createResult || !createResult.tab) {
      return { ok: false, reason: 'no tab titled "' + GC_FMT_DOC_STATUS_TAB_TITLE +
        '" found, and creating it failed' };
    }
    apiDoc    = createResult.apiDoc;
    statusTab = createResult.tab;
    created   = true;
  }
  var statusTabId = statusTab.tabProperties.tabId;

  var sections = _gcFmtScanDocStatusSections(apiDoc, statusTabId);

  var commentsOut  = { diagnostics: {} };
  var allComments  = sections.length ? getDriveComments_(docId, commentsOut) : [];
  // AC8 is about OPEN findings to review, not settled ones (owner live-review
  // finding, 2026-09-21) -- a resolved comment thread is no longer an
  // outstanding concern for this index. Also drop comments whose anchor text
  // was itself deleted from the document (Drive returns the literal string
  // "Original content deleted" as quotedFileContent.value in that case) --
  // there is no live passage left to match against, so these can never be
  // anything but noise for a section index.
  var comments     = allComments.filter(function (c) {
    if (c.resolved) return false;
    var q = (c.quoted_text || '').trim().toLowerCase();
    if (q === 'original content deleted') return false;
    return true;
  });

  var sectionTexts   = sections.map(function (s) { return normalizeForMatch_(_gcFmtDocStatusSectionText(_gcFmtDocStatusScanParas(s))); });
  var matchResult     = _gcFmtDocStatusMatchCommentsToSections(sectionTexts, comments);
  var commentsBySection = matchResult.bySection;
  var namedRanges       = apiDoc.namedRanges || {};

  var entries = sections.map(function (section, idx) {
    var scanParas       = _gcFmtDocStatusScanParas(section);
    var findings        = _gcFmtDocStatusMarkupFindings(scanParas)
      .concat(_gcFmtDocStatusBrokenLinkFindings(scanParas, namedRanges))
      .concat(_gcFmtDocStatusFootnoteFindings(scanParas))
      .concat(_gcFmtDocStatusBibliographyFindings(section))
      .concat(_gcFmtDocStatusBorderGroupFindings(scanParas))
      .concat(_gcFmtDocStatusTableFindings(section.tables));
    findings = findings.concat(_gcFmtDocStatusCommentFinding(commentsBySection[idx]));

    return {
      title:     section.title,
      level:     section.level,
      tabId:     section.tabId,
      headingId: section.headingId,
      fields:    _gcFmtDocStatusFields(section.paras),
      findings:  findings
    };
  });

  // Trailing "Unattributed Comments" entry (gts-atpv.53 follow-up, owner
  // decision 2026-09-22): every unresolved comment that didn't land in any
  // section above -- almost always because Drive gave it no `quoted_text`
  // at all, not because it failed the uniqueness match -- reported here
  // instead of silently dropped. A synthetic top-level entry (level 1, same
  // indent depth as a real Heading 1), not linked to any heading since it
  // isn't one.
  var unattributedComments = comments.filter(function (c, ci) { return !matchResult.matchedIndex[ci]; });
  if (unattributedComments.length) {
    entries.push({
      title:     'Unattributed Comments',
      level:     1,
      tabId:     undefined,
      headingId: undefined,
      fields:    [],
      findings:  _gcFmtDocStatusCommentBlockFindings(unattributedComments, 'unattributed-comment')
    });
  }

  var blob = _gcFmtDocStatusBuildBlob(entries, _gcFmtDocStatusFrontMatter());

  var body       = (statusTab.documentTab && statusTab.documentTab.body) || {};
  var content    = body.content || [];
  var bodyEnd    = content.length ? content[content.length - 1].endIndex : 2;
  var requests   = [];


  if (bodyEnd > 2) {
    requests.push({
      deleteContentRange: {
        range: { tabId: statusTabId, startIndex: 1, endIndex: bodyEnd - 1 }
      }
    });
  }

  if (blob.text) {
    requests.push({
      insertText: { location: { tabId: statusTabId, index: 1 }, text: blob.text }
    });

    // insertText inherits the TextStyle of the boundary character left by
    // deleteContentRange -- a prior run's bold/link can otherwise leak into
    // this run's headings/fields. Reset the whole blob before applying the
    // per-line styles below, which then re-apply link/bold where intended.
    requests.push({
      updateTextStyle: {
        range: { tabId: statusTabId, startIndex: 1, endIndex: 1 + blob.text.length },
        textStyle: { bold: false },
        fields: 'bold,link'
      }
    });

    blob.lines.forEach(function (line) {
      var indentPt      = line.level * GC_FMT_DOC_STATUS_INDENT_PT_PER_LEVEL;
      var paragraphStyle = {
        indentStart:     { magnitude: indentPt, unit: 'PT' },
        indentFirstLine: { magnitude: indentPt, unit: 'PT' }
      };
      var paragraphFields = ['indentStart', 'indentFirstLine'];

      // Heading 1/2/3 spaceAbove (owner live-review finding, 2026-09-21),
      // Doc Format Status tab only -- docsHeadingLevel = line.level + 1
      // (headingLevel in the blob is 0-based: H1 -> line.level 0). A
      // heading level with no entry (H4+) gets no spaceAbove assertion.
      if (line.isHeading) {
        var docsHeadingLevel = line.level + 1;
        var spaceAbovePt = GC_FMT_DOC_STATUS_HEADING_SPACE_ABOVE_PT[docsHeadingLevel];
        if (spaceAbovePt !== undefined) {
          paragraphStyle.spaceAbove = { magnitude: spaceAbovePt, unit: 'PT' };
          paragraphFields.push('spaceAbove');
        }
      }

      // Comment block (gts-atpv.58, owner ask, 2026-09-22): never let a page
      // break split a comment block. keepLinesTogether keeps this paragraph
      // itself intact; keepWithNext (set on every line but the block's last)
      // glues it to the paragraph that follows.
      if (line.keepLinesTogether) {
        paragraphStyle.keepLinesTogether = true;
        paragraphFields.push('keepLinesTogether');
      }
      if (line.keepWithNext) {
        paragraphStyle.keepWithNext = true;
        paragraphFields.push('keepWithNext');
      }

      requests.push({
        updateParagraphStyle: {
          range: { tabId: statusTabId, startIndex: 1 + line.start, endIndex: 1 + line.end },
          // indentFirstLine is an independent ABSOLUTE value in the Docs API,
          // not relative to indentStart (unlike Word's hanging-indent model)
          // -- setting only indentStart left each paragraph's inherited
          // indentFirstLine (0) in place, so wrapped continuation lines
          // picked up the new indent but the first line stayed flush left
          // (owner live-review finding, 2026-09-21). Both must match.
          paragraphStyle: paragraphStyle,
          fields: paragraphFields.join(',')
        }
      });

      // Bold marks findings ONLY (owner live-review, 2026-09-21) -- the
      // content we're trying to call attention to (strikethrough/color/
      // comment notices), never the heading line itself.
      if (line.isHeading && line.headingId) {
        requests.push({
          updateTextStyle: {
            range: { tabId: statusTabId, startIndex: 1 + line.start, endIndex: 1 + line.end },
            textStyle: { link: { heading: { id: line.headingId, tabId: line.headingTabId } } },
            fields: 'link'
          }
        });
      }
      if (line.emphasize) {
        requests.push({
          updateTextStyle: {
            range: { tabId: statusTabId, startIndex: 1 + line.start, endIndex: 1 + line.end },
            textStyle: { bold: true },
            fields: 'bold'
          }
        });
      }
      // Colored-text finding (gts-atpv.52 follow-up, 2026-09-22, owner
      // decision): duplicate the source run's actual color onto just the
      // quoted excerpt substring, rather than naming the color in the
      // finding text. Independent field mask from the bold request above,
      // so order between the two doesn't matter.
      if (line.color) {
        requests.push({
          updateTextStyle: {
            range: { tabId: statusTabId, startIndex: 1 + line.colorStart, endIndex: 1 + line.colorEnd },
            textStyle: { foregroundColor: { color: { rgbColor: line.color } } },
            fields: 'foregroundColor'
          }
        });
      }
    });
  }

  if (!dryRun && requests.length) {
    _gcFmtBatchUpdate(docId, requests);
  }

  return {
    ok: true, written: entries.length, tabId: statusTabId, dryRun: !!dryRun, created: created,
    commentsSeen: allComments.length, commentsUnresolved: comments.length,
    commentsMatched: commentsBySection.reduce(function (n, arr) { return n + arr.length; }, 0),
    commentsBySectionCounts: commentsBySection.map(function (arr) { return arr.length; }).filter(function (n) { return n > 0; }),
    commentsUnattributed: unattributedComments.length
  };
}
