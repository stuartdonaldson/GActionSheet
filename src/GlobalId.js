/**
 * GlobalId.js
 *
 * globalId parsing/formatting helpers, paired with ContractSchema.js (the
 * schema these ids are validated against). Extracted from WebApp.js
 * (gts-qfd7, review-260910.md stage `webapp-util-extract`) as a pure move —
 * no behaviour change. Consumers: TeamActionWrite.js, TrackerTable.js,
 * EditorAddonCard.js, TestFixtures.js, SyncManager.js, WorkspaceAddonCard.js.
 */

/**
 * Parses a globalId into its components.
 * globalId format: {docFileId}/ACT-{N} or, for pre-existing rows, {docFileId}/AI-{N}
 * (ADR-0023 rule 2 — AI-N: globalIds remain valid indefinitely and are never rewritten).
 * Returns { docId, N, actionId } where actionId preserves whichever prefix was stored.
 * If the format is unexpected, N is NaN and actionId/docId are empty.
 */
function parseGlobalId(globalId) {
  var m = /^(.*)\/(ACT|AI)-(\d+)$/.exec(globalId || '');
  if (!m) {
    GasLogger.log('sync.globalId.malformed', { globalId: globalId || '' });
    return { docId: '', N: NaN, actionId: globalId || '' };
  }
  return { docId: m[1], N: parseInt(m[3], 10), actionId: m[2] + '-' + m[3] };
}

function _extractActionId(globalId) {
  return parseGlobalId(globalId).actionId;
}

// Normalizes the soft-return spelling of action text on its way into the
// sheet: \r, \r\n, and \v all become \n, so a sheet cell holds the same line
// breaks the author typed with Shift+Enter (gts-dou2). Previously these were
// collapsed to a single space, because flush could not reinsert a soft return
// into the doc and a round-tripped \n would have split the paragraph. Flush
// now converts \n back to U+000B via SyncManager.js's _toSoftReturnText
// (gts-dr8j), so preserving the break here is round-trip safe.
// Built on the same _normalizeLineEndings core (SyncManager.js) the scanner
// uses, so the doc-side and sheet-side notion of a line break stay identical
// — action text compared across the two surfaces still matches.
function _normalizeActionText(text) {
  if (!text) return text;
  return _normalizeLineEndings(text).trim();
}
