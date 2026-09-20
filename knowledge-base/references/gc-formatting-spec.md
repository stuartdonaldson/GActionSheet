# GC Formatting Specification — Current Implemented State

Concise, current-state specification of what `gcformat_spec/` (the executable oracle, split out
of the original `document_format/` POC at gts-atpv.33) actually enforces, reconciled against the
source standard it implements (GC Procedure 02-01, reproduced in full at the bottom). This is
**not** a decision log — `knowledge-base/staging/gc-formatting.md` already has that, with dates
and rationale for how each value got picked. This document is the thing to diff against a future
revision of GC Procedure 02-01, or to hand to the Governance Committee as a proposed replacement
for the ambiguous parts of it. Update it whenever a rule below changes; each module's own
docstring should point here rather than restate this content.

**Source of truth for values:** if this document and the code disagree, the code
(`gcformat_spec/styles.py`, `classify.py`, `strip.py`, `cleanup.py`, `frontmatter.py`,
`geometry.py`, `report.py`, `conform.py`; the archived POC's mutation logic lives in
`document_format/archive/`) is correct and this document is stale — fix this document.

---

## Where GC Procedure 02-01 is ambiguous or incomplete

The source standard (§Rule source, bottom of this file) is eleven sentences describing a visual
result. It does not say: how "double-spaced between paragraphs" is achieved (blank lines vs.
paragraph spacing, and how much); what happens to Heading 1/Heading 2 (styles Word itself defines,
that GC 02-01 doesn't mention at all); what color headings should be; whether headings are
centered; how to handle a document's front matter (title page, table of contents) versus its
body; or what "titles" (rule 6) means structurally versus a heading level. Every rule below that
isn't a direct quote of GC 02-01 is this tool's resolution of one of those gaps — flagged
inline as **(house style, not in GC 02-01)**.

## Rules

**1 — Title (centered, bold).** Deferred — out of scope for this tool (see plan's Scope section).
Not enforced.

**2 — Margins.** 1" top, 1" bottom, 0.75" left, 0.75" right. Enforced unconditionally on the
document's `sectPr`/`pgMar`. (`geometry.py apply_margins`)

**3 — Left-justified, ragged right.** Enforced via the `Normal` style (no `w:jc` override left in
place by the strip below); this is the default absent an explicit centering/justification value,
so no separate positive enforcement exists beyond the strip removing any direct override.

**4 — Headings bold.** All four heading levels (Heading 1–4) are forced bold, at both the
paragraph style and its linked character style (`HeadingNChar` — Word's Styles-pane/Quick-Style
display and some rendering paths read the character style, not just the paragraph style; a
paragraph-only fix is incomplete, discovered 2026-09-11).

**4a — Heading color: black *(house style, not in GC 02-01)*.** All four heading levels forced to
literal `000000`, with any `w:themeColor`/`w:themeTint`/`w:themeShade` attribute removed outright
— color resolution prefers the theme reference over `w:val` when both are present, so leaving the
theme attributes would keep rendering the original theme accent color (usually a blue "accent1")
in any app that resolves themes, defeating the override. Same fix applies to both the paragraph
style and its linked char style.

**4b — Headings centered *(house style, not in GC 02-01)*.** All four heading levels centered
(`w:jc="center"`).

**5 — Body text: 12pt Times New Roman.** Enforced via the `Normal` style definition, then made to
actually govern by stripping direct run-level `w:rFonts`/`w:sz`/`w:szCs` everywhere the strip
applies (see §7/8 below for what's excluded from the strip).

**6 — Titles: 13–14pt Times New Roman.** Interpreted as Heading 3 (14pt) / Heading 4 (13pt) —
paragraphs matching a textual heading pattern (see below) or already at that direct size. GC 02-01
never defines "titles" structurally; this tool's structural reading is: Heading 3 = a
`<Authority> Policy ##:` line; Heading 4 = a `<Authority> Procedure ##-##` line; a paragraph at
exactly 14pt/13pt direct size with no such pattern falls back to the same classification by size
alone. Pattern outranks size when they conflict.

**6a — Heading 1/Heading 2 sizing *(house style, not in GC 02-01)*.** GC 02-01 says nothing about
Heading 1/Heading 2 (Word built-ins one level structurally above rule 6's "titles"). Forced to
16pt (Heading 1) / 15pt (Heading 2) — a house-style default chosen for a sensible size step above
Heading 3's 14pt, not derived from the standard. (An earlier session decision preserved each
source document's own existing Heading 1/2 size instead of forcing one; overridden the same day in
favor of a consistent forced value — see the plan's decision log for that history if it matters.)

**6b — Heading classification precedence.** Textual pattern always outranks direct font size when
they conflict (e.g. a Policy-pattern line at 13pt still becomes Heading 3, not Heading 4). Applied
wherever the pattern is seen in the body; no section-boundary detection.

**7 — Single-spaced within a paragraph.** `w:line="240" w:lineRule="auto"` on the `Normal` style
(and every heading style, which all inherit spacing behavior the same way).

**8 — Double-spaced between paragraphs.** Interpreted as paragraph `w:spacing w:after` on the
`Normal` style (and headings) — 240 twips (12pt, one extra line's worth) — rather than literal
blank paragraphs, which rule 8's own "between... sections with headings" wording already implies
paragraph spacing (a blank paragraph can't sit *between* a heading and the text after it in the
way this phrase describes). **Value history:** briefly bumped to 480 twips (24pt) on 2026-09-11
after a small test fixture read as too subtle; reverted to 240 (12pt) the same day after review of
a real production document showed 12pt was in fact correct there.

**8b — Numbered-list spacing *(house style, not in GC 02-01, added 2026-09-11)*.** No
after-spacing between consecutive items of the same numbered list (`w:after="0"`); the last item
of a list gets standard after-spacing (rule 8's 240 twips), same as any other paragraph followed by
the next. Scope is numbered lists only (`numFmt` decimal/decimalZero/lowerRoman/upperRoman/
lowerLetter/upperLetter/ordinal/ordinalText/cardinalText) — bulleted lists are untouched, left to
whatever spacing their paragraph style already gives them. "Same list" means the same `w:numId` on
adjacent paragraphs; a different numbered list starting immediately after another still gets
standard spacing at the boundary — a numId change is a real break between two lists, not a
continuation. A document with no `word/numbering.xml` part, or one that defines no numeric levels
at all, is a no-op. (`lists.py apply_numbered_list_spacing`)

**8a — Bold lead-in *(house style, not in GC 02-01 — a formatting convention this tool
preserves/normalizes, not one the standard describes at all)*.** Up to three leading alphabetic
tokens immediately followed by a colon (colon followed by whitespace or end-of-paragraph) are
bolded; the rest of the paragraph is not. An optional single leading `*` directly against the
first token is tolerated and bolded along with the rest (`*Discernment:` → the whole thing bold).
A single-token match that is a URL scheme (`http`, `https`, `ftp`, `ftps`, `mailto`, `file`,
`ssh`, `tel`, `data`) is excluded (`https: ...` is not a lead-in). Never applied to a paragraph
already carrying any Heading style — classification always wins over lead-in when both could
apply to the same paragraph.

**9 — Footer pagination from page 2.** Where the document already has a first-page/default footer
split (common in Google Docs exports, present but inactive), this is activated via `w:titlePg` on
the section properties. Where no such split exists, this tool does **not** fabricate one — flagged
as a report finding instead ("footer pagination not enforced: ... requires manual setup").

**10 — Bibliography alphabetized.** Report-only, never mutated (reordering source content is
destructive). Sort key: text before the first comma (last name), or the full entry text when there
is no comma (no stated author, sorts by title). Scanned only inside the bibliography section — the
paragraphs between a heading whose text is exactly "Bibliography" (case-insensitive) and the next
heading — and only in the body (after front matter, see below). A document with no such heading
yields no rule 10 findings.

**11 — Footnotes not used.** Report-only, never mutated. Counts `w:footnoteReference` occurrences
in the body (front matter excluded).

**11a — Broken internal links *(house style, not in GC 02-01)*.** Report-only. A body hyperlink
whose `w:anchor` target has no matching `w:bookmarkStart` anywhere in the document is flagged, with
the hyperlink's own visible text included in the finding (added 2026-09-11 so a flagged link can
actually be found by searching the document). The TOC field's own cached entries are excluded from
the *referencing* side of this scan (empirically: Google Docs' TOC caches many more entries than
have real bookmarks, and none of that is a real dangling cross-reference — see `report.py`'s
module docstring for the measurement); bookmark *targets* are still collected from the whole
document, front matter included.

## Structural rules (not numbered in GC 02-01, needed to make the above actually work)

**Front matter exclusion *(house style, discovered necessary 2026-09-11)*.** Everything from the
start of the document through the paragraph containing the table-of-contents field's closing
`fldChar` (`fldCharType="end"`) is excluded from classification, the bold lead-in, the
direct-formatting strip, blank-paragraph cleanup, and the rule 10/11/11a scans. A document with no
TOC field has no front matter to exclude. Margins (rule 2) and footer pagination (rule 9) are
section-level, not paragraph-level, and are NOT subject to this exclusion — they apply
whole-document regardless of front matter. (`frontmatter.py front_matter_end`)

**Direct-formatting strip scope.** Removes exactly: run-level `w:rFonts`/`w:sz`/`w:szCs`/`w:b`/
`w:bCs`/`w:color`, and paragraph-level `w:jc`/`w:spacing` — nothing else. Explicitly preserved:
italic (`w:i`/`w:iCs`), super/subscript (`w:vertAlign`), and anything inside a `<w:hyperlink>`
(Google Docs represents hyperlink appearance as direct formatting nested inside the hyperlink
element, not a dedicated character style, so stripping there would erase the link's visible
styling). Runs inside a tracked-change insertion (`<w:ins>`) ARE strip-governed like direct runs;
runs inside a tracked-change deletion (`<w:del>`) are never touched (their content is leaving the
document). Applies to Heading 1–4 paragraphs the same as any other paragraph (no longer excluded,
as of the 2026-09-11 Heading 1/2 reversal).

**Blank-paragraph cleanup.** A paragraph is removable only if it has no visible text AND carries
none of: a comment range marker, a bookmark, a drawing/picture/object, a `w:sectPr`, or a
field-code marker (`w:fldChar`/`w:instrText`) — and is not the body's final paragraph. The
field-code guard was added 2026-09-11 after an owner-reported bug: a complex field's
begin/instrText/separate/end sequence is not required to stay inside one paragraph (Google Docs'
export was observed splitting a self-referencing heading's link field across three separate
paragraphs), and deleting a "blank-looking" paragraph that actually held a field's `begin`/`end`
markers orphaned the field, causing its raw source code to render as visible text. (`cleanup.py`)

**Idempotency.** Running the whole transform twice produces byte-identical `document.xml`/
`styles.xml` on the second run (the bold lead-in is re-stripped and re-derived identically each
pass, which is why the change-log's `leadins_applied`/`stripped_bold_runs` fields do NOT go empty
on a second run the way `reclassified_headings`/`paragraphs_removed` do).

---

## Rule source

GC Procedure 02-01: Formatting Standards — Northlake governance documents follow the edition of the
Chicago Manual of Style specified by Governance Committee Policy 02 and these standards:

1. Document titles are centered at the top of the page in bold typeface.
2. Margins are 1 inch at the top and bottom and 0.75 inch at the left and right.
3. Text is left-justified with a ragged right edge.
4. Headings are bold.
5. Body text uses 12-point Times New Roman.
6. Titles use 13- or 14-point Times New Roman.
7. Lines within each paragraph are single-spaced.
8. Lines between paragraphs and between sections with headings are double-spaced.
9. Pagination is placed in a footer beginning with page 2.
10. Bibliography entries are alphabetical by author's last name or, when there is no author, by title.
11. Footnotes are not used.
