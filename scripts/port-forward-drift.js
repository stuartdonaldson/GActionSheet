#!/usr/bin/env node

/**
 * NUUTS port-forward drift check — knowledge-base/staging/nuuts-refactoring-plan.md §8.
 *
 * Between the moment a feature is migrated out of this tree by NUUTS-Shell and the moment its new
 * repo is the sole owner of that code, work continues in THIS tree. This script enumerates
 * everything that changed in a feature's files since the feature's OWN migration tag, so that work
 * is either replayed, superseded, or deliberately dropped at cutover — never silently lost.
 *
 * Per-feature base tags (superseding the old single whole-system `nuuts-baseline` model): each
 * feature is migrated independently, tagged `nuuts-migrate/<feature>` at the moment NUUTS-Shell
 * takes it over. A feature's port-forward window opens at ITS OWN tag, not a tag shared by every
 * feature — because NUUTS-Shell does not take ownership of every feature at once. `shell` is the
 * one exception: it was migrated at Phase S under the old model, so it keeps the tag created then,
 * `nuuts-baseline`, as its `baseTag` rather than being retagged. Every feature migrated from this
 * point on gets `nuuts-migrate/<feature>` instead. A feature with no `baseTag` yet (`null`/absent)
 * has not been migrated — that is a normal, expected state, not an error.
 *
 * The path list is NEVER hand-kept here. It is read from nuuts-manifest.json at the repo root —
 * the same declarative per-feature file-set manifest the composer will read once Phase 1 lands
 * (see that file's $comment). If the composer and this script ever disagree about what belongs to
 * a feature, that is a defect in the manifest, not something to special-case in either reader.
 *
 * This script reports uncommitted work itself, rather than leaving that to the reader: alongside
 * the committed `<baseTag>..HEAD` diff it also runs `git status --porcelain` scoped to the same
 * paths, because a commit-to-commit diff can never see modified-but-uncommitted or untracked work
 * sitting in the working tree — and that gap has previously hidden a feature's entire source set.
 *
 * Usage:
 *   node scripts/port-forward-drift.js <feature>
 *   node scripts/port-forward-drift.js --list          # list known feature names
 *
 * Exit code: 0 if both the committed diff and the uncommitted status are empty (or the feature has
 * not been migrated yet, or its path list is intentionally empty), 1 if either is non-empty, 2 on
 * usage/config error (including a feature that declares a `baseTag` which does not exist as an
 * annotated tag).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'nuuts-manifest.json');

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`Manifest not found: ${MANIFEST_PATH}`);
    process.exit(2);
  }
  const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  if (!raw.features || typeof raw.features !== 'object') {
    console.error(`Manifest at ${MANIFEST_PATH} has no top-level "features" object.`);
    process.exit(2);
  }
  return raw.features;
}

// A path becomes a git `:(glob)` pathspec only when it actually contains a glob metacharacter —
// plain files and directories are passed through untouched so ordinary paths keep matching
// git's normal (non-glob) pathspec semantics, which already recurse into directories.
function toPathspec(p) {
  return /[*?[]/.test(p) ? `:(glob)${p}` : p;
}

// Verifies `tag` exists as an ANNOTATED tag (`<tag>^{tag}` dereferences only for annotated tags,
// not lightweight ones) before it is trusted as a diff base.
function ensureTagExists(tag) {
  try {
    execFileSync('git', ['rev-parse', '--verify', `${tag}^{tag}`], {
      cwd: ROOT,
      stdio: 'pipe',
    });
  } catch (e) {
    return false;
  }
  return true;
}

function main() {
  const arg = process.argv[2];
  const features = loadManifest();

  if (!arg || arg === '--help' || arg === '-h') {
    console.error('Usage: node scripts/port-forward-drift.js <feature>|--list');
    console.error(`Known features: ${Object.keys(features).join(', ')}`);
    process.exit(2);
  }

  if (arg === '--list') {
    for (const [name, def] of Object.entries(features)) {
      const tagLabel = def.baseTag ? def.baseTag : '(not migrated yet)';
      console.log(`${name}\t(${(def.paths || []).length} path(s))\tbaseTag=${tagLabel}${def.note ? '  -- ' + def.note : ''}`);
    }
    process.exit(0);
  }

  const feature = features[arg];
  if (!feature) {
    console.error(`Unknown feature "${arg}". Known features: ${Object.keys(features).join(', ')}`);
    process.exit(2);
  }

  const paths = feature.paths || [];
  if (paths.length === 0) {
    console.error(`Feature "${arg}" has an empty path list in nuuts-manifest.json` +
      (feature.note ? ` (${feature.note})` : '') +
      '. Nothing to diff — this is expected for an undecided feature, not an error.');
    process.exit(0);
  }

  const baseTag = feature.baseTag;
  if (!baseTag) {
    console.log(`Feature "${arg}" has not been migrated yet — no port-forward window is open for it.`);
    console.log(`NUUTS-Shell does not own its code yet. When it is migrated, expect a tag named`);
    console.log(`"nuuts-migrate/${arg}" to be created and this feature's "baseTag" in`);
    console.log('nuuts-manifest.json to be set to it. This is a normal state, not an error.');
    process.exit(0);
  }

  if (!ensureTagExists(baseTag)) {
    console.error(`Feature "${arg}" declares baseTag "${baseTag}" in nuuts-manifest.json, but no`);
    console.error(`such annotated tag exists in this repo. Create it before a drift check can run (see §8).`);
    process.exit(2);
  }

  const pathspecs = paths.map(toPathspec);

  let diffOutput;
  try {
    diffOutput = execFileSync(
      'git',
      ['diff', '--name-status', `${baseTag}..HEAD`, '--', ...pathspecs],
      { cwd: ROOT, encoding: 'utf8' },
    );
  } catch (e) {
    console.error(`git diff failed: ${e.message}`);
    process.exit(2);
  }

  let statusOutput;
  try {
    statusOutput = execFileSync(
      'git',
      ['status', '--porcelain', '--', ...pathspecs],
      { cwd: ROOT, encoding: 'utf8' },
    );
  } catch (e) {
    console.error(`git status failed: ${e.message}`);
    process.exit(2);
  }

  const diffLines = diffOutput.split('\n').filter(Boolean);
  const statusLines = statusOutput.split('\n').filter(Boolean);
  const untrackedCount = statusLines.filter((l) => l.startsWith('??')).length;

  console.log(`Port-forward drift for feature "${arg}" (${baseTag}..HEAD):`);
  console.log(`Paths checked (${paths.length}): ${paths.join(', ')}`);
  console.log('');

  console.log(`Committed drift (${baseTag}..HEAD):`);
  if (diffLines.length === 0) {
    console.log('  (none)');
  } else {
    for (const line of diffLines) {
      console.log(`  ${line}`);
    }
  }
  console.log('');

  console.log('Uncommitted in working tree (invisible to the diff above):');
  if (statusLines.length === 0) {
    console.log('  (none)');
  } else {
    for (const line of statusLines) {
      const tag = line.startsWith('??') ? '  [untracked -- never seen by the committed diff]' : '';
      console.log(`  ${line}${tag}`);
    }
  }
  console.log('');

  const totalCount = diffLines.length + statusLines.length;
  if (totalCount === 0) {
    console.log('Clean — no committed drift and nothing uncommitted since baseline.');
    process.exit(0);
  }

  const parts = [];
  if (diffLines.length > 0) parts.push(`${diffLines.length} committed`);
  if (statusLines.length > 0) {
    parts.push(`${statusLines.length} uncommitted${untrackedCount > 0 ? ` (${untrackedCount} untracked)` : ''}`);
  }
  console.log(`${parts.join(', ')} changed path(s). Each entry needs a disposition at cutover`);
  console.log('(replayed / superseded / dropped — see §8) before the extraction bead can close.');
  process.exit(1);
}

main();
