# ADR-0034: Cross-document action references are derived from the token link

**Status:** Proposed
**Date:** 2026-09-18
**Relates to:** ADR-0027 rule 9 (`Field: value` continuation lines — the extension point this
ADR's `Ref:`/`Source:` fields use), rule 14 (the token and status-image links are out of scope
of runs — this ADR narrows it), rule 15 (field values carry `{text, runs}`, which is what lets a
field value carry identity in a link), rule 19 (display name in text, identity in the URL — the
pattern rules 6 and 9 below reuse); ADR-0023 (dual-prefix token, one shared `N` namespace);
ADR-0009 (modified-date precedence, suspended by rule 3); ADR-0017 (anonymous chip disclosure —
the floor rule 10 degrades to); ADR-0030 / ADR-0032 (mutations proxy through the WebApp; option
sets live on a WebApp page, not the card); `docs/CONTEXT.md` UC-E (Import, amended by rule 8)

## Context

### What exists

UC-E Import is a **copy with a prose breadcrumb**. A selected action is cloned into the active
doc with a fresh `ACT-N`/`globalId`, and the source row is marked `Forwarded` with a
`[Forward:<doc> AI-<N>]` note appended into its `Action` **text**. `docs/CONTEXT.md` states the
gap outright:

> the import is a copy, not a move — the new row has no recorded link back to the source's
> `globalId`

So the only machine-readable record of the relationship is a substring inside a text column, and
it points forward only.

There is no representation at all for the weaker relationship: *refer to another document's
action without taking ownership of it.* A meeting that needs to acknowledge an action owned
elsewhere has two options today — retype it (creating a second authoritative action for one unit
of work) or mention it in prose (invisible to every surface).

### The case is already occurring, and is already mishandled

Copying an action paragraph from one document into another is an ordinary editing gesture, and
Google Docs preserves the token's hyperlink through the copy. The result is a paragraph that
parses as a valid action, carrying a token link that names the *source* document.

Nothing in the system reads that link. Both scanner paths derive identity from the document
being scanned:

```js
var globalId = docId + '/' + tokenMatch.prefix + '-' + N;   // src/SyncManager.js:1298
globalId:      docId + '/' + curPrefix + '-' + N,           // src/SyncManager.js:2183
```

so the pasted paragraph is minted as a new local action (or, if its `N` collides with a local
one, lands in the existing `isDuplicate` path). The relationship the author expressed by copying
is discarded at the first sync.

### Why the link, and not a new prefix or a new status

Three channels were available to carry reference-ness: a third token prefix (`REF-N:`/`ExtAct-N:`
alongside `ACT`/`AI`), a reserved status value (`(Referenced)`, following `Forwarded`'s
precedent), or the token's existing hyperlink.

The link wins on one property the other two lack: **it already survives the gesture that creates
a reference.** A prefix or a status value has to be *written* by something, which means the
reference does not exist until a sync runs and classifies it — and classification would have
nothing to classify on. The link is present the instant the paste lands, before any code has run.

It also makes chains impossible rather than merely illegal. Copying a referencing paragraph from
B into C carries B's token link, which still names A — so C references A directly. There is no
chain to detect, reject, or resolve transitively.

The cost is that the link becomes load-bearing identity, and one existing code path destroys it.
Rule 5 exists for that.

## Decision

**A floating action whose token hyperlink names a document other than the one the paragraph sits
in is a reference to that document's action, not an action of its own. Reference-ness is computed
from the link on every scan and is never stored.**

The rules below are the parts of that decision, in the style of ADR-0027: they define one thing —
what a cross-document reference *is* and what every surface must do about it — and are numbered so
later amendments can cite them individually.

### 1. The discriminator

A parsed floating action is a **reference** when its token carries a link of the
`_buildChipUrl` shape whose `docId` parameter is not the id of the document being scanned.
Everything else is a **native** action, including a paragraph with no token link at all.

The comparison is on `docId` only. The `ain` parameter names which action in that document; it is
not part of the reference/native test.

### 2. Reference-ness is derived, never stored

No token prefix, no status value, no boolean column records that an action is a reference. The
classification is recomputed from the link on every scan.

Three properties follow, and are the reason for this rule:

- **Chains flatten by construction.** Copying a referencing paragraph propagates the original
  link, so every reference names the original source. Chained references cannot be expressed.
- **There is no stored flag to drift out of sync** with the link that is the actual fact.
- **No change to ADR-0023.** The token prefix set stays `{ACT, AI}` and the shared `N` namespace
  is untouched. No new spelling enters the eight `(ACT|AI)` regex sites across `src/`, `scn/`,
  `tests/helpers/`, and `scripts/`.

### 3. A reference has no ActionSheet row

One unit of work has exactly one authoritative row: the source's. A referencing paragraph
contributes no row, and a sync of the referring document neither creates nor reconciles one for
it.

Consequences that are part of this rule, not separate decisions:

- **Modified-date precedence (ADR-0009) does not apply to a reference.** There are not two
  timestamped sides to compare — there is one row, and the referring paragraph is rendered from
  it. A local edit to a reference's text in the referring document is **discarded** on the next
  sync, not pushed.
- **Nothing double-counts.** Team portal View A, the in-doc tracker table, and archive-eligibility
  all read rows; a reference has none, so a referenced action cannot appear twice in any count.
- **A reference cannot leak into another team's portal scope**, because portal listings are
  row-derived and `assertTeamAccess`-scoped. Cross-team references are therefore *not* specially
  restricted by this ADR: the exposure is the referring document's own content, governed by that
  document's Drive ACLs, which is the same exposure any pasted text has.
- **A sync of the referring document cannot orphan the source's row.** A sync reconciles rows
  whose `docId` is the document being synced; the source's row belongs to a different document
  and is out of scope.

### 4. The scanner reads the token link

Reference classification is a new scanner input, not a filter over existing scanner output. The
scan paths at `src/SyncManager.js:1298` and `:2183` must read the token's link URL and compare its
`docId` before deriving identity, because a reference's `{thisDocId}/{token}` is not an identity
that should exist.

A reference is reported by the scanner as a reference, carrying the source `globalId` parsed out
of the link. It is not reported as a floating action with an unusable identity.

### 5. Flush never rewrites a reference's token link

`_buildFlushRequests` currently stamps the token range with a link built from the item's own
globalId, unconditionally:

```js
var chipUrl = _buildChipUrl(item.globalId);          // src/SyncManager.js:4670
...
range:     { startIndex: insertAt, endIndex: insertAt + 1 + tokenLen },
textStyle: { link: { url: chipUrl } }, fields: 'link'
```

Applied to a reference, this replaces the source `docId` with the local one and the reference
becomes an ordinary local action, **irreversibly** — the link was the only record of the source.
It fires on any flush, including ones the author did not initiate: a status tap from the hover
card, a tracker refresh, an `SR Indent` config change, a Force Refresh.

**A reference's token link is read-only to flush.** Every other part of the paragraph (status
token, assignee rendering, continuation indent, field lines) renders normally.

This is the same failure class the ADR-0023 prefix comment fourteen lines above that call already
guards against — *"Forcing ACT-N here ... would silently mint a NEW globalId on the next scan"* —
extended to the `docId` half of the identity, which has never before held a foreign value.

This rule narrows ADR-0027 rule 14: token links remain out of scope of the `runs` model, but they
are no longer uniformly flush-owned. For a reference, the link is input, not output.

### 6. `Ref:` is rendered output, not the source of truth

On each sync, a referencing paragraph is rendered with a `Ref:` continuation field (ADR-0027
rule 9) naming the source, as a link run (rule 15):

```
ACT-3: @jane@example.com Draft the budget narrative (Open)
    Ref: [Budget Planning · ACT-3](…?cmd=preview&docId=<A>&ain=ACT-3)
```

Display text carries the source document's current name, read from the sheet and refreshed on
every sync. The URL carries `docId` — a document name is neither unique nor stable and cannot
resolve to an identity on its own.

The field is a **projection** of rule 1's classification. Deleting it does not stop the paragraph
being a reference; the token link does that. Its purpose is to make the relationship visible to a
reader who is looking at the document rather than at a card.

`Ref:` and `Source:` (rule 8) are reserved **by value shape, not by name**: they carry system
meaning only when the value is a well-formed action link. A human's `Ref: invoice 12345` does not
parse as one and remains an ordinary team-defined custom field, preserving rule 9's no-allowlist
model.

### 7. Promotion is confirmable, not silent

Rendering a paragraph as a reference is a visible, reversible act: the sync applies rule 6's
formatting and reports what it did. Detected references are surfaced as a list the author can
review, with a per-row action to correct the classification — and the correction *is* rule 8's
adopt, not a separate mechanism.

The same list carries the degenerate cases, which all resolve to the same choice (adopt it, or
remove it): source document deleted, source action closed or archived, and source action absent
from the ActionSheet entirely (the source document was never synced before the copy).

Per ADR-0032, this list is a WebApp-page surface. It is not a CardService card whose contents grow
per case.

### 8. Import is adopt; `Source:` replaces `Ref:` and becomes provenance

Importing a reference converts it to a native action of the referring document:

- A fresh local `ACT-N` token is minted and its link stamped to the local document. The reference
  had no local identity to preserve (rule 3), so this mints identity rather than changing it, and
  nothing can hold an inbound link to a reference.
- `Ref:` is replaced by `Source: [<source doc> · ACT-N](…)`, same link-run shape. It is durable
  provenance and survives indefinitely.
- The source's row becomes `Forwarded`, gains a `Forwarded To:` field naming the new globalId, and
  is marked dirty — replacing the `[Forward:…]` suffix currently written into its `Action` text.
  The suffix remains valid on read.

This amends UC-E rather than replacing it. Today's import (select from a team list, clone into the
active doc) becomes the two-step path run as one gesture: create the reference, then adopt it. Both
land on the same forward machinery (`_forwardActionRowsCore`, gts-ej0z). UC-E's AC2 `Assigned Date`
rule and AC4 re-forward no-op carry over unchanged.

The document is self-describing after this: `Ref:` present → reference; `Source:` present →
adopted; neither → native. No sheet lookup is needed to classify a paragraph.

### 9. The source row records its referrers as a hint

The source's ActionSheet row carries a new `referenced_by` column: the de-duplicated ids of
documents known to reference it, written during the referring document's sync.

- **A new column, not `custom_fields`.** `custom_fields` is document data, parsed from continuation
  lines and rendered back on flush; its invariant is that the column is exactly what the document
  said. A referrer index is system-maintained and must never render into a paragraph. A reserved
  key inside `custom_fields` would round-trip system data into a user's document, and unlike rule
  6's fields it has no value-shape discriminator to degrade to.
- **Document ids, not globalIds.** A referencing paragraph has no globalId of its own (rule 3), and
  the unit of repair is the document — syncing it fixes every reference it contains at once. A
  document referencing the same action twice is one entry.
- **A hint, never authority.** The authoritative fact is the token link in the referring document;
  this column is a cache that will drift when a paragraph or document is deleted or a document is
  copied wholesale. The governing rule: *use it to decide where to look, never to decide whether a
  reference exists.* A stale entry costs one wasted lookup; a missing entry costs nothing beyond
  that document's references being refreshed on its own next sync.

The column is what makes a **reference-only document reachable at all**: the sweep iterates
documents that have rows, and under rule 3 a document containing nothing but references has none.
Without this column such a document would never be reconciled by anything but a manual sync.

Writing to the source's row during the referring document's sync is not a new pattern —
`forward_action_rows` already mutates a row belonging to another document from the importing
document's flow.

### 10. A reference to an unreadable source degrades to metadata

When the caller cannot read the source document, or the source row is absent, the reference
renders and the card displays at ADR-0017's anonymous disclosure level — document name, team,
token, status, never the action text. It does not error, and it does not fall back to whatever
text was last cached in the paragraph.

## Consequences

- **The token hyperlink becomes load-bearing identity.** It was previously decoration — a
  convenience link to the preview page, always regenerable from the paragraph's own position.
  After this ADR it carries information that exists nowhere else, and any code path that writes a
  token link must ask whether it is entitled to. Rule 5 names the one such path today;
  `_insertActionChip` is the other and is unaffected (it only ever creates native actions).
- **Sync gains a write to a row it does not own**, on a path that previously only read cross-doc
  data. Rule 9's column is the only such write, and it is advisory, so a failure to record a
  referrer degrades to the pre-ADR behavior rather than corrupting state.
- **Import's contract widens without its postconditions changing.** UC-E's AC1–AC4 remain true of
  the select-from-list path; rule 8 adds a second entry point into the same machinery.
- **A test obligation precedes the UI work.** Rule 5 is the sharpest rule here: its violation is
  silent, irreversible, and indistinguishable afterward from a legitimately local action. The
  assertion is cheap — flush a referencing paragraph, re-read the token link, assert the `docId`
  is still the source's — and must exist before any surface calls flush on a document that can
  contain references.
- **`docs/CONTEXT.md` gains a use case and an amendment**: UC-F (reference an action owned
  elsewhere) and UC-E amended per rule 8, plus Glossary entries for *reference*, *native action*,
  and *adopt*.
- **The hover card must read the sheet, not the active document.** `_buildPreviewCard` currently
  resolves an action by scanning `DocumentApp.getActiveDocument()`
  (`src/EditorAddonCard.js:365-372`), which structurally cannot resolve a reference whose source
  lives elsewhere. This is a prerequisite, not a follow-on.
- **What this does not do:** it gives the source no control over being referenced, and no
  notification path that reaches a referring document faster than that document's own next sync.
  Rule 9 makes such a path *possible* to build; it does not build one.

### Open questions (Proposed status)

1. **Do references appear in the in-doc tracker table?** Rule 3 excludes them from row-derived
   counts, but the tracker is a reader-facing summary of the document, and a reference is part of
   what the document says. Including them requires the table to render from two sources (rows for
   native actions, the sheet-by-globalId for references) and to mark which is which.
2. **What triggers rule 7's confirmation list?** Every sync that detected a new reference, or only
   an explicit review gesture. The first risks a dialog on a routine sync; the second risks
   references sitting unreviewed indefinitely.
3. **Is `referenced_by` capped?** A widely-referenced action accumulates one id per referring
   document. The practical ceiling (~1,000 ids in a 50,000-character cell) is far above expected
   use, so no eviction policy is proposed — but if one is wanted, the drift tolerance in rule 9
   means oldest-first eviction is safe.
4. **Does a reference's status tap write through to the source?** The card can offer the source's
   status buttons to a caller whose access tier permits editing the source. Rule 3 forbids a local
   status edit from persisting; it does not decide whether the card may edit the source instead.

## Bundled-decision note

This record carries ten rules rather than one sentence. They are parts of a single decision — what
a cross-document reference is — in the same way ADR-0027 carries twenty rules defining a single
thing (the structure of a floating-action item), and for the same stated reason: splitting them
leaves no document that answers the question a reader actually arrives with.

Two rules are closest to being separable, and are called out so a future reader can see they were
considered rather than assumed:

- **Rule 3 (no sheet row)** is a genuine second choice — derived reference-ness is compatible with
  giving references their own rows. It is kept here because rules 6, 8 and 9 are all written
  against it and none of them is expressible without it.
- **Rule 9 (`referenced_by`)** is a storage decision that could stand alone. It is kept here
  because it exists only to repair a gap rule 3 creates, and would be unmotivated on its own.
