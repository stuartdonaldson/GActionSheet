# NUUTS Phase 2 — Action Item / shell reference measurement

Bead: `gts-lrss`. Measurement only — no source changed. Produced per
`nuuts-refactoring-plan.md` §3, §7 row 2, and §6b's last paragraph.

## Method

**GAS side.** GAS has one flat global scope, so a cross-file reference is a bare
identifier use of a name defined elsewhere. For each file, top-level `function`/`const`/
`let`/`var`/`class` declarations were extracted with a definition-extraction script
(regex anchored at column 0, so nested/local declarations inside functions are excluded).
For every pair (file A, file B), "A references B" is counted as the number of
word-boundary occurrences, in A's source text, of any symbol defined in B.

Two independent counting passes were run and compared, per the gate:
- **Method 1 (raw):** word-boundary grep over the full file text, comments included.
- **Method 2 (code-only):** the same word-boundary count after stripping `/* */` block
  comments and `//` line comments.

The two disagree on almost every file — Method 1 systematically overcounts because this
codebase's comments routinely name the function they're describing or cross-referencing
(e.g. `// caller with document context -- WebApp.js's _handleSyncDocument`). Method 2 is
the one reported below as the count; Method 1 is kept as the reproducibility check.
Disagreements are listed in the table so the gap itself is visible, not smoothed over.

**Python side.** Same shape: exhaustive `import`/`from` grep across `document_export/*.py`
(excluding `tests/` and the package's own `fixtures/`), plus a search for direct
`ScenarioSession`-member-style access (`doc_id`, `_post_route`, `sheet_id`) outside of
argument/parameter names of the same spelling.

**What this does NOT establish:** a raw identifier count cannot distinguish "A calls B's
single public entry point once" from "A reaches five levels into B's internals" — every
occurrence is weighted equally. It also cannot see call graphs that go through `this[name]`,
`eval`, or GAS's trigger-name-by-string convention (e.g. `ADMIN_DOC_SCAN_TRIGGER_HANDLER`
resolved by name at trigger-fire time) — those would undercount. Every symbol used in the
"real code" spot-checks below was confirmed by `grep -n "^function <name>"` to have exactly
one definition site, ruling out the accidental-name-collision failure mode. This is a
reference-density measurement, not a coupling-strength or change-impact measurement.

## GAS candidate files

§3 names three explicitly (`SyncManager.js`, `TrackerTable.js`, `AdminDocScan.js`).
Per the task's "enumerate rather than assume" instruction, `src/*.js` was read in full and
every file classified. Shell membership is taken as given from §3's explicit list:
`WebApp.js`, `GasLogger.js`, `Version.js`, `Util.js`, `Constants.js`, `GlobalId.js`,
`AccessControl.js` (the Shell row's other items — the registry, the composer/deploy
pipeline — don't exist as GAS source files yet; Phase 1 hasn't landed and the deploy
pipeline lives outside `src/`).

Files not named in §3 fall into three groups:

- **Clear Action Item membership** (own the action-token grammar, the Actions-sheet model,
  or its UI surfaces): `ActionToken.js`, `ActionSnapshot.js`, `ArchiveManager.js`,
  `PortableText.js`, `SheetSetup.js`, `WriteGuard.js`, `VerifySync.js`, `TriggerManager.js`,
  `EditorAddonCard.js`, `WorkspaceAddonCard.js`, `MenuHandler.js`. Added to the candidate set.
- **Format/Export domain, already classified by §3's table**, excluded here:
  `GcFormat.js`, `GcFormatRules.js`, `Procedure-Exporter.js`, `ExportFolderMap.js`.
- **Could not resolve — see "Unresolved classification" below**: `TeamListing.js`,
  `TeamSync.js`, `TeamActionWrite.js`, `DocView.js`, `Admin.js`. Measured anyway so the
  numbers exist once someone decides.
- **Out of scope for this bead** (test/contract/spike infrastructure, not a feature owner):
  `AtddContracts.js`, `ContractSchema.js`, `TestFixtures.js`, `TestWebApp.js`, `PROBE.js`,
  `SPIKE.js`, `SPIKE-CommentPosition.js`. Not measured.

## GAS reference counts

Inbound = shell file text contains a symbol defined in the candidate file (shell reaches
into the candidate). Outbound = candidate file text contains a symbol defined in a shell
file (candidate reaches into shell). Counts are Method 2 (code-only); Method 1 (raw) shown
for comparison.

| File | Method 1 in / out (raw) | Method 2 in / out (code-only) | Bidirectional? |
|---|---|---|---|
| `SyncManager.js` | 86 / 114 | **37 / 97** | **YES** |
| `TrackerTable.js` | 11 / 16 | **9 / 16** | **YES** |
| `AdminDocScan.js` | 4 / 31 | **4 / 30** | **YES** |
| `ActionSnapshot.js` | 10 / 6 | **10 / 4** | **YES** |
| `EditorAddonCard.js` | 6 / 64 | **3 / 60** | **YES** |
| `TeamListing.js`* | 2 / 16 | **1 / 9** | **YES** |
| `TeamSync.js`* | 1 / 17 | **1 / 14** | **YES** |
| `TeamActionWrite.js`* | 2 / 34 | **2 / 23** | **YES** |
| `DocView.js`* | 5 / 13 | **3 / 6** | **YES** |
| `Admin.js`* | 3 / 11 | **2 / 10** | **YES** |
| `ActionToken.js` | 1 / 0 | 1 / 0 | no (inbound only) |
| `WriteGuard.js` | 13 / 2 | 10 / 0 | no (inbound only; the raw outbound=2 was comment text) |
| `ArchiveManager.js` | 1 / 9 | 0 / 5 | no (outbound only; raw inbound=1 was comment text) |
| `VerifySync.js` | 1 / 6 | 0 / 5 | no (outbound only; raw inbound=1 was comment text) |
| `TriggerManager.js` | 0 / 4 | 0 / 3 | no |
| `SheetSetup.js` | 0 / 6 | 0 / 6 | no |
| `WorkspaceAddonCard.js` | 6 / 57 | 0 / 50 | no (raw inbound=6 was entirely comment text) |
| `MenuHandler.js` | 4 / 8 | 0 / 5 | no (raw inbound=4 was entirely comment text) |
| `PortableText.js` | 0 / 0 | 0 / 0 | no (no measured coupling either direction) |

\* = unresolved classification, see below — counted against the same Shell set regardless.

## The bidirectional list, with the actual symbols (real code, not comments)

Every entry below was confirmed by `grep -n "^function <name>"` to resolve to exactly one
definition site (ruling out a same-named-in-two-files false positive):

- **`SyncManager.js`** — inbound: `WebApp.js` calls `isResolved`, `syncDocument`,
  `getStatusDisplay`, `getStatusIconButtons`, `assertTeamAccess`, `_readDocDataRow(s)`,
  `_getOrUpsertDocDataRow`, `_getDocAppProperty`, `_buildRichTextValueForActionText`,
  `_richTextRunsForCell`, `_shiftRunsForNormalize`, `ACTION_CHIP_URL_BASE`; `AccessControl.js`
  calls `_isPlausibleDriveId`, `_readTeamDataRows`, `_walkFolderForTeam`. Outbound: uses
  `GasLogger`, `BUILD_INFO`/`_logVersionMismatch`/`getWebAppUrl` (Version.js), `_escapeQuotes`/
  `_getIdentity` (Util.js), action-status constants (Constants.js), `parseGlobalId`
  (GlobalId.js). **This is the largest and most entangled pair** — both files call several
  of each other's helper-level (not just entry-point) functions.
- **`TrackerTable.js`** — inbound: `WebApp.js` and `AccessControl.js` both call
  `_openActionSheetSpreadsheet`; `WebApp.js` also calls `insertTrackerTable`. Outbound:
  `GasLogger`, `parseGlobalId`.
- **`AdminDocScan.js`** — inbound: `WebApp.js`'s route table calls
  `_handleAdminScanResume/Start/Status/Track` (thin route-to-handler wiring). Outbound:
  `GasLogger`, `_jsonResponse` (Util.js), `_verifySignedAssertion` (AccessControl.js).
- **`ActionSnapshot.js`** — inbound: `WebApp.js` calls `_actionsSnapshot`,
  `_countActionsRead`. Outbound: calls `_extractDocIdFromString` — **a symbol defined in
  `WebApp.js` itself**, not one of the seven canonical shell files' generic utilities.
- **`EditorAddonCard.js`** — inbound: `WebApp.js` calls `_globalIdFromChipUrl`,
  `_importSelectedRows`, `_resolveEndIndex`. Outbound: `GasLogger`, Version.js, `_getIdentity`,
  action-image constants, `parseGlobalId`.
- **`TeamListing.js`*** — inbound: `WebApp.js` route table calls `_handleListTeamActions`.
  Outbound: calls `TEAM_ACTION_FIELDS_WITH_TEAM` and `_readTeamActions` — both **defined in
  `WebApp.js`** — plus `AccessControl.js`'s `_resolveAllVisibleTeams`,
  `_resolveIdentityAndAccessTier`, `_verifySignedAssertion`.
- **`TeamSync.js`*** — inbound: route table calls `_handleTeamSyncDocument`. Outbound:
  `AccessControl.js`'s `_authorizeDocWrite`, `_resolveIdentityAndAccessTier`.
- **`TeamActionWrite.js`*** — inbound: route table calls `_handleTeamEditAction`,
  `_handleTeamPatchStatus`. Outbound: calls `_editActionRowCore`, `_loadExistingRowsByGlobalId`,
  `_patchActionStatusCore` — all three **defined in `WebApp.js`**, plus `AccessControl.js`'s
  `_authorizeDocWrite`, `_resolveIdentityAndAccessTier`.
- **`DocView.js`*** — inbound: route table calls `_handleGetDocumentActions`; also uses
  `_verifiedTeamPortalBase`. Outbound: calls `_findSheetActionsForDoc` — **defined in
  `WebApp.js`** — plus `AccessControl.js`'s `_resolveIdentityAndAccessTier`.
- **`Admin.js`*** — inbound: route table calls `_handleAdminAction`. Outbound: `GasLogger`,
  `_jsonResponse`.

**Headline finding, independent of which files end up "Action Item":** `WebApp.js` is not a
thin route table. Of its 91 top-level definitions, 48 are `_handleXxx` dispatch wrappers and
6 are genuine routing/gate machinery (`doGet`, `doPost`, the two route tables, the two gate
checks) — but the other **37 are Action-Item-domain business logic** living inside the shell
file: row read/write/patch helpers (`_readDocDataRow(s)`, `_editActionRowCore`,
`_patchActionStatusCore`, `_loadExistingRowsByGlobalId(Inline)`, `_findSheetActionsForDoc(Inline)`,
`_extractSheetActionsForDoc`, `_rowIdentityKey`, …), Actions-sheet field-shape constants
(`TEAM_ACTION_FIELDS`, `TEAM_ACTION_FIELDS_WITH_TEAM`, `IMPORTABLE_ACTION_FIELDS`), and
team-view rendering (`_renderTeamView`, `_readTeamActions`). Five of the ten bidirectional
files (`ActionSnapshot.js`, `TeamListing.js`, `TeamActionWrite.js`, `DocView.js`, and
`WorkspaceAddonCard.js` at the non-bidirectional outbound level) call directly into these
`WebApp.js`-resident helpers, not just into the seven canonical shell utility files. Any
Action Item extraction has to reckon with splitting `WebApp.js` itself, not just relocating
the three named files.

## Unresolved classification

`TeamListing.js`, `TeamSync.js`, `TeamActionWrite.js`, `DocView.js`, `Admin.js` are read/write
handlers for the verified team-portal surface. §3's Shell row lists "team/portal identity"
as shell-owned, which could be read as covering these — but their actual content is
listing/syncing/editing **Actions-sheet rows for a team**, which is Actions-sheet-model
behavior, not identity resolution (identity resolution itself lives in `AccessControl.js`,
already classified Shell and not moved here). This bead classified them as Action-Item
candidates and measured them on that basis, but flags the classification as undecided —
whichever line Phase 6 draws, the counts above are usable directly since they were computed
against the same Shell set either way.

## Python side — document_export/ reach into scn/ beyond tests/helpers/download.py

§6b's prior measurement (2026-09-17) covered only the test files' use of three
`ScenarioSession` members (`.doc_id`, `._post_route`, `.sheet_id`) and the chain
`document_export/acquire.py` → `tests/helpers/download.py` → `scn.session.resolve_auth_file`
(+ `tests/helpers/auth_probe`, lazy `playwright`). Not measured until now: the package's own
non-test code (`document_export/*.py`, excluding `tests/` and `fixtures/`).

**Result: zero.** Exhaustive `import`/`from` grep across every file in `document_export/`
finds:

```
document_export/revisions.py  -> document_export.schema
document_export/build.py      -> document_export.comments, document_export.revisions,
                                  document_export.schema, document_export.structure,
                                  nuuts_docx.package (DocxPackage)
document_export/images.py     -> nuuts_docx.package (NS), document_export.schema
document_export/cli.py        -> document_export.acquire, document_export.build,
                                  document_export.images, document_export.schema,
                                  nuuts_docx.package (DocxPackage, PackageError)
document_export/comments.py   -> nuuts_docx.package (NS), document_export.revisions,
                                  document_export.schema, document_export.structure
document_export/structure.py  -> document_export.images, document_export.revisions,
                                  nuuts_docx.package (NS), document_export.schema
document_export/acquire.py    -> tests.helpers.download   (only cross-boundary import)
```

`nuuts_docx.package` is already the shell-owned substrate extracted 2026-09-20 per §6b's
owner decision — not part of `scn/` and not new here. No file other than `acquire.py`
imports anything under `tests.` or `scn.`. A grep for `scn\.` across the whole package
returns one hit, in a comment in `acquire.py` describing the existing chain — not code.
A separate grep for `ScenarioSession`, bare `doc_id`, `_post_route`, `sheet_id` outside
parameter/argument names of the same spelling found no additional hits: every `doc_id`
occurrence in `build.py`/`cli.py`/`acquire.py` is a local parameter/variable name, not
`ScenarioSession.doc_id` attribute access.

**So the reverse-direction reach is exactly the previously-documented chain and nothing
more** — `acquire.py` is the sole entry point, `tests/helpers/download.py` is the sole
intermediary, and no other file in the package touches `scn/` or the test harness directly.
This confirms (rather than revises) §6b's scope bound: `acquire.py` + `download.py` staying
put is not hiding a wider dependency surface.

## What these numbers do and do not establish

**Do establish:** a ranked, reproducible-by-two-methods count of cross-file identifier use
between the Shell's seven canonical files and every plausible Action-Item file, including the
finding that `WebApp.js` itself carries a large block of Action-Item business logic outside
the three files §3 named — which is new information the prior "three files" framing in §3
did not have. Also establishes, with the same rigor, that the Python reverse-dependency
question from §6b has a zero answer, closing that open item.

**Do not establish:** a work-size estimate for Phase 6, a decision on where the five
unresolved files belong, or which of the bidirectional pairs are "acceptable" routing
coupling versus real refactoring debt. Reference density is not the same as coupling cost —
one high-value shared helper called from five places counts the same as five low-value
ad-hoc ones. That judgment is explicitly out of scope for a measurement bead and belongs to
Phase 6 planning.

## Reproduction

Extraction script and both counting passes are throwaway (scratchpad, not committed).
To reproduce: for each `src/*.js` file, collect column-0-anchored `function`/`const`/`let`/
`var`/`class` names; for each ordered pair of files, count word-boundary hits of the target
file's names in the source file's text, once on raw text and once after stripping `/* */`
and `//` comments. Python side: `grep -rn '^import\|^from' document_export/*.py` excluding
`tests/` and `fixtures/`, plus a targeted `scn\.` / `ScenarioSession` grep across the same set.
