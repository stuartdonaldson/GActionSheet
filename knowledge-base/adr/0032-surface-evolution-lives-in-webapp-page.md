# ADR-0032: Add-on surface evolution lives in the WebApp page, not the manifest

**Status:** Accepted
**Date:** 2026-09-13
**Extends:** ADR-0030 (Add-on entry points execute via the Web App proxy, not the
Marketplace-pinned binding) — that ADR's proxy decision stands unchanged; this ADR
answers the question its Consequences section left open. Does not supersede.
**Relates to:** ADR-0012 (Web App two-layer auth model), ADR-0021 (verified team
portal as the single verified-identity surface — the pattern this ADR reuses),
gts-atpv (epic), gts-atpv.14 (implementing bead), `docs/security-architecture.md`.

## Context

ADR-0030 fixed the incident class where add-on-bound code (menus, cards) ran stale
against the Marketplace SDK's pinned deployment version by moving state-mutating
logic behind a WebApp proxy call. Its Consequences section named what *doesn't*
move — what still legitimately rides the Marketplace pin and must still get a
manual Application Configuration bump when it changes:

> "menu item labels/registration, `addOns.docs` manifest shape (trigger names, card
> structure), and anything CardService-rendered without a mutation behind it. That
> surface should still get bumped when it changes."

gts-atpv (GC Format) needs a way for a user to select which formatting operations
to run against a document — a growing, user-facing option set. Two shapes were
available for that selection surface: a CardService checkbox card, or a WebApp
page. This ADR decides between them, because the choice determines whether every
future formatting capability costs a Marketplace Application Configuration bump
or not — exactly the growth axis ADR-0030 flagged as still Marketplace-pinned.

## Decision

**Surface evolution — the set of formatting operations a user can choose from —
lives in a WebApp-served configurator page (`doGet`), not in the manifest or in
CardService card structure.**

The manifest (`appsscript.json` `addOns.docs`) carries two permanent, thin menu
entries per surface — "Format (GC)…" (opens the configurator page) and "Re-apply
(GC)" (re-runs the document's last saved selection, no page) — and is then closed
to further change for this capability. Every future formatting capability is added
as a new entry in the route's `operations` enum plus a control on the WebApp page,
never as a new menu item or a new CardService widget.

### Why a CardService checkbox does not escape the pin (reproducing ADR-0030's reasoning)

ADR-0030 drew the line at *mutation*: logic that mutates state must proxy through
the WebApp; logic that only renders (menu registration, card construction) can
stay add-on-bound because it has no correctness risk from running stale, only a
presentation-lag risk. A checkbox-list CardService card sits on the wrong side of
a narrower, second question this ADR adds: not "does it mutate," but "does its
*option set* need to change without a deploy that requires a manual pointer bump."
Card construction — including a checkbox list's items — is add-on-bound code
running at the Marketplace-pinned version. Adding one new checkbox is a card
*structure* change under ADR-0030's own boundary, which means it costs the same
manual Application Configuration bump as a new menu item — the exact pointer whose
silent staleness caused the ADR-0030 incident. A card-based configurator would
therefore take on CardService UI complexity and its own test burden while buying
nothing on registration churn: the thing gts-atpv actually needs (cheap, frequent
addition of new operations) stays exactly as expensive as it is today. Only a
WebApp page, served fresh on every `doGet` from the `clasp`-repointed,
over-the-wire-verified deployment, actually escapes the pin: its content reflects
whatever operations exist in the current TEST-WEB-APP/PROD-WEB-APP revision with
no Marketplace-side pointer to forget.

## Consequences

- **A document mutation becomes reachable by verified identity rather than by
  `WEBAPP_SECRET`.** The configurator page runs in a browser, so `WEBAPP_SECRET`
  cannot gate it (a browser-held secret is not a secret). This is a real change to
  ADR-0012's two-layer model's *reach* — not a new credential, but a new caller
  class for an existing gate, alongside the verified-portal caller class ADR-0021
  already added. The implementation must reuse the verified-team-portal path
  (`_authorizeDocWrite`, R3b re-verification per document — already built and
  tested via `team_edit_action`/`team_patch_status`, `src/TeamActionWrite.js`), not
  mint a new identity mechanism. It must **not** mint a doc-id-in-URL capability
  token: a capability URL leaks through browser history and referrers, which is
  precisely the anonymous/guessable-identifier risk ADR-0021 already rejected for
  chip links (`globalId` is forwardable/guessable — F3-class — insufficient to
  authorize edits).
- **An extra step and a context switch out of the document** to reach the
  configurator page, mitigated by the second permanent menu entry ("Re-apply
  (GC)") re-applying a saved selection with no page round trip.
- **User-selectable operation subsets create a provenance requirement.** Because
  two people can run different operation sets against the same document and both
  call it "formatted," a formatted document needs a record of *which operations
  ran* — this is not optional bookkeeping, it is what makes "the document is
  formatted" a well-defined claim once the operation set is no longer fixed.
- **`docs/security-architecture.md` gains the new caller class.** The
  configurator-page caller must be added to the identity-model table (§1) and the
  trust-boundary diagram (§2) alongside the existing verified-portal caller row —
  carried by gts-atpv.14, which implements the auth wiring this ADR specifies.
- **The manifest is closed for this capability going forward.** After gts-atpv.14
  ships, no future formatting operation should require touching `addOns.docs` or
  any CardService card structure — that is the bead's stated success condition,
  and a regression back to a card-based or menu-per-operation design would reopen
  exactly the Marketplace-pin churn this ADR closes off.

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| CardService checkbox-list configurator card | Card structure is add-on-bound, Marketplace-pinned code (ADR-0030); each new checkbox is a card-structure change requiring the same manual Application Configuration bump as a new menu item. Buys nothing on registration churn while adding CardService UI complexity and test cost. |
| Doc-id-in-URL capability token for the configurator page's auth | Leaks through browser history and referrers; same class of risk ADR-0021 already rejected for anonymous chip-link edit access. |
| A new OAuth/identity mechanism specific to this page | Unnecessary — the verified-team-portal path (`_authorizeDocWrite`, R3b) already exists, is tested, and generalizes directly to a second identity-gated write surface. |
