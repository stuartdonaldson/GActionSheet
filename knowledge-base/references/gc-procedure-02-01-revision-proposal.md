# GC Procedure 02-01 — Formatting Standards (Proposed Revision)

**Status:** Draft for Governance Committee review. Not adopted; does not supersede the current
GC Procedure 02-01 until the Committee approves it.
**Prepared:** 2026-09-16, from implementation experience building the GC-format enforcement tool
(`document_format/` and its Google Docs equivalent). Every added rule below was made necessary by
a real, ambiguous, or contradictory document encountered while building that tool — none is a
hypothetical.
**How to read this document:** left column is the current Procedure text, unchanged. Right column
is the proposed replacement or addition. A change is marked **NEW**, **CLARIFIED**, or
**UNCHANGED**. Rationale for every change is given — the Committee should be able to accept or
reject each one independently.

---

## Summary of what changes and why

The current Procedure is ten sentences describing a visual result. It is sound as a statement of
intent, but it does not answer the questions a person — or a tool — actually runs into applying it
to a real document:

- It never mentions Heading 1 or Heading 2, styles every document-editing tool provides, so nothing
  says what size or weight they should be.
- It says headings are bold but not what color, and Google Docs' and Word's default heading colors
  are not black.
- It says "titles" use 13–14pt but never says how to tell a title from a heading from body text.
- It says nothing about a title page or table of contents, so literal application of "left-justified"
  or "double-spaced between paragraphs" to front matter produces visibly wrong results.
- It says nothing about how "double-spaced between paragraphs" is achieved (does not need to be
  answered when read by a person; needs to be answered exactly when read by a tool, because "insert
  a blank line" and "add space after a paragraph" produce visually similar but structurally
  different documents).
- It says nothing about numbered lists, which in practice accumulate extra spacing between items
  when rule 8 is applied paragraph-by-paragraph with no list-awareness.
- It says nothing about the "Label:" convention already in wide use across governance documents
  (e.g. **Purpose:**, **Scope:**) — bolding the lead-in word before a colon — so a formatting pass
  either destroys this convention or has to guess whether to keep it.
- It does not address the Policy Statement paragraph pattern used at the top of policy documents.
- It says nothing about internal cross-references or bibliography scope, so "alphabetized" has no
  stated boundary (alphabetized within what section, exactly?).

None of this is a criticism of the original Procedure — eleven sentences were the right length for
a document meant to be read and applied by a person using judgment. A tool has no judgment; every
place the original Procedure relies on a reader's common sense, a formatting tool needs an explicit
rule instead, or it makes a silent, unaccountable choice. This revision writes those choices down
so the Committee decides them, rather than a tool's author deciding them by default.

**Every added rule below was already being enforced by the working tool as an unstated "house
style."** This revision does not propose new behavior — it proposes writing down behavior the
Committee has not yet seen or approved.

---

## §1 Method (UNCHANGED)

> Northlake governance documents follow the edition of the Chicago Manual of Style specified by
> Governance Committee Policy 02 and the following formatting standards:

No change proposed. Out of scope note: citation style, footnote/endnote conventions, and other
CMOS-governed prose rules are not addressed by this Procedure or by the enforcement tool — those
remain governed entirely by Policy 02's CMOS reference.

---

## §2 Page and Text Layout

| Current | Proposed |
|---|---|
| Margins are 1 inch at the top and bottom and 0.75 inch at the left and right. | **UNCHANGED.** |
| Text is left-justified with a ragged right edge. | **UNCHANGED**, with a scope note: applies to body text; the table of contents and any bibliography retain their own conventional formatting (see §7, New). |
| Lines within each paragraph are single-spaced. | **UNCHANGED.** |
| Lines between paragraphs and between sections with headings are double-spaced. | **CLARIFIED — see below.** |

**CLARIFIED — "double-spaced between paragraphs."** Proposed replacement text:

> A single blank line's worth of space (12 points) follows every paragraph, produced by paragraph
> spacing rather than an empty paragraph. Consecutive items within the same numbered list are the
> one exception: no added space follows an item that is not the last item in its list — the space
> appears after the list as a whole, not between its items.

**Why:** the current wording is silent on mechanism. Read literally it could mean either an inserted
blank paragraph or paragraph-level "space after," and the two produce visually similar but
structurally different documents — a blank-line approach leaves stray empty paragraphs that a
later edit can accidentally delete or duplicate, breaking spacing invisibly. The numbered-list
exception is new: applying rule 8 uniformly inside a numbered list visibly over-spaces the list
(each item reads like a separate section). This was found in the first real document tested against
the tool (2026-09-11) and is now standard practice; the Committee has not yet seen or approved it.

---

## §3 Titles and Headings

**Current text (rule 1, deferred by the tool but still Committee policy):**

> Document titles are centered at the top of the page in bold typeface.

**UNCHANGED.** Not addressed by the tool to date (out of scope for the current implementation) —
flagged here so the Committee knows this rule is not yet enforced by anything, not because a
change is proposed.

**Current text (rule 4):**

> Headings are bold.

**CLARIFIED and expanded.** The current Procedure defines exactly one heading rule and never
distinguishes heading levels, which in practice a governance document has four of (a top-level
section, a policy title, a procedure title, a sub-point). Proposed replacement:

> Headings at every level are bold, black, and centered. A **Policy** heading (a line reading
> "`<Authority> Policy ##: <name>`") is sized 14-point Times New Roman. A **Procedure** heading (a
> line reading "`<Authority> Procedure ##-##`") is sized 13-point Times New Roman. Where a document
> uses a section heading one level above a Policy/Procedure heading, that heading is sized 16-point
> Times New Roman; a further sub-level below it is sized 15-point Times New Roman.

**Why bold + black + centered, all three — NEW:** the current Procedure says only "bold." Left
unstated, a heading rendered in a document's default heading color (commonly a theme blue, not
black) or left-aligned reads as visually inconsistent from document to document and from the body
text's own black, left-justified convention. Black and centered have been enforced by the tool as
house style since inception; this revision is the first time they are proposed to the Committee as
Procedure rather than left as an unstated implementation default.

**Why the four-level sizing — NEW:** the current Procedure's "13- or 14-point" (its rule 6, folded
in above) never says which paragraphs those sizes apply to, and never mentions the heading level
above them at all. 16/15/14/13-point is the size ladder the tool has applied since 2026-09-11; the
Committee has not yet seen or approved these specific values, only the general "bold headings, sized
13–14pt for titles" statement. **This is the one place in this revision the Committee should treat
as a numeric value requiring its own sign-off, not just a clarification of intent** — an earlier
version of the tool instead preserved whatever size a source document already used, and that
approach was changed to a fixed ladder without going back to the Committee.

**How a heading is identified — NEW, this is new content, not currently in the Procedure at all:**

> A paragraph is a Policy or Procedure heading if its text matches the pattern above, regardless of
> its current formatting. Where a paragraph's text does not match either pattern but is already
> sized 14-point or 13-point, it is treated as a Policy or Procedure heading respectively. Where a
> paragraph's text matches a pattern and is also sized 13 or 14 points in a way that would suggest
> the other level, the text pattern governs.

**Why:** without a stated rule for *how a heading is recognized*, a formatting tool (or a new staff
member manually formatting a document) has no way to tell a heading from body text that merely
happens to look similar, and no documented tie-breaker when a document's existing formatting
disagrees with its own text. This has been the tool's classification logic since 2026-09-10.

---

## §4 Body Text (UNCHANGED)

> Body text uses 12-point Times New Roman.

No change. Cross-reference: see §2 for the paragraph-spacing rule that applies alongside this.

---

## §5 Bold Lead-Ins — **NEW**

Not present in the current Procedure at all. Proposed new rule:

> Where a paragraph begins with one to three words immediately followed by a colon (for example,
> **Purpose:**, **Scope of this policy:**), those words and the colon are bolded; the remainder of
> the paragraph is not. This does not apply to a paragraph that is itself a heading.

**Why:** this labeling convention is already in wide use across the governance document set — it
was found, not invented, when the tool was first run against real documents. Because the current
Procedure says nothing about it, a literal-minded formatting pass has no way to know whether the
bold lead-in is intentional structure to preserve or stray direct formatting to strip out along with
everything else the Procedure doesn't sanction. Writing the convention down resolves that ambiguity
for every future editor and tool, not just this one.

---

## §6 Policy Statement Paragraph — **NEW, proposed, not yet built**

Not present in the current Procedure. Under active design (not yet implemented in the tool as of
this draft) — included here because the Committee should weigh in on the rule, not just the
already-built ones:

> A policy document's Policy Statement paragraph — the paragraph immediately stating the policy
> itself — is formatted as centered, bold body text, distinct from both a heading and ordinary body
> text.

**Why:** flagged during tool development as a recurring pattern with no stated formatting rule of
its own; distinguishing it from body text is judged to help a reader locate the operative statement
of a policy quickly. **This is the least mature item in this revision — the Committee's review is
the first review this rule has had at all**, unlike the others, which have already been running
against real documents for weeks.

---

## §7 Front Matter — **NEW**

Not present in the current Procedure. Proposed new rule:

> A document's front matter — its title page and table of contents, up to the end of the table of
> contents — is exempt from the paragraph-level rules above (headings, body text sizing, bold
> lead-ins). Page margins (§2) and footer pagination (§8) still apply to front matter.

**Why:** applying the body-text rules literally to a title page or table of contents produces
visibly wrong results — a table of contents has its own indentation and leader-dot convention that
left-justification and paragraph-spacing rules were never meant to touch. This exemption was
discovered necessary the first time the tool was run against a document with a table of contents
(2026-09-11) and has been standard practice since.

---

## §8 Pagination (UNCHANGED)

> Pagination is placed in a footer beginning with page 2.

No change to the rule. Implementation note for the Committee's awareness, not a change to the
standard: this can only be mechanically enforced where a document already has a footer with a
page-number field present; where it does not, the tool flags the document for manual setup rather
than fabricating one. This is a tooling limitation, not a proposed change to what the standard
requires.

---

## §9 Bibliography — **CLARIFIED**

| Current | Proposed |
|---|---|
| Bibliography entries are alphabetical by author's last name or, when there is no author, by title. | **UNCHANGED**, with an added scope note: "This rule applies within a document's Bibliography section specifically — the paragraphs following a heading titled 'Bibliography,' up to the next heading." |

**Why:** the current wording never states where "the bibliography" begins and ends structurally.
Without that, a tool (or a person) checking alphabetization has no defined boundary to check within.
This is the scan boundary the tool has used since inception.

---

## §10 Footnotes (UNCHANGED)

> Footnotes are not used.

No change.

---

## §11 Broken Internal Links — **NEW**

Not present in the current Procedure. Proposed new rule:

> Every internal cross-reference (a link to another location within the same document) must resolve
> to an existing destination. A document containing a cross-reference with no matching destination
> fails this standard.

**Why:** not a formatting rule in the visual sense the rest of the Procedure addresses, but the same
category of mechanical, checkable document-quality requirement as bibliography alphabetization or
the footnote prohibition — and one the tool already checks and reports on, because broken internal
links were found to be common enough in the existing document set to be worth flagging. Proposed as
a natural sibling to §9 and §10, both already report-only, content-level checks rather than layout
rules.

---

## Open items the Committee should decide, not the tool

These are places the tool currently makes a choice with no Committee-approved basis, flagged so the
Committee can either bless the current choice, direct a different one, or explicitly leave it
unspecified:

1. **§3's exact heading sizes (16/15/14/13pt).** The one purely numeric judgment call in this
   revision. An earlier approach instead preserved each document's pre-existing Heading 1/2 size;
   that was abandoned in favor of a fixed ladder without formal sign-off.
2. **§6's Policy Statement rule.** Not yet built; described here at design stage specifically so the
   Committee reviews it before it becomes settled practice the way the others already have.
3. **Document title formatting (the current Procedure's rule 1, "centered, bold" at the top of the
   page).** Not implemented by the tool at all yet — the Committee should confirm this remains the
   standard as written, since every other rule in this Procedure has since been elaborated except
   this one.
4. **Whether front matter (§7) should also be exempt from footer pagination (§8).** Current tool
   behavior applies pagination to the whole document including front matter; this was never put to
   the Committee as a distinct question.

---

## Appendix — current GC Procedure 02-01, verbatim, for comparison

> **Method:** Northlake governance documents follow the edition of the Chicago Manual of Style
> specified by Governance Committee Policy 02 and the following formatting standards:
>
> Document titles are centered at the top of the page in bold typeface.
> Margins are 1 inch at the top and bottom and 0.75 inch at the left and right.
> Text is left-justified with a ragged right edge.
> Headings are bold.
> Body text uses 12-point Times New Roman; titles use 13- or 14-point Times New Roman.
> Lines within each paragraph are single-spaced.
> Lines between paragraphs and between sections with headings are double-spaced.
> Pagination is placed in a footer beginning with page 2.
> Bibliography entries are alphabetical by author's last name or, when there is no author, by title.
> Footnotes are not used.
