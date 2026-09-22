# Security Architecture & Threat Model — GActionSheet (NUUTS Action tool)

**Status:** Draft for review
**Date:** 2026-06-12 (§1/§2/§6 updated 2026-09-10 — gts-wxz1, review-260910.md
stage `route-table` — to document ADR-0021's verified-portal identity boundary,
which this document predated and omitted entirely)
**Scope:** Identity/execution model, trust boundaries, authentication, the
service-account direction for release, account taxonomy, and a threat model with
current findings. Decision records that follow from this document are tracked
separately (see §9).

This document is **intent + analysis**. It does not change code. Concrete
remediations are listed in §8 and §9 for separate execution.

---

## 1. Execution identity model (the governing fact)

Apps Script runs the two halves of this tool under **different identities**, and
every other security decision follows from that split.

| Surface | Runs as | Mechanism | Notes |
|---------|---------|-----------|-------|
| **Add-on** — homepage card, `@`-menu create-action, link preview, sidebar acts | **The invoking end user** | Workspace Add-on triggers always execute as the active user | Cannot be forced to a service identity. `Session.getEffectiveUser()` == `getActiveUser()` here. |
| **Central sync / write-back** — `doPost` routes, `syncDocument` → WebApp proxy | **The deployer** | WebApp deployed `executeAs: USER_DEPLOYING` (appsscript.json:29) | Stable shared identity. `eu` = deployer, `au` = caller. |
| **Verified-portal caller** — the external team-portal frontend's `verify_and_resolve_access`, `list_team_actions`, `list_my_teams`, `team_sync_document`, `get_document_actions`, `team_edit_action`, `team_patch_status` routes (ADR-0021, gts-79dw.4.x) | **No local identity** | A signed NUUC-Dispatch HMAC assertion, verified by `_verifySignedAssertion`/`src/AccessControl.js` on every call; the caller's Drive/Directory-derived access tier is then re-resolved fresh each request | Added 2026-09-10 (gts-wxz1, discovered by `apt-oracle` staging plan stage 7 / gts-blia AC4). Bypasses `WEBAPP_SECRET` **by design** — the signed assertion IS the authentication, not a gap in Boundary 1. `eu`/`au` are not meaningful here (no `_getIdentity()` call); the verified email inside the assertion is the caller's identity of record. Gate declared as `WEBAPP_ROUTE_TABLE`'s `'signedAssertion'` class (gts-8v8w, `src/WebApp.js`). |
| **GC Format configurator-page caller** — `gc_format_document`/`gc_format_get_context` routes reached from the verified team portal's new `gcformat.html` page, opened via a thin `doGet ?cmd=gcformat_config` landing page (ADR-0032, gts-atpv.14) | **No local identity** | Same signed NUUC-Dispatch HMAC assertion + `_resolveIdentityAndAccessTier`/`_authorizeDocWrite` (R3b) as the verified-portal caller row above — teamId resolved server-side from `DocData` via `_readDocDataRow`, never trusted from the client. `gc_format_document` is dual-gated (`'secretOrSignedAssertion'`, `WEBAPP_ROUTE_TABLE`): the add-on's own "Re-apply (GC)" proxy call carries `WEBAPP_SECRET` instead (ADR-0030's existing trust level — the add-on already ran as the authenticated end user); only the browser-page path carries `assertion`. | Implemented 2026-09-13 (gts-atpv.14). The picker UI itself is NOT served by GAS `doGet` — ADR-0021 already established GIS's sign-in widget cannot run inside an HtmlService page (rotating `*.googleusercontent.com` sandbox origin can't be an Authorized JS origin), so the actual identity-gated form lives on the external verified-team-portal (GitHub Pages), reusing its existing GIS+assertion machinery; the `doGet` page is a thin, non-disclosing landing link only. `gc_format_get_saved_operations` (WEBAPP_SECRET-gated, add-on-proxy only) is a separate, lower-privilege read route backing "Re-apply (GC)" — it returns only the doc's own previously-saved operation list, never document content. |

The add-on (user context) hands work to the WebApp (deployer context) over
`UrlFetchApp` + a shared secret. **That handoff is a deliberate privilege
transition**: a least-privilege user action is escalated to the shared service
identity that owns the ActionSheet. The user can write to a Doc they already have;
the *sheet* write is performed by the deployer identity on their behalf.

`_getIdentity()` (WebApp.js:25) records both identities on every request, so any
write can be attributed to the human caller even though it executed as the deployer.

### Why this matters for testing fidelity

Today the **deployer and the primary full-access test account are the same person**
(`sdonaldson@`). That conflation hides a bug class: code that leans on *deployer*
privilege instead of the *caller's* own access would pass silently, because the
caller happens to be the deployer. A non-deployer full-access test account exercises
the real production property — the add-on acts with the *user's* authority, not the
service's. See §5.

---

## 2. Trust boundaries

```
   ┌─────────────────────────────────────────────────────────────┐
   │ Internet (ANYONE_ANONYMOUS)                                   │
   │                                                               │
   │   any client ──POST──► /exec doPost ──┬────────────────────┐  │
   └───────────────────────────────────────┼────────────────────┼──┘
                                            │  ◄── BOUNDARY 1     │  ◄── BOUNDARY 3
                                            │      app auth       │      signed assertion
                                            ▼                     ▼
   ┌───────────────────────────────────────────┐   ┌─────────────────────────────────┐
   │ WebApp (executeAs DEPLOYER)                 │   │ WebApp (executeAs DEPLOYER)      │
   │   • WEBAPP_SECRET gate (production routes)  │   │   • _verifySignedAssertion       │
   │   • TEST_TOKEN gate (test-support routes)   │   │     (AccessControl.js) — the     │
   │   • assertTeamAccess() ◄── BOUNDARY 2:      │   │     assertion IS the auth,       │
   │     per-team data access                    │   │     not a WEBAPP_SECRET gap      │
   │                                              │   │   • access tier re-resolved      │
   │   reads/writes ActionSheet (deployer-owned) │   │     fresh per call (ADR-0021)    │
   │   reads team folders via DriveApp           │   │                                   │
   │   (deployer's Drive view)                   │   │   verify_and_resolve_access,      │
   └───────────────────────────────────────────┘   │   list_team_actions, list_my_teams,│
                    ▲                                │   team_sync_document,             │
                    │  UrlFetchApp + Bearer + secret  │   get_document_actions,           │
                    │                                 │   team_edit_action,               │
   ┌────────────────┴────────────────────────────┐   │   team_patch_status               │
   │ Add-on (executeAs END USER)                   │   └─────────────────────────────────┘
   │   • runs in the user's Docs context, user's   │                    ▲
   │     OAuth grant                                │                    │  HTTPS + signed HMAC
   │   • writes chips into Docs the user can        │                    │  assertion (NUUC-Dispatch)
   │     already edit                               │                    │
   └───────────────────────────────────────────────┘   ┌────────────────┴────────────────┐
                                                          │ Verified team-portal frontend    │
                                                          │   • no local Google identity —   │
                                                          │     the assertion itself carries │
                                                          │     the caller's verified email  │
                                                          └───────────────────────────────────┘
```

- **Boundary 1 (app authentication):** the `/exec` endpoint is
  `ANYONE_ANONYMOUS` (appsscript.json:28), so GAS performs no identity check before
  `doPost`. Authentication is entirely application-level: `WEBAPP_SECRET` for
  production routes, `TEST_TOKEN` for test-support routes. **The secret is the only
  thing standing between the internet and the sync logic.**
- **Boundary 2 (data-access authorization):** `assertTeamAccess(teamId, ss)`
  (SyncManager.js:872) probes `DriveApp.getFolderById` in the *executing* identity
  and throws `TeamNotFound` / `TeamAccessDenied` rather than returning partial data.
  This is the per-team confidentiality control for filtered reads (Import/Notify).
  The team-page access-tier resolution behind this boundary reads **cached input
  facts** (group grants on a resource, an identity's group memberships) rather than
  querying Drive/Directory on every call; the verdict itself is never cached and the
  signed identity assertion is re-verified per call. This adds a bounded staleness
  window inside Boundary 2 — see A7 / F7.
- **Boundary 3 (signed-assertion authentication) — added 2026-09-10, ADR-0021.** A
  third route class (`verify_and_resolve_access`, `list_team_actions`, `list_my_teams`,
  `team_sync_document`, `get_document_actions`, `team_edit_action`, `team_patch_status`)
  bypasses Boundary 1 (`WEBAPP_SECRET`/`TEST_TOKEN`) **by design**: the caller is the
  external, GIS-verified team-portal frontend, which holds neither internal credential
  and shouldn't. `_verifySignedAssertion` (`src/AccessControl.js`) validates a signed
  NUUC-Dispatch HMAC assertion instead — the assertion's own signature IS the
  authentication, checked fresh on every call, same discipline as Boundary 2's
  re-verified-per-call tier. Declared as data in `WEBAPP_ROUTE_TABLE`'s `'signedAssertion'`
  gate class (gts-8v8w, `src/WebApp.js`, review-260910.md stage `route-table`) rather
  than left as an undocumented dispatcher bypass — see F8 below for the residual risk
  this boundary carries that Boundaries 1/2 do not (the shared HMAC secret itself).

---

## 3. Authentication layers (as built)

Three independent mechanisms, by route class:

1. **GAS HTTP gate (Bearer token)** — Layer 1 of ADR-0012. `UrlFetchApp` callers
   attach `Authorization: Bearer ScriptApp.getOAuthToken()` unconditionally. On
   `ANYONE_ANONYMOUS` it is accepted but not required; it exists so the same call
   site works against `/dev` and `/exec ANYONE` without change.
2. **`WEBAPP_SECRET` (application secret)** — Layer 2 of ADR-0012. Checked in
   `doPost` (WebApp.js:146) before any production handler. Stored in Script
   Properties, never in source.
3. **`TEST_TOKEN` (per-deployment, expiring)** — `_checkTestToken` (TestWebApp.js).
   A UUID minted by `pnpm run deploy:test`, expiring after a fixed window, gating the
   test-support/fixture routes so the Python harness can drive GAS without a browser.

The **`probe` action bypasses both gates by design** (WebApp.js:100) but is inert in
production: `PROBE_ENABLED = false` (PROBE.js:14).

---

## 4. Release identity: dedicated service (robot) account

### Decision direction

GAS has **no true service-account runtime identity**. The two viable patterns:

- **(A) Dedicated Workspace *user* (robot) account** — e.g.
  `nuuts.service@northlakeuu.org` — owns the script, the ActionSheet, and the
  deployments, and is the `USER_DEPLOYING` identity. *Recommended.*
- **(B) GCP service account + domain-wide delegation** — only required to write to
  *arbitrary* users' Docs without their interactive consent. Not needed here: add-on
  writes happen in the user's own context, and central writes target one sheet the
  robot owns. DWD carries a much larger blast radius and a Workspace-admin grant.

**Recommendation: Pattern A — `nuuts.service@` for production.** It decouples the
tool from any individual (continuity / bus-factor), shrinks the blast radius of the
`executeAs` identity to only what the robot is explicitly granted, and makes
Drive/Docs audit logs attribute all automated writes to a single distinguishable
actor.

### Obligations that come with Pattern A

- Transfer ownership of the script project, the ActionSheet, and the WebApp
  deployment to the robot account **before** release.
- The robot is granted **Reader/Editor only on the team folders + the ActionSheet** —
  nothing else. Its Drive footprint *is* the blast radius of a leaked `WEBAPP_SECRET`.
- Credentials (the robot's password + recovery + any clasp login) are held as a
  managed secret, not on a personal device.

---

## 5. Account taxonomy

Three **orthogonal roles**. Dev conflates the first two onto one human; production
separates all three.

| Role | Purpose | Dev (now) | Production (target) | Auth artifact |
|------|---------|-----------|---------------------|---------------|
| **Service / deployer** | Owns project + sheet; WebApp `executeAs`; runs privileged writes; clasp/deploy | `sdonaldson@` | `nuuts.service@` | clasp creds + deployer browser session |
| **Primary end user** | Full team access; exercises happy-path add-on/UI as a *non-deployer* | *(conflated with deployer today)* | `test.u1@northlakeuu.org` | `.auth/test.u1.json` |
| **Restricted end user** | Partial access; exercises the access-denial path (`TeamAccessDenied`) | `sanctuary@` | `test.u2@northlakeuu.org` | `.auth/test.u2.json` |

Renames that follow from this taxonomy (for separate execution):

- `.auth/user.json`  → `.auth/sdonaldson.json` (dev deployer session; prod successor `nuuts.service@`)
- `.auth/user2.json` → `.auth/test.u2.json` (restricted; replaces `sanctuary@`)
- **new** `.auth/test.u1.json` (primary full-access, non-deployer)
- `.auth/user1.json` — stale; delete after confirmation.

Test selection stays via `PROBE_AUTH_STATE` (default = primary). `.auth/` is
git-ignored (.gitignore); the mapping is documented in a committed `.auth/README.md`.

---

## 6. Assets & threat model

| # | Asset | Threat | Current control | Residual risk |
|---|-------|--------|-----------------|---------------|
| A1 | ActionSheet contents (all teams' actions, assignees, emails) | Unauthorized read/write via `/exec` | `WEBAPP_SECRET` (prod routes); `executeAs` deployer owns sheet | **High if secret weak/leaked** — see F1, F2 |
| A2 | Per-team confidentiality (one team reading another's actions) | Cross-team data leak in filtered reads | `assertTeamAccess` throws, never partial | Depends on every read path calling it (F4) |
| A3 | Test-support routes operating on production data | Anonymous caller invokes fixture/seed/read routes | `TEST_TOKEN`, expiring, per-deploy | **F3: two read routes are not token-gated** |
| A4 | `WEBAPP_SECRET` itself | Disclosure (repo, logs, client payloads) | Script Properties only; not in source | Test value is `"1234"` (F1) |
| A5 | OAuth scope grant (what a consenting user authorizes) | Over-broad scope → larger consent + larger compromise surface | — | Broad scope set (F5) |
| A6 | Deployer identity continuity | Tool tied to a departing individual | — | Addressed by §4 robot account (F6) |
| A7 | Cached access-resolution input facts (resourceId → group permissions; email → group memberships) | Stale group-membership/permission facts allow continued access after a revocation | 900s (15 min) TTL; `flush_access_cache` route (`WEBAPP_SECRET`-gated); auto-bust of the affected resource in the seed route. Verdicts are never cached — tier is recomputed and the signed assertion re-verified on every call | Up to 15 min stale-access window after revocation — **accepted risk, F7** |
| A8 | The Boundary 3 HMAC signing secret (Script Property keyed by `header.kid`, `src/AccessControl.js`) | Disclosure lets a caller forge a signed assertion for any `sub`/`email`, bypassing Boundary 3 entirely | Never logged (verifier obligation, `_verifySignedAssertion`'s own docstring); constant-time signature compare (`_assertionConstantTimeEquals`); keyed by `kid` so rotation is a new Script Property, not an in-place secret swap; `exp` bounds a compromised-but-undetected assertion's usable window | **F8 — no documented rotation *procedure* (the mechanism supports it; nobody has written the runbook), and no documented alerting on a `_verifySignedAssertion` failure spike that would signal a forgery attempt in progress** |

### Findings

- **F1 — Production `WEBAPP_SECRET` strength.** `local.settings.json` carries
  `"webappSecret": "1234"` for test. Production must use a high-entropy,
  rotatable value in Script Properties. On `ANYONE_ANONYMOUS`, this secret is the
  sole app-auth boundary (§2, Boundary 1). **Blocker for release.**
- **F2 — `ANYONE_ANONYMOUS` exposure.** Any internet client can reach `doPost`.
  Acceptable *only* because Layer 2 is strong and confidential. If the org permits
  it, an `ANYONE` (Google-account-required) `/exec` would add defense in depth — but
  it would block the Node test path, so it must be a prod-only deployment setting,
  not a code change. Re-evaluate at release.
- **F3 — Unauthenticated production reads. RESOLVED 2026-09-10 (gts-u8eg, stage
  `auth-gate-close`).** `verify_action_rows` and `verify_chip_integrity`'s dispatch
  now requires `payload.testToken` truthy before matching, and both handlers call
  `_checkTestToken` (`verify_action_rows`'s check is conditional on a testToken
  actually being present, since it is also reachable via the add-on's
  `WEBAPP_SECRET`-gated path — see `WEBAPP_ROUTE_TABLE`'s `'testTokenOrSecret'`
  gate class, gts-8v8w). Coverage: `tests/test_auth_gate_verify_routes.py`.
  *(Original finding, for record: both routes previously dispatched before the
  `WEBAPP_SECRET` gate with no `_checkTestToken` call, letting an anonymous caller
  supplying a `docId` read that document's action rows and chip-integrity data.)*
- **F4 — `assertTeamAccess` coverage.** The control is sound but only as good as its
  call-site coverage. Every team-scoped read path (Import/Notify, EPIC-D/E) must
  route through it; this should be asserted by the access-filter journey
  (`J-ACCESS-FILTER`) rather than assumed.
- **F5 — OAuth scope breadth.** The manifest requests `drive` (full),
  `documents`, `spreadsheets`, `directory.readonly`, `contacts.readonly`, plus
  identity scopes (appsscript.json:6–17). `drive` (full) is broad; if folder access
  is only ever by ID, `drive.file` or a narrower scope may suffice for some paths.
  Audit each scope against actual API calls before public listing — every scope is
  consent surface and compromise surface.
- **F6 — Identity continuity.** Covered by the §4 robot-account direction; tracked
  as a release prerequisite, not a code defect.
- **F7 — Cross-request caching of access-resolution inputs.** *(Accepted risk —
  reviewed and accepted by Stuart Donaldson, project owner, 2026-09-01; raised by
  gts-l2h7 as the "R8-TENSION" merge-gate item. Not an open blocker.)*
  Access-tier resolution caches its **input facts** in `CacheService` for 900s
  (`_ACCESS_CACHE_TTL_SECONDS`, SPIKE.js): `resourceId` → the
  `Drive.Permissions.list` group grants on that resource, and `email` → that
  identity's group memberships from `Groups.list`/`Members.get`. The consequence
  is that an admin who revokes a group membership or a folder grant may see the
  revoked identity continue to resolve to its old tier for up to 15 minutes.
  What is **not** cached is what bounds this: no resolved tier, `folderTiers`,
  resolution method, or per-caller verdict is ever stored, and the signed identity
  assertion is re-verified on every call before any cache is consulted — so the
  tier is recomputed from scratch each request, from facts that may be up to one
  TTL old. That is the same staleness class as Google's own Drive/Directory
  propagation delay, and materially weaker than caching "email X = EDIT".
  Mitigations already built: (a) the 15-min TTL bounds the window with no operator
  action; (b) a `WEBAPP_SECRET`-gated `flush_access_cache` route (WebApp.js) drops
  every cached fact on demand, so an admin who has just changed sharing or
  membership can collapse the window to zero; (c) the access-seed route busts the
  cache for the resource it mutates. Cache reads fail closed — a read or parse
  failure is a miss and forces a live lookup, never a grant — and identity-side
  keys are namespaced by the verified email. The tradeoff was accepted for the
  team-page latency win (serial Admin Directory round-trips dominated a ~16s page
  load); revisit if the tool is ever extended to hold data where a 15-minute
  revocation lag is unacceptable.
- **F8 — Boundary 3 (signed-assertion) secret rotation and forgery detection.**
  *(Added 2026-09-10, gts-wxz1, review-260910.md stage `route-table`.)* The HMAC
  secret backing `_verifySignedAssertion` (`src/AccessControl.js`) is well-handled
  mechanically — never logged, constant-time-compared, keyed by `kid` so a NEW
  secret can be introduced under a new `kid` without invalidating in-flight
  assertions signed under the old one — but two operational gaps remain: (1) no
  written rotation *procedure* exists (who mints a new `kid`, on what cadence, how
  the old one is retired); (2) no alerting exists on a spike of
  `_verifySignedAssertion` returning `verified:false`, which is exactly the
  signal a forgery attempt (or a stale/rotated NUUC-Dispatch-side secret) would
  produce. Neither is a code defect — both are runbook/observability gaps. Not a
  release blocker (Boundary 3 is not yet the sole gate on any write more
  sensitive than the write paths Boundary 1 already protects), but should be
  closed before this boundary is trusted for anything Boundary 1/2 don't already
  cover independently.

---

## 7. Defense-in-depth principles (retain through release)

- **Keep `assertTeamAccess` enforced even in service context.** Service privilege
  must never let a malformed request cross a team boundary. The authz check runs in
  the executing identity (the deployer/robot's Drive view) — confirm the robot's
  folder grants match exactly the intended team scope, no more.
- **Secret is a boundary, not a convenience.** Treat `WEBAPP_SECRET` rotation as an
  operational procedure; never log it, never echo it in responses, never commit it.
- **Least privilege at every layer:** narrowest OAuth scopes, narrowest robot Drive
  grants, expiring test tokens, probes disabled in prod.
- **Cache facts, never verdicts.** Any performance cache in the authorization path
  may hold the *inputs* to a decision (group grants, group memberships) but never a
  resolved tier, method, or per-caller verdict; the signed assertion is re-verified
  and the tier recomputed on every call. Every such cache carries a bounded TTL and
  an explicit operator flush. See A7 / F7.

---

## 8. Pre-release hardening checklist

- [ ] F1 — Generate high-entropy production `WEBAPP_SECRET`; store in Script
      Properties; document rotation in OPERATIONS.md.
- [x] F3 — Gate `verify_action_rows` + `verify_chip_integrity` behind
      `_checkTestToken`. **Done 2026-09-10, gts-u8eg.**
- [ ] F5 — Audit OAuth scopes against actual call sites; drop or narrow unused/broad
      scopes.
- [ ] F6 — Provision `nuuts.service@`; transfer script, ActionSheet, and deployment
      ownership; grant Drive access to team folders + sheet only.
- [ ] F2 — Decide `ANYONE` vs `ANYONE_ANONYMOUS` for the production `/exec`
      deployment with the org admin.
- [ ] Confirm `PROBE_ENABLED = false` in the production build.
- [ ] F8 — Write a Boundary 3 HMAC secret rotation procedure and add alerting on
      a `_verifySignedAssertion` failure-rate spike.

*(F7 — cross-request caching of access-resolution inputs — is not a checklist item:
reviewed and accepted as a risk by the project owner on 2026-09-01. No pre-release
action is pending. Note for OPERATIONS: after revoking a group membership or folder
grant, call the `flush_access_cache` route to drop the 15-minute window immediately.)*

---

## 9. Decisions to record separately

The smaller-model follow-up session should:

1. Draft an ADR for the **identity & service-account model** (the user/service
   execution split + the `nuuts.service@` robot-account direction). Successor /
   relationship to ADR-0007 (single-script dual-deployment) and ADR-0012
   (two-layer auth) should be stated, not duplicated.
2. Execute the §5 `.auth/` renames + new `test.u1`/`test.u2` artifacts and update
   all references (Python, JS, `package.json`, OPERATIONS.md, staging journey docs).
3. Add `.auth/README.md` (committed) describing the account roles per §5.
4. Update OPERATIONS.md §Test Accounts to reflect the three-role taxonomy and the
   permission scenarios.
5. File findings F1–F5 as tracked issues (bd) with the release-blocker ones flagged.
```
