# GC Formatting Specification — Current Implemented State

Declarative specification of what the GC Format rule set enforces, across both implementations:
the Python docx oracle (`gcformat_spec/`, mutation logic in `document_format/archive/`) and the
live Google Docs implementation (`src/GcFormatRules.js`, `src/WebApp.js`, epic `gts-atpv`). The
two are kept in sync by policy; where they diverge that is a bug in one of them, not an
intentional split, unless a rule below says otherwise.

**Source of truth for values:** if this document and the code disagree, the code is correct and
this document is stale — fix this document. Python: `gcformat_spec/styles.py`, `classify.py`,
`strip.py`, `cleanup.py`, `frontmatter.py`, `geometry.py`, `report.py`, `conform.py`. GAS:
`src/GcFormatRules.js`, `src/WebApp.js`.

**Not a decision log.** `knowledge-base/staging/gc-formatting.md` has dates and rationale for how
each value got picked. This document states current rules only; where a rule needs rationale to
be usable (why a gap was resolved a particular way), that rationale is in §Rationale, not inline.

**Provenance tags**, used after each rule: `(GC 02-01)` — a direct requirement of the source
standard (reproduced in full at the bottom). `(House Style)` — this tool's resolution of a gap
GC 02-01 leaves open; not derived from the standard.

---

## Rules

**1 — Title.** `(GC 02-01)` Centered, bold. Deferred — out of scope for this tool. Not enforced.

**2 — Margins.** `(GC 02-01)` 1" top/bottom, 0.75" left/right. Whole-document, unconditional.
(`geometry.py apply_margins`)

**3 — Body alignment.** `(GC 02-01)` Left-justified, ragged right. Enforced by resetting the
`Normal` style's alignment to inherited default (no `w:jc` override) and stripping any direct
override on body paragraphs.

**4 — Heading weight.** `(GC 02-01)` Headings 1–4 bold, at both the paragraph style and its linked
character style (`HeadingNChar`).

**4a — Heading color: black.** `(House Style)` Headings 1–4's **style definition** forced to
literal black (`000000`), with any theme-color reference (`w:themeColor`/`w:themeTint`/
`w:themeShade`) removed. Applies to both the paragraph style and its linked character style.
Style-level only — see "Manually-applied color" below for why this does not touch direct/run-level
color.

**4b — Heading alignment.** `(House Style)` Headings 1–4 centered.

**4c — Heading indent.** `(House Style, 2026-09-22)` Headings 1–4 are never indented — both
paragraph indent (`indentStart`) and first-line indent (`indentFirstLine`) forced to 0, whether set
on the `Heading N` style definition itself or as a direct per-paragraph override (e.g. a manual
"Increase indent"). Body text (`Normal`) indent is untouched by this rule.

**5 — Body text.** `(GC 02-01)` 12pt Times New Roman, enforced via the `Normal` style and by
stripping direct run-level `w:rFonts`/`w:sz`/`w:szCs` (see "Direct-formatting strip" below).

**6 — Title sizing.** `(GC 02-01)` 13–14pt Times New Roman. Structural reading: Heading 3 = 14pt,
Heading 4 = 13pt. Classified by textual pattern first (Heading 3 = `<Authority> Policy ##:` line;
Heading 4 = `<Authority> Procedure ##-##` line), falling back to classification by direct size
alone when no pattern matches.

**6a — Heading 1/2 sizing.** `(House Style)` 16pt (Heading 1) / 15pt (Heading 2).

**6b — Classification precedence.** `(House Style)` Textual pattern always outranks direct font
size when they conflict. Applied wherever the pattern occurs in the body; no section-boundary
detection.

**6c — List content is never classified.** `(House Style, 2026-09-21)` A paragraph belonging to a
list — numbered or bulleted — is never reclassified by rule 6/6b, even when its text alone would
match the Policy/Procedure pattern or the 13/14pt size fallback. A list's number/bullet is
Docs/Word-generated metadata, not part of the paragraph's own text, so a coincidental pattern match
inside a list item (e.g. a list documenting "Northlake Policy 07: ...") must not turn that list
item into a Heading 3/4.

**7 — Line spacing within a paragraph.** `(GC 02-01, revised 2026-09-22 — see `gc-format.md` §8,
reverted for body text same day — gts-xe1w)` **1.0 (single) for `Normal`**: Docs API
`paragraphStyle.lineSpacing=100` (its own percent-of-single scale, where 100=Single/150=1.5/
200=Double). Headings keep the **1.15** value (`lineSpacing=115`) from the same-day 2026-09-22
revision — unaffected by this revert. Asserted at the named-style-definition level only
(`_gcFormatApplyDocumentStyles`); a direct per-paragraph `lineSpacing` override is checked and
corrected by the per-element convergence walk (`gts-atpv.22` follow-up, `src/GcFormatRules.js`).

**8 — Spacing between paragraphs.** `(GC 02-01, revised 2026-09-22 — see `gc-format.md` §8)`
Interpreted as paragraph spacing (`spaceAbove`/`spaceBelow`) on `Normal` and headings, not literal
blank paragraphs. **Explicit per-style values**, not the original flat `w:spacing w:after` = 240
twips (12pt) and not a font-size-derived formula — each level was tuned by eye against a real
document:

| Style | spaceAbove | spaceBelow |
|---|---|---|
| Normal | 12pt | 7pt |
| Heading 1 | 20pt | 6pt |
| Heading 2 | 18pt | 6pt |
| Heading 3 | 16pt | 4pt |
| Heading 4 | 14pt | 4pt |

GAS-side implementation: `_GC_FMT_SPACING_PT` / `_gcFmtStyleSpec` (`src/GcFormatRules.js`), single
source of truth also consumed by rule 8b below (a numbered list's last item reuses `Normal`'s
`spaceBelow`, 7pt).

**8a — Bold lead-in.** `(House Style)` Up to five leading alphabetic tokens immediately followed
by a colon (colon then whitespace or end-of-paragraph) are bolded; the rest of the paragraph is
not. An optional single leading `*` against the first token is tolerated and bolded with it. A
single-token match that is a URL scheme (`http`, `https`, `ftp`, `ftps`, `mailto`, `file`, `ssh`,
`tel`, `data`) is excluded. Never applied to a paragraph already carrying a Heading style.

**8a (definition variant, gts-atpv.52, owner decision 2026-09-22)** `(House Style)` Up to five
leading alphabetic tokens immediately followed by the literal word `means` (whitespace on both
sides, or end-of-paragraph after it) are bolded — the bylaws' definitions-section pattern (e.g.
`Fiscal Year means the twelve-month period from ...`). Unlike the colon case, `means` itself and
everything after it is NOT bolded — only the label. Same exclusions as the colon variant: never
applied to a Heading paragraph or a bordered paragraph; same strip carve-out (the label span is
never re-touched by strip's own bold assertion, avoiding the same two-rule race the colon variant
already guards against).

**8b — Numbered-list spacing.** `(House Style)` No space above OR below any item of a numbered
list (`w:before="0"`, `w:after="0"`), except the last item of a list, which still gets `w:before="0"`
but standard after-spacing (rule 8 — "a single line of space") instead of zero. Numbered lists only
(`numFmt` decimal/decimalZero/lowerRoman/upperRoman/lowerLetter/upperLetter/ordinal/ordinalText/
cardinalText) — bulleted lists untouched. "Same list" = same `w:numId` on adjacent paragraphs. No
`word/numbering.xml` part, or no numeric levels defined, is a no-op. (`lists.py
apply_numbered_list_spacing`)

**9 — Footer pagination from page 2.** `(GC 02-01)` Where the document already has a first-page/
default footer split, activated via `w:titlePg` on the section properties. Where no split exists,
not fabricated — reported as a finding instead.

**10 — Bibliography alphabetized.** `(GC 02-01)` Report-only, never mutated. Sort key: text before
the first comma (last name), or full entry text when there is no comma. Scanned only inside the
section between a heading whose text is exactly "Bibliography" (case-insensitive) and the next
heading, body only (front matter excluded). No such heading → no findings. **Not an independently
selectable checkbox as of `gts-xe1w` (2026-09-22)** — runs unconditionally as part of the Doc
Format Status tab (below), one finding per section, `Bibliography entry out of alphabetical
order: "..."`.

**11 — Footnotes not used.** `(GC 02-01)` Report-only, never mutated. Counts `w:footnoteReference`
occurrences in the body (front matter excluded). **Not an independently selectable checkbox as of
`gts-xe1w`** — runs unconditionally as part of the Doc Format Status tab, one finding per section
carrying that section's own footnote count.

**11a — Broken internal links.** `(House Style)` Report-only. A body hyperlink whose `w:anchor`
target has no matching `w:bookmarkStart` anywhere in the document is flagged, with the hyperlink's
visible text included in the finding: `Internal Link [<text>] target does not exist.` (`gts-xe1w`,
2026-09-22). The TOC field's own cached entries are excluded from the *referencing* side of the
scan; bookmark *targets* are collected from the whole document, including front matter. **Not an
independently selectable checkbox as of `gts-xe1w`** — runs unconditionally as part of the Doc
Format Status tab, one finding per section.

## Structural rules

**Tables.** `(House Style)` Tables are allowed in the source document. Text inside a table cell is
out of scope for every rule above — never classified, never strip-governed, never counted toward
any report finding (rule 10/11/11a included) — regardless of which operation is run. Both
implementations exclude table content by construction, not by an explicit check: the Python side's
`doc.paragraphs` (python-docx) never yields table-cell paragraphs at all; the GAS side's
`_gcFormatPickElements` only descends into a table's cells when explicitly asked to
(`options.descendTables`, default `false` — no rule currently passes `true`). A table is otherwise
seen only as its opaque top-level container element and is skipped. Surfaced, not just silently
skipped: the Doc Format Status tab lists every table encountered (§Doc Format Status tab below,
`gts-atpv.51`) so its exclusion can be verified rather than mistaken for an oversight.

**Bordered paragraphs.** `(House Style, gts-atpv.50, 2026-09-22)` A paragraph carrying a border on
any side (top/bottom/left/right) — independent of shading — gets **no GC Format rule applied to it
at all**: not classification (rule 6/6b), not the bold lead-in (8a), not the direct-formatting strip,
not numbered-list spacing (8b), not blank-paragraph cleanup. A border is treated the same as a table
— an explicit, structural signal that the author is exerting formatting control this tool must not
correct. The single exception is the Policy Statement label paragraph (a paragraph that is both
shaded AND bordered — the box signature below — with trimmed text reading exactly "Policy
Statement"): its own dedicated rule still applies to it; every other rule treats it like any other
bordered paragraph and skips it. Superset of, and supersedes, the older shading+border "boxed
paragraph" carve-out that previously exempted only the label paragraph's alignment/bold from strip
(gts-atpv.25) — a bordered paragraph without shading had no carve-out anywhere before this rule.
Surfaced, not just silently skipped: the Doc Format Status tab lists every contiguous run of
bordered paragraphs encountered (§Doc Format Status tab below, `gts-atpv.51`).

**Divergence, stated per this document's own policy (§ intro):** GAS-only as of `gts-atpv.50` —
`gcformat_spec/strip.py`/`cleanup.py` (the Python oracle) has no equivalent border check yet. Not
yet ported; track before treating the two implementations as in sync again.

**Policy Statement box.** `(House Style, gts-atpv.25)` A paragraph carrying both background shading
and a border on at least one side is the "boxed" structural signature. Within a box, only the single
paragraph whose trimmed text reads exactly "Policy Statement" gets dedicated treatment
(`namedStyleType=NORMAL_TEXT`, bold, centered) — every other paragraph in the same box is an
ordinary bordered paragraph and falls under the Bordered-paragraphs rule above (fully excluded, not
partially).

**Front matter exclusion.** `(House Style)` Everything from the start of the document through the
paragraph containing the TOC field's closing `fldChar` (`fldCharType="end"`) is excluded from
classification, the bold lead-in, the direct-formatting strip, blank-paragraph cleanup, and the
rule 10/11/11a scans. No TOC field → no front matter to exclude. Margins (rule 2) and footer
pagination (rule 9) are section-level and NOT subject to this exclusion.

**Direct-formatting strip.** Removes exactly: run-level `w:rFonts`/`w:sz`/`w:szCs`/`w:b`/`w:bCs`,
and paragraph-level `w:jc`/`w:spacing`. Explicitly preserved: italic (`w:i`/`w:iCs`),
super/subscript (`w:vertAlign`), manually-applied color (`w:color` / Docs API `foregroundColor` —
see below), and anything inside a `<w:hyperlink>` (hyperlink appearance is direct formatting nested
inside the hyperlink element, not a dedicated character style). Runs inside a tracked-change
insertion (`<w:ins>`) are strip-governed like direct runs; runs inside a tracked-change deletion
(`<w:del>`) are never touched. Applies to Headings 1–4 the same as any other paragraph.

**Manually-applied color.** `(House Style, gts-atpv.49, 2026-09-21)` Direct/run-level color is
never stripped or normalized by the `format`/strip pass, in either implementation — Python
(`gcformat_spec/strip.py` `RUN_PROPS_STYLE_OWNED`) and GAS (`_gcFormatApplyStrip`,
`src/GcFormatRules.js`) agree on this. Distinct from rule 4a, which only forces the heading
**style definition's** color, not direct color on any run. See §Rationale for why.

**Blank-paragraph cleanup.** A paragraph is removable only if it has no visible text AND carries
none of: a comment range marker, a bookmark, a drawing/picture/object, a `w:sectPr`, a border on any
side (`gts-atpv.50` — see "Bordered paragraphs" above), or a field-code marker
(`w:fldChar`/`w:instrText`) — and is not the body's final paragraph. (`cleanup.py`)

**Idempotency.** Running the whole transform twice produces byte-identical `document.xml`/
`styles.xml` on the second run.

---

## Tab scope (GAS-only, owner decision 2026-09-22)

Every rule above — `document_styles`/`page_setup` (whole-document) and `structure`/`format`
(range, or whole body when no range is given) — applies **only to the document's first/default
tab, the tab where the document's primary content lives.** None of it ever reaches any other tab
of the document, including the Doc Format Status tab itself or any other appendix/supplementary
tab a document may carry.

This falls out of how the GAS side already fetches and writes, not a scope check bolted on top:
`_gcFormatExecute` fetches the working document via `Docs.Documents.get(docId)` **without**
`includeTabsContent` — the Docs API's documented backward-compatibility behavior for that call
populates the top-level `body`/`namedStyles`/`documentStyle` fields from the first tab only,
whether the document has one tab or several — and none of the five rule groups' batchUpdate
requests ever set a `tabId` on a `Range`/`Location`. The Doc Format Status tab's own writer is the
one place in this codebase that DOES set an explicit `tabId` (`_gcFormatBuildDocStatusReport`,
targeting the status tab it just looked up by title) — precisely because it is the one path meant
to reach a tab other than the first.

---

## Doc Format Status tab (GAS-only, `gts-atpv.49`/`.51`)

**Not a GC Format rule.** Everything in this section — the comment block's line format, the
Colored Text finding's hex suffix, local-time timestamps, keep-together-across-pages — governs how
this tab presents ITSELF as a report. None of it is a rule in the sense of §Rules/§Structural rules
above. None of it is ever applied to the source document's own content — the tab is read-only
with respect to source tabs. (The 2026-09-23 Dark Text correction that briefly lived here moved to
the Normal Text / Heading style rows on 2026-09-24 — see "Dark / near-black text" below.)

Not part of either oracle's mutation pipeline and not mirrored in the Python implementation — a
governance-index report written to a separate Google Docs **tab** named exactly
`"Doc Format Status"` (renamed from `"Doc Status"`, 2026-09-21). **As of `gts-xe1w` (2026-09-22)
the tab no longer has to pre-exist** — `_gcFmtCreateDocStatusTab` (`src/GcFormatRules.js`) creates
it via the Docs API `addDocumentTab` batchUpdate request when missing (unverified against the live
API as of this change — falls back to the prior soft no-op, `{ok:false, reason:'no tab titled ...'}`,
if creation is rejected). Controlled by the picker's **"Update the Doc Format Status tab"**
checkbox (default checked, `doc_status` row, `options.docStatus`) — previously implicit-only,
tied to the `format` operation; an explicit `options.docStatus === false` now overrides even a
`format` run, so unchecking the box suppresses the tab update regardless of what else is checked.
Fully overwrites the tab's content each run — never appends.

Scans every OTHER tab of the document, split into one section per heading paragraph (any level);
each section gets, at one indent level under its heading:

- **Ratified:/Approved:/Renewed:/Status:** — first literal value found per label, verbatim.
- **Strikethrough / Colored Text** — word-count totals meeting a threshold (strikethrough ≥5,
  colored ≥50 words), with a short excerpt. "Colored" (`gts-atpv.52`, owner decision 2026-09-22,
  supersedes the earlier blue/green-only detection; threshold revised `gts-atpv.60`, 2026-09-23) is
  ANY foreground color where at least one RGB channel exceeds `0x44` (68/255) — i.e. not
  effectively black — covering red/orange/purple/gray as well as blue/green. The excerpt's quoted
  text is written back into the report tab in the source run's actual color, AND the finding line
  names the color's `#RRGGBB` hex form (`gts-atpv.57`, 2026-09-22) — e.g. `Colored Text: 62
  word(s) — "excerpt" (#CC4125)`.
- **Dark / near-black text** — a foreground color whose channels are all at or under `0x44` but
  not all zero (e.g. an export-rounding artifact at `#010101`) is not a Colored Text finding and is
  not reported by this tab. It is corrected to true black by the format walk
  (`_gcFormatApplyStrip`), independent of this tab's checkbox (owner decision 2026-09-24,
  supersedes `gts-atpv.60`'s Doc-Format-Status-side correction): in NORMAL_TEXT paragraphs when the
  "Normal Text style" row is checked (`options.darkTextNormal`), in heading paragraphs when the
  "Heading style" row is checked (`options.darkTextHeadings`); omitted = on. Range-scoped like the
  rest of the walk; bordered paragraphs and hyperlink runs are skipped. Genuine color (any channel
  above `0x44`) is never touched.
- **Comments** — ≥3 distinct unresolved comment threads uniquely anchored in the section: a summary
  line (`Comments: N thread(s)`) followed by one multi-line block per matched comment (`gts-atpv.56`/
  `.57`, 2026-09-22, same block format the Unattributed Comments entry below uses — see there for
  the field-by-field description). A blank line separates consecutive comment blocks.
- **Internal Link** — one line per internal hyperlink whose bookmark/heading target doesn't exist,
  reading `Internal Link [<text>] target does not exist.` (`gts-xe1w`, 2026-09-22 — supersedes the
  earlier `Broken link: "..."` wording).
- **Footnote(s)** — one line naming this section's own footnote reference count, when >0
  (`gts-xe1w`; rule 11, scanned per-section instead of doc-wide).
- **Bibliography entry out of alphabetical order** — one line per out-of-order entry, for the
  section titled exactly "Bibliography" only (`gts-xe1w`; rule 10, scanned per-section instead of
  doc-wide — every other section produces no bibliography findings).
- **Bordered Paragraph** — one line per contiguous run of bordered paragraphs in the section
  (§Structural rules, "Bordered paragraphs"), reading `Bordered Paragraph: "<excerpt of the run's
  first non-blank paragraph>"`. `gts-atpv.51`.
- **Table** — one line per table structural element in the section, reading `Table: "<first row's
  cell text, joined by ' | '>"`. `gts-atpv.51`.

The last two exist specifically so a border/table exclusion (above) is something a reviewer can spot
and confirm in seconds, not a silent gap they have to notice is missing.

**Unattributed Comments (`gts-atpv.53` follow-up, owner decision 2026-09-22).** A trailing entry at
the end of the report, one level deep (same indent as a real Heading 1, but not linked to any
heading since it isn't one), listing every unresolved comment that could not be matched to a
section — confirmed live: most real comments on a document carry no `quotedFileContent` from Drive
at all (12 of 14 unresolved comments on the bylaws doc), so the per-section uniqueness match above
never even sees them; a handful more may carry a quote that matches zero or 2+ sections
(ambiguous). Previously these were silently dropped with no trace anywhere in the report — this
section exists so nothing is invisible, only unattributed. Present only when at least one comment
is unattributed. Positional attribution (future phase, not built): `docs/interfaces/gc-format.md` §9.

**Comment block format (`gts-atpv.57`/`.58`, 2026-09-22).** Each comment — inline or unattributed —
is one multi-line block:

```
Comment: <local date/time> <author>
- Assigned: <assignee email>
- Comment: <comment text>
- Anchor Text: <quoted excerpt>
- Edited: <local date/time>
- Replies: <count>
- Status: Unresolved
```

The header line merges date/time and author into one line (`gts-atpv.58`, owner format) — there is
no separate `When:` bullet. `Comment`/`Status` are always present (`Status` is always `Unresolved` —
both report surfaces only ever see comments already filtered to unresolved). `Assigned` (only when
Drive returns `assigneeEmailAddress`), `Anchor Text` (only when a quote exists — always present for
an inline match, since matching requires one; sometimes absent for an unattributed comment),
`Edited` (only when Drive's `modifiedTime` differs from `createdTime`), and `Replies` (only when the
thread has replies) are each omitted outright, not printed empty, when Drive has nothing to put
there. Every line is trimmed to exactly its content — no leading or trailing whitespace on any line.
All timestamps are **local time** (`_gcFmtLocalDateTime`, defaults to Pacific — same zone as the
front matter's `Generated:` line above), not Drive's raw UTC.

**Kept together across pages (`gts-atpv.58`).** Every line of a comment block carries Docs'
`keepLinesTogether` paragraph style, and every line but the block's last also carries
`keepWithNext` — so a page break can never fall inside a comment block. The block's last line does
NOT carry `keepWithNext`, so it isn't force-glued to whatever unrelated content follows (the next
comment's blank-line spacer, or an entirely different finding).

**Assignee field (`gts-atpv.57`, corrects `gts-atpv.56`).** `gts-atpv.56` found no assignee field on
Drive API v3's `Comment` resource; that was accurate against this codebase's knowledge at the time
but stale — the live REST reference
(`developers.google.com/workspace/drive/api/reference/rest/v3/comments`) documents
`assigneeEmailAddress` (output-only, unset when unassigned), which `getDriveComments_`
(`src/Procedure-Exporter.js`) now requests and maps as `assignee`.

---

## Rationale

Recorded only where a rule above is not self-explanatory from its statement. Decision history with
dates lives in `knowledge-base/staging/gc-formatting.md`; this section states the standing reason,
not the timeline.

**Why GC 02-01 needed house-style resolutions at all.** The source standard is eleven sentences
describing a visual result. It does not say: how "double-spaced between paragraphs" is achieved;
what happens to Heading 1/Heading 2 (styles Word defines that GC 02-01 doesn't mention); what color
headings should be; whether headings are centered; how to handle front matter versus body; or what
"titles" (rule 6) means structurally versus a heading level. Every `(House Style)`-tagged rule above
is this tool's resolution of one of those gaps.

**Why manually-applied color is preserved, not stripped or normalized to the style spec.** Colored
text is an editorial-review convention at this organization: a reviewer marks a proposed change in
color, and it may or may not be adopted. If the strip pass forced color to the style spec (or
removed it outright), a proposed-but-unadopted change would become visually indistinguishable from
adopted body text before anyone could act on it. Converting colored text to black is meant to be an
intentional, human decision — made by resolving the suggestion, not a side effect of running the
formatter. The Doc Format Status tab (`gts-atpv.49`, "DOC STATUS TAB" block in
`src/GcFormatRules.js`) exists specifically to surface this markup as findings so it gets reviewed
rather than silently normalized away.

**Why 4a is style-level only.** Forcing the Heading 1–4 *style definition's* color to black fixes
the common case (a document whose headings inherit an un-styled theme accent color) without
touching any run that has been given color deliberately, direct-formatted, on top of its heading
style — that run's direct color always wins over the style default it sits on, so the two rules
don't conflict.

**Rule 6's "titles."** GC 02-01 never defines "titles" structurally. This tool's reading treats it
as one level below Heading 1/Heading 2: pattern outranks size because a mis-sized but
correctly-patterned line (e.g. a Policy line typed at the wrong point size) should still classify
correctly.

**Rule 8's paragraph-vs-blank-line interpretation.** Rule 8's own wording, "between... sections with
headings," implies paragraph spacing rather than literal blank paragraphs — a blank paragraph can't
sit *between* a heading and the text after it in the way that phrase describes.

**Field-code guard on blank-paragraph cleanup.** A complex field's begin/instrText/separate/end
sequence is not required to stay inside one paragraph (Google Docs' export has been observed
splitting a self-referencing heading's link field across three separate paragraphs); deleting a
blank-looking paragraph that actually held a field's begin/end markers orphans the field, causing
its raw source code to render as visible text.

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
