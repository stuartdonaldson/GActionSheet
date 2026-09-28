# GC Format (gts-atpv) — session context primer

STATUS: **preliminary / hand-curated snapshot**, not auto-generated.
Generated: 2026-09-21, during work on gts-atpv.49 (Doc Format Status tab).
Updated: 2026-09-21 (same day, later session) — added gts-atpv.50/.51 (bordered-
paragraph/table exclusion + reporting) and the Troubleshooting quick-start below.
Updated: 2026-09-23 — 8a lead-in cap raised 3→5 tokens; Doc Format Status color
threshold changed to `0x44`, and a new "Dark Text" correction added (see below).
Repo: /home/stuar/proj/GActionSheet, branch: test-framework-upgrade.

## Staleness — re-derive before trusting, if any of these are true
- More than ~2 weeks since the "Generated"/"Updated" date above.
- `bd show gts-atpv` shows children beyond `.51` (currently the newest child)
  or a status change on `.49`/`.49.1`/`.50`/`.51`/`.22`/`.30` (the in-progress
  ones below).
- `git log --oneline -- src/GcFormatRules.js src/WebApp.js` has commits newer
  than this file's Generated date.
- You're about to touch `_gcFormatApplyStrip`, `_gcFormatExecute`, or anything
  under the "DOC STATUS TAB" block in GcFormatRules.js — re-read that code
  directly rather than trusting the summary below; this feature is under
  active owner live-review and changes fast.
When stale: re-run the `bd show`/`grep`/`Read` sequence below (5 min) rather
than trusting this file's function-line-number claims, which rot fastest.

## What this is
Epic `gts-atpv`: port the Python `document_format/` (docx→docx) GC formatting
rule set to an in-document Google Docs surface — an Extensions-menu action
"GC Format" / "Format (GC)…" that applies structure/format/named-style/
page-setup rules, scoped to selection for paragraph-level rules and whole-doc
for document-level ones. Rule source of truth (do not restate, cite):
`knowledge-base/references/gc-formatting-spec.md`; decision history in
`knowledge-base/staging/gc-formatting.md`.

Phasing: **Slice fidelity throughout** (ADR-0013) — implement first, owner
reviews live against a copy doc, AC freezes later, hardening `[TST]` beads
come after freeze. This is why there is little/no pytest coverage yet for
recent work (gts-atpv.49) — that's expected at this phase, not a gap to fix
unprompted.

Architecture constraint (load-bearing, ADR-0030): a state-mutating add-on
entry point executes its mutation through the WebApp, not in-process under
the Marketplace-pinned binding (selection only readable add-on-side →
resolved to a serializable range descriptor). gts-atpv.15 extends this: menu
labels / addOns.docs manifest / CardService are also on the pinned path, so
UI surface evolution goes through a WebApp-served page instead
(`_authorizeDocWrite`/R3b identity gate, not WEBAPP_SECRET — browser can't
hold that secret).

## The five operations (closed set — WebApp.js:2009-2011ish, do not add a 6th
without an ADR)
| id | scope | rules |
|----|-------|-------|
| `document_styles` | whole document | 3/4/4a/4b/5/6a/7/8 — named-style defs |
| `page_setup` | whole document | 2 margins, 9 footer pagination, + TOC spacing (atpv.27, grouped here) |
| `structure` | range | 6/6b — heading classification (must run BEFORE `format`) |
| `format` | range | 8a lead-in, strip (direct-formatting), 8b list spacing, cleanup, Policy Statement (atpv.25) |
| `report` | whole doc + range | 10/11/11a Tier C audits (bibliography/footnotes/broken links), change report |

`options.docStatus` is a sibling flag (not a 6th operation) that, as of
2026-09-21, is auto-forced true whenever `format` runs (see below).

## Troubleshooting quick-start (commands, not just pointers)

Copy/paste these rather than re-deriving them — every one below was actually
needed this session.

**"GC Format is unavailable" / dialog won't load / any add-on-side error:**
1. Check the webapp is actually up and serving what you think, directly —
   don't trust the add-on UI's error text alone:
   ```bash
   curl -sL "$(python3 -c "import json;print(json.load(open('local.settings.json'))['webappTestUrl'])")?cmd=version"
   ```
   Returns `{ok, version, versionDate, target, deploymentId}` with no auth
   needed (routed ahead of every gate). If this 200s with the version you
   expect, the deploy is fine — the add-on-side error was transient/network,
   not a deploy problem.
2. `node manage-deployments.js --summary --env test` — deployment ledger
   state (version/revision/deployment id). Has been observed to fail
   transiently reaching `script.googleapis.com` (Apps Script deployments-list
   API) even when the webapp itself (step 1) is fine — that's a *different*
   Google endpoint than `/exec`; don't conflate the two failures. Retry once
   before concluding anything is actually broken (known flaky pattern,
   `gts-pm72`).
3. Query the actual error detail, don't guess from the add-on's generic
   toast: `python scripts/query_axiom.py --name gcformat.error --since 1h`
   (tag used by every `gc_format_*` proxy call, `src/WorkspaceAddonCard.js`
   `_callWebAppProxy`). As of this session each entry carries `docId`,
   `httpStatus`, `attempt`/`maxAttempts`, and a `body` snippet (first 200
   chars of the actual HTTP response) — enough to tell a real 404/deployment
   problem apart from a one-off non-JSON echo-page blip, without needing raw
   Stackdriver/`clasp logs`.
4. **Client version in the dialog looks stale (`client=0.2.x.yy` behind the
   webapp's `server=` version) — this is USUALLY NOT A BUG.** The dialog/menu
   run under the Marketplace SDK's pinned "Application Configuration"
   deployment version, which `pnpm run deploy:test` does NOT update (ADR-0030
   `knowledge-base/adr/0030-addon-entry-points-proxy-through-webapp.md`) — it
   only repoints the separate `TEST-WEB-APP` clasp deployment. This is safe
   by design: every `gc_format_*` call proxies to the CURRENT webapp
   regardless of how stale the add-on-bound code calling it is
   (`BUILD_INFO.webappUrl` is a fixed `/exec` URL keyed to a deployment ID,
   not a revision). Only chase this if menu labels/manifest/card structure
   themselves look wrong — that surface genuinely needs the Marketplace pin
   bumped by hand; rule/contract behavior does not.
5. **Pulling a specific past Apps Script revision's source** (e.g. to diff
   exactly what changed between two deployed versions) needs
   `clasp_config_auth=~/.clasprc-sdonaldson.json clasp clone-script <scriptId> <versionNumber> <dir>`
   — this environment's sandbox has blocked setting/reading that credential
   path directly as "Credential Exploration." If you hit that wall, don't
   fight it: ask the user to run it, or get the permission granted first.
   Usually unnecessary anyway — `git diff`/mtimes/bd comments answer "what
   changed" without needing byte-exact old-revision source.

**Format decisions live in the spec, not just code comments:**
`knowledge-base/references/gc-formatting-spec.md` is the rule source of
truth (cited by the epic description — do not restate rules elsewhere, cite
it). It's kept current by policy: a new format-rule decision this session
(a new carve-out, a new exclusion, a new Doc Format Status finding type)
gets written there in the same session, not deferred. It also now documents
the Doc Format Status tab itself (finding types, thresholds, tab-name), which
previously had no dedicated section.

## Key files / functions
- `src/WebApp.js`
  - `_gcFormatExecute(docId, validation, range, options, saveOperations, sharedDoc, onRuleApplied, skipSave)`
    (~WebApp.js:2117) — the orchestrator. Runs document_styles → page_setup
    (+toc_spacing) → structure → format (strip → lead-ins → list-spacing →
    cleanup → policy) → report (Tier C) → Doc Format Status, in that order.
    ORDER IS LOAD-BEARING (see inline comments at each stage — mostly
    strip-vs-other-rule "race" carve-outs, several owner-diagnosed live).
  - `_handleGcFormatRunStage` / `_handleGcFormatRun` (~2494 / ~2629) — the
    per-stage vs. single-invocation (gts-v4d7) entry points; both funnel into
    `_gcFormatExecute`.
  - `wantDocStatus` var (added 2026-09-21) — `ops.format || options.docStatus`.
- `src/GcFormatRules.js` (the big one — rule implementations)
  - `_gcFmtStyleSpec(styleId)` (~860) — desired-state spec per named style
    (font/size/bold/color/alignment/spacing). Single source of truth for
    "what should this style look like."
  - `_gcFormatApplyDocumentStyles` (~905) — diff-based, only emits a request
    per mismatched field (idempotent).
  - `_gcFormatApplyStrip` (~1600) — direct-formatting strip over the range.
    **foregroundColor is intentionally NOT stripped** (owner decision,
    2026-09-21) — color/strikethrough are editorial markup the Doc Format
    Status tab exists to surface; forcing color to spec would destroy it
    before it could be read. Has several other carve-outs (bold lead-in span,
    numbered-list spaceBelow) to avoid two rules fighting over the same field
    every run — read the inline comments before changing any "spec matching"
    logic here. The former Policy Statement label carve-out here (partial:
    alignment/bold only) is GONE as of gts-atpv.50 — superseded by the
    border-skip below, which excludes the whole label paragraph, not just
    those two fields.
  - `_gcFmtStyleHasBorder(pStyle)` / `_gcFmtParagraphHasBorder(element)`
    (~1550, gts-atpv.50) — border-on-any-side check, independent of shading
    (superset of `_gcFmtParagraphIsBoxed`'s shading+border pair). Every
    rule-application function (classification, lead-ins, strip, list-spacing,
    `_gcFmtParagraphIsRemovable` for cleanup) skips a bordered paragraph
    outright — EXCEPT `_gcFormatApplyPolicyStatement`, which is the one rule
    still allowed to touch the Policy Statement label. If you add a NEW
    rule-application function to this file, it needs this same skip too —
    nothing centralizes it at the picker level (`_gcFormatPickElements`
    still returns bordered paragraphs; each rule must check for itself).
  - `_gcFmtReportBrokenLinks` (~2278, rule 11a) — whole-doc-body (single tab)
    scan; this is DIFFERENT from the Doc Format Status tab's own per-section
    broken-link scan (they use different Docs API snapshots/indices — do not
    try to correlate them, see `_gcFmtDocStatusBrokenLinkFindings`'s header).
  - **DOC STATUS TAB block** (~2384 to end of file, `gts-atpv.49`) — the
    "Doc Format Status" governance index tab:
    - `GC_FMT_DOC_STATUS_TAB_TITLE = 'Doc Format Status'` (renamed
      2026-09-21 from `'Doc Status'`). **As of gts-xe1w (2026-09-22) the tab
      no longer has to be hand-created** — `_gcFmtCreateDocStatusTab` creates
      it via the Docs API `addDocumentTab` batchUpdate request when missing
      (unverified against the live API as of this change; falls back to the
      prior soft no-op if the request is rejected).
    - `GC_FMT_DOC_STATUS_THRESHOLDS` = strikethrough:5, blue:100, green:50,
      comments:3 (word/thread counts before a finding line is emitted).
    - `GC_FMT_DOC_STATUS_HEADING_SPACE_ABOVE_PT` = {1:12, 2:9, 3:6} (added
      2026-09-21) — spaceAbove for H1/H2/H3 entry lines, Doc Format Status
      tab only, unrelated to the source document's own heading spacing.
    - `_gcFmtScanTabHeadingSections` — walks a tab's body, splits into one
      section per heading paragraph of any level; `section.headingPara` now
      also retained (added 2026-09-21) so heading-line markup isn't blind.
    - `_gcFmtDocStatusScanParas(section)` (added 2026-09-21) — heading para +
      body paras; use this everywhere instead of raw `section.paras` for
      finding scans, so color/strikethrough/broken-link/comment markup on
      the heading line itself surfaces too.
    - `_gcFmtDocStatusMarkupFindings` (strikethrough/blue/green),
      `_gcFmtDocStatusBrokenLinkFindings` (added 2026-09-21, section-local
      rule-11a-equivalent; message changed gts-xe1w 2026-09-22 to
      `Internal Link [<text>] target does not exist.`),
      `_gcFmtDocStatusFootnoteFindings` / `_gcFmtDocStatusBibliographyFindings`
      (added gts-xe1w — section-local rule-11/rule-10 equivalents),
      `_gcFmtDocStatusCommentFinding` (>=3 distinct unresolved comment
      threads), `_gcFmtDocStatusBorderGroupFindings` / `_gcFmtDocStatusTableFindings`
      (added gts-atpv.51 — one finding per CONTIGUOUS bordered-paragraph run /
      per table, reads `Bordered Paragraph: "<excerpt>"` / `Table: "<first
      row's cells>"`; exists so the gts-atpv.50 exclusion is a quick visual
      spot-check, not a silent gap) — all produce `{type, text}` findings at
      "content level" (one indent deeper than their heading).
    - **Dark-text correction — MOVED 2026-09-24 (gts-atpv.60).** Threshold
      `GC_FMT_DARK_TEXT_MAX_CHANNEL` (`0x44`/255): any channel above it is a
      report-only "Colored Text" finding. Near-black-but-non-zero
      (`_gcFmtIsNearBlack`, renamed from `_gcFmtDocStatusIsDark`) is no longer
      handled by Doc Format Status at all — `_gcFormatApplyStrip` forces it to
      black, gated by `options.darkTextNormal` / `options.darkTextHeadings`
      (the `body_text_style` / `heading_style` rows' `optionKey`; omitted = on).
      Doc Format Status is read-only w.r.t. source tabs again.
    - `section.tables` (gts-atpv.51) — `_gcFmtScanTabHeadingSections` now
      collects raw `table` structural elements per section (previously
      dropped, same as `tableOfContents` still is). Never descended into —
      a table is reported as one opaque unit via
      `_gcFmtTableHeadingWords(table)` (its first row's cell text).
    - `_gcFormatBuildDocStatusReport(docId, dryRun, preFetchedApiDoc)` — full
      overwrite of the tab (never append), builds one text blob + per-line
      paragraphStyle/textStyle batchUpdate requests (indent by level*18pt,
      heading→link-to-heading, findings→bold).
  - Picker/UI wiring: `_GC_FORMAT_PICKER_ROWS` (~623) is the checkbox-to-
    operations mapping the configurator (`src/GcFormatDialog.html`) reads.
    **As of gts-xe1w**, a `doc_status` row exists (group `report_only`,
    `optionKey: 'docStatus'` instead of `operations`, `defaultChecked: true`)
    — checkbox-toggleable, no longer implicit-only.
- `src/GcFormatDialog.html` — the actual live picker UI (payload as of
  gts-xe1w: `{docId, operations, range, dryRun, opId, options}` —
  `options.docStatus` is now derived from the `doc_status` row's checked
  state and sent explicitly on every run, so it can suppress the prior
  `format`-op auto-trigger, not just add to it).
- `docs/mockups/gc-format-checkbox-picker*.html` — static design mockups,
  NOT the live UI (that's GcFormatDialog.html). Two variants (engine-grouped
  vs outcome-grouped); outcome-grouped (`-b.html`) is closer to what's live.
- `knowledge-base/references/gc-formatting-spec.md` — authoritative rule text.
- `knowledge-base/staging/gc-formatting.md` — decision history/rationale.
- `document_format/` — the original Python docx-based implementation this
  epic is porting from (reference only, not called by the GAS path).

## Formatting approach, in one paragraph
Each rule computes a "desired state" (from `_gcFmtStyleSpec` for named
styles, or a rule-specific spec for structural things like lead-ins/list
spacing/Policy Statement), diffs it against the document's CURRENT state, and
emits a batchUpdate request only for mismatched fields — idempotent by
construction (a converged doc produces 0 requests on a re-run). Where two
rules could legitimately want different values for the same field on the
same range (e.g. strip's per-style spec vs. a lead-in span's forced bold),
one rule is made the sole authority for that field on that span and the
other explicitly carves it out — several of these carve-outs were found only
by observing live non-convergence (a field oscillating or holding constant
across repeated real runs), so treat "two rules touch the same field" as a
smell worth checking for a missing carve-out, not just implementing directly.

## Current in-progress work (bd, as of Generated date)
- `gts-atpv.22` (P1, IN_PROGRESS) — converge-to-desired-state rule model
  (check-before-apply) — the pattern description above; some rules may not
  have migrated to it yet.
- `gts-atpv.30` (P2, IN_PROGRESS) — outcome-grouped picker invariants
  (blocking `.28`).
- `gts-atpv.49` (P2, IN_PROGRESS) — Doc Format Status tab, this session's
  work. Child `gts-atpv.49.1` (P3, open) — verify the "Original content
  deleted" comment-anchor filter isn't a false-positive suppressor.
- `gts-atpv.50` (P2, IN_PROGRESS) — a paragraph with a border on ANY side
  (independent of shading) now gets **no GC Format rule applied to it at
  all** (classification/lead-in/strip/list-spacing/cleanup all skip it) —
  same "hands off, author is exerting explicit control" treatment as a
  table. Sole exception: the Policy Statement label paragraph, whose own
  dedicated rule still runs. Supersedes the old shading+border-only
  `_gcFmtParagraphIsBoxed` partial carve-out in strip (gts-atpv.25) — that
  carve-out only exempted the label's alignment/bold; the new one exempts
  the whole paragraph, from every rule.
- `gts-atpv.51` (P2, IN_PROGRESS) — companion to `.50`: since a border/table
  is now silently hands-off, the Doc Format Status tab reports each one so
  it's a spot-check, not a silent gap. New finding lines per section:
  `Bordered Paragraph: "<excerpt>"` (one per CONTIGUOUS run) and
  `Table: "<first-row cell text>"` (one per table). Required teaching
  `_gcFmtScanTabHeadingSections` to actually collect `section.tables` —
  it previously discarded tables the same way it discards `tableOfContents`.
- No hardening `[TST]` bead exists yet for `.49`/`.50`/`.51` — expected at
  Slice phase, created at the AC-freeze gate per ADR-0013, not before. All
  three are `regression=pending` — implemented + lint-clean, not yet
  deployed or live-reviewed against a copy doc.

## How to re-verify this file is still accurate (cheap checks)
```bash
bd show gts-atpv          # epic description, scope table
bd show gts-atpv.49       # Doc Format Status bead: description/design/status
bd show gts-atpv.50       # bordered-paragraph exclusion bead
bd show gts-atpv.51       # Doc Format Status border/table finding bead
grep -n "DOC STATUS TAB" src/GcFormatRules.js   # still ~line 2384?
grep -n "wantDocStatus"   src/WebApp.js         # still auto-triggered on format?
grep -n "_gcFmtParagraphHasBorder" src/GcFormatRules.js  # still called from every rule fn?
git log --oneline -5 -- src/GcFormatRules.js src/WebApp.js
```
Note: as of this file's last update, none of gts-atpv.49/.50/.51 have landed
a git commit — every deploy since has pushed straight from the uncommitted
working tree (`git log` on these files may show nothing recent even though
real changes shipped; trust `bd`/the deployment ledger over `git log` for
"what actually deployed when" on this branch).
