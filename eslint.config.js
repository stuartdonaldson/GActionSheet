'use strict';

const fs = require('fs');
const path = require('path');

/**
 * gts-r2my (review-260910.md stage `lint-baseline`): GAS has a flat global
 * scope with no import graph — a helper moved from one file to another (or
 * renamed, or deleted) surfaces at runtime as a production ReferenceError,
 * not a build failure. `no-undef` is the cheap net stages 4/5's large moves
 * and re-dispatches of cross-file globals (`_jsonResponse`, `_getIdentity`,
 * `_checkTestToken`, `_ACOL`, `isResolved`, `WriteGuard`, ...) run under.
 *
 * ESLint lints one file at a time and has no idea a sibling file's top-level
 * `function foo() {}` becomes the SAME global `foo` at runtime once GAS
 * concatenates every file in the script project into one execution context
 * — the entire reason this stage exists. `collectProjectGlobals` below
 * closes that gap the only way that doesn't require a GAS-specific ESLint
 * plugin (none exists on the registry — checked before writing this): it
 * regex-scans every src/*.js file for top-level `function NAME(` and
 * `var NAME` declarations and declares each one a project-wide global, so
 * `no-undef` validates a reference against "a real GAS built-in OR
 * something actually declared somewhere in this shared source tree" —
 * exactly the invariant a flat global scope has at runtime. Deliberately
 * regex-based, not a full parse: top-level-anchored `^function `/`^var `
 * matches this codebase's existing declaration style (verified against
 * every grep this session already ran for exactly this pattern) and stays
 * legible to the next person who has to extend it, unlike hand-rolling an
 * AST walk for a one-off config file.
 */
function collectProjectGlobals(srcDir) {
  const globals = {};
  const funcRe = /^function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/;
  const varRe = /^var\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*[=;]/;
  for (const entry of fs.readdirSync(srcDir)) {
    if (!entry.endsWith('.js')) continue;
    const lines = fs.readFileSync(path.join(srcDir, entry), 'utf8').split('\n');
    for (const line of lines) {
      const m = funcRe.exec(line) || varRe.exec(line);
      if (m) globals[m[1]] = 'writable';
    }
  }
  return globals;
}

/**
 * GAS built-in services actually referenced in src/*.js (checked via grep,
 * not copied from a generic template) plus the four advanced services
 * declared in src/appsscript.json's enabledAdvancedServices.
 */
const gasGlobals = {
  // Core services
  SpreadsheetApp: 'readonly',
  DocumentApp: 'readonly',
  DriveApp: 'readonly',
  CardService: 'readonly',
  ContentService: 'readonly',
  HtmlService: 'readonly',
  PropertiesService: 'readonly',
  ScriptApp: 'readonly',
  LockService: 'readonly',
  CacheService: 'readonly',
  UrlFetchApp: 'readonly',
  Session: 'readonly',
  Utilities: 'readonly',
  Logger: 'readonly',
  MimeType: 'readonly',
  // Advanced services (src/appsscript.json enabledAdvancedServices)
  Drive: 'readonly',
  DriveV3: 'readonly',
  AdminDirectory: 'readonly',
  Docs: 'readonly',
  // V8 runtime
  console: 'readonly',
};

module.exports = [
  {
    files: ['src/**/*.js'],
    languageOptions: {
      // 2022 (not 2019): src/Procedure-Exporter.js uses optional chaining
      // (`?.`), which GAS's V8 runtime supports fine but ecmaVersion 2019
      // doesn't parse -- caught as a false "Parsing error" the first time
      // this config ran.
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...gasGlobals, ...collectProjectGlobals(path.join(__dirname, 'src')) },
    },
    linterOptions: {
      // The 15 `// eslint-disable-line no-unused-vars` comments already in four
      // files (EditorAddonCard.js, Procedure-Exporter.js, SyncManager.js,
      // WorkspaceAddonCard.js — GAS entry-point callbacks with a mandatory `e`
      // param they don't use) were inert before this config existed. They must
      // now actually suppress something, or they're dead directives nobody is
      // reading.
      reportUnusedDisableDirectives: 'warn',
    },
    rules: {
      // The stage's actual safety net (F1's dead-branch class, and the
      // cross-file moves stages 4/5 make) -- zero baseline violations after
      // adding MimeType to the globals above and fixing one real
      // pre-existing bug this rule caught (gts-bkpx: SyncManager.js's
      // syncAll() error branch referenced undeclared _syncEu/_syncAu).
      // 'error' from day one; nothing to ratchet.
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-fallthrough': 'error',
      // 'warn', not 'error': a real backlog exists (~90 hits) that is NOT
      // what this stage is for -- mostly top-level GAS entry points
      // (doGet, doPost, menu/trigger callbacks, ATDD handlers) that
      // no-unused-vars flags as unused because it only sees one file at a
      // time and doesn't know the caller lives in WebApp.js's dispatch
      // table or a GAS trigger binding by name, plus a handful of genuinely
      // dead catch-block locals (lockErr, driveErr, gcrErr) that are real
      // but small cleanup, not lint-baseline scope. Baseline as warnings
      // per the bead's design; ratchet (ideally per-file, fixing the real
      // ones and allowlisting the entry points) in a later pass.
      'no-unused-vars': ['warn', { args: 'none' }],
    },
  },
];
