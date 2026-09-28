# GC Format — Frozen Contract (GAS port of `document_format/`)

**Status:** Frozen — deliverable of `gts-atpv.1`. Every downstream `[IMP]`/`[TST]` bead under
epic `gts-atpv` reads only this document (CLAUDE.md §"No shared context"); it does not read
`document_format/` source, this bead's session, or each other's beads.
**Source spec this ports:** `knowledge-base/references/gc-formatting-spec.md` (rules 1–11, 4a/4b/
6a/6b/8a/8b, plus the structural rules). That document is authoritative for *what* each rule means;
this document is authoritative for *how* the GAS/Docs-API side of this project enforces it.
**Relates to:** ADR-0030 (add-on entry points proxy through the Web App), ADR-0012 (two-layer auth),
GAS-Core `best-practices/gas-workspace-addons/README.md` (add-on surface reliability notes).

---

> ## Amendment 2026-09-13 (gts-atpv.14, extends ADR-0032/gts-atpv.15)
>
> §2, §4 and §5 below are rewritten in place for the selectable-`operations` surface. §1
> (rule → mechanism), §3 (range descriptor), §6 (spike results) and §7 (open seams) are unaffected.
> The single-operation surface `gts-atpv.2`/.3/.5/.7/.9 originally built is superseded by this
> amendment, not by a new document — the route name, dispatch order between rule groups, and every
> Docs API mechanism in §1 are unchanged; only how the caller selects which rule groups run, and
> how the picker surface is auth'd, changed. See `gts-atpv.14`'s own bead for the full worked
> design (dual-gate rationale, Drive-property persistence substitution for the AC's literal
> "DocumentProperties" wording, and the doGet-landing-page/external-portal-picker split forced by
> ADR-0021's GIS-in-HtmlService constraint).

---

## 1. Rule → GAS mechanism table

All mechanisms below use the **Docs API v1** (`Docs` advanced service, already enabled in
`appsscript.json`), called server-side from the WebApp route (§2), not `DocumentApp`.
`DocumentApp` has no API for redefining a named style's own definition (no analogue of
`UpdateNamedStyleRequest`); `Docs.Documents.batchUpdate` is the only mechanism confirmed capable of
document-wide named-style redefinition (see §3 spike results). `DocumentApp` remains the only
surface with `getSelection()` (used add-on-side, before the range descriptor crosses to the route).

Docs API `TextStyle` colors are always a literal `OptionalColor{color:{rgbColor}}` — there is no
theme-color reference to strip the way OOXML's `w:themeColor`/`w:themeTint`/`w:themeShade` require
(rule 4a's "remove theme attributes" clause has no GAS analogue: setting `foregroundColor` directly
is the whole fix).

| Rule | Mechanism | Disposition |
|------|-----------|-------------|
| 1 — Title centered/bold | Out of scope (spec: deferred). No action. | N/A — not ported |
| 2 — Margins 1"/1"/0.75"/0.75" | `UpdateDocumentStyleRequest` — `documentStyle.marginTop/marginBottom/marginLeft/marginRight` (`Dimension{magnitude, unit:'PT'}`; 1in=72pt, 0.75in=54pt), `fields:"marginTop,marginBottom,marginLeft,marginRight"` | ENFORCED |
| 3 — Left-justified, ragged right | `UpdateNamedStyleRequest` on `NORMAL_TEXT`: `paragraphStyle.alignment` named in `fields` but left unset (resets to default `START`), clearing any direct override the same way the strip (below) does per-paragraph | ENFORCED |
| 4 — Headings bold | `UpdateNamedStyleRequest` on `HEADING_1..HEADING_4`: `textStyle.bold=true`. One request per style; Docs API has no separate "linked character style" the way Word does (rule 4's `HeadingNChar` fix is OOXML-only — not needed here) | ENFORCED |
| 4a — Heading color black (house style) | Same `UpdateNamedStyleRequest`: `textStyle.foregroundColor={color:{rgbColor:{red:0,green:0,blue:0}}}`. No theme attribute exists to strip (see note above) | ENFORCED |
| 4b — Headings centered (house style) | Same `UpdateNamedStyleRequest`: `paragraphStyle.alignment='CENTER'` | ENFORCED |
| 4c — Headings never indented (house style, 2026-09-22) | Named-style definition: `UpdateNamedStyleRequest` on `HEADING_1..4`: `paragraphStyle.indentStart=0`, `paragraphStyle.indentFirstLine=0`. Per-element convergence walk (§8) also resets a direct per-paragraph indent override on a heading paragraph to the same 0 values; `NORMAL_TEXT` is untouched by this rule at either level | ENFORCED |
| 5 — Body 12pt Times New Roman | `UpdateNamedStyleRequest` on `NORMAL_TEXT`: `textStyle.fontSize={magnitude:12,unit:'PT'}`, `textStyle.weightedFontFamily={fontFamily:'Times New Roman',weight:400}`. Direct run overrides are corrected by the per-element convergence walk, not a strip pass — see §8 | ENFORCED |
| 6 — Titles 13–14pt TNR (→ Heading 3/4) | App logic: classify paragraph text against the same Policy/Procedure textual patterns `classify.py` uses (ported 1:1, regex is language-agnostic), falling back to direct-size matching (`textStyle.fontSize` on existing runs). Matched paragraphs get `UpdateParagraphStyleRequest{range, paragraphStyle:{namedStyleType:'HEADING_3'\|'HEADING_4'}, fields:'namedStyleType'}`. Size/appearance itself comes from rule 6a's named-style definition once reclassified | ENFORCED |
| 6a — Heading 1/2 sizing (house style) | `UpdateNamedStyleRequest` on `HEADING_1`/`HEADING_2`: `fontSize` 16pt/15pt | ENFORCED |
| 6b — Pattern outranks size | Pure app logic (classification order) — no API concern | ENFORCED |
| 6c — List content never classified (house style, 2026-09-21) | `_gcFormatApplyClassification` (`src/GcFormatRules.js`) skips any element carrying `paragraph.bullet` before running the pattern/size check — a list item's rendered number/bullet is Docs metadata, not paragraph text, so it must never turn into a heading. Mirrors `gcformat_spec/classify.py`'s `_is_list_item` guard (checks for a `<w:numPr>` inside `<w:pPr>`) | ENFORCED |
| 7 — Line spacing within paragraph (1.0 for body text, revised 2026-09-22 twice same day) | `UpdateNamedStyleRequest`: `NORMAL_TEXT` gets `paragraphStyle.lineSpacing=100` (Docs API expresses spacing as % of single, not twips; 100 = single/1.0 — reverted same day from a 115/"1.15" experiment). `HEADING_*` styles keep `lineSpacing=115` (1.15), unchanged by this revert. Named-style-definition level only — no per-element strip for a direct `lineSpacing` override | ENFORCED |
| 8 — Spacing between paragraphs (explicit per-style values, revised 2026-09-22) | Same requests: `paragraphStyle.spaceAbove`/`spaceBelow` per style, fixed literals not a formula — see §8 | ENFORCED |
| 8a — Bold lead-in (house style) | App logic (port `classify.py`'s lead-in regex verbatim) + `UpdateTextStyleRequest{range: <lead-in span>, textStyle:{bold:true}, fields:'bold'}` per matched paragraph | ENFORCED |
| 8b — Numbered-list spacing (house style) | Per paragraph: read `paragraph.bullet.listId` (Docs API's `Bullet.listId` is the direct analogue of OOXML `w:numId` — adjacency-equality is "same list", exactly like the spec's numId rule). Distinguish numbered vs. bulleted via `document.lists[listId].listProperties.nestingLevels[level].glyphType` (`DECIMAL`/`ORDERED`/etc. vs. bullet glyphs). Every item: `UpdateParagraphStyleRequest{spaceAbove:{magnitude:0,unit:'PT'}}`. All-but-last item of a run also gets `spaceBelow:{magnitude:0,unit:'PT'}`; the last item gets `spaceBelow:{magnitude:12,unit:'PT'}` instead (rule 8's "single line of space", widened from spaceBelow-only 2026-09-21) | ENFORCED |
| 9 — Footer pagination from page 2 | `UpdateDocumentStyleRequest{useFirstPageHeaderFooter:true}` toggles page-1-distinct footer **only when a footer already exists** (`defaultFooterId` set, first page left without a page-number field, or `firstPageFooterId` present and empty). Docs API v1 exposes no request to *create* a page-number field (`CreateFooterRequest` creates an empty footer; no `InsertPageNumberRequest`-class call exists in the 48-member `Request` union). Mirrors the Python side's own degrade-to-report — this project never fabricates the split | ENFORCED when footer/page-number field pre-exists; REPORT-ONLY otherwise (identical shape to spec) |
| 10 — Bibliography alphabetized | Report-only, never mutated (per spec). App logic: scan only the bibliography section — paragraphs between a heading whose text is exactly "Bibliography" (case-insensitive) and the next heading — within the body after front matter; same sort key (text before first comma, else full text). No such heading ⇒ no findings. **Not independently selectable as of gts-xe1w (2026-09-22)** — no checkbox row; runs unconditionally as part of the Doc Format Status tab (below), scoped to whichever section is titled "Bibliography", finding text `Bibliography entry out of alphabetical order: "..."` | REPORT-ONLY |
| 11 — Footnotes not used | Report-only. Docs API `Paragraph.elements[]` includes a `footnoteReference` `ParagraphElement` kind; count occurrences in body (front matter excluded). **Not independently selectable as of gts-xe1w** — runs unconditionally as part of the Doc Format Status tab, one finding per section carrying that section's own footnote count | REPORT-ONLY |
| 11a — Broken internal links (house style) | Report-only. A body hyperlink run's `textStyle.link.bookmarkId` (or `.headingId`) with no matching entry in `document.namedRanges`/heading id set is flagged, including the run's visible text — finding text `Internal Link [<text>] target does not exist.` (gts-xe1w, 2026-09-22; supersedes the earlier `Broken link: "..."` wording). **Not independently selectable as of gts-xe1w** — no checkbox row; runs unconditionally as part of the Doc Format Status tab, one finding per section. **Not yet empirically probed against Docs API's actual bookmark/TOC-cache behavior** — carries the same TOC-cache exclusion caveat the spec names for OOXML; the `[TST]` bead for this AC must verify the exclusion empirically before hardening (Slice-phase candidate) | REPORT-ONLY, mechanism unverified in detail |
| Tables (structural, house style) | Tables are allowed in the source document; text inside a table cell is out of scope for every rule, in both implementations, by construction rather than an explicit check. Python: `doc.paragraphs` never yields table-cell paragraphs. GAS: `_gcFormatPickElements` only descends into `element.table.tableRows[].tableCells[]` when `options.descendTables` is passed `true` (default `false`; no call site passes it) — otherwise a table is seen only as its opaque top-level container element and skipped, same as `!element.paragraph` short-circuits every rule's per-element loop | ENFORCED (by omission) |
| Front matter exclusion (structural) | Docs API represents a table of contents as a distinct `tableOfContents` structural element in `body.content[]` — cleaner than OOXML's fldChar hunt. Front-matter end = end index of that structural element, if present | ENFORCED |
| Direct-formatting strip scope | **SUPERSEDED by §8 (gts-atpv.20, decided 2026-09-17).** No strip pass: a per-element convergence walk asserts only `fontSize`/`weightedFontFamily`/`bold` (text) and `alignment`/`spaceAbove`/`spaceBelow` (paragraph) against each element's resolved named style, and only when the current value differs. `foregroundColor` is deliberately NOT asserted here (owner decision 2026-09-21, gts-atpv.49) — manually-applied color is editorial review markup the Doc Format Status tab surfaces, not direct formatting to normalize away; only the heading *style definition's* color (rule 4a) is forced. Exception (owner decision 2026-09-24): a near-black-but-non-zero color (all channels ≤ `0x44`) is forced to true black, gated per paragraph class by `options.darkTextNormal` / `options.darkTextHeadings` (the "Normal Text style" / "Heading style" rows; omitted = on). Runs whose `textStyle.link` is set are still excluded from the walk (hyperlink appearance preserved). Everything never named (italic, underline, superscript, shading, border, etc.) is structurally untouched — see §8 | ENFORCED (gts-atpv.22/.24 to implement) |
| Tracked-change equivalent (`w:ins`/`w:del`) | Docs API's suggestion model (`suggestedTextStyleChanges`/`suggestedInsertionIds`/`suggestedDeletionIds` on each run, plus `AcceptSuggestionRequest`/`RejectSuggestionRequest`/`DeleteSuggestionRequest`) is structurally different from OOXML's `w:ins`/`w:del` — a suggested deletion in Docs still has its text present in the body (marked, not removed) instead of OOXML's separate `w:del` container. The spec's "strip governs `w:ins`, never touches `w:del`" rule has no 1:1 mapping | ENFORCED-WITH-CAVEAT — needs its own design pass in the `[IMP]` bead, not a direct port |
| Blank-paragraph cleanup | `DeleteContentRangeRequest` when a paragraph has no visible text and none of: bookmark, inline object/positioned object, section break, TOC/field marker, and does not terminate its enclosing section. **Section-terminal guard (gts-atpv.31):** Docs API forbids `deleteContentRange` from removing the paragraph that terminates a section — the body's own final paragraph, or the last paragraph immediately before a mid-document `sectionBreak` element. A candidate matching either case is excluded from the delete batch and instead surfaced as a `{rule:'cleanup', message, locator:{paragraphIndex}}` finding (never silently dropped from the count) — this exclusion is permanent/structural, not expected to converge to zero on a later run, unlike other cleanup candidates. **Open seam:** Docs API comments are Drive-API-anchored, not inline body markers the way OOXML `commentRangeStart`/`End` are — there is no in-body signal to check for "paragraph holds a comment anchor" the way the OOXML guard does. A paragraph with only a comment anchor and no visible text can be deleted, silently orphaning the comment. Recorded as a `bd remember` entry (this project has no ROADMAP.md §Funnel — bd is the funnel equivalent here), not silently dropped | ENFORCED-WITH-CAVEAT — open seam, see below |
| Idempotency | Re-running the whole transform must produce no further batchUpdate diff on a second pass. Achievable the same way as OOXML (reset-then-reapply is deterministic), but "byte-identical" isn't a meaningful Docs-API concept — the practical idempotency check is "second run's per-rule applied counts are all zero except the ones the spec already documents as re-deriving every time (lead-ins)" | ENFORCED, verification method differs from OOXML |

**NOT-IMPLEMENTABLE-IN-GAS rows:** none. Every rule has at least a REPORT-ONLY or ENFORCED
disposition; the tracked-change and blank-paragraph-cleanup caveats above are ENFORCED-WITH-CAVEAT,
not NOT-IMPLEMENTABLE, so AC #4 has no entries to record — the caveats themselves are still
recorded via `bd remember` (see §5).

---

## 2. `gc_format_document` route contract

Dual-gated (`'secretOrSignedAssertion'`, `WEBAPP_ROUTE_TABLE`, `src/WebApp.js`) — added alongside
`sync_document`/`insert_tracker_table` (ADR-0030's pattern — add-on-bound code proxies through the
Web App rather than mutating in-process), amended by gts-atpv.14 (ADR-0032) to accept a second
caller class: `secret` (the add-on's own "Re-apply (GC)" proxy, ADR-0030's existing trust level) OR
`assertion` (the WebApp-served configurator page, identity-gated via `_authorizeDocWrite`/R3b — a
secret cannot live in a browser).

**Sibling comparison (implementation-gate Step 3):** shape diffed against `_handleSyncDocument`/
`_handleInsertTrackerTable` (`src/WebApp.js`) and `team_edit_action`/`team_sync_document`
(`src/TeamActionWrite.js`/`TeamSync.js`) for the dual-gate half — both return `{ok, docId, ...}`,
never a bare top-level `error` key outside `{ok:false, error}` (a bare `error` key collided with a
sibling route's convention once already — `gts-gwyg`/review-260910.md).

```
Request:  { secret|assertion, teamId?, action: 'gc_format_document', docId, operations, range, options }
```

- `secret` — `WEBAPP_SECRET`, per ADR-0012 Layer 2. Sent by the add-on's own proxy call
  (`GcFormat.js`'s `_gcFmtDispatch`, "Re-apply (GC)" only — "Format (GC)…" leaves the add-on
  entirely via `OpenLink` and never calls this route directly).
- `assertion` — NUUC-Dispatch signed identity assertion (ADR-0021), sent by the configurator page
  (`static-portal/src/gcformat.html`) instead of `secret`. Re-verified every call (R8); tier is
  resolved **doc-scoped**, not team-scoped (`gts-atpv.16`, `_resolveDocAccessTier`,
  `src/AccessControl.js`): `DriveApp.getFileById(docId).getAccess(identity.email)` directly, with no
  `DocData`/`TeamData` read and no folder walk. A GC Format document has no relationship to the
  Action-Item team/folder concept — the earlier `DocData.teamId` → `TeamData` folder-walk →
  `_authorizeDocWrite` model (still used by every team-portal route) failed closed on any `docId`
  never synced into `DocData`, even when the caller held ordinary Drive EDIT on the document
  itself. `gc_format_document` requires `resolved.tier === 'EDIT'`; `gc_format_get_context` accepts
  `VIEW` to load the page. Failure returns
  `{ok:false, error:'unauthorized: rejected-unverified'|'unauthorized: rejected-doc-scope'}`.
- `docId` — required.
- `operations` — **required, non-empty array**, drawn from the closed set
  `['document_styles','page_setup','structure','format','report']`. No default, ever — absent,
  empty, non-array, or containing any id outside this set returns `{ok:false, error}` and mutates
  nothing (`_gcFormatValidateOperations`, `src/GcFormatRules.js`). A future formatting capability is
  one new id in this set plus one control on the configurator page — never a manifest change (§4).
  | id | scope | rules | Docs API mechanism group (§1) |
  |---|---|---|---|
  | `document_styles` | whole document | 3/4/4a/4b/5/6a/7/8 | `_gcFormatApplyDocumentStyles` — named-style definitions |
  | `page_setup` | whole document | 2, 9 | `_gcFormatApplyPageSetup` — margins + footer toggle |
  | `structure` | range | 6/6b | `_gcFormatApplyClassification` |
  | `format` | range | 8a, D5 strip, 8b, D7 cleanup | `_gcFormatApplyStrip`/`_gcFormatApplyLeadIns`/`_gcFormatApplyListSpacing`/`_gcFormatApplyCleanup` |
  | `report` | whole document (Tier C) + range (change report) | 10/11/11a + strip's change report | `_gcFormatBuildTierCReport`/`_gcFormatBuildChangeReport` |

  `range` is honored by `structure`/`format` only; `document_styles`/`page_setup` ignore it entirely
  (whole-document, unconditional, per §1's front-matter row); `report`'s Tier C half also ignores it
  (whole document), while its change-report half reflects whatever `format` stripped THIS call (empty
  if `format` was not also requested — the report documents what this call did, never a hypothetical).
  Requesting all five reproduces exactly the single combined operation `gts-atpv.2`/.3/.5/.7/.9
  originally built — a re-partition of that code, not a behavior change. Dispatch order when more
  than one is requested is fixed and load-bearing: `document_styles` → `page_setup` → `structure` →
  `format` (strip → lead-ins → list spacing → cleanup, in that sub-order) → `report`.
- `range` — the range descriptor (§3); **absent** means "whole body, front-matter excluded" (spec's
  own default); **explicit** (even one spanning front matter) overrides the exclusion — matching the
  spec's front-matter rule, which excludes front matter only by default, not unconditionally.
- `options` — `{ dryRun: boolean }` (default `false`). `dryRun:true` runs classification/report
  logic and returns `findings`/`counts` without calling `batchUpdate`, and does **not** persist the
  operations set (below) — needed so the `[TST]` bead can assert "what would change" without
  mutating the shared TEST document or its saved selection repeatedly.

```
Response (success): { ok: true, docId, operations, applied: { <ruleId>: <count>, ... }, findings: [ {rule, ...} ], changeReport, resolvedRange, staleRange, version }
Response (failure):  { ok: false, error: '<reason>' }
```

- `operations` — echoes back exactly the ids that ran this call (provenance, gts-atpv.15): a
  user-selectable subset means two people can "format" one document differently, so the response
  records which operations actually ran, not just what was requested (they are always identical on
  success — this field exists so a caller never has to re-derive it from the request it sent).
- `applied` — one entry per ENFORCED rule (within a *requested* operation) with a numeric count of
  paragraphs/runs it touched this call (0 is a valid, expected value — not an error). Only rules
  belonging to a requested operation appear.
- `findings` — one entry per REPORT-ONLY rule that found something (rules 9-when-no-footer [only if
  `page_setup` ran], 10/11/11a [only if `report` ran]) — see §5 for the record shape.
- `version` — `BUILD_INFO.version`, same convention as every other route's completion log.
- Unrecognized `docId` / stale range descriptor (§3's "stale" case) both return `{ok:false, error}`,
  never a partial `applied`. This is about *validation* rejections, which happen before any
  `batchUpdate` call is issued.
- **Known gap, documented not fixed (gts-atpv.31 AC3):** `format`'s four sub-stages (strip →
  lead-ins → list spacing → cleanup) each issue their own separate `Docs.Documents.batchUpdate`
  call. If an EARLIER sub-stage's `batchUpdate` succeeds and persists, then a LATER sub-stage's
  `batchUpdate` throws (a genuine mid-execution Docs API failure, not a validation rejection), the
  route returns `{ok:false, error}` even though the earlier sub-stage's changes already landed on
  the document — the response's "failure" does not mean "nothing changed." gts-atpv.31's
  section-terminal guard (above) eliminates the specific trigger this was first observed with
  (cleanup rejecting a delete through a section boundary), but the four-separate-calls shape
  itself is unchanged: any other unanticipated per-sub-stage `batchUpdate` rejection reproduces the
  same non-atomic-partial-apply outcome. Making the whole `format` stage atomic (one `batchUpdate`
  across all four sub-stages, or a verified rollback on partial failure) is out of scope for
  gts-atpv.31 and not yet ticketed.

**Persistence (AC6, "last saved operation set" for "Re-apply (GC)"):** on every non-dryRun success,
the requested `operations` list is saved as the document's own setting via
`_gcFormatSaveOperations`/`_gcFormatLoadSavedOperations` (`src/GcFormatRules.js`). **Implementation
note — deviates from the AC's literal "DocumentProperties" wording:**
`PropertiesService.getDocumentProperties()` is reachable only from code running inside an editor
add-on's own bound execution context for the active document; this route runs in the WebApp process
(`executeAs USER_DEPLOYING`), reached from both an anonymous browser page and the add-on's proxy —
neither has that context for an arbitrary `docId`. A Drive file custom property
(`DriveV3.Files.get`/`.update`, property key `gcFormatOperations`, comma-joined operation ids) is
the mechanism that actually satisfies the AC's *intent* ("the document's own persisted formatting
profile, not one person's preference") from every caller context this route is reached from. Flagged
for the Slice review gate (`gts-atpv.11`) alongside the doGet/external-portal split below.

**Completion log tag:** `gcformat.complete` — `{docId, operations, applied, findingCount}`.
**Error log tag:** `gcformat.error` (via `GasLogger.logError`) — `{docId, message}`.
`GasLogger.flush()` on every exit path, matching every existing handler in `WebApp.js`.

**Companion routes (gts-atpv.14):**
- `gc_format_get_saved_operations` — WEBAPP_SECRET-gated, `{docId}` → `{ok, docId, operations}`
  (`[]` if none saved). Backs "Re-apply (GC)"; never relaxes `gc_format_document`'s own
  "operations required, no default" rule — an empty result is surfaced to the user as "use Format
  (GC)… first," never silently defaulted.
- `gc_format_get_context` — signed-assertion-gated, `{assertion, docId}` → `{ok, docId, tier,
  docName, docUrl, operations, savedOperations}`. Tier is doc-scoped (`gts-atpv.16`, `_resolveDocAccessTier`),
  not the `get_document_actions`-style team/DocData resolution — see §2's `assertion` bullet above.
  Backs the configurator page's own load (VIEW tier is enough to see what would run; EDIT is
  enforced separately, inside `gc_format_document` itself, when the page submits). `operations`
  (gts-atpv.17) is the server catalog `[{id, label, desc, rangeScoped}]` — the page renders its
  checkbox rows from it instead of the hand-synced copy it used to carry.

**Companion routes (gts-atpv.17, backing the classic-menu dialog — §4):**
- `gc_format_get_dialog_context` — WEBAPP_SECRET-gated, `{docId}` → `{ok, docId, operations,
  savedOperations, version}`. The `gc_format_get_context` of the add-on surface: same catalog,
  same saved set, over the add-on→WebApp proxy gate instead of the browser's assertion gate.
- `gc_format_run_stage` — WEBAPP_SECRET-gated, `{docId, operations, stageIndex, range?, options?}`
  → `{ok, docId, stageIndex, totalStages, stages, stage, result}`. Computes the stage plan
  server-side (`_gcFormatBuildRunStages`) and runs stage `stageIndex` through the same
  `_gcFormatExecute` core `gc_format_document` uses; `result` is that route's response body
  verbatim. **Two `ok` fields, deliberately distinct:** the envelope's is "was this a valid
  request", `result.ok` is "did the stage succeed". Persists the caller's WHOLE `operations`
  selection as the document's saved set, not the running stage's subset — see gts-atpv.18 for the
  same defect on the configurator page's per-stage `gc_format_document` calls.
  Ordering constraints live in `_gcFormatBuildRunStages` and are load-bearing: `structure` must
  run before `format`, and `format`+`report` must share one call because `report`'s
  `changeReport` is built from that same call's in-memory strip result.

---

## 3. Range descriptor

**Design decision, not yet independently probed — flag for `atpv.2`'s Slice phase to confirm
before hardening.** `DocumentApp` (add-on side, where `getSelection()` runs — confirmed reachable,
§4) exposes no Docs-API-style flat character index; there is no documented conversion from a
`DocumentApp.Range`/`RangeElement` to a `Docs.Documents` `startIndex`/`endIndex` pair.

Chosen shape — an **ordinal + offset descriptor**, resolved server-side by re-walking the same
document via `Docs.Documents.get(docId)` rather than by trying to smuggle a `DocumentApp` index
across the process boundary (which does not exist as a stable value):

```
range: {
  elements: [
    { bodyContentIndex: <int>, startOffset: <int>, endOffsetInclusive: <int>, partial: <bool> }
  ],
  revisionId: <string>   // Docs API Document.revisionId at selection time
}
```

- `bodyContentIndex` — the 0-based ordinal of the top-level `body.content[]` element the add-on's
  `RangeElement` corresponds to. The add-on and the server must walk `body.content[]` in the same
  order for this to resolve correctly — both read the same underlying document, so ordinal agreement
  is expected but **unverified**; the `[TST]` hardening bead must prove ordinal agreement empirically
  (e.g. select a paragraph N structural elements deep and assert the server resolves the same text),
  not assume it.
- `revisionId` — carried so the route can detect a stale descriptor: if the document's current
  `revisionId` differs, the descriptor may no longer address the same content. **Absent/stale
  behavior:** the route re-resolves the range against the *current* document by best-effort ordinal
  match and includes `staleRange: true` in the response rather than failing outright (editing is
  live and users select-then-click; refusing outright on any concurrent edit would be too strict) —
  this default is this document's decision, revisit if the Slice review disagrees.
- No selection (`range` omitted) → whole body, front matter excluded, per §1's front-matter rule.
- Explicit selection spanning front matter → honored as explicit (overrides the default exclusion).

---

## 4. GAS entry points, manifest surface, log tags

**Confirmed by live spike (§6):** `DocumentApp.getActiveDocument()` and `.getSelection()` **are**
reachable from a `universalActions` `runFunction` — not only from a card-button action callback as
previously assumed. Empirical result: `getActiveDocument=ok`, `getSelection=ok-has-selection`,
`selectionRangeElementCount=1` (probe `atpv1ProbeUniversalSelection`, `probe.atpv1.universalSelection`
log tag, TEST v0.2.5.22, 2026-09-12). This overturns GAS-Core's `gas-workspace-addons/README.md`
caution that `universalActions` entries "did not appear anywhere in the Extensions menu at all" in
its one prior test-install — in this project's install, the entry surfaced correctly in the add-on
card's own 3-dot overflow menu (not the Extensions menu — a separate surface from the legacy
container-bound `onOpen()` menu that appears *under* Extensions; see that README's "easy to confuse"
section).

**Two permanent entries per surface (gts-atpv.14, ADR-0032), superseding the single combined
"Format (GC)" entry above:**

| Surface | Manifest entry | Function | Behavior |
|---|---|---|---|
| Universal action | `addOns.common.universalActions` — `{label:'Format (GC)…', runFunction:'onGcFormatUniversalAction'}` | `onGcFormatUniversalAction(e)` (`src/GcFormat.js`) | `CardService.newUniversalActionResponseBuilder().setOpenLink(...)` — opens the configurator page (below), leaves the add-on entirely |
| Universal action | `addOns.common.universalActions` — `{label:'Re-apply (GC)', runFunction:'onGcFormatReapplyUniversalAction'}` | `onGcFormatReapplyUniversalAction(e)` | Reads the saved operation set (`gc_format_get_saved_operations`), then dispatches `gc_format_document` directly (no page) |
| Homepage card button | Button on `buildHomepageCard`'s existing card (`WorkspaceAddonCard.js`) | `onGcFormatCard(e)` | Same OpenLink pattern as the universal action |
| Homepage card button | Button on the same card | `onGcFormatReapplyCard(e)` | Same Re-apply pattern as the universal action |
| Classic Docs menu | `Action Sync > Format (GC)…` (`MenuHandler.js`) | `menuGcFormatActiveDoc()` | `Ui.showModalDialog` of a **self-contained** dialog (`src/GcFormatDialog.html`) — checkbox list, run, progress and results all in that one window (gts-atpv.17, below) |
| Classic Docs menu | `Action Sync > Re-apply (GC)` | `menuGcFormatReapplyActiveDoc()` | Same Re-apply pattern, result shown via `Ui.alert` |

**The manifest is closed after this bead**: a new formatting capability is one new entry in
`_GC_FORMAT_OPERATION_CATALOG` (§2's `operations` enum, with its label and description) plus one
branch in `_gcFormatExecute` — never a new menu entry, a CardService widget, or a client edit on
any of the three selection surfaces, all of which read that catalog over the wire (gts-atpv.17).
This is the bead's actual success condition (its own AC).

**The classic Docs menu runs the whole flow in one modal dialog (gts-atpv.17).** The entry used
to be a *launcher*: a small modal holding a link that opened the configurator page in a second
browser window, which then ran Google Sign-In to re-establish an identity Apps Script already had
for the person with the document open. Two bugs were structural to that second window rather than
incidental to it — the popup intermittently reloaded and re-rendered the checkbox screen over a
finished run (gts-1po4), and the launcher's self-close depended on a `postMessage` from the
popup's `pagehide` plus `win.closed` polling across a nested sandboxed iframe, so a missed signal
stranded it. Both are removed by removing the window, not patched around.

`menuGcFormatActiveDoc()` now captures the selection descriptor (§3) at click time and shows
`src/GcFormatDialog.html` via `HtmlService.createTemplateFromFile` — the same idiom
`Procedure-Exporter.js`'s export dialog uses. The dialog talks to two WEBAPP_SECRET routes over
`google.script.run` → `_callWebAppProxy` (the ADR-0030 add-on trust level "Re-apply (GC)" already
uses): `gc_format_get_dialog_context` for the operation catalog and the document's saved set, and
`gc_format_run_stage` for each stage of the run. Cancel/Close is `google.script.host.close()`.

**The dialog holds no copy of the operation list or the stage ordering**, and this is
load-bearing, not tidiness: add-on-bound code runs at the Marketplace-*pinned* deployment version,
so anything hardcoded there would go stale the moment the server grew a sixth operation and would
cost an Application Configuration bump to un-stale — exactly the churn ADR-0032 closes off. The
catalog (`_GC_FORMAT_OPERATION_CATALOG`, `GcFormatRules.js`) and the stage plan
(`_gcFormatBuildRunStages`) are both read from the *current* WebApp deployment, so ADR-0032's
guarantee still holds across all three surfaces: a new operation is one catalog entry plus one
branch in `_gcFormatExecute`, and nothing else.

**This does not change the CardService surfaces.** `Ui.showModalDialog` is unavailable to
CardService action handlers, so the universal action and the homepage-card button still `OpenLink`
to the configurator page described next.

**The configurator page itself is NOT served by GAS `doGet` as an interactive form** — a
documented design decision (flagged for the Slice review gate, `gts-atpv.11`), because ADR-0021
already established, empirically, that Google Identity Services' sign-in widget cannot run inside
an HtmlService page (GAS serves such pages from a rotating `*.googleusercontent.com` sandbox
origin, which cannot be registered as an Authorized JavaScript origin). "Format (GC)…" opens
`doGet ?cmd=gcformat_config&docId=<docId>` (`_handleGcFormatConfigPage`, `src/WebApp.js`, gate
`'open'`) — a thin, non-disclosing landing page (nothing beyond the `docId` it was already given)
that links/redirects to a **new page on the existing external verified-team-portal**,
`static-portal/src/gcformat.html`, which reuses that portal's already-built, already-tested GIS
sign-in + assertion machinery (identical structure to `doc.html`) to render the operations
checklist, call `gc_format_get_context` to load state, and call `gc_format_document` itself
(§2's `assertion` path) to run it. This satisfies "served by doGet" at the menu's own entry point
and "reuse the verified-team-portal path" literally — it is the same portal, a new page on it —
while respecting the constraint above.

**"Re-apply (GC)"** never opens a page: `GcFormat.js`'s `_gcFmtDispatchReapply` reads the saved set
via `gc_format_get_saved_operations` (WEBAPP_SECRET proxy, ADR-0030's existing add-on trust level),
then calls `_gcFmtDispatch` exactly as the original single-operation surface did, building the
range descriptor (§3) from `doc.getSelection()` and calling `gc_format_document` via
`UrlFetchApp.fetch()` + `WEBAPP_SECRET`. Log tags unchanged: `gcformat.trigger.start` /
`gcformat.trigger.done` (`surface` field distinguishes `universalAction`/`card`/`menu`).

---

## 5. Report shape

One record per REPORT-ONLY finding (rules 9-when-unenforceable, 10, 11, 11a — only present when
`page_setup`/`report` respectively were requested, §2), returned in the route's `findings[]` (§2)
and surfaced to the user: in the configurator page's result panel for the browser-page path, or in
the same message card the Re-apply trigger renders for the add-on-proxy path (cheapest surface —
no separate dialog/Drive artifact needed, per the DESIGN question this resolves). Every response
also echoes `operations` (§2) — provenance for a user-selectable subset, since two people can
"format" one document differently and the result must say which operations actually ran.

```
{ rule: '9'|'10'|'11'|'11a', message: '<human-readable>', locator: <rule-specific> }
```

- Rule 9: `locator: null` (document-level, no single paragraph to point to).
- Rule 10: `locator: { paragraphIndex, text }` for each entry judged out of order.
- Rule 11: `locator: { count }` (footnote references found in body).
- Rule 11a: `locator: { paragraphIndex, linkText, targetId }` — carries the hyperlink's own visible
  text (per spec 11a's own "must be findable by searching the document" requirement).

This mirrors the OD1 visibility requirement the Python plan already carries: every finding is
visible to the *user*, in the card, not just logged.

**gts-xe1w (2026-09-22):** this `findings[]` shape (gated on the `report` operation) still exists
for a programmatic caller that explicitly requests `operations: ['report']`, but the GC Format
dialog/configurator picker no longer exposes a checkbox that adds `report` to the request — rules
10/11/11a have no row of their own any more (§1's rows table). Instead they run unconditionally as
part of Doc Format Status generation (gated on the new `doc_status` picker row / `options.docStatus`,
default checked — §9), each producing a per-SECTION finding via
`_gcFmtDocStatusBibliographyFindings`/`_gcFmtDocStatusFootnoteFindings`/
`_gcFmtDocStatusBrokenLinkFindings` (`src/GcFormatRules.js`) instead of the doc-wide
`_gcFmtReportBibliography`/`_gcFmtReportFootnotes`/`_gcFmtReportBrokenLinks` this section describes.
The broken-internal-link finding text also changed in that path: `Internal Link [<text>] target
does not exist.`, superseding the `Broken link: "..."` wording this section's rule 11a locator
example still reflects for the `findings[]`/Tier-C path.

---

## 6. Spike results (empirical, this bead)

| Question | Method | Result |
|---|---|---|
| Named style *definition* settable, not just per-paragraph? | Docs API v1 reference (`developers.google.com/docs/api/reference/rest/v1/documents/request`) — confirmed `UpdateNamedStyleRequest` exists, applies document-wide, `fields` must name `namedStyleType` | **Yes.** Highest-risk unknown resolved: GAS *does* have a real equivalent of the Python `styles.xml` pass (rule 6a's D4 concern does not apply) |
| `getSelection()` reachable from `universalActions`? | Live probe: temporary `universalActions` entry + `atpv1ProbeUniversalSelection` (`src/SPIKE.js`), deployed to TEST v0.2.5.22, triggered from the add-on card's 3-dot overflow menu in a real test Doc | **Yes** — `getActiveDocument=ok`, `getSelection=ok-has-selection`, 1 range element. Card-action fallback still added per GAS-Core's standing advice (cheap, already proven independently) |
| Rule 9: footer/page-number settable from GAS? | Docs API v1 reference — `DocumentStyle.useFirstPageHeaderFooter`/`pageNumberStart`/`defaultFooterId`/`firstPageFooterId` all exist; no request creates a page-number field from nothing | **Toggle yes, creation no** — matches the Python side's own degrade-to-report shape, ported directly (§1) |
| Rule 8b: list-item spacing / same-list detection? | Docs API v1 reference — `Bullet.listId`, `List.listProperties.nestingLevels[].glyphType` | **Yes** — direct analogue of OOXML `w:numId`; same adjacency logic ports |
| D5 strip: "remove property so named style governs" — GAS expression? | Docs API v1 reference — `UpdateTextStyleRequest`/`UpdateParagraphStyleRequest` docs: "To reset a property to its default value, include its field name in the field mask but leave the field itself unset" | **Confirmed mechanism** — field-mask-name-without-value is the GAS/Docs-API analogue of the OOXML strip; no explicit preserve-whitelist needed for italic/superscript/link since they're never named |

All Docs API structural claims above were verified against the live reference documentation at
`developers.google.com/docs/api/reference/rest/v1/documents` (fetched during this bead), not
recalled from training data — quoted field/request names are load-bearing for downstream beads and
should be re-verified against that same reference if this document is revised.

**Probe cleanup:** `atpv1ProbeUniversalSelection` (`src/SPIKE.js`), its `universalActions` manifest
entry, and the Marketplace SDK Application Configuration pin used to reach it are removed/reverted
before this bead closes (AC #6).

---

## 7. Open seams (recorded, not built)

- **Comment-anchor false-positive delete** (blank-paragraph cleanup, §1) — Docs API comments are
  Drive-anchored, not inline body markers; the cleanup guard cannot detect "this blank-looking
  paragraph holds a comment anchor" the way the OOXML guard does. Recorded via `bd remember`
  (this project has no ROADMAP.md — bd is the funnel equivalent here), not silently dropped.
- **Suggestion-mode (tracked-change) handling** — Docs API's suggestion model doesn't map 1:1 to
  OOXML's `w:ins`/`w:del`; needs its own design pass in the `[IMP]` bead rather than a direct port.
- **Range-descriptor ordinal agreement** (§3) — the add-on/server ordinal-matching scheme is a
  design decision, not yet empirically probed; `atpv.2`'s Slice phase must prove it before the
  hardening `[TST]` bead treats it as settled.
- **Doc Format Status comment attribution** — quote-text matching cannot place ambiguous or
  quote-less comments. Future-phase design: §9 (positional anchoring via `.docx` export).
- **Rule 11a mechanism detail** — the TOC-cache exclusion Docs API needs (mirroring the OOXML side's
  empirically-measured exclusion) has not itself been empirically checked against Docs API's actual
  behavior; flagged for that rule's `[TST]` bead.

---

## 8. Declarative convergence model — DECIDED 2026-09-17 (gts-atpv.20)

Resolves this bead's two open design questions. Owner ruling, recorded here per AC #1/#3;
implementation is gts-atpv.22 (and folds in what gts-atpv.24 previously scoped separately — see
below).

**Model.** Replace "strip a fixed whitelist, then reapply desired named-style values" with a single
positive-specification model, applied at two levels:

1. **Named-style definitions** (`document_styles` operation, rules 3/4/4a/4b/5/6a/7/8). Read the
   document's current `namedStyles.styles[]` entry for each style (`NORMAL_TEXT`, `HEADING_1..4`),
   diff it field-by-field against the desired values, and emit an `UpdateNamedStyleRequest` —
   naming only the mismatched fields — only when at least one field differs. `applied[ruleId]` is
   the real count of styles that needed a change on this call, not a fixed constant. A converged
   document reports 0 for every document_styles rule on a second run, same as every other rule
   under gts-atpv.22's model. This retires the "applied counts are 'would touch' counts, not diff
   counts" behavior documented at `_gcFormatApplyDocumentStyles`'s current header comment
   (src/GcFormatRules.js:512) — that comment is now stale and gts-atpv.22 must update it alongside
   the implementation.
2. **Per-element convergence walk** (replaces the direct-formatting strip entirely). After named
   styles are asserted for the invocation, walk every element in the resolved range — including
   descending into table cells and TOC entries once gts-atpv.23 lands — and for each element,
   resolve which named style currently applies to it (`paragraph.paragraphStyle.namedStyleType`,
   defaulting to `NORMAL_TEXT`), then assert only `fontSize`/`weightedFontFamily`/`bold`/
   `foregroundColor` (run) and `alignment`/`spaceAbove`/`spaceBelow`/`indentStart`/`indentFirstLine`
   (paragraph, the last two heading-only per rule 4c added 2026-09-22) to match what that named
   style calls for — and only where the element's current value differs. No separate strip
   step exists; a property is only ever set to a specific value, never cleared to "inherit."

**PRESERVE register: eliminated, not just inverted.** gts-atpv.24 was scoped as "invert strip to
deny-by-default over a PRESERVE register" — an explicit exemption list a strip pass would consult.
Under this model there is no strip pass to invert: paragraph shading, paragraph border (the "blue
policy box"), italic, underline, superscript, and every other property never named above is
*structurally* untouched, in every request this mechanism ever builds, regardless of whether the
element is top-level or inside a table cell. Safety comes from never asserting the property, not
from checking it against an exemption list before clearing it. **Consequence: gts-atpv.24's scope
is superseded by gts-atpv.22 and should be closed/folded into it** rather than implemented as
originally written — there is no separate "inversion" left to build. (This also resolves this
bead's open question 2: container descent has no PRESERVE-safety interaction to confirm, because
nothing the walk touches is location-sensitive — the same fixed property list is asserted whether
the paragraph is reached top-level or via a table cell.)

**Rules 7/8 spacing values — per-style explicit literals, not a formula.** `spaceAbove`/`spaceBelow`
(rule 8) and `lineSpacing` (rule 7) are each fixed per style, not derived from font size.

> **Revised 2026-09-22 (owner decision — second and final revision of this section; supersedes
> BOTH the original gts-atpv.20 half-above/one-full-below split AND this same session's
> intermediate symmetric-half-line-height formula):** the font-size-derived formula was tried and
> replaced with explicit per-style literals, tuned by eye against a real document rather than
> computed:
>
> | Style | spaceAbove | spaceBelow |
> |---|---|---|
> | Normal | 12pt | 7pt |
> | Heading 1 | 20pt | 6pt |
> | Heading 2 | 18pt | 6pt |
> | Heading 3 | 16pt | 4pt |
> | Heading 4 | 14pt | 4pt |
>
> Rule 7's `lineSpacing` also changed in the same pass: **115** (Docs' "1.15" preset), not **100**
> (single) — on `Normal` and every heading, named-style-definition level only (no per-element
> strip for a direct `lineSpacing` override; see the rule 7 table row above).
>
> **Reverted for body text, same day (gts-xe1w):** `Normal`'s `lineSpacing` is back to **100**
> (single/1.0) — the 115 experiment above is kept for `HEADING_1..4` only, never for `Normal`.
> `spaceAbove`/`spaceBelow` (rule 8, table above) are unaffected by this revert.
>
> Implemented in `_GC_FMT_SPACING_PT`/`_gcFmtStyleSpec` (`src/GcFormatRules.js`); rule 8b's
> last-numbered-list-item spacing reads its "standard after-spacing" value from this same function
> (`_gcFmtStyleSpec('NORMAL_TEXT').spaceBelowPt`, 7pt) instead of a separately-hardcoded literal, so
> the two can't drift apart. Source of truth for the rule text itself is
> `knowledge-base/references/gc-formatting-spec.md` rules 7/8, updated in the same session.

**Why diff-then-apply over force-every-time**, for both levels above: forcing a value on every
call — even when it already matches — produces a live `batchUpdate` write (and Docs revision-history
entry) on an already-compliant document. Re-apply is a designed workflow (a second user re-running
GC Format on a document someone already formatted); a no-op run should be a true no-op, not a
silent rewrite. This is the same motivation as gts-atpv.22's idempotency goal, extended to
named-style definitions and the strip's former scope, which today sit outside that guarantee
(strip clears-and-resets whenever a property is merely *present*, regardless of whether its value
is already correct — src/GcFormatRules.js:928,953 — so it reports nonzero on an already-converged
document; this decision closes that gap along with the named-style one).

**Structurally protected properties (formerly the PRESERVE register, gts-atpv.20 AC #2).** Never
named in any request the walk or the named-style definitions build, so untouched by construction
regardless of nesting:

| Property | Why |
|---|---|
| `italic` | Semantic emphasis — distinct from the decorative properties this tool corrects. |
| `underline` | Owner-confirmed 2026-09-16, extends the italic carve-out. |
| Paragraph shading | Protects the policy-box background. |
| Paragraph border | Protects the policy-box border. |
| Hyperlink-styled runs | Existing guard — a run whose `textStyle.link` is set is excluded from the walk's range entirely; touching it would damage link appearance. |
| `baselineOffset`/superscript | Citation marks. |
| Everything else not named above | Untouched by construction — the walk only ever asserts the fixed property list in §8's model paragraph, never anything else, so a future Docs API field is safe by default without needing to be added to any list. |

**Policy Statement rule, as desired state (gts-atpv.20 AC #4, implemented by gts-atpv.25).** A
paragraph the existing classification logic identifies as a Policy Statement has its desired state
defined as three target values, diffed and asserted the same way as every other element in the
walk: `paragraphStyle.namedStyleType = NORMAL_TEXT` (clearing any other classification the
paragraph may carry), `textStyle.bold = true` across the whole paragraph, `paragraphStyle.alignment
= CENTER`. Since Docs API has no custom named styles beyond `NORMAL_TEXT`/`TITLE`/`SUBTITLE`/
`HEADING_1-6`, this necessarily stays direct paragraph/run-level formatting rather than a
named-style assignment — an intentional, scoped exception to "formatting is only ever set via a
named style," limited to exactly this one classification.

**TOC front-matter exception (gts-atpv.20 AC #5), conditional on gts-atpv.26's spike result.**
Two branches, decided now so gts-atpv.27 needs no further design once the spike closes:
- **If TOC-entry spacing does not survive a Docs TOC refresh** (Google Docs regenerates the TOC's
  paragraphs on refresh and any direct `spaceAbove`/`spaceBelow` reverts): TOC entries are excluded
  from the per-element convergence walk entirely, using the same front-matter boundary already
  applied to classification/lead-in/the old strip/the rule 10/11/11a scans
  (`_gcFormatFrontMatterEnd`). gts-atpv.27 is cancelled, exactly as that bead's own text already
  anticipates for a negative result.
- **If it survives:** TOC entries are treated like any other paragraph in the walk, converging to
  their applicable named style's spacing the same as body text — no special case.
Which branch applies is determined solely by gts-atpv.26's empirical result, not by further design
work; this bead does not need to wait on that result to close AC #5, since both branches are now
fully specified.

**Open, not decided here:** whether the per-element walk's "what should this style's properties be"
lookup reads the same rule constants `_gcFormatApplyDocumentStyles` uses (`_GC_FMT_HEADING_SIZE_PT`
etc.) or reads the *actual* named-style definitions back from the document after they're asserted
in the same invocation (self-consistent even if the constants ever diverge, and available for free
given `_handleGcFormatDocument`'s existing stage order runs document_styles before format/structure
stages). Left to gts-atpv.22's implementation to decide, not a design-freeze blocker.

---

## 9. Future phase — positional comment anchoring for the Doc Format Status tab (NOT BUILT)

**Status:** Design only, recorded 2026-09-22 (`gts-atpv.49.2`). Not scheduled; not part of the Slice-phase
`gts-atpv.49` surface. **Migrates with Format** — this document is in `format.paths` in
`nuuts-manifest.json`, so it travels to `NUUTS-Format` at the `nuuts-migrate/format` tag (Phase 4,
`knowledge-base/staging/nuuts-refactoring-plan.md` §8). If this work is picked up after that tag,
it is done in `NUUTS-Format`, not here.

### 9.1 Problem

The Doc Format Status tab attributes a comment to a heading section by matching the Drive
comment's `quotedFileContent.value` against section text, counting it only when the quote occurs in
exactly one section (`_gcFmtDocStatusMatchCommentsToSections`, `src/GcFormatRules.js`). Two
failure classes follow:

1. **Ambiguous quote** — the anchor text recurs across sections ("Purpose:", "Ongoing.", "CHART"),
   so the comment attributes to none of them and falls into Unattributed Comments.
2. **No quote** — Drive returns no `quotedFileContent` at all (12 of 14 unresolved comments on the
   bylaws doc, 2026-09-22).

The Drive `anchor` field is not a way out: it is an opaque per-comment `kix.<token>` object ID with
no positional encoding, and the Docs API returns no comment representation at all. Both are
confirmed live by the `gts-6ls9` spike (`docs/procedure-exporter.md` §10.2). Creating comments via
the Drive API cannot set a Docs anchor either — which is also why `GDCopy`
(`~/roots/c-dev/GDriveUtils/GDCopy/GDCopy.py` `copy_comments`) produces *unanchored* copies; it is
not a source of an anchoring technique.

### 9.2 Mechanism

A `.docx` export of the document carries each comment's real position as
`w:commentRangeStart`/`w:commentRangeEnd`/`w:commentReference` in `word/document.xml`, with the
comment body in `word/comments.xml`. This is the mechanism ADR-0026 Decision 5 adopted for document
export (implemented in Python, `document_export/comments.py`, `gts-nxx3`). This phase applies the
same signal to the Doc Format Status tab, in GAS.

1. **Fetch** — `DriveV3` `files.export` to the OOXML mime type via `UrlFetchApp` + `ScriptApp`
   OAuth token, `Utilities.unzip`. Working reference code: `_spikeCpDocxExportProbe`,
   `src/SPIKE-CommentPosition.js`.
2. **Locate** — walk `word/document.xml` body `w:p` elements in order, tracking the most recent
   heading paragraph (`w:pStyle` = a heading style). For each `commentRangeStart w:id`, record
   `{ooxmlId, headingText, headingOrdinal, rangeText}`, where `headingOrdinal` disambiguates repeated
   heading text (nth occurrence).
3. **Map to section** — match `(headingText, headingOrdinal)` to a section from
   `_gcFmtScanTabHeadingSections` by normalized heading text + occurrence count. Do **not** map by
   character index: OOXML and Docs API index spaces are unrelated.
4. **Join to Drive** — the Drive comment stays the record of truth for `resolved`, `assignee`,
   replies and the rendered block (§ Doc Format Status in `gc-formatting-spec.md`). Join each OOXML
   comment (`w:author`, `w:date`, body text from `comments.xml`) to a Drive comment by normalized
   author + content + created time to the minute. A Drive comment with no OOXML partner keeps the
   current quote-match path, then Unattributed.
5. **Precedence** — positional match wins over quote match. The uniqueness rule in
   `_gcFmtDocStatusMatchCommentsToSections` becomes the fallback, not the primary path.

### 9.3 Expected gain and hard limit

- **Gain:** failure class 1 (ambiguous quote) is eliminated — a comment on a repeated "Purpose:"
  label lands in the section it is actually in.
- **Limit — class 2 is probably not recoverable.** The `gts-etm4` correction
  (`knowledge-base/staging/document-export.md`, 2026-08-26) found that the `.docx` converter keeps
  ranges for every comment whose anchor text is still live, and that a comment with no
  `quotedFileContent` has lost its anchor upstream in Drive. On that evidence, a no-quote comment
  has no `commentRangeStart` either and stays Unattributed. **First task of this phase: verify on
  the bylaws doc** — count `commentRangeStart` against quoted vs. no-quote Drive comments. If the
  count exceeds the quoted-comment count, class 2 is partially recoverable and §9.3 is rewritten.

### 9.4 Constraints and open questions

- **Multi-tab export (blocking unknown).** Doc Format Status scans every tab except its own. How
  the `.docx` export represents a multi-tab document (first tab only, or all tabs concatenated) is
  unverified (`gts-11rq`, deferred; ADR-0026 Decision 6 warns-and-continues). Must be probed before
  step 3 is designed further; if only the first tab exports, the mechanism covers only that tab and
  the rest keep the quote path.
- **Cost.** One export + unzip + XML parse per Doc Format Status run, inside the WebApp request's
  6-minute budget. Measure on the largest corpus doc.
- **Scope.** Drive `files.export` needs `drive.readonly` or broader; the project already holds
  Drive scope for `DriveV3.Comments.list`. Confirm no new scope is introduced.
- **Parser.** `XmlService` on `document.xml` for a large doc may be slow; a streaming regex pass
  over `w:p`/`w:pStyle`/`w:commentRangeStart` (as the spike does) is the fallback.

### 9.5 Migration hazards (read before the Phase 4 Format extraction)

- **`getDriveComments_` lives in the Export feature** (`src/Procedure-Exporter.js`,
  `export.paths`), but the Doc Format Status tab calls it. After Format and Export split into
  separate projects this is a broken cross-feature call. Resolve at Phase 4: move the helper to the
  shell, or give Format its own copy.
- **`src/SPIKE-CommentPosition.js` is in no feature's path set.** Its docx fetch/unzip code is the
  starting point for §9.2 step 1. Copy what is needed into Format's source when this phase starts;
  do not depend on the spike file surviving the migration.
- **Python counterpart.** `document_export/comments.py` is Export's implementation of the same
  OOXML signal. The GAS version here is independent (different runtime); keep behaviour aligned by
  citing ADR-0026 Decision 5, not by sharing code.
