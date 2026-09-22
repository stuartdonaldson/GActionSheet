# ADR-0033: A People roster resolves names to addresses, outside the grammar

**Status:** Proposed
**Date:** 2026-09-15
**Relates to:** ADR-0027 rule 18 (the `rosterName` production this ADR's resolver serves —
that ADR owns the grammar, this one owns the lookup), ADR-0027 rule 19 (display-name
precedence, which reads this roster's `Name` column), `src/ContractSchema.js`
(`sheetConfig`, `sheetTeamData`), docs/CONTEXT.md §Action Format

## Context

ADR-0027 rule 18 admits a bare name or alias as an assignee spelling — `Diane D. will book
the room` assigns Diane. That production is only meaningful if something maps `Diane D.` to
an address. Nothing in the system does today: an assignee is self-identifying (a PERSON chip
carries its email; a bare email *is* one), so no name table has ever been needed.

Two things make this more than a lookup table.

**It is the first context-dependent element of the grammar.** A chip and an email parse the
same regardless of any other state. A name parses as an assignee only because a different
sheet says so, which means editing that sheet changes how existing documents parse on the
next sync. That is intended — it is how a team retroactively upgrades prose minutes into
tracked assignments — but it makes the roster's contents a parsing input, not merely
reference data.

**Its failure mode is ambiguity, and ambiguity here is not resolvable at parse time.** This
team already has two people called Diane (DeWitt and Slota) and disambiguates them verbally
in meetings. The parser has no equivalent of looking across the room. Separately, common
given names collide with English verbs — `Mark the invoice as paid`, `Bill the client` — and
that collision is with the language, not with another roster row, so no uniqueness constraint
over the table can detect it.

`sheetConfig` is `['Key', 'Value']` (`src/ContractSchema.js:51`). A roster is inherently
multi-row and hand-maintained, so it is a tab, not a Config row.

## Decision

**A `People` tab is the single authority mapping display names and aliases to email
addresses, and resolution against it is a pure function invoked by the parser, not a rule
inside the grammar.**

### 1. Schema

`sheetPeople`, headers `['Email', 'Name', 'Aliases']`:

| Column | Role |
|--------|------|
| `Email` | **Identity.** The canonical identifier. Once a name resolves, the address is the only thing carried forward; nothing downstream re-derives a person from their name. |
| `Name` | **Display text**, not legal identity. The form the team actually uses, chosen to be unambiguous on its own — `Diane D.`, not `Diane`. This is what ADR-0027 rule 19 writes as the `mailto:` link text. |
| `Aliases` | Comma-separated alternate spellings. The person's fuller or more formal name (`Diane DeWitt`) belongs here, not in `Name`. |

`Name` and every entry in `Aliases` are matchable; they differ only in that `Name` is what
gets written back.

### 2. Resolution is a pure function

`resolvePeople(text, roster) -> { matches: [{email, name}], consumed: int } | null`

It takes the text following `token` and returns the matched assignees plus how many
characters they occupied, or `null` for no match. It reads no document, no sheet row, and no
global state beyond the roster it is handed. Matching is case-insensitive.

The parser owns *where* this is called (ADR-0027 rule 18's left-to-right, longest-match,
repeat-until-failure walk); this function owns only *whether a given prefix names people*.
Keeping the two apart is what makes the ambiguity rules below testable in isolation —
input string plus roster in, resolved set out, no live backend.

### 3. An ambiguous alias is a roster defect, not a parse-time choice

If a name or alias resolves to more than one person, the match is **refused**: the parse
returns `null`, the text remains action body, and a `sync.warn` names the alias and the
competing addresses. The parser never guesses, and never picks the first row.

This follows from the grammar's all-or-nothing rule (ADR-0027 rule 18): a wrong assignment
reads as correct and is therefore worse than no assignment.

### 4. The curation rule is the primary control

**If you would have to clarify it out loud in a meeting, do not register it as an alias.**

One test covers both collision classes. `Diane` is not registered for either Diane, because
the team already says "Diane D." when both are present. `Mark` is not registered for Mark
Johnson, because "Mark the invoice" is a sentence — his aliases are `Mark J.`, `MarkJ`, `MJ`,
none of which collide with anything.

The consequence is deliberate and worth stating plainly: the most natural alias is often the
one that must be withheld, and the feature then quietly does not fire for that person. That
is the correct trade. An unmade assignment is visible by absence; a rewritten sentence in
someone's minutes is not, and ADR-0027 rule 19 means a false match *edits the document*.

### 5. Validation runs on the roster, and on new arrivals especially

Steady-state curation is not sufficient, because the ambiguity can arrive later. Diane DeWitt
is registered with alias `Diane` while she is the only Diane; Diane Slota joins two years
later; `Diane` is now ambiguous, and every document that says "Diane" had been resolving to
DeWitt.

The `onEdit` hook on the `People` tab, and the periodic scan, therefore both check:

- **On a new person added:** the new `Name` and every new alias against *all existing*
  entries. The report must name which existing aliases the arrival just invalidated — the
  defect is in the old row, and only the new row's author is in a position to notice.
- **Single-token aliases** against an English verb/stopword list, warning that the entry will
  mis-parse action text. This is advisory: it cannot be a hard block, because a real person
  may genuinely be called Bill.
- **Duplicate `Email`** rows, which would make identity itself ambiguous.

### 6. Roster edits reparse the corpus, by design

Adding a person promotes matching prose to assignments on the next sync; removing one demotes
existing assignments back to prose, and the name returns to the head of the action text. Both
are intended. Because a single roster edit can move many rows, the edit should report its
blast radius rather than let it be discovered later.

## Consequences

**Positive:**

- The grammar stays free of lookup semantics. ADR-0027 rule 18 can be read and tested without
  knowing anything about the roster beyond "some function says whether this prefix names
  people."
- The resolver is a specifiable oracle — `(input string, roster)` in, `(emails, name,
  consumed)` out — so it is testable as a table with no live backend, and is therefore a
  test-first candidate under this project's oracle-ordering rule rather than a Slice.
- Minutes can be typed the way they are already spoken. The system mirrors the team's existing
  verbal disambiguation protocol instead of imposing a second, separate one.
- Email-as-identity means an alias change, a marriage, or a preferred-name change never
  rewrites history — stored rows carry addresses.

**Negative / tradeoffs:**

- A parsing input now lives in a user-editable sheet with no review gate. A careless alias
  edit changes how every document parses, and the change is invisible until the next sync.
- The curation rule lives in a human's head. Section 4 is a judgment call the `onEdit` lint
  can only partially mechanize — the verb list catches `Mark` and `Bill`, but not a name that
  is ambiguous for a reason specific to this team's prose.
- The roster is per-spreadsheet. A person appearing across several ActionSheets is registered
  once per sheet, and the copies drift.
- `resolvePeople` runs against the whole roster for every action in a sweep (ADR-0027's
  negative consequences note the budget). Bounded by roster size, but it is new per-paragraph
  work where there was none.
- Withholding a natural alias means the feature silently does not fire for exactly the people
  with the most common names, which is a usability cliff that will be rediscovered by each
  new roster maintainer.

**Open questions:**

1. **Trailing-period normalization.** Must `Chris K` and `Chris K.` both be registered, or
   does the matcher normalize a trailing period so one entry covers both? Normalizing is
   kinder to the maintainer and removes a whole class of near-duplicate rows; it also makes
   the match set slightly less predictable from reading the sheet. Not decided.
2. **Does `@` relax matching?** ADR-0027 rule 3 raises but does not decide whether `@Mark`
   should match a registered `Mark Johnson` when bare `Mark` is deliberately withheld. It
   would give the common-name case a short form without reopening the ambiguity, at the cost
   of a second matching mode.
3. **Mononyms.** A person with a single name has no unambiguous multi-token form available.
   Whether they get an initial-bearing invented `Name`, or are simply not auto-matchable, is
   unresolved.
4. **Seeding.** Whether the roster is hand-entered or bootstrapped from `sheetTeamData`
   (`Contact`) or from addresses already appearing in `assignee_email` across existing rows.
5. **Scope of `Aliases` matching in other surfaces.** This ADR scopes the resolver to action
   paragraph parsing only. Whether the same lookup should back a sidebar assignee picker or
   an import path is not decided here.

## Related

- ADR-0027 rules 18–20 — the grammar, flush rendering, and storage cardinality this resolver
  serves.
