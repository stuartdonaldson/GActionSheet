# NUUTS refactoring plan

**Current as of 2026-10-02.** This document states the *current* position only. Every decision
below is settled; the history of how it got settled — the rejected options, the superseded
gates, the cost accepted at each fork — lives in
`knowledge-base/staging/archive/nuuts-refactoring-plan-2026-09-21-history.md` and nowhere else.
Read the archive to learn *why*; read this to learn *what next*.

**Beads are the authority on state.** §0's board is a human-readable rendering of the tracker,
accurate as of the date above. When the two disagree, the beads are right and §0 is stale.

**Scope.** Split this app into the features of the Northlake UU Tool Suite — **Action Item**,
**Format**, **Export**, and whatever follows — so each can be developed, tested and tracked in
parallel, while the user still installs **one** Marketplace add-on.

**Companion plans.** `knowledge-base/staging/gcformat-test-plan.md` (GC Format test strategy) and
`knowledge-base/staging/suite-composition.md` (the original one-sub-app design, now a child of this
plan). `docs/suite-composition-deployment.md` is the DRAFT alignment artifact those two share.

---

## 0. Phase status board

### At a glance

| Phase | What it is | Status | Beads |
|---|---|---|---|
| **0** | Suite partition — per-feature test markers and entry points | ✅ **Done** (2026-09-21) | `gts-x16f`, `gts-pamd` — closed |
| **2** | Action Item / shell reference measurement | ✅ **Done** (2026-09-21) | `gts-lrss` — closed |
| **S** | Shell standup — the `NUUTS-Shell` repo and its script project | ✅ **Acceptance met** (2026-09-21); **fully clean as of 2026-09-22** | `gts-4fyu`, `gts-3hwr` — TEST serves `?cmd=version` at v0.1.0.6; the Script Properties step (see below) is **done** — the "one owner step left" caveat below is superseded |
| **1** | Mechanism — plugin contract, composer, namespace, registries | 🟡 **In progress**; **nothing Phase 1 is left in this tracker** (2026-09-22) | **Closed here:** `gts-an8x` (plugin contract), `gts-3gw1` (ADR-0030), `gts-qeis` (`build/` composer), `gts-8v8w`/`gts-68vz` (route table), `gts-gekv` (stale blocker on `gts-qeis`). **Closed in NUUTS-Shell:** `gts-unhl` → `nuuts-no8` (composer assertions), plus `nuuts-58p`/`nuuts-3db`, `nuuts-w0j`, `nuuts-b45`, `nuuts-ce3`, `nuuts-1sn`, `nuuts-06x`/`nuuts-3k3`/`nuuts-8p3` — 10 in all. **Moved to the NUUTS-Shell tracker 2026-09-22** under §8.0 rule 1, and now OPEN there: `gts-9omu` → **`nuuts-6f5`** and `gts-hcic` → **`nuuts-zzk`** (`EXP_` rename — both newly blocked on **`nuuts-ig9`**, the export-set migration, since the rename now runs over tagged, migrated source); `gts-oddb` → **`nuuts-5w7`** and `gts-sa9w` → **`nuuts-cdd`** (menu registry). The `nuuts-dk9` blocker on the menu pair is now a **real bd dependency** rather than prose — it was unrepresentable while the two ends sat in different trackers, which is what the move fixed. **Also closed since:** `nuuts-dk9` (`MenuHandler.js` port), `nuuts-9oz`, `nuuts-dms`. **Open in NUUTS-Shell, owner-blocked:** `nuuts-rpo` (was: lint red — **lint exits 0**, 0 errors / 52 `no-unused-vars` warnings as of 2026-10-01, via the `eslint.pending-globals.js` disposition list; open only for the owner's close sign-off). **Open, not owner-blocked:** menu registry `nuuts-5w7`/`nuuts-cdd` + `nuuts-hx3`; `nuuts-28j`/`nuuts-2zm`/`nuuts-bvz`/`nuuts-kd6` (P3 declined-port records). |
| **3** | Provenance stamp + per-feature DEV targets | ✅ **Mechanism done** (2026-09-25) — version-pinned DEV targets proven live (FORMAT-DEV and EXPORT-DEV each serve their own pinned version on `/exec`; TEST unchanged). **Not yet proven:** feature-*subset* composition live, which needs two real sub-apps — deferred to Phase 4 (`nuuts-3e4` AC5) | **Closed 2026-09-25:** `nuuts-a0e` (`[INF]`, version-pinned named deployment per DEV target, with `nuuts-g75` folded in) + twin `nuuts-3e4`. **Also closed** in the **NUUTS-Shell** tracker, labelled `phase3`: `nuuts-1px`/`nuuts-of8` (ledger provenance), `nuuts-hkf`/`nuuts-5zz` (dirty-tree policy), `nuuts-agz`/`nuuts-loc` (devTargets + feature-subset compose), `nuuts-526`/`nuuts-dbb` (`?cmd=version` `subApps`, live on TEST at v0.1.0.8), `nuuts-6gu` (owner: **model B** — one shared DEV script project, one named deployment per feature) |
| **4** | Feature #1 — **Format** extraction | 🟡 **In progress** (2026-10-01, late) — **Format standalone extraction is done:** `nuuts-gaa`/`nuuts-gaa.1`/`nuuts-si1` closed. Format TEST v0.1.0.6 (`nfmt-1o1` fixed) passes `test:regression` with 44 passed / 0 failed through the shell relay. `nuuts-56x` is closed under owner option 1 (residual burst risk accepted). Register retirement is closed (`nuuts-1tb`/`nuuts-1zj`, plus `nuuts-9al`: `docDataHasRow` admin route + Axiom harness helper, shell TEST v0.1.0.23). **Remaining for the phase:** gcformat-test-plan stage 6, which is gated on `gts-atpv.11` (owner) and has no hardening coverage yet in NUUTS-Format; it needs the fixture corpus + master-journey port first. **`nuuts-7s0` closed 2026-10-02** (with `nuuts-pkn`): the H13 gate terminates again — per-call deadline, H4 per-test ceiling enforced on time net of absorbed lost responses (owner rule), per-test duration log; full `test:regression` 23–30 min against a 35-min budget. Cause: platform stalls with no total bound plus serial fixture round-trips, not retry storms. Follow-ups: `nuuts-32h` (slow-but-answered calls still trip H4 — owner decision), `nuuts-8gk` (3 H5 waivers, trim round-trips), `nuuts-md0` (raise the H4 deviation against DevStandard). *Earlier the same day:* **Format standalone is committed and deployed**: NUUTS-Format `1b03098`/`c96eee9`/`ce7ff3b`, Format TEST v0.1.0.5, registered with shell TEST v0.1.0.22; `nuuts-si1` live runs 43 pass / 1 fail (`nfmt-1o1` '4c') when not hit by `nuuts-56x`. **New P1 blocker on `nuuts-si1`: `nuuts-56x`**: Apps Script web-app responses are lost in Google's echo delivery *after* the handler completes. Remote-feature contract rev 1.5a §7.4 lost-response replay was shipped on 2026-10-01 (shell `9c8b578`, Format `ce7ff3b`; children `nuuts-56x.1`–`.4`). Isolated losses are now absorbed, but multi-minute loss bursts are not (AC3 passed 2 of 3 runs). **Owner decision pending:** accept the residual risk, add a `scripts.run` fallback under a new ADR, or widen the harness retry (`NUUTS-Shell/nuuts-56x.md` §Update). ADR-0034 + `nuuts-qtt` (shell logs `app='nuuts-shell'`) committed `809b683`. Remote-feature security-review findings filed P3: `nuuts-6qm`, `nuuts-86t`, `nuuts-9yw`, `nuuts-phh`, `nuuts-ymi`. *Prior state, 2026-09-29:* `nuuts-migrate/format` cut at `6748a50`; composed migration done; **NUUTS-Shell ADR-0032 Accepted 2026-09-28 — Format becomes a standalone script project registering a menu slot with the shell** (composed Format removed, `nuuts-hjw`). **ADR-0033 Accepted 2026-09-28** — Action Item store is the standalone sheet named by `ACTION_STORE_ID`, reached only through `src/ActionStore.js` (`nuuts-hws`/`nuuts-nfk`/`nuuts-swd` closed 2026-09-29; regression 90 pass/2 xfail under `nuuts-jou`, deferred to Phase 6) | NUUTS-Shell: **closed** `nuuts-4v2` (tag + standup + register), `nuuts-1ih` (migrate, FMT_ plugin, FORMAT-DEV v0.1.0.12), `nuuts-s69` (build-time route/handler/prefix checks). **Open, ADR-0032 chain:** `nuuts-8pb` spike (closed) → `nuuts-f9o`/`nuuts-dzt` shell registry twins (**closed + committed 2026-09-29**, `6e00df8`; ADR-0033 stage `ccf6cd4`) → `nuuts-gaa`/`nuuts-gaa.1` Format standalone (**code complete 2026-09-29, uncommitted, not yet deployed** — Format script project provisioned by owner with TEST-WEBAPP/FORMAT-DEV/PROD-WEBAPP; menu path only, portal path deferred to `nuuts-7tt`; logs to shared `nuuts-shell` dataset per **ADR-0034**) → `nuuts-si1` `[TST]` (re-scoped to Format's own deployment per NUUTS-Format `gc-format.md` §10; 40 live tests authored, skipping until first deploy). Follow-ups: `nuuts-ya7` (§10 pt 6 unasserted), `nuuts-o58` (static portal). Green depends on gcformat-test-plan stage 6 (`gts-atpv.4/.6/.8/.10/.12/.21`, open) |
| **5** | Feature #2 — **Export** extraction | 🟡 **In progress** (2026-10-02) — **owner: Export stays composed (ADR-0030)**, not an ADR-0032 standalone project (it needs universalActions + cards, and composed exports run as the user); no NUUTS-Export script project. `nuuts-migrate/export` cut at `9214ea5`; `nuuts-ig9` closed — `NUUTS-Export` stood up (Standard tier, bd `nexp`) with the manifest path set migrated verbatim (`cca8b61`). **`EXP_` stage done 2026-10-02 (uncommitted):** `nuuts-zzk` closed — all 81 exporter functions and the four `gas/` files carry `EXP_` (`EXP_ProcedureExporter.js`, `EXP_ExportFolderMap.js`, `EXP_ExportProgressDialog.html`, `EXP_plugin.js`); Script Property is `EXP_EXPORT_ROOT_FOLDER_ID` (owner: literal substitution); zero behaviour change verified by prefix-stripped diff. `nuuts-6f5` closed as the static source guard (`nshell_test/bindings.py`, five binding kinds incl. HtmlService file names); its live webapp leg split to `nuuts-6f5.1` (owner). Follow-ups: `nuuts-c27` (contract §1 `plugin.js` vs §7 file prefix; harness loads `plugin.js` literally — before `nexp-dem`), `nuuts-5ma` (shell-hosted export routes → `EXP_plugin` routes, contract §6.1), `nuuts-6sj` (remaining unprefixed export property keys). **2026-10-03 (uncommitted):** `nuuts-c27` closed (contract §1 → `<PREFIX>plugin.js`; harness resolves `<source>/<prefix>plugin.js`); `nexp-dem` closed — Export registered in Shell `nuuts.subApps` + `SUITE_PREFIXES=['EXP_']`, `manifest.fragment.json` carries both universal actions, `EXP_plugin` declares the `Export…` menu item; compose clean (export 4 files, assert OK), local 141 passed. **Later 2026-10-03 (committed):** Shell TEST v0.1.0.24 is the first build composing Export (`?cmd=version` subApps `[export]`) — this is the live feature-subset composition proof. `nuuts-6f5.1` closed: 6 live tests over the EXP_ export entry points green. `nuuts-b38` closed: the live subApps test now asserts the declared set. `nexp-gum` closed (harness calls `python -m document_export.cli`) but exposed `nexp-5fx`: `document_export/acquire.py` imports GActionSheet's unmigrated `tests.helpers.download`, and 18 offline cases still fail. Regression: 125 passed, 1 H4 over-ceiling (r14, slow-but-answered → `nuuts-32h`). **2026-10-03 (committed):** `nexp-5fx`/`nexp-87x` (Drive download helper extracted to production `document_export/drive_download.py`), `nexp-j4p` (§6a baseline: Export pytest root reusing NUUTS-Shell `nshell_test`; local 133, live 20/3), `nuuts-r33` (dependency guard in all three repos). **2026-10-04:** `nuuts-0n3` closed (TEST `EXP_EXPORT_ROOT_FOLDER_ID` set; owner reused this repo's TEST export root) — it was the whole cause of `nexp-n9s`'s 3 folder-isolation failures (closed, no `gas/` change). `nuuts-5ma` + twin `nuuts-v9w` closed: the five export routes and handlers now live in `NUUTS-Export` `gas/EXP_Routes.js`, declared in `EXP_plugin` routes; `set_export_config` is `adminSecret`-gated at dispatch for sub-app routes (contract §6.1 as written); the §6 sub-app `deployHooks` runner exists (`scripts/subapp-deploy-hooks.js`) and Export's `deploy/hooks.js` registers the folder config at `deploy:test`. Owner dependency principles discharged in Shell: `nuuts-hua` (runtime assets and terms/privacy now hosted at `nuuc-it/Static` `pub/shell`/`pub/shell-sit`, not this repo's GitHub Pages), `nuuts-e4h` (production `nshell_ops` package), `nuuts-gxl` (fault-hook seam inverted); guard exit 0 in all three repos with no known violations. `nuuts-wd2` + twin `nuuts-o8q`: brand strings renamed (`Nuuts` shell-level, `Action Sync` Action Item; clean cut for `Nuuts-Logs` and `Nuuts Export Index`, no migration). `nexp-1yy`: ESLint over Export `gas/`. Shell TEST v0.1.0.26: Shell regression local 182 / live 140 pass (4 skip, 2 xfail); Export local 133 / live 23 pass. Next: `nuuts-6fo` (P1: dispatcher fails open on an unrecognised sub-app gate string), `nexp-o52` (`buildHomepageCard` missing after composition), `nuuts-6sj` (remaining unprefixed export property keys), `nuuts-lkf` (team-portal handoff links → ACT). Still carries the live feature-subset composition proof | `nuuts-ig9` (migrate at `nuuts-migrate/export`, first step) and `nuuts-6f5`/`nuuts-zzk` (`EXP_`) closed; open `nuuts-6sj`, `nuuts-6fo`, `nuuts-lkf`, `nexp-o52`. `gts-6zed`, `gts-lxfg` are open here; `gts-8xef`/`gts-tygg` were closed as stale 2026-09-22. `nuuts-wky` re-points the two-DEV-target proof at Export |
| **6** | Feature #3 — **Action Item** extraction | ⚪ Not started — scope now known (§3) | `nuuts-6zx` (prerequisites before the tag), `nuuts-tre`. Deferred into this phase by the owner on 2026-09-29: `nuuts-jou`, `nuuts-3nq`, `nuuts-hnk` (preview/teamview need unported Action Item helpers; 2 strict-xfail tests) |
| **C** | Cutover — Marketplace listing repoint, drift discharge, archive this repo | ⚪ Not started | — |

Critical path: **S → 1 → 3 → (4 ‖ 5) → 6 → C.** Phase 2 is done and Phase 0 is done, and the GCP
binding that was blocking Phase S was discharged 2026-09-21 — **nothing is blocked.** Phase 1 is
under way: the contract, the ADR and the composer landed 2026-09-21, all three in `NUUTS-Shell`
per D7. **The composer's assertions** were tracked as `nuuts-no8` in the `NUUTS-Shell` tracker since
2026-09-21, because `GActionSheet` has no composer to assert against; they were authored by a
fresh-context agent against `NUUTS-Shell/docs/interfaces/plugin-contract.md` only — the
twin-ticket / no-shared-context rule, since `gts-qeis` built the thing they assert against —
and **`nuuts-no8` closed 2026-09-22.**

#### Where a migration bead's work lands

**Settled 2026-09-22 (owner). There is one rule and it has no exceptions: every migration bead
executes in `NUUTS-Shell`.** Mechanism, namespace renames, the sub-app test surface, the migrated
feature source — all of it. See §8.0 rule 1.

This replaces the three-way per-bead split that stood here until 2026-09-22 ("mechanism there,
renames here, tests here"). Each of its carve-outs has now been retired:

- *"A namespace rename over unported source runs here."* Retired. `gts-hcic`'s `EXP_` pass now runs
  in `NUUTS-Shell` over the exporter source **as captured at the `nuuts-migrate/export` tag**, and
  is blocked until that migration exists. A tag makes a rename over "unported" source unnecessary —
  the source is ported, at a fixed commit, before the rename touches it.
- *"Anything that extends the pytest suite runs here."* Retired 2026-09-22 on its own terms — the
  premise (`NUUTS-Shell` has no harness) was already false when it was written. `NUUTS-Shell` has
  `pytest.ini` (`local`/`live` markers), `tests/`, `nshell_test/`, and a green
  `pnpm run test:regression`.

The `repo:` label stays on beads as a record, but for a migration bead it now reads `repo:nuuts-shell`
in every case. **A migration bead is moved to the `nuuts-` tracker when it is claimed**, following
the `gts-unhl` → `nuuts-no8` precedent, rather than executed from this tracker. Six were moved on
2026-09-22:

| Was (GActionSheet) | Now (NUUTS-Shell) | What it is |
|---|---|---|
| `gts-oddb` / `gts-sa9w` | `nuuts-5w7` / `nuuts-cdd` | Menu registry — the `nuuts-dk9` blocker is now a real bd dependency, not prose carried in a NOTES field |
| `gts-ouak` / `gts-sha5` | `nuuts-1zj` / `nuuts-1tb` | **P1** — retire anonymous `cmd=register`. The route *and* its elevation-of-privilege note were already carried into `NUUTS-Shell/src/WebApp.js` by the whole-file port, so the finding was live in the shell with nothing in that tracker holding it |
| `gts-9omu` / `gts-hcic` | `nuuts-6f5` / `nuuts-zzk` | `EXP_` rename — both now blocked on `nuuts-ig9` (migrate the export set at `nuuts-migrate/export`), because the rename runs over migrated, tagged source instead of over unported source here |

Four Phase 5 beads were labelled `repo:nuuts-shell` on 2026-09-22; `gts-8xef` and `gts-tygg` were
then closed as stale the same day. The two that remain — `gts-6zed`, `gts-lxfg` — stay in this
tracker for now because they are program-level, and each moves when it is claimed.

What remains in this tree is **not** migration work: ordinary `GActionSheet` product development,
which continues (§8.0 rule 2), with changes to an already-migrated feature's paths kept minimal and
carried forward as drift (§8.0 rule 4, §8.2).

### What each phase delivers, and what it changes for you

**Phase 0 — Suite partition. Done.**
*Delivers:* `feature_format` / `feature_action` / `ui` pytest markers, four new regression entry
points (`test:regression:format`, `:format-ui`, `:action`, `:action-ui`), a `conftest.py` stamp that
gives every unmarked test a feature by default, and a report header that counts deselected UI tests
from live data rather than a hardcoded string.
*What changed for you:* you can now run just one feature's tests. `pnpm run test:regression` is
unchanged and remains the single full-suite entry point (`H13`). Export's 117 tests were
deliberately **not** classified — they stay behind the `doc_export_wip` exclusion until Phase 5
moves them, because classifying an unextracted feature's tests is a guess about where they land.
*No source moved.* This phase was additive and reversible by design, which is why it went first.

**Phase 2 — Action Item / shell measurement. Done.**
*Delivers:* `knowledge-base/staging/nuuts-phase2-measurement.md` — inbound/outbound reference counts
for every candidate Action Item file.
*What it changed:* two things, both larger than the plan assumed. (1) **`WebApp.js` must be split,
not moved** — 37 of its 91 top-level definitions are Action-Item business logic that files across
the tree call directly. (2) **Five files have no home yet** — `TeamListing.js`, `TeamSync.js`,
`TeamActionWrite.js`, `DocView.js`, `Admin.js` all measured bidirectional; classifying them is
Phase 6's job, not a guess made now. *Implication:* Phase 6 is materially bigger than a file move,
and nothing should be planned for it that predates this measurement.

**Phase S — Shell standup. Acceptance met (2026-09-21).**
*Delivers:* the `NUUTS-Shell` repo at `/home/stuar/proj/NUUTS-Shell`, a new Apps Script project
bound to the **existing** GCP project, the shell file set ported, the deploy pipeline working, and
`?cmd=version` served correctly. Also — already delivered — the `nuuts-baseline` git tag in this
repo and `scripts/port-forward-drift.js`.
*Where it actually stands:* **done to its stated acceptance.** The owner bound the script project to
the existing GCP project and ran `authorizeShell` in the editor on 2026-09-21 — all seven scopes
consented, no failures — which discharged the blocker. `pnpm run deploy:test` then stamped, pushed
and repointed TEST, and `?cmd=version` returns `{ok:true, version:"0.1.0.1", target:"TEST",
env:"test", deploymentId}` over the wire. That is §7 row S's criterion in full.

*One owner step remains before the deploy chain runs clean end to end:* `WEBAPP_SECRET` and
`ADMIN_SECRET` are not yet Script Properties on the new project, so the four secret-gated
post-deploy hooks return `unauthorized` and skip. The values are in the gitignored
`NUUTS-Shell/local.settings.json` (freshly minted, deliberately not GActionSheet's). This does not
gate Phase 1.

> **Superseded 2026-09-22:** the owner set `WEBAPP_SECRET`/`ADMIN_SECRET` as Script Properties on
> the new script project (verified live) — the paragraph above is the state as of 2026-09-21 and no
> longer current. TEST now serves `?cmd=version` at `0.1.0.6`, and the deploy chain's secret-gated
> post-deploy hooks run clean end to end. NUUTS-Shell also has a pytest harness (`pytest.ini`
> `local`/`live` markers, `tests/`, `nshell_test/`) as of the same date — see the amendment at
> "Where a Phase 1 bead's work lands" below, which corrected a stale premise built on the pre-harness
> state.

*Two mechanism defects were fixed during standup, both in `NUUTS-Shell/manage-deployments.js`:*
the static-portal pipeline is now gated behind `STATIC_PORTAL_PORTED = false` (the portal is not
ported — `doc.html`/`gcformat.html` are absent and `scripts/static-pages.js` still declares
`projectName: 'GActionSheet'`, the PUBLISHERS.md ownership key, so publishing would have run under
the wrong project's identity); and `extraRows` must be a `(ctx) => rows` function, not an array.
**Whoever ports the portal owns un-gating that flag and fixing `projectName` in the same change.**
*Implications:* this tree is **not** frozen (see §8.0 rule 2) — product work continues here, which
is the deliberate trade that keeps Format moving. In exchange, the port-forward drift check is
load-bearing from today, not prudent housekeeping for later. Also note the coverage gap recorded on
`gts-4fyu`: `nuuts-baseline` points at commit `9538ca5`, so the ~77 uncommitted paths on
`test-framework-upgrade` at tag time are invisible to `git diff nuuts-baseline..HEAD`. That gap is
the shell's alone — it is exactly why §8.0 rule 3 requires each later feature's
`nuuts-migrate/<feature>` tag to be cut deliberately over a clean tree for that feature's paths,
rather than inherited from whatever a previous phase left behind.

**Phase 1 — Mechanism. In progress (contract + ADR + composer landed 2026-09-21).**
*Delivers:* the sub-app plugin contract and its ADR, the `build/` composer (a `gas-deploy`
`prePush` hook) and its assertions, the `EXP_`/`FMT_`/`AIT_` namespace work, and the menu registry.
The route table with declared auth gates is already done (`gts-8v8w`).
*Implications:* this is where "separate repos, one add-on" stops being a diagram and starts being
code. **Before the namespace bead runs, amend `gts-hcic` from `GDX_` to `EXP_`** (D2) — a one-word
edit now, an expensive second rename pass later. Every Phase 1 bead's wording still says "the
exporter"; generalize each to "a feature" as part of the phase.
*Not gated on GC Format.* The old stage-3 gate is lifted; Phase 1 needs only Phase 0.

**Phase 3 — Provenance + per-feature DEV targets. Mechanism done 2026-09-25; live feature-subset proof falls to Phase 4.**
*Delivers:* each contributing sub-app's git SHA and dirty flag stamped into the deployment ledger
and the `?cmd=version` payload; a `devTargets` map in `local.settings.json`; the composer learns to
build a subset of features. Two features deployable to two DEV targets at once.
*Why it matters more than the repo boundary:* the repo split is not what unblocks parallel work —
**the single shared TEST deployment is.** Two people deploying two features today overwrite each
other. This phase fixes that, and it also retires a standing methodology compromise: with an
isolated DEV target, PROVEN-TO-FAIL can be discharged by a live red run again instead of by the
structural-review substitute `gts-tz3j` authorized.
*Implication for provenance:* without the stamp, model ③ records nowhere which revision of a
feature is live. Dirty feature tree policy: **warn** on `--deploy-test` and `--deploy-dev`, **fail**
on `--deploy-prod`.
*Where it stands (2026-09-23, corrected 2026-09-24):* every Phase 3 bead filed so far is closed,
twin tests included. The DEV-target half does **not** meet the deliverable, though (see the
correction below). Ledger rows carry
`subApps: [{id, sha, dirty}]` plus a `shell` entry; `?cmd=version` carries `subApps` (declared
sub-apps only, no `shell` entry — `[]` today, live on TEST at v0.1.0.8); the dirty-tree policy
warns on test/dev and fails on prod, and ignores the shell's own tree (`nuuts-hkf` notes).
`local.settings.json` has a `devTargets` map, `compose()` accepts a `subAppFilter`, and
`--deploy-dev=<name>` resolves a named target (`docs/OPERATIONS.md` §DEV Targets). **Owner decision
`nuuts-6gu`: model B** — one shared DEV script project with one named deployment per feature,
provisioned by hand. *Constraint that model B carries:* add-on surfaces (menus, sidebar,
`universalActions`, cards) are a single slot per script project, so per-feature isolation exists
for the **web** entry point only. Two features' add-on surfaces cannot be live in DEV at once. That
fits D8, which defers add-on testing to Phase C. No case forces model A yet; re-check at Phase 4.
*Correction (2026-09-24): the `devTargets` shipped by `nuuts-agz` gives no isolation.* Each entry
carries a `webappDevUrl`, and `--deploy-dev=<name>` pushes to HEAD. A script project has exactly
one HEAD, and every deployment's `/dev` URL serves it. So feature A's push is overwritten by
feature B's, which is the same collision as the shared TEST target, moved to DEV. **Owner decision
2026-09-24 (option 1, keeps model B):** a DEV target is a named deployment **pinned to a version**.
`--deploy-dev=<name>` composes the subset, pushes, creates a version, and repoints only that
target's deployment. Testers use its `/exec` URL. This reuses the version-and-repoint path
TEST/PROD already use. Pushes still pass through the one HEAD one at a time, but each pinned
deployment stays stable afterwards. Rejected: a script project per feature (model A), which costs
one project and one OAuth consent per feature. Tracked as **`nuuts-a0e`** (`[INF]`, P1) + twin
**`nuuts-3e4`** — **both closed 2026-09-25.**
*Resolution (2026-09-25):* `--deploy-dev=<name>` now runs gas-deploy's own `deploy()` against the
target's anchored named deployment (`devTargets[name] = {features, anchor}`, anchors `FORMAT-DEV`,
`EXPORT-DEV`, `ACTION-DEV`, all owner-provisioned). A DEV deploy runs no hook that writes the shared
Script Properties store (DEV/TEST/PROD share it — found at the stage's deliverable review) and does
not bump `package.json`. It fails before push when the anchor matches no deployment, or when the
script project nears Apps Script's 200-versions-per-script cap (warn ≥180, fail ≥195 — the cap is
shared with TEST/PROD). **Known limit, owner-accepted:** pushes serialize through the one HEAD, so a
concurrent push between a DEV deploy's push and its version can pin the wrong code; gas-deploy's
mandatory post-deploy `?cmd=version` check detects this but does not prevent it. DEV deploys stamp
the same version string as TEST and are told apart by `target` (`DEV:<name>`) and `versionDate`.
The live proof is an opt-in test (`NUUTS_ALLOW_LIVE_DEV_DEPLOY=1`); each run uses 2 versions.
*What remains unproven:* the deliverable "two features deployable to two DEV targets at once" has
only been checked with zero sub-apps. Its first real test is Phase 4, which must provision Format's
named DEV deployment (done — `FORMAT-DEV`) and set `devTargets.format.features`. `nuuts-g75`'s
skip is removed (folded into `nuuts-a0e`). The skipped "no GasLogger call on `?cmd=version`" assertion is blocked on the
same harness gap as `nuuts-9al`.

**Phase 4 — Format extraction. In progress; Format runs standalone (ADR-0032).**
*Superseded in part (2026-09-28, NUUTS-Shell ADR-0032):* Format is **not** composed into the shell.
It is its own script project. It registers menu slots with the shell and is reached through the
shell relay. FORMAT-DEV / `devTargets.format` were removed (`nuuts-hjw`), and the live feature-subset
composition proof moves to Phase 5 (Export). The original deliverable text below is kept for the
file list and the D8 rule.
*Where it stands (2026-10-01):* Format is deployed and registered on TEST. `nuuts-si1` is green
except for `nfmt-1o1` and `nuuts-56x` loss bursts (see §0). To close the phase: decide `nuuts-56x`,
close `nuuts-gaa`/`nuuts-gaa.1`/`nuuts-si1`, then green gcformat-test-plan stage 6.
*Delivers:* `GcFormat.js`, `GcFormatRules.js`, `GcFormatDialog.html`, `static-portal/src/gcformat.html`
and `gcformat_spec/` move to `NUUTS-Format`; Format registered as a sub-app with its own DEV target
and a green suite against it.
*Why Format first:* its boundary was **designed** under ADR-0030, not discovered by audit — when
something breaks here, the composer is the only suspect. It is also the feature under active
development, so it is the one whose port-forward window most needs to be short.
*Implications:* treat any mechanism defect found here as a **Phase 1 bug, not a Format bug**.
Depends on GC Format test plan stages 2 and 6, and on `nuuts_docx/` already existing (it does —
see §6, D5), because Format's Python imports Export's.
*Per D8:* Format's capabilities must be delivered through testable server entry points — a webapp
call with secret + document id, and a web UI where relevant — before its add-on adapter (menu
item, universal action) is considered done. The add-on adapter is written and merged as part of
this phase but is not exercisable until Phase C.

**Phase 5 — Export extraction. In progress (current as of 2026-10-04): migrated, `EXP_`-renamed, registered and composed (Shell TEST v0.1.0.26); baseline done (`nexp-j4p`); export routes and config hook owned by `EXP_plugin` (`nuuts-5ma`); live suite 23/23. Remaining: `nuuts-6fo`, `nexp-o52`, `nuuts-6sj` — see §0.**
*Delivers:* Export registered as a sub-app, its test surface contract, the move to its own repo —
**and the whole export-test question**: establish whether the 117 excluded tests are still green,
classify them `feature_export`, create the two entry points, retire `doc_export_wip`.
*Implications:* the **baseline run comes first** — the extraction's scope is not known until
someone knows which of those 117 tests currently pass. Nothing has run them since 2026-09-05. This
is real debt of unknown size; it is separable from the extraction and can be taken as a standalone
`[INF]` at any time if the wait is judged too long. Phase 5 may run **in parallel with Phase 4**
once Phase 3 lands — disjoint files, disjoint suites, separate DEV targets.
*Per D8:* same rule as Phase 4 — Export's capabilities land as testable server entry points first;
its add-on adapter (menu item, universal actions) is merged here but only exercisable at Phase C.

**Phase 6 — Action Item extraction. Not started.**
*Delivers:* the largest and last cut. Scope is set by Phase 2's measurement, not by estimate.
*Implications, and these are the sharp ones:* `WebApp.js` gets **split**, not relocated. The five
unclassified `Team*`/`DocView`/`Admin` files get decided here. `SyncManager.js` is the most
entangled file in the tree (37 inbound / 97 outbound, comment-stripped) and shell files call its
*helper*-level functions rather than one entry point — that fan-in is the real work of this phase.
Its port-forward window is unavoidably the longest, because until the other two features move, the
residue left in the shell **is** this feature.
*Per D8:* same rule again — Action Item's capabilities (sync, tracker, teams, chips) must be
reachable through testable server entry points before the menu/sidebar/card adapters that already
exist in GActionSheet are considered ported; those adapters only operate on NUUTS-Shell after
Phase C.

**Phase C — Cutover. Not started.**
*Delivers:* the Marketplace listing repointed at the new script project's deployment, Application
Configuration migrated, the drift list discharged, the old script project's TEST/PROD deployments
retired, this repo archived.
*The known unmitigated risk:* reusing the existing GCP project is asserted to preserve the OAuth
consent screen, client and granted scopes — **this was never verified.** The spike that would have
verified it (`gts-cxgk`) was rejected by the owner on 2026-09-20 in exchange for not spending owner
time up front. If the repoint forces re-consent or a new OAuth client, that is discovered *here*,
with the shell repo already built. The cost is real and was accepted knowingly.
*Per D8:* the Marketplace SDK repoint (`nuuts-9lc`, human-performed) is the single act that turns
on NUUTS-Shell's add-on surfaces (menu, sidebar, hover/link-preview card, `universalActions`) and
turns off GActionSheet's for users — so readiness for it is a stated preference (each feature
working as well as possible without the add-on first, via the webapp call surface / anonymous web
UI / NUUC-dispatcher identity web UI) with a per-feature owner waiver, not a hard mechanical block
on Phases 4–6. Every add-on-surface test deferred under D8 runs for the first time here.
*Gate:* the drift list is empty or **every entry is explicitly dispositioned** (§8), and
`nuuts-9lc`'s acceptance criteria (readiness record, repoint, add-on surface smoke, existing
installs unaffected, rollback procedure documented) are met or explicitly waived. An
undispositioned entry at cutover is work silently lost. "Looks like nothing important" is not a
disposition.

### What this means per feature

| Feature | Where its code lives now | Where it is going | What changes for whoever works on it |
|---|---|---|---|
| **Action Item** (`AIT_`) | Everywhere — it and the shell are currently the same thing, including 37 definitions inside `WebApp.js` | Its own repo, **last** (Phase 6) | Nothing changes for a long time, then a lot changes at once. Its tests are the default marker (`feature_action`), so an unmarked new test lands here by construction. Until Phase 6, assume any file you touch may be shell, feature, or both. |
| **Format** (`FMT_`) | `GcFormat*.js`, `gcformat.html`, `gcformat_spec/` — a clean boundary by construction | `NUUTS-Format`, **first** (Phase 4) | Development continues here in the meantime — the tree is not frozen. The cost of that is drift: every Format change made here after the **`nuuts-migrate/format`** tag (§8.1 — cut at Phase 4 claim time; Format is *not* based on `nuuts-baseline`) must be replayed, superseded or dropped at cutover. Run `node scripts/port-forward-drift.js format` at session close, not at cutover. |
| **Export** (`EXP_`) | `EXP_ProcedureExporter.js`, `EXP_ExportFolderMap.js`, `EXP_ExportProgressDialog.html` (renamed 2026-10-02, `nuuts-zzk`), `document_export/` | `NUUTS-Export`, **second** (Phase 5) | Its 117 tests stay excluded and unrun until the Phase 5 baseline (`nexp-j4p`) — an accepted, tracked blind spot, not an oversight. |
| **Shared Python** | `nuuts_docx/` — in-tree now, holding `ooxml.py` + `package.py` | Relocated to `NUUTS-Shell` at Phase S | Already done in-tree, so the dependency graph is correct from today rather than at cutover. Format's Python imports Export's; without this package that would become a cross-repo dependency on day one. |
| **The suite** | One repo, feature-partitioned by marker | One suite per feature repo, plus the shell's | `pnpm run test:regression` stays the single full-suite entry point throughout; the four feature scripts are documented subset selectors, not an amendment to `H13`. |
| **Deployment** | One TEST target everyone shares and overwrites | One DEV target per feature; TEST becomes the integration target | Until Phase 3, two features in flight still collide on TEST. Under Option B, per-feature DEV targets are the *only* way to run anything in the new repo before cutover — which is why Phase 3 is on the critical path rather than being a nice-to-have. |

---

## 1. The constraint, stated plainly

One Apps Script project, one manifest, one `/exec` URL, one version counter, one add-on install.
That is forced: Format and Action Item both need Docs add-on surfaces, and a Marketplace add-on is
one pinned script project (ADR-0030; ADR-0007 single-script dual-deployment). Three separate
Marketplace add-ons would mean three installs, three OAuth consents and three Application
Configuration bumps per surface change.

So "separate apps" cannot mean separate deployments. It means **separate sources, composed at deploy
time into one script project** — `docs/suite-composition-deployment.md` Part B's **model ③, split
repo copied at deploy**.

```
NUUTS-Shell                                       Feature repos — parallel development
  core src/  · WebApp shell · auth · GasLogger      NUUTS-Track/gas/AIT_*.js
  registry · route table · menu registry            NUUTS-Format/gas/FMT_*.js
  manage-deployments.js · composer                  NUUTS-Export/gas/EXP_*.js
  appsscript.json (core)                            each + manifest.fragment.json + plugin.js
            \                                      /
             \--- compose into build/ -----------/
                          |
                   clasp push build/
                          |
             ONE Apps Script project · ONE add-on
```

---

## 2. What carries over from the prior work

Already designed, already beaded — re-use, do not re-derive:

| From | What |
|---|---|
| `suite-composition-deployment.md` §A.3 | The 12-step deploy sequence with compose (step 4) and assert (step 5) as `gas-deploy` **`prePush`** hooks — a documented slot, not new machinery |
| §A.3 step 4 | Compose = wipe `build/` · copy core · copy each sub-app flat · merge `appsscript.json` fragments (union-dedup scopes/whitelist/services, append `universalActions`) |
| §A.3 step 5 | Assert = every file traces to a known source · no filename collisions · every `runFunction` resolves · every declared sub-app contributed |
| §A.6 | **Function prefixes are a correctness requirement, not style** — GAS has one flat global namespace. The six *string-bound* name sites across four binding kinds (manifest `runFunction`, `addItem` callback, `setFunctionName`, `google.script.run.<name>`) are the real risk: each fails at runtime, for a user, and `clasp push` validates none of them |
| §A.5 | Route table: each route a record with `action` · `gate` · `handler` · `owner`, replacing gate-by-statement-order |
| `suite-composition.md` stages 1–7 | plugin contract + ADR · composer · namespace · route registry · menu registry · plugin registration · sub-app test surface |
| ADR-0011 | NUUTS naming and the single shared chip-URL namespace with `c=`-param dispatch — already suite-shaped |

**What this plan adds** that the prior work does not cover: N features rather than one sub-app; the
core/Action-Item cut (§3); per-feature DEV targets (§4); per-feature test suites (§5); and the
standards baseline every new repo is born with (§9).

---

## 3. The core/feature line

What belongs in the shell is anything **two features would otherwise each need a copy of**:

| Layer | Contents |
|---|---|
| **Shell** | `doGet`/`doPost` and the route table · auth gates and `_authorizeDocWrite` · `GasLogger` · `Version.js` and the stamper · `Util.js`/`Constants.js`/`GlobalId.js` · the registry · `AccessControl.js` · team/portal identity · the composer and deploy pipeline · `appsscript.json` core |
| **Action Item** | `SyncManager.js` · `TrackerTable.js` · `AdminDocScan.js` · `ActionToken.js` · `ActionSnapshot.js` · `ArchiveManager.js` · `PortableText.js` · `SheetSetup.js` · `WriteGuard.js` · `VerifySync.js` · `TriggerManager.js` · `EditorAddonCard.js` · `WorkspaceAddonCard.js` · `MenuHandler.js` · action token grammar · sidebar · the Actions sheet model · **plus the 37 Action-Item definitions resident in `WebApp.js`** |
| **Format** | `GcFormat.js` · `GcFormatRules.js` · `GcFormatDialog.html` · `static-portal/src/gcformat.html` |
| **Export** | `Procedure-Exporter.js` · `ExportFolderMap.js` · `ExportProgressDialog.html` |
| **Unclassified** | `TeamListing.js` · `TeamSync.js` · `TeamActionWrite.js` · `DocView.js` · `Admin.js` — measured bidirectional; **Phase 6 decides**, deliberately not guessed into a row |

**Measured, 2026-09-21 (`gts-lrss`, full detail in `nuuts-phase2-measurement.md`):**

- **`WebApp.js` is not a thin route table.** Of its 91 top-level definitions, 37 are Action-Item
  business logic — Actions-sheet row read/write/patch helpers, field constants, team-view rendering.
  Files across the tree call directly into them (`_readTeamActions`, `_editActionRowCore`,
  `_patchActionStatusCore`, `_findSheetActionsForDoc`, `_extractDocIdFromString`). **Phase 6 splits
  this file.**
- **The five unclassified files** do not do identity resolution (that is `AccessControl.js`, already
  Shell) — they list, sync and edit Actions-sheet rows for a team, which is Action-Item behaviour.
  Their classification is open.
- **Bidirectional cases**, comment-stripped (in/out): `SyncManager.js` **37/97** — the largest and
  most entangled, with shell files calling its *helper*-level functions (`isResolved`,
  `syncDocument`, `getStatusDisplay`, `_readDocDataRow(s)`, `_walkFolderForTeam`) rather than one
  entry point · `EditorAddonCard.js` 3/60 · `AdminDocScan.js` 4/30, mostly clean route-table
  dispatch · `TrackerTable.js` 9/16 · `ActionSnapshot.js` 10/4.
- Raw-text counts run far higher (e.g. `SyncManager.js` 86 inbound) because this codebase's comments
  name the functions they cross-reference. **The comment-stripped figures are the real ones.**

Format and Export are already nearly clean cuts — Format by construction under ADR-0030, Export by
the 2026-08-27 measurement (zero references to `ACT-`, `AI-N`, `TrackerTable`, `actionRow`; one
inbound dependency, `GasLogger`).

---

## 4. What actually unblocks parallel development

The repo boundary is not the bottleneck. **The single shared TEST deployment is.** Two developers
working on two features today both `pnpm run deploy:test` into the same script project and overwrite
each other's build; the suite then runs against whichever landed last.

The fix is **per-feature DEV targets**: a DEV script project per feature, deployed with the existing
`manage-deployments.js --deploy-dev` path, composing shell + that one feature (+ any feature it
genuinely depends on). A feature's own suite runs against its own DEV `/exec` URL; TEST becomes the
integration target the composed whole is promoted into.

This also closes a documented methodology problem. Project `CLAUDE.md` §"Proven-to-fail vs.
no-shared-context collision" (`gts-tz3j`) records that an `[IMP]` bead's close-time deploy to the
single shared TEST target can make the pre-change build unreachable, so PROVEN-TO-FAIL has to be
discharged by structural review instead of a live red run. That resolution names the untried
alternative — an isolated DEV target via `--deploy-dev`. Per-feature DEV targets make it routine,
and the structural-review substitute goes back to being the exception it was meant to be.

Cost is small: one extra script project per feature, and `local.settings.json` grows a `devTargets`
map. The composer already has to select which sub-apps contribute; a DEV target is that selection
with a shorter list.

---

## 5. Test-suite partition — **built, Phase 0**

**Markers** in `pyproject.toml`, orthogonal to the `no_live_session`/`live` tier markers — feature is
*what*, tier is *how expensive*:

| Marker | Meaning |
|---|---|
| `feature_format` | GC Format |
| `feature_action` | Action Item sync — today's bulk of the suite, and the default stamp |
| `feature_export` | **Not yet created.** Phase 5 creates it with the tests it selects (§6, D4) |
| `ui` | drives a browser; excluded by default from every feature regression |

Assignment is **total by construction**: `tests/conftest.py` stamps `feature_action` on anything
unmarked **that does not carry a named exclusion marker** (its own `EXCLUSION_MARKERS` registry), so
a new file defaults into the largest existing suite rather than into nothing. The invariant is:
*every collected test either carries a feature marker, or carries a named exclusion marker with a
tracking bead.*

**Entry points** (in `package.json`):

```
test:regression:format      = -m "feature_format and not ui"
test:regression:format-ui   = -m "feature_format and ui"
test:regression:action      = -m "feature_action and not ui"
test:regression:action-ui   = -m "feature_action and ui"
test:regression             = the composing parent, tier-gated exactly as today

# created at Phase 5, with the tests they select:
# test:regression:export    = -m "feature_export and not ui"
# test:regression:export-ui = -m "feature_export and ui"
```

`test:regression` stays the composing parent, so `H13`'s "one regression entry point" guarantee
survives and the feature scripts are documented subset selectors rather than an amendment to it.

**The UI-excluded note is derived, never hardcoded** — a `pytest_report_header` hook counts the
`ui`-marked items the current `-m` expression deselected:

```
UI EXCLUDED: 4 feature_format ui test(s) not run. Run `pnpm run test:regression:format-ui` to cover them.
```

A hardcoded banner keeps printing after the last UI test is deleted and says nothing when someone
forgets to mark a new one.

---

## 6. Decisions

All are settled. One line of rationale each; the analysis behind them, including the options
rejected and the costs accepted, is in the archived history document.

- **D1 — module model.** **③ split repo, copied at deploy, with a provenance stamp.** Model ③ alone
  records nowhere which revision of a feature is live, so each contributing sub-app's git SHA and
  dirty flag are stamped into the deployment ledger and the `?cmd=version` payload as part of
  compose step 4.3, integrated into each feature's deployment rather than as a separate step.
  Dirty feature tree: **warn** for `--deploy-test` and `--deploy-dev`, **fail** for `--deploy-prod`
  — DEV is deliberately permitted, since a per-feature DEV target exists precisely to run
  uncommitted work. Model ② (pinned library dep) remains a one-function change to the composer's
  read path if the two-repo edit loop proves worse than the pinning discipline.
- **D2 — prefixes.** **`FMT_` Format · `AIT_` Action Item Tracker · `EXP_` Exporter.** File prefixes
  match function prefixes, so `build/` collisions are impossible by inspection. **Action before
  Phase 1 runs:** `EXP_` supersedes `GDX_`, which is written into `gts-hcic`'s AC (81 functions, six
  string-bound sites, the `GDX_EXPORT_ROOT_FOLDER_ID` Script Property),
  `docs/suite-composition-deployment.md` §A.6 and its Part B diagram.
- **D3 — repo/shell naming.** The repo's *role* is renamed to the shell in documentation, and
  `ADR-0011` is **amended** (not superseded) to record that `GActionSheet` denotes the shell rather
  than the action tool once `AIT_` moves out. **Not included:** no git remote rename, no `scriptId`
  change, no `package.json` `name` change, no published add-on rename. (Blast radius if that ever
  changes: 312 occurrences across 92 files, plus the `gts-` bead prefix, the GitHub remote and
  `.clasp.json`.)
- **D4 — excluded test sets, stated as a general rule:** *an excluded test set stays excluded until
  the plan that refactors its subject actually refactors it. The tests belong where they end up; the
  exclusion question is readdressed there, and nowhere earlier.* Classifying a file into a feature
  suite is a claim about where it lands, and for an unextracted feature that claim is a guess that
  creates a second source of truth to keep in agreement for no benefit. So `doc_export_wip` is
  untouched, and Phase 5 owns all of it: baseline run, classification, entry points, marker
  retirement.
- **D5 — Python packages.** `nuuts_docx/` exists **in-tree now**, holding `document_format/ooxml.py`
  and `document_export/package.py`, as a shell-owned home for the shared OOXML substrate. Phase S
  relocates the directory into `NUUTS-Shell`; it is a move, not an extraction. **Scope bound,
  deliberate:** `acquire.py` and `tests/helpers/download.py` stay put — moving them is a Phase 4/5
  concern and would drag the `scn.session`/playwright chain along.
- **D6 — extraction order.** **Format → Export → Action Item.** Format's boundary was designed under
  ADR-0030 rather than discovered, it is the feature under active development (so its drift window
  most needs to be short), and Export is the only feature with a dormant suite of unknown greenness
  — making Export first would couple "does the composer work?" to "were these tests already
  broken?".
- **D7 — extraction strategy.** **Option B — greenfield `NUUTS-Shell`, reusing the existing GCP
  project.** Phases 0–3 become work in the new repo; a cutover phase (C) appears that growing the
  shell in place would not have needed; per-feature DEV targets become the *only* way to run
  anything until cutover, which raises Phase 3 from "parallelism enabler" to "critical path".
  **The unverified assertion:** reusing the existing GCP project is believed to preserve the OAuth
  consent screen, client and granted scopes, changing only which script project the Marketplace
  listing's deployment points at. The spike that would have established this (`gts-cxgk`) was
  rejected 2026-09-20; the risk is carried unmitigated to Phase C and D7 has no reopen trigger.
- **D8 — webapp-first / add-on-at-Phase-C.** Every add-on entry point is a thin adapter over a
  testable server entry point (webapp call surface, anonymous web UI, or identity-bearing web UI
  via the NUUC dispatcher); add-on surfaces (menu, sidebar, cards, link-preview) are not exercised
  until the Phase C Marketplace SDK repoint, because the Marketplace SDK pins those surfaces to one
  deployment and NUUTS-Shell isn't registered in it until then. Recorded in full, with rationale
  and consequences, in `NUUTS-Shell/knowledge-base/adr/0031-addon-surfaces-thin-adapters-activated-at-phase-c.md`
  — cite that ADR, don't restate it here.
- **D9 — every feature lands in a sibling sub-app repo (owner, 2026-09-27).** `NUUTS-Format`
  (`format`/`FMT_`), `NUUTS-Export` (`export`/`EXP_`), `NUUTS-Track` (`action`/`AIT_`), each
  composed into the one script project by `NUUTS-Shell`'s composer. A feature is copied from its
  `nuuts-migrate/<feature>` tag **directly** into its sibling repo — no interim landing in
  `NUUTS-Shell`. The **bare shell** deploys on its own with the menu structure, About,
  `?cmd=version`, admin/diagnostic routes and the cross-feature services (identity/access tier,
  signed assertion, portal frame); what stays in the shell is defined up front, not as "whatever is
  left after Phase 6". §8.0 rule 1 now reads: all refactoring work lands in `NUUTS-Shell` *or a
  sibling sub-app repo* — never in this tree.

### 6a. The export-test debt, concretely

What `doc_export_wip` currently holds — three files, 117 tests, isolated both physically
(`tests/doc_export_wip/`, `--ignore`d) and by marker:

| File | Tests | Median cost per run | Tier |
|---|---|---|---|
| `test_document_export.py` | 22 | **390s** | live |
| `test_export_dialog.py` | 5 | **220s** | live |
| `test_document_export_harness.py` | 90 | **~60s** | offline but `slow` — spawns a CLI subprocess per test |

≈ **11 minutes** per full export run. Nothing has run them since 2026-09-05, so their greenness is
unknown. That is real debt; it is just not debt anyone can act on before the extraction that owns
it. **The baseline run is separable from the extraction** and can be taken as a standalone `[INF]`
at any point if the wait is judged too long — only the *classification* has to wait.

### 6b. Why the shared Python package exists

The dependency chain already ran the wrong way (measured 2026-09-17, corrected 2026-09-20):

```
document_format/  ──imports──>  document_export/
  transform.py  -> document_export.package (DocxPackage, PackageError)
  ooxml.py      -> document_export.package (NS)
  cli.py        -> document_export.acquire

document_export/acquire.py ──imports──> tests/helpers/download.py
                                          -> scn.session.resolve_auth_file
                                          -> tests/helpers/auth_probe -> playwright (lazy)
```

**Format's Python depends on Export's Python, which depends on the Action-Item test harness.** Moving
each package with its feature would create exactly the cross-repo dependency this plan exists to
avoid. `nuuts_docx/` is the fourth home that breaks it: after the extraction each feature's Python
depends only on the shell, the same shape as its GAS source — one rule, not two.

`ooxml.py` belongs there despite carrying zero GC rule logic: it is imported by six oracle-side
modules (`styles`, `classify`, `geometry`, `strip`, `lists`, `frontmatter`) and itself imports `NS`
from `document_export.package`. The original measurement traced only *cross-package* imports and so
could not see it.

**Reverse direction, measured 2026-09-21 (`gts-lrss`): nothing.** `document_export/`'s package code
imports no `scn.*` and touches no `ScenarioSession` member outside the documented
`acquire.py` → `download.py` → `resolve_auth_file` chain. (The three `ScenarioSession` members
`.doc_id`, `._post_route`, `.sheet_id` are a property of the export *test files*, not the package.)

Because D6 puts Format first, `nuuts_docx/` is a **hard prerequisite of the first extraction**.

---

## 7. Phases

Beads marked *(exists)* are `suite-composition.md`'s, re-used and generalized rather than re-filed.

| # | Phase | Work | Depends on |
|---|---|---|---|
| **S** | **Shell standup.** Create the `NUUTS-Shell` repo and a new Apps Script project bound to the **existing** GCP project (D7). Port the shell file set (§3) and the deploy pipeline. Relocate `nuuts_docx/`. Establish that the new project deploys and serves `?cmd=version`. First deliverable is the `nuuts-baseline` tag and the drift script (§8). | 1× `[INF]` *(gts-4fyu)*, 1× `[IMP]` *(gts-3hwr)* | — |
| **0** | **Suite partition.** §5 in full. No source moves. **Done.** | `gts-x16f`, `gts-pamd` | — |
| **1** | **Mechanism** — `suite-composition.md` stages 1–5, generalized from "the exporter" to "a feature": plugin contract + ADR *(gts-an8x, gts-3gw1 — closed)*, composer *(gts-qeis — closed)* + assertions *(`nuuts-no8` — closed)*, route registry *(gts-8v8w, gts-68vz — closed)*, namespace *(`nuuts-6f5` → `nuuts-zzk`, `EXP_`, D2)*, menu registry *(`nuuts-5w7` → `nuuts-cdd`)*. **Every still-open Phase 1 bead now lives in the NUUTS-Shell tracker** (moved 2026-09-22, §8.0 rule 1). | the existing beads | 0 |
| **2** | **Action Item / shell measurement** (§3). **Done** — `gts-lrss`, `nuuts-phase2-measurement.md`. | — | 1 |
| **3** | **Provenance + per-feature DEV targets** (§4, D1). Sub-app SHA in the ledger and `?cmd=version`; `devTargets` in `local.settings.json`; composer learns a feature subset. Deliverable: two features deployable to two DEV targets at once. Provenance done 2026-09-23 (`nuuts-1px`/`hkf`/`526` + twins). DEV isolation reopened 2026-09-24 (HEAD-push targets did not isolate) and **fixed 2026-09-25**: a version-pinned named deployment per target (`nuuts-a0e` + twin `nuuts-3e4`, closed), pinning proven live. Feature-subset composition is first exercised live by Phase 4. | 5× `[IMP]`/`[INF]` + 5× `[TST]` | 1 |
| **4** | **Feature #1 — Format** (D6). **Amended 2026-09-28 by NUUTS-Shell ADR-0032:** Format is a standalone script project registering menu slots with the shell, not a composed sub-app. The DEV-target and composition steps below no longer apply to Format; the composition proof moves to Phase 5. **Unblocked 2026-09-25** (Phase 3 isolation fix closed; `FORMAT-DEV` exists). **First step: cut the `nuuts-migrate/format` tag here over a clean working tree for Format's paths (§8.1) — `NUUTS-Shell` migrates from the tag, not from `HEAD`.** Then register Format as a sub-app, stand up its DEV target, and move its four GAS/HTML files + `gcformat_spec/` to `NUUTS-Format`. This phase proves the composer, the registries and the DEV targets against a real feature; treat mechanism defects found here as Phase 1 bugs. Cutover gate is §8's dispositioned drift diff. | 1× `[INF]` (register), 1× `[IMP]` (repo move), 1× `[TST]` (suite green against the Format DEV target) | 1, 3, gcformat-test-plan stages 2 + 6 |
| **5** | **Feature #2 — Export.** **First step: cut the `nuuts-migrate/export` tag here and migrate the export file set — `nuuts-ig9` (§8.1).** Register as a sub-app *(gts-6zed, gts-lxfg — open)*; the sub-app test surface pair *(gts-8xef, gts-tygg)* was **closed as stale 2026-09-22**. Migrate directly into `NUUTS-Export` (D9). The two remaining `gts-` beads are program-level and still in this tracker, labelled `repo:nuuts-shell`; each moves to the `nuuts-` tracker when it is claimed. The `EXP_` namespace rename runs in `NUUTS-Export` against the tagged source, after the migration, not before it. **Owns the whole export-test question** (§6a) — first step, before anything else, is the baseline run. May run in parallel with Phase 4 once Phase 3 lands. | existing beads + 1× `[INF]` (baseline), 1× `[IMP]` (repo move), 1× `[TST]` (classification + entry points) | 1, 3 |
| **6** | **Feature #3 — Action Item.** **First step: cut the `nuuts-migrate/action` tag here (§8.1), and populate `action.paths` in `nuuts-manifest.json` — it is deliberately empty until this phase decides.** Target repo **`NUUTS-Track`** (D9; NUUTS-Shell ADR-0035). Scope set by Phase 2: **`WebApp.js` must be split**, and the `Team*`/`DocView`/`Admin` classification is this phase's to decide. **Prerequisites before the tag (`nuuts-6zx`):** (a) cross-feature identity/access/team services extracted as shell services (`nuuts-tre`) — Format's and Export's gates call them, and sub-apps may not depend on each other; (b) static-portal split into a shell-owned frame plus per-sub-app pages (`gcformat.html` must not end up hosted by Track); (c) plugin-contract extended for card surfaces (§5.3) and installable triggers; (d) tracker-sheet/DocData ownership and the §9.6 admin-route tiering settled. Last and largest. | TBD from `gts-lrss` | 2, 4, 5 |
| **C** | **Cutover.** Point the Marketplace listing at the new script project's deployment — without a rehearsed procedure (D7); migrate Application Configuration; confirm existing installs and granted scopes survive. Discharge §8's drift list, retire the old TEST/PROD deployments, archive this repo. Per D8, the gate adds: (i) the Marketplace SDK repoint to NUUTS-Shell's named PROD deployment (`nuuts-9lc`, human-performed), (ii) add-on surface smoke (menu, sidebar, hover/link-preview card, `universalActions`), (iii) every add-on-surface test that was deferred pending this phase now runs. **The repoint disables GActionSheet's add-on surfaces for users at the same moment** — readiness is therefore a preference (everything working as well as possible without the add-on first, per feature, with an owner waiver path), not just a mechanical check. **Gate: the drift list is empty or every entry is explicitly dispositioned**, and `nuuts-9lc`'s own acceptance criteria are met or waived. | 1× `[INF]` (drift discharge), 1× `[IMP]` (listing + config migration), 1× `[TST]` (post-cutover smoke against PROD identity) | 4, 5, 6 |

**The standards baseline (§9) applies at every step above that creates a repo** — Phase S, and each
of Phase 4/5/6's "register X as a sub-app" `[INF]` bead. Run §9.5's conformance checklist as part of
that bead, not as a follow-on.

**Ordering rationale:**

- **Suites before source.** A feature suite that does not exist cannot protect the code move that
  creates the feature. Phase 0 was cheap, additive and reversible; nothing after it is.
- **Measure before planning the hard cut.** Phase 2 produced the number before Phase 6 was planned
  at all — and the number came in larger than the plan assumed, which is the point.
- **Cleanest boundary first, most entangled last.** Format (designed) → Export (measured) → Action
  Item (known only since Phase 2).
- **Extract the actively-developed feature early.** The port-forward window is only expensive for a
  feature still being changed. Format is that feature now.
- **DEV targets early.** Phase 3 sits before the repo moves because it is what makes Phases 4–6
  parallelizable, and because it retires a standing methodology compromise (§4).

**Parallelism.** S → 1 → 3 is the critical path. Phases 4 and 5 are independent of each other after
3 — separate DEV targets, disjoint file sets, disjoint suites. D6 orders which one's completion is
treated as the mechanism's *proof*, not which one may be *started*. Phase 6 waits for both, because
its scope is defined by what is left.

### 7a. Stage protocol

A **stage** is one unblocked slice of the next phase on the critical path, taken to a checkpoint in
one session. Every stage runs this protocol. It cites skills and rules rather than restating them.
It exists because Phase 3 closed every bead with its AC met, yet the phase deliverable was still
false (the shared-HEAD DEV targets, 2026-09-24).

**Entry gate** (before any code):
1. **Reconcile.** `bd prime`/`bd ready` against §0. If they disagree, fix §0 first.
2. **Debt.** Run the `technical-debt` skill. P0/P1 `[FIX]` beads, new test failures and lint growth
   need an owner proceed / address / defer; debt is never carried forward silently.
3. **Deliverable review.** For each bead about to start, ask: *if every AC passes, is this phase's
   deliverable actually true?* Check the AC against the platform (GAS: one HEAD per script
   project, `/dev` serves HEAD, add-on single slot, quotas, auth scopes), not just its wording. A
   gap is fixed in the AC, or filed as beads, before anyone codes.
4. **Contracts.** Each twin pair has its pre-code contract in the `[IMP]` bead (NUUTS-Shell
   `CLAUDE.md` §Testing Strategy).
5. **Owner decisions.** Anything that needs one stops the stage until the owner decides; it is never
   guessed.

**Execution:** `[IMP]`/`[INF]` and `[TST]` work is done by separate agents under NUUTS-Shell
`CLAUDE.md`'s twin-ticket and no-shared-context rules. An `[IMP]` bead closes with a **FROZEN
BEHAVIOUR** note, and its twin tests against that note alone. A skipped test has a bead. A spec
mismatch becomes a `[FIX]` bead, not an edit to the implementation.

**Exit gate** (before the checkpoint):
1. `pnpm run lint` has no new errors or warnings, and `pnpm run test:regression` (`H13`) has no new
   failures; every pre-existing failure maps to an open bead. Record the counts in the closing
   notes.
2. At least one claim per agent report (a file, a command output or a bead note) is checked
   directly.
3. Update the §0 row, the phase narrative, the §7 row and the "current as of" date. A status the
   evidence does not support is downgraded, not kept.
4. Update NUUTS-Shell docs per its placement rules, using `doc-trigger-check`.
5. In bd, close finished beads, file follow-ups, and refresh the phase memory (`bd remember`).
6. If a gate found rework or a design miss, run `lessons-learned` CAPTURE.
7. **Checkpoint:** report beads closed and opened, test counts, debt, owner actions and proposed
   commit commands. Do not commit and do not start the next stage.

---

## 8. Per-feature migration tags and the port-forward window

> **Rewritten 2026-09-22 (owner decision).** This section previously specified **one** whole-system
> baseline tag on the reasoning that every feature's window opens at shell standup. That is
> superseded by the operating model below. The prior text is in
> `knowledge-base/staging/archive/nuuts-refactoring-plan-2026-09-21-history.md`.

### 8.0 The operating model

Four rules, and everything else in this section follows from them:

1. **All refactoring work lands in `NUUTS-Shell`.** Not "the mechanism lands there" — *all* of it:
   composer, registries, namespace renames, the sub-app test surface, the migrated feature source.
   There is no longer a category of migration work that executes in this tree. The per-bead `repo:`
   label survives as a record of where a bead executes, but for migration beads the answer is now
   always `repo:nuuts-shell`, and a migration bead should be **moved to the `nuuts-` tracker when it
   is claimed** rather than worked here.
2. **`GActionSheet` keeps developing.** This is not a frozen tree and not a read-only archive. It is
   the product that is in production today, and feature work continues in it.
3. **A feature is migrated from a *tag*, never from a moving `HEAD`.** Before `NUUTS-Shell` takes
   ownership of a feature's code, this repo gets an annotated tag `nuuts-migrate/<feature>` at the
   commit being migrated from. `NUUTS-Shell` copies that feature's file set as of that tag. From
   that moment `NUUTS-Shell` is the **sole owner** of that code.
4. **Parallel environments are expected, and `GActionSheet` updates are minimized.** Both trees run
   and deploy for the whole migration. After a feature's tag, changes to that feature *in this tree*
   are kept to what production genuinely needs, and every one of them is port-forward drift to be
   carried across once `NUUTS-Shell` is ready.

**Why tags rather than a freeze.** A freeze stops production work on a live add-on for the length of
a multi-phase migration; a moving `HEAD` gives the migration no fixed thing to copy and no way to
say what has changed since. A tag costs nothing, blocks nothing, and makes "what changed since we
took this" a one-command question.

### 8.1 The tags

| Tag | Feature | Created | Status |
|---|---|---|---|
| `nuuts-baseline` | `shell` | Phase S, at `9538ca5` | **exists** — the shell's migration tag, named before this scheme; not renamed, it is load-bearing in history |
| `nuuts-migrate/format` | `format` | Phase 4, 2026-09-27, at `6748a50` | **exists** — `nuuts-4v2`; `baseTag` set |
| `nuuts-migrate/export` | `export` | Phase 5, at claim time | not yet created |
| `nuuts-migrate/action` | `action` | Phase 6, at claim time | not yet created |

Creating one is the **first** step of a feature's extraction bead, not a closing step:

```bash
git tag -a nuuts-migrate/format -m "NUUTS migration base for feature 'format' — NUUTS-Shell owns \
this file set from this commit; anything after is port-forward drift."
```

The tag is recorded on the extraction bead the moment it is cut, with the commit SHA, so the base is
never re-derived from "whenever we started".

### 8.2 The drift list is derived, never hand-maintained

A hand-kept list of "things to port" is wrong the first time someone forgets to append to it, and
says nothing when a file is added that nobody thought of.

```bash
node scripts/port-forward-drift.js <feature>
```

The path list is not free-form: it is **the feature's file set as `nuuts-manifest.json` declares
it**, plus its test files as the feature marker selects them (§5). Each feature entry also carries
its own `baseTag`, so the diff base is per-feature. If the composer and the drift check disagree
about what belongs to a feature, that is a defect in the manifest — better found here than at
compose time. One definition of a feature's extent, not two.

A feature whose `baseTag` is still `null` has not been migrated; the check says so and exits clean.
There is no port-forward window open for a feature `NUUTS-Shell` does not yet own.

**The check reports uncommitted work itself.** It used to diff commit-to-commit and print a prose
reminder telling the reader to go run `git status` by hand. That reminder failed exactly as you
would expect: on 2026-09-22 the check reported *"(empty — no committed drift since baseline)"* for
`format` while **every file in the Format feature set was sitting untracked** — 6,652 lines,
including the entire Format GAS implementation, invisible to a diff between two commits. Format is
the *first* feature to extract. The mechanism built to protect the first extraction was reporting
all-clear over 100% of what moves. It now runs `git status --porcelain` against the same pathspecs
and reports committed and uncommitted drift as two separate, explicitly-labelled sections, and exits
non-zero if either is non-empty.

> **Known coverage gap (recorded on `gts-4fyu`):** `nuuts-baseline` points at `9538ca5`. At tag time
> this tree had ~77 modified/untracked paths uncommitted on `test-framework-upgrade`; none of that
> work is covered by the tag. This is the shell's gap specifically, and the reason rule 3 above
> exists — a per-feature tag is cut deliberately, with the working tree accounted for, rather than
> inherited from whatever a previous phase happened to leave behind. **Do not cut a
> `nuuts-migrate/<feature>` tag over a dirty working tree for that feature's paths.**

### 8.3 Cutover gate

A feature's extraction is not done until its drift diff is **empty or fully dispositioned**. Every
entry gets one of three dispositions, recorded in the extraction bead's closing comment:

| Disposition | Meaning |
|---|---|
| **replayed** | Applied to the new repo; name the commit there |
| **superseded** | The extraction already implements it differently; say how |
| **dropped** | Deliberately not carried; say why |

An undispositioned entry blocks the gate. "Looks like nothing important" is not a disposition.

**Run the check at every session close** during a feature's window, so the list is reviewed while the
change is fresh rather than reconstructed from a months-old diff. Where a feature's files *can* go
untouched in this tree after its tag, leave them untouched — the drift diff then stays empty by
construction, which is what rule 4's "minimize" buys.

**A tag is not a branch.** This tree keeps moving and keeps deploying; the tag only fixes the point
the diff is taken from. Nothing here freezes `master` or interrupts the TEST/PROD cycle.

---

## 9. Standards baseline — precondition for every NUUTS repo

Every NUUTS repo satisfies this **at creation**, so Phases 4–6 inherit it rather than each
re-deriving or re-litigating it. Applied retroactively to `NUUTS-Shell`, whose conformance record is
§9.2.

### 9.0 Authority order

**`$DEVSTANDARD` (`/mnt/c/dev/DevStandard`) and `GAS-Core` are authoritative.** They define the
standard. **`GActionSheet` is illustrative, not authoritative** — it is the reference
*implementation*, useful for copying a working mechanism's actual shape (a config file, a hook
wiring, a script name), but its current state is not proof that something *is* the standard. Where
GActionSheet diverges, **the standard wins for every new repo**: a compromise that exists here
because retrofitting it out was expensive does not transfer to a greenfield repo.

### 9.1 The checklist

A future agent standing up (or auditing) a NUUTS repo executes this list and names the concrete
artifact for each item — not a paragraph of prose, a file that exists or a decision that is
recorded.

| # | Item | Concrete artifact | Authority |
|---|---|---|---|
| 1 | Deploy pipeline | `gas-deploy` + `gas-static` pinned in `package.json`; `manage-deployments.js` as this repo's configuration of them; `deploy:test`/`deploy:prod`/`push`/`verify*` scripts; `?cmd=version` deploy-verification wired | GAS-Core `packages/gas-deploy` + `packages/gas-static` READMEs |
| 2 | Never call `clasp` directly | Every deploy path routes through `gas-deploy`'s `claspEnv`; no bare `npx clasp push` anywhere | GAS-Core `best-practices/gas-cm-and-deployment` |
| 3 | `Version.js` is generated | Never hand-edited; stamped by the pipeline's build-info stamper | GAS-Core `gas-deploy` |
| 4 | Project truth vs. secrets split | `gas-project.json` (scriptId/sheetId/static dest per env, committed) vs. `local.settings.json` (gitignored: `claspAuth`, secrets, Axiom tokens) | GAS-Core ADR-0004 |
| 5 | Logging | `GasLogger.js` + `AxiomLogger.js` ported from GAS-Core; tag/data-key conventions (`domain.event[.subEvent]`, reserved data keys) followed as documented, not re-derived | GAS-Core `best-practices/gas-server-logging/README.md` |
| 6 | **Own Axiom dataset, decided explicitly** | A named dataset in `local.settings.example.json`'s `axiomDataset`, with a one-line reason if shared vs. new. **Do not reuse a dataset near a column-limit ceiling** — the concrete failure mode (`nuuts`, 257/257 columns, new field names silently dropped at ingest) is in `bd remember` key `axiom-nuuts-dataset-257-column-limit` | **No published standard** — DevStandard/GAS-Core are silent on multi-repo dataset topology; a per-repo owner decision |
| 7 | ESLint `no-undef` safety net | `no-undef`/`no-unreachable`/`no-fallthrough` at `'error'` from day one, using the project-globals regex-collection mechanic | **Not published** by DevStandard/GAS-Core; copy the *mechanism* from the reference implementation |
| 8 | ESLint `no-unused-vars` | `'warn'`, justified by GAS entry-point invisibility, **with zero deferred backlog at creation** — a greenfield repo does not inherit GActionSheet's "~90-hit backlog, ratchet later" framing | Same as #7 — restate fresh per repo, do not copy verbatim |
| 9 | Test strategy | ATDD adopted from creation: `[IMP]`/`[TST]`/`[FIX]`/`[INF]` prefixes, twin-ticket rule, pre-code contract, no-shared-context, `T17`, `H13` — even before a suite exists | `$DEVSTANDARD/test-framework/`; GAS-Core `best-practices/gas-acceptance-testing/`; `ADR-0011` + `bd/SKILL.md` |
| 10 | direnv | `.envrc` setting the Python venv, `clasp_config_auth`, `$DEVSTANDARD` | **No published template**; shape copied from the reference implementation as a mechanism |
| 11 | Beads workspace | `bd init --prefix <repo>` — a **standalone** tracker, not shared with `gts-*`; cross-repo references cited by ID, never duplicated as issues | `$DEVSTANDARD/dot-claude/skills/bd/SKILL.md` |
| 12 | Doc-framework tier + document set | Tier declared in `CLAUDE.md` header; the tier's required documents populated, not left as generator stubs | `$DEVSTANDARD/doc-framework/doc-standard.md` |
| 13 | Project `CLAUDE.md` | A real instruction file (reading order, document map, placement rules, deploy/logging/test sections) — not the bare `bd init` stub | This section + doc-framework conventions |
| 14 | Authority note in the repo's `CLAUDE.md` | State explicitly that DevStandard/GAS-Core are authoritative and GActionSheet is illustrative, so a future agent does not re-promote the reference implementation's current state to "the standard" | This section |

### 9.2 NUUTS-Shell conformance record (2026-09-21)

| # | Status | Notes |
|---|---|---|
| 1–5 | Pass (pre-existing) | Ported at Phase S standup; `gas-deploy`/`gas-static` pinned, own disjoint scriptId/static dests, `gas-project.json` committed, `local.settings.json` correctly absent, `GasLogger.js` ported. |
| 6 | Pass, documented | `nuuts-shell` dataset created 2026-09-20, referenced in `local.settings.example.json`; the *why* (257-column ceiling) now in its `docs/DESIGN.md`/`OPERATIONS.md`. |
| 7 | Pass, **open item** | Config at `'error'`; **currently ~178 hits**, all references into feature files not yet ported (composer-pending, expected). Tracked as `nuuts-rpo` in NUUTS-Shell's tracker — an owner decision (wait for Phase 1 vs. scoped allowlist). |
| 8 | Fixed | Was a byte-for-byte copy of GActionSheet's file including its backlog comment, which does not describe a zero-backlog repo. Comment rewritten to the real structural reason. |
| 9 | **Pass — minimal harness built** | `docs/atdd/harness-design.md` (D1–D9, fixed 2026-09-21) plus its §9a conformance record now exist; the harness itself is `nshell_test/settings.py` + `nshell_test/client.py` + `nshell_test/outcomes.py` (ported) + `scripts/call_webapp.py` (thin CLI) + `tests/conftest.py` + one smoke test, 431 lines total. `pnpm run test:local` and `pnpm run test:regression` both run clean against the deployed TEST webapp. No Playwright tier (D4, deliberate — no UI surface exists yet). |
| 10–14 | Fixed | `.envrc` created (venv, `clasp_config_auth`, `$DEVSTANDARD`); `bd init --prefix nuuts` run standalone; tier declared **Standard** with `docs/CONTEXT.md`/`DESIGN.md`/`OPERATIONS.md` written for the actual state; `CLAUDE.md` replaced the generator stub and states the authority order plus a "Divergences From GActionSheet" section. |
| — | **Open nonconformance** | NUUTS-Shell has **no ADR directory at all** — Standard tier requires `/knowledge-base/adr/`. Left for the owner to action (create it, or record why not) rather than fixed silently. |

### 9.3 What NOT to inherit from GActionSheet

This list is the point of the whole section: it is what stops the next extracted repo from copying
this repo's debt forward as if it were the standard.

- **`no-unused-vars: 'warn'` with a ~90-hit backlog and a deferred ratchet.** Grandfathered here,
  **not inherited**. A new repo starts at zero and treats any *non-structural* growth as real debt
  to fix now.
- **`namedRangeId` as a retained alias for `globalId`.** Grandfathered here (an intentional
  rename-in-progress, not a defect). Irrelevant to NUUTS-Shell until Phase 6 lands there — at which
  point: do not re-introduce the old name in fresh code.
- **`regression=pending` tolerated at close, reconciled later.** This is GActionSheet's own policy,
  not a DevStandard rule (DevStandard is silent on this gate shape). Reasonable to carry forward
  **as a decision recorded in the new repo's own `CLAUDE.md`** — not as an inherited default.
- **The ADR numbering collision repaired in 2026-05.** Historical one-time event; nothing to inherit.
- **A genuine upstream defect, not grandfathered debt:** `GasLogger.js`'s `_postToAxiom` swallows a
  non-2xx Axiom response into `Logger.log()` only, giving the caller no signal that ingestion failed
  — the actual mechanism behind the 257-column silent drop. This exists in the **GAS-Core lineage**,
  not only in this copy. Filed as `gts-5zgk` to fix at the source rather than route around per-repo.
- **Bead title prefixes were not applied retroactively here.** Not a divergence — that *is* the
  standard's transition rule, and it applies the same way in a new repo (there is just no history
  to exempt).

### 9.4 Framework requirements a new repo is bound by

**Doc-framework** (`$DEVSTANDARD/doc-framework/doc-standard.md`). Three tiers exist, no others:
**Minimal** (solo tool, 1–2 modules), **Standard** (small team, multiple modules, internal
stakeholders), **Extended** (multiple stakeholder groups, compliance, distributed, or
safety-critical). Tier defines adoption defaults, not a ceiling.

| Tier | README.md | CONTEXT/DESIGN/OPERATIONS | ADR directory |
|---|---|---|---|
| Minimal | Combines all three in one file | Optional, in `/docs/` if split out | `/adr/` |
| Standard | Navigation hub only | Required, separate files in `/docs/` | `/knowledge-base/adr/` |
| Extended | Same as Standard | Same, plus `QUALITY.md` | `/knowledge-base/adr/` |

Every tier also carries `/doc-framework/` (read-only copies) and a `CLAUDE.md` declaring the tier in
its header — that declaration is what a future agent reads first. The ADR directory is created
**before** the first decision needs recording, not when one does.

*Tier assignments:* **`NUUTS-Shell`: Standard** — it is infrastructure multiple feature repos depend
on for a contract, and those maintainers are the "internal stakeholders", even with one human owner.
**Each feature repo: Minimal** at creation — a solo-owned 1–2-module repo (GAS files + Python
package + suite) with no independent stakeholder set; the "not a ceiling" clause is the graduation
path if one later grows.

**Test-framework** (`$DEVSTANDARD/test-framework/`). Binding from day one, before a single test file
exists — IDs cited, not restated:

- **Methodology declaration** in `CLAUDE.md`: `Testing: atdd-bdd — $DEVSTANDARD/test-framework/README.md`.
- **`T17`** entry-point coverage invariant, tracked in a machine-readable registry (**`H12`**).
- **`I2`** twin-ticket `[IMP]`/`[TST]`, per-AC not per-ticket (amended by `ADR-0011`).
- **`ADR-0011`** per-`[TST]` disposition (ordinal 0–4, cheapest-first) — a `[TST]` without one is
  malformed at creation.
- **`I4`** pre-code contract: entry-point signature, completion log tag, output schema.
- **`I3`** no-shared-context.
- **`H13`** single regression entry point, tiers gated per **`H1`**, markers declared per **`H3`**.
- **Harness-design record:** once a harness exists, every `H1`–`H13` id carries one of the four
  conformance states (`conformant`/`waived`/`not applicable`/`declined`). Copy the *shape* of
  `docs/atdd/harness-design.md` §9a, never its numbers.
- **Adoption is bootstrap-run:** a new repo runs `$DEVSTANDARD/test-framework/test-bootstrap.md`
  against itself rather than improvising the sequence.

**`$DEVSTANDARD` env var** (`ADR-0003`): gate skills check the **literal environment variable**, not
a CLAUDE.md declaration. Every repo's `.envrc` must `export DEVSTANDARD=/mnt/c/dev/DevStandard`. It
is per-repo — nothing inherits it from the shell.

**DevStandard tools** (`$DEVSTANDARD/tools/`):

| Tool | Wired up? |
|---|---|
| `bd-run-beads` | **Yes**, once beads exist — unattended dependency-ordered execution of a backlog |
| `bd-config-audit` | **Yes**, at `bd init` and periodically — catches the `.beads/issues.jsonl` tracked-and-gitignored defect class |
| `session-miner` | **Yes**, once there is session history worth mining |
| `playwright-auth/` | **Conditionally** — only when a UI harness is stood up; vendor per `docs/standards/playwright-shared-auth.md` rather than forking `scn/session.py` a third time |
| `acceptance.py` / `validate.py` | **No.** These are DevStandard's *own* Agent Framework acceptance-test infrastructure, not a product-repo test tool. Named here only because conflating the two would tell a future agent to bolt DevStandard's framework harness onto a NUUTS suite. |

(`mv-claude-project` is relevant only if a repo is later relocated — it carries Claude Code session
history with the move.)

### 9.5 Standup conformance checklist

**Binds NUUTS-Shell and every feature repo.** A repo is measured against this at its own standup —
the `[INF]` "register X as a sub-app" step in Phase 4/5/6 — and again at any later review:

1. Tier declared in `CLAUDE.md`; the tier's required document set present (§9.4).
2. ADR directory exists at the tier's path, **even if empty** (§9.4).
3. `Testing: atdd-bdd` line in `CLAUDE.md`; twin-ticket / disposition / pre-code-contract conventions
   stated even before a suite exists (§9.4).
4. `.envrc` exports `$DEVSTANDARD` (§9.4).
5. `bd init --prefix <repo>` run as a standalone tracker (§9.1 #11).
6. Deploy pipeline, logging, ESLint, project-truth/secrets split conform to §9.1 #1–#8.
7. Applicable §9.4 tools wired up, or explicitly deferred with a stated trigger.
8. Authority-order / divergences note in the repo's own `CLAUDE.md` (§9.1 #14).

**`NUUTS-Shell` is the reference implementation feature repos copy their mechanism from** — its
`manage-deployments.js` configuration, its `.envrc` shape, its `CLAUDE.md` structure. **GActionSheet
is illustrative only**, and §9.3 names exactly what not to carry across. Where NUUTS-Shell has since
fixed one of those, copy NUUTS-Shell's fixed version.

---

### 9.6 Admin/diagnostic surface — tiering and the reusability test

Every NUUTS repo inherits a standards baseline (§9.1). It should also inherit an
**admin/diagnostic route surface**, for the same reason: five projects (GActionSheet, F3Go30,
NDocs, PracticeMix, RankChoiceVoting) each independently built a route table + an `adminSecret`
gate + a local caller script, and none of the sessions that built them ever flagged the
duplication in the moment. The convergence is structural, not something anyone noticed — which is
the argument for a pre-classified list rather than trusting a future session to spot it.

**Prior art, not a new invention.** `GAS-Core/best-practices/gas-webapp-admin/README.md` already
defines the day-one core five (`version`, `bootstrapSecret`, `setScriptProperties`,
`getScriptProperties`, `getAuthInfo`), and `gas-deployment/RECOMMENDATION-declared-config.md`
already proposes hoisting the gate itself into `libs/LibAdmin` with a declared `ungatedActions`
list. This section records what **tier 2** is, and what admits an item into it.

**NUUTS-Shell already carries the core four.** `NUUTS-Shell/src/Admin.js` implements
`bootstrapSecret`, `setScriptProperties`, `getScriptProperties` and `getAuthInfo` — the last with a
live tokeninfo lookup, so it reports the *granted* scopes rather than the manifest's declared ones.
GActionSheet's own `src/Admin.js` has only the first two and is **deliberately not backfilled**: it
is the Marketplace-integrated add-on and is archived at Phase C.

**The build target is NUUTS-Shell, and that is a testing decision, not just a lifecycle one.**
NUUTS-Shell shares GActionSheet's GCP project but has its own script project, webapp URL,
NUUTS-Dispatch entry point and static pages, and is not registered in the Marketplace add-on SDK.
That is what lets GCP permissions and full end-to-end testing be exercised without driving the
add-on's Google Docs UI — the integration that makes the equivalent GActionSheet testing slow and
flaky. At Phase C the Marketplace references repoint to the new URLs and script project, enabling
the sidebar and UX from the shell. **This is D8's webapp-first strategy** (§6) — see there and
`NUUTS-Shell/knowledge-base/adr/0031-addon-surfaces-thin-adapters-activated-at-phase-c.md` for the
full decision; not restated here.

**Tier A — build now** (4+ projects, platform-generic, no domain noun): `getScriptProperties`
(key names only), `getAuthInfo` (effective user + *granted* OAuth scopes, not the manifest's
declared ones), `deleteScriptProperty`, `listTriggers`/`deleteOrphanedTriggers`, a scoped cache
flush, and a stuck-lock escape hatch. Program-level tracking is epic `gts-tc9k` here; the route-level `[IMP]`/`[TST]` beads live in the
NUUTS-Shell tracker, per the same split §9.2 already uses for `nuuts-rpo`. Additive to
`Admin.js`, which `nuuts-phase6-webapp-split-design.md` confirms stays Shell and untouched by
F1–F9 — so this work does not collide with the extraction sequence.

**This surface is advisory. It gates no phase.** It is worth doing before Phases 4–6 stand up new
repos that would otherwise each re-solve it, but that is a sequencing preference, not a gate, and
nothing here is a precondition for Phase 3's DEV targets.

**Tier B — register, build on second consumer:** the fixture-document clone/seed/rename
*mechanism*; dump-a-platform-object-as-JSON; the observability probe plus the five-way-duplicated
`query_axiom` CLI; the job `run`/`status`/`reset`/`verify` quartet. Registered in `gts-kho4`. The
**single declared deploy-time config-setter slot** is deliberately not a new bead — it is Phase 1's
plugin contract (`nuuts-phase6-webapp-split-design.md` §E(c) point 2), and belongs there.

**Tier C — do not hoist:** anything with a domain noun in its name, a single consumer, or an
explicit `spike_`/throwaway marker.

**The admission test** — first decisive answer wins:

1. **Noun test.** A domain noun in the name (action row, team, tracker, ballot, export folder) →
   feature-local, stop. Only a platform noun (property, trigger, lock, cache, doc, folder, user,
   scope, deployment) → candidate, continue.
2. **Reason vs. mechanism.** Many items have a domain *reason for existing* but a generic
   *mechanism* (`rename_doc_for_test` is a bare `DriveApp.setName`). Hoist the mechanism, keep the
   reason in the feature. If the mechanism cannot be stated without the reason, it is feature-local.
3. **Consumer count.** One consumer → keep local (default Shell when genuinely ambiguous). A
   genuine second consumer in a different feature suite → hoist. This is the same trigger the
   Phase 6 design applies in §D.3/§E(b), and the same one that gated the declined `ADM_` route set.
4. **Read-only?** Read-only introspection hoists cheaply and needs no design debate. A mutating
   route needs its gate class decided before it moves.
5. **Declarable gate?** Not portable unless its gate class (`open` / `adminSecret` / `secret` /
   `testToken`) can be declared rather than hardcoded — which is what `LibAdmin`'s
   `ungatedActions` exists to allow.
6. **Secret hygiene.** Key names and scope strings out; values and tokens never. Enforced by
   convention, not by a framework guarantee — so it is a review item on every new admin route.

*Evidence:* a session-mining pass over GActionSheet, F3Go30, NDocs and PracticeMix transcripts
plus a code-artifact sweep of all five repos, 2026-09-21. F3Static and RankChoiceVoting have no
local session history (RankChoiceVoting has a fully built `webAdmin.js`, so its admin work ran
under a different cwd) — their evidence is code-artifact only.

---

## 10. Housekeeping

- `knowledge-base/staging/suite-composition.md` is a **child** of this plan: it needs a banner
  pointing here, and its stage-8 `module-decision` bead (`gts-ddhb`) should be amended to record D1
  rather than left open re-asking the question. **Done, and the bead is closed** (owner,
  2026-09-22): `gts-ddhb` and its blocker `gts-tygg` were both judged stale and closed together.
  *History worth keeping, because it was repeated:* `gts-ddhb` was twice force-closed by an agent
  over `gts-tygg` while that dependency was still open (2026-09-21, and again 2026-09-22), and
  reopened both times — the first reversal states the override was not authorized. The bead is
  closed now because the **owner** retired the dependency, not because the override was right.
  A resolved decision recorded in a description is still not grounds for an agent to close over an
  open dependency.
- `docs/suite-composition-deployment.md` is a DRAFT with drift checkpoints wired as bead AC lines.
  Its Part B (three module models) is *history* now that D1 is recorded — keep the section, mark the
  choice.
- Neither document is deleted or rewritten by this plan. They are the design; this is the program.
- `knowledge-base/staging/archive/nuuts-refactoring-plan-2026-09-21-history.md` holds every
  superseded decision, rejected option and amendment blockquote this rewrite removed. Consult it
  before reopening any decision in §6.
- The admin/diagnostic surface (§9.6) is a standards-baseline concern, not a phase. Its Tier A work
  (epic `gts-tc9k`) is additive to `src/Admin.js` and independent of the F1–F9 extraction sequence, so
  it can run alongside any phase. Route-level beads live in the NUUTS-Shell tracker; `gts-tc9k` is program-level only.
