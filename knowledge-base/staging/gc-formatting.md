# Staged plan — GC formatting enforcement (docx→docx)

**Pattern:** `$DEVSTANDARD/doc-framework/planning-guide.md` §"Pattern D: Staged Execution".
Rules are cited, not restated. Beads own all state.
**Source spec:** GC Procedure 02-01 "Formatting Standards" (reproduced §Rule source).
**Predecessor:** `knowledge-base/staging/document-export.md`. This plan reuses that pipeline's
`acquire.py`/`package.py` and uses its JSON artifact as the differential oracle (§Testing posture).

## Why this plan exists

Northlake governance documents drift from GC Procedure 02-01. The drift is mechanical —
point sizes, margins, spacing, heading assignment — and correcting it by hand across a manual
does not scale.

This plan produces a **corrected copy**. The in-place Drive write (`Files.update` against the same
fileId, preserving comments and attribution) is deliberately out of scope: the transform must be
trusted before it is pointed at a live file. That write is the natural successor to this plan.

## Scope

New `scripts/format_document.py` over a `document_format/` package, sibling to `document_export/`.
Not a flag on `export_document.py` — that tool's frozen §7 CLI surface produces JSON for LLM
ingestion; a docx→docx transform is a different output class.

```
python scripts/format_document.py DOC_ID [--out-dir DIR] [--force] [--report-only]
```

**Out of scope:** in-place Drive write; revision history; GC rule 1 (document title). Heading 1
and Heading 2 were originally excluded from all processing (owner decision, 2026-09-10);
**superseded 2026-09-11** (owner review of real transform output) — see §Owner review findings
(2026-09-11) below. Front matter (title page + table of contents) is excluded from paragraph-level
processing as of the same review.

## Rule taxonomy

The eleven GC rules are not one kind of thing. Conflating them is the primary design risk.

| # | Rule | Tier | Disposition |
|---|---|---|---|
| 1 | Title centered, bold | — | **Deferred** (owner, 2026-09-10) |
| 2 | Margins 1"/1"/0.75"/0.75" | A | Enforce unconditionally |
| 3 | Left-justified, ragged right | A | Enforce via style |
| 4 | Headings bold | B | Enforce via style definition |
| 5 | Body 12pt Times New Roman | B | Enforce via `Normal` style |
| 6 | Titles 13–14pt TNR | B | 14pt→Heading 3, 13pt→Heading 4 |
| 7 | Single-spaced within paragraph | A | Enforce via style |
| 8 | Double-spaced between paragraphs | A | Paragraph spacing, **not** blank lines |
| 9 | Footer pagination from page 2 | A | Enforce unconditionally |
| 10 | Bibliography alphabetized | C | **Report only** — reordering content is destructive |
| 11 | Footnotes not used | C | **Report only** — deleting content is destructive |

**Tier A** — deterministic, document-wide, no classification needed.
**Tier B** — requires classifying what each paragraph is.
**Tier C** — detect and report; never mutate.

## Decisions

**D1 — Produce a copy, not an in-place update.** The original is the safety net while the
transform is unproven. Tradeoff: a second manual step to publish results.

**D2 — Cache is resolved by globbing `--out-dir`, not by the title-derived filename.**
`export_document.py` names its cache `<sanitized-title>.docx`, and the title comes from
`fetch_doc_title(doc_id)` — a network call. Deriving the cache name that way defeats the cache.
The out-dir is already keyed by doc id.

**D3 — Textual patterns outrank font size in heading classification.** The pattern is semantic and
self-evidencing; size is presentational and is the thing being corrected. Precedence:

1. `<authority> Policy ##: <name>` alone on a line → **Heading 3**
2. `Procedure ##-##` → **Heading 4**
3. 14pt → **Heading 3**; 13pt → **Heading 4**

Applied wherever seen; no section-boundary detection (owner decision, 2026-09-10).

**D4 — Formatting comes from styles; direct formatting is stripped.** The transform forces the
style *definitions* in `word/styles.xml` (Normal 12pt TNR; Heading 3 14pt TNR bold; Heading 4 13pt
TNR bold; spacing per rules 7/8) and then strips direct formatting so those definitions govern.
The bold lead-in is the only sanctioned direct formatting in the output.

**D5 — The strip is property-scoped, not blanket.** Removes properties styles should own (font
family, size, bold, color, alignment, spacing); preserves properties that carry meaning (italic,
super/subscript, hyperlink character style). A blanket strip would destroy Chicago-style italicized
titles throughout the manual. See OD1.

**D6 — Changes are applied silently, with a report — not as tracked formatting changes.**
`w:pPrChange`/`w:rPrChange` would make each change individually accept/reject-able, but its
rendering fidelity in Google Docs is unverified, and the copy already provides the safety net.
Tradeoff: no per-change accept/reject in Word.

**D7 — Blank-paragraph removal is guarded.** Rule 8 is satisfied by paragraph spacing, so blank
paragraphs previously inserted for spacing are removed. A paragraph is removable only if it has no
text **and** no comment range markers, no bookmarks, no drawings, no `w:sectPr`, and is not the
body's final paragraph. `document_export/comments.py` documents that an image-only paragraph
reports as empty text and that comment range markers can sit in structurally-empty paragraphs — an
unguarded delete destroys anchored images and orphans comments.

**D8 — Heading classification precedes bold lead-in processing.** `GC Policy 02:` satisfies both
the Heading 3 pattern and the ≤3-token lead-in pattern. Headings win; lead-in processing skips any
paragraph classified as a heading.

## Bold lead-in rule

Up to three leading alphabetic tokens immediately followed by a colon, where the colon is followed
by whitespace or end-of-paragraph, on a paragraph not classified as a heading. The colon is
included in the bold run. A URL scheme (`https:`) is excluded.

Three tokens is loose enough to match ordinary prose ("In the meantime: ..."). Rather than
over-fit the heuristic, the report lists every lead-in applied for review on first real runs.

## Pipeline order

Classify → normalize `styles.xml` → assign styles → strip direct formatting → apply bold lead-ins
→ remove blank-paragraph artifacts → apply margins and footer → report → write copy.

Two ordering constraints are load-bearing:
- **Classify before strip** — the 13/14pt fallback reads the direct formatting it then removes.
- **Strip before lead-ins** — otherwise the lead-ins are stripped too.

## Owner review findings (2026-09-11)

Owner reviewed real transform output (post gc-harden, all 6 stages closed) and raised three
issues, each investigated and resolved the same session:

**F1 — between-paragraph spacing (rule 8) too subtle.** The style-level `w:spacing w:after` value
was 240 twips (12pt, "one extra line") — confirmed present and correctly applied, but visually
read as no spacing next to single-spaced lines. **Resolved:** bumped to 480 twips (24pt, a full
extra blank line). `document_format/styles.py`'s `BETWEEN_PARAGRAPH_TWIPS`.

**F2 — Heading 1/Heading 2 font.** Original scope (2026-09-10) excluded Heading 1/Heading 2 from
all processing, so they stayed whatever font the source used. **Resolved, decision reversed:**
Heading 1/Heading 2 now get the same TNR+bold style-definition normalization as Heading 3/Heading 4
(D4). This removes the AC13 byte-identity guarantee for Heading 1/Heading 2 (superseded, see
Acceptance criteria below) — they are now strip-governed (D5) and D7-cleanup-governed like every
other paragraph; D3 still never *reclassifies* an existing Heading 1/Heading 2 paragraph into
Heading 3/Heading 4 (D8's heading-precedes-lead-in rule still applies to them too).

**F2a — Heading 1/Heading 2 forced sizes + all-heading centering (same-day follow-up, 2026-09-11).**
F2 above initially kept Heading 1/Heading 2 at their own existing size, reasoning GC rule 6 only
forces a size on Heading 3/Heading 4 ("titles"). The owner overrode that the same day: Heading 1 is
now forced to 16pt, Heading 2 to 15pt — a house-style choice on top of rule 6's silence, not a
reading of it, matching how Heading 3/4 already work (`HEADING1_SIZE_HALF_PT`/`HEADING2_SIZE_HALF_PT`
in `document_format/styles.py`). Separately, all four heading levels (1–4) are now centered
(`w:jc="center"` on each style definition) — GC rule 4 only says "headings are bold"; centering is
an owner house-style decision layered on top, not a GC rule reading. `strip.py`'s existing paragraph-
level `w:jc` removal (D5) already covers stripping any conflicting direct alignment on heading
paragraphs so the new centered style definition governs — no strip.py change was needed.

**F2b — broken internal links (new Tier C check, 2026-09-11).** The owner asked for a report of
links to document sections that no longer exist. Added `document_format.report.
broken_internal_link_findings`: report-only (never mutates, same disposition as rules 10/11),
flags an in-text `<w:hyperlink w:anchor="...">` whose target `<w:bookmarkStart w:name="...">` is
missing anywhere in the document. **Deliberately excludes the TOC field's own cached hyperlink
entries from the anchors it checks** (unlike rule 10/11's front-matter exclusion, which is about
skipping paragraphs entirely — this is about which anchors count as "referenced" at all). This was
an empirical finding, not an assumption: naively checking every hyperlink including the TOC's own
entries against `gc-style-test.docx` produced 193 "broken" links out of 230 referenced anchors —
Google Docs' TOC export doesn't emit a `w:bookmarkStart` for every heading it lists (its own live
TOC navigation doesn't depend on OOXML bookmarks; Word regenerates TOC fields on open), so that
reading was pure noise. Restricting the anchor scan to body-only hyperlinks (genuine in-text
cross-references, using the existing `front_matter_end` boundary) drops that fixture to 7 referenced
anchors, 6 genuinely dangling — a small, actionable, real list.

**F3 — page 1 and the TOC were being reformatted.** Discovered as a byproduct of investigating F2:
python-docx's `document.paragraphs` does not descend into a `<w:sdt>` (structured document tag),
so the existing test suite was structurally blind to the TOC's cached entries — the raw-XML
regex-based transform passes were mutating them (and the title-page paragraphs before the TOC)
the whole time without any test catching it. **Resolved:** a new front-matter boundary
(`document_format/frontmatter.py`, `front_matter_end`) — everything from the start of the document
through the paragraph containing the TOC field's closing `fldChar` (`fldCharType="end"`) is now
excluded from classification (D3), bold lead-in (D8), the direct-formatting strip (D5), blank-
paragraph cleanup (D7), and Tier C scanning (rules 10/11). A document with no TOC field has no
front matter to exclude (`front_matter_end` returns 0). Margins (rule 2) and footer pagination
(rule 9) are section-level, not paragraph-level, and stay whole-document — the owner's ask was
specifically about "text formatting and scanning".

**F4 — HeadingNChar linked character styles left on the original theme font.** Word links each
HeadingN paragraph style to a HeadingNChar *character* style (`w:type="character"`, `<w:link
w:val="HeadingN"/>`) with its own independent `rPr`. F2/F2a only ever normalized the paragraph
styles; the linked character styles kept Google Docs' original theme font (`asciiTheme=
"majorHAnsi"`). Verified against `gc-style-test.docx`: Heading1Char/2Char/3Char exist (Heading4Char
does not, in this fixture — normalization tolerates absence), all stale pre-fix. Also verified: no
run in either fixture carries an explicit `w:rStyle="HeadingNChar"`, so this was **not** the cause
of any visibly-wrong heading font in ordinary document text (already correct via the paragraph
style's own rPr) — it's a real but Word-UI-chrome-scoped inconsistency (style gallery preview /
linked-style display), fixed for correctness. **Resolved:** `_normalize_heading_char` in
`document_format/styles.py` normalizes each present HeadingNChar to TNR + bold + the same forced
size as its linked paragraph style; character styles have no `pPr`, so centering/spacing stay
paragraph-style-only, untouched here.

## Acceptance criteria

1. Given a cached `.docx` in out-dir and no `--force`, no network call is made.
2. Given `--force`, the source is re-downloaded and the cache replaced.
3. A 14pt paragraph becomes Heading 3; a 13pt paragraph becomes Heading 4.
4. A line matching `<authority> Policy ##: <name>` becomes Heading 3 regardless of current size.
5. A line matching `Procedure ##-##` becomes Heading 4 regardless of current size.
6. A paragraph beginning with ≤3 tokens and a colon has those tokens and the colon bold; a
   paragraph beginning with a URL does not.
7. Output margins are exactly 1"/1"/0.75"/0.75".
8. No run in the output carries direct font, size or bold properties except a bold lead-in.
9. Italic, super/subscript and hyperlink character styling present in the source survive.
10. Every comment in the source is present in the output with anchors intact.
11. Anchored images in the source are present in the output.
12. `f(f(x)) == f(x)` — re-running the transform on its own output changes nothing.
13. **Superseded 2026-09-11 (see §Owner review findings, F2/F2a).** Was: "Paragraphs styled
    Heading 1 or Heading 2 are byte-identical between source and output." Now: Heading 1 style
    definition is TNR+bold+centered, forced 16pt; Heading 2 is TNR+bold+centered, forced 15pt;
    their paragraphs are strip/cleanup-governed like any other non-front-matter paragraph; D3 still
    never reclassifies an existing Heading 1/2 paragraph into Heading 3/4.
14. Footnote and bibliography-ordering violations appear as report findings with no content mutated.
15. **Added 2026-09-11 (see §Owner review findings, F2b).** An in-text hyperlink whose internal
    anchor has no matching bookmark anywhere in the document appears as a report finding with no
    content mutated. The TOC field's own cached entries are not scanned for this check.

## Open decisions

**OD1 — the strip whitelist.** D5 preserves italic, super/subscript and hyperlink styling and
strips bold everywhere except lead-ins. If meaningful non-lead-in bold exists in the corpus, it
will be stripped. **Default accepted (owner, 2026-09-10)**; the report surfaces every removed
property so a wrong default is visible and cheap to reverse on the first real run.

## Testing posture

**Differential oracle already exists.** `export_document.py` is the instrument: export → transform
→ export → diff the two JSON artifacts. This gives a structured, assertable view of exactly what
changed, and directly answers AC 10/11 (comment and image preservation).

**Sample corpus:** `document_format/fixtures/gc-style-test.docx` — a real-world sample (not
synthetic), moved under version control 2026-09-10 (see `document_format/fixtures/README.md` for
provenance and an inspected-contents table). It has one `Policy ##:` line, zero `Procedure ##-##`
lines, no comments, and no tracked changes — it validates AC 3/4/7/8/9/12/13 but **not** AC 5
(Procedure pattern), 6 (has no lead-in-eligible content confirmed), or 10/11 (nothing to preserve).
A hand-built synthetic fixture on `document_export/fixtures/build_fixtures.py`'s model — carrying a
`Procedure 02-01` line, comments, and tracked changes in combination with GC-violating formatting —
is required before stage `gc-harden` closes; this sample does not substitute for it.

**Oracle regime is mixed** (CLAUDE.md §"Ordering is oracle-driven"):
- **Specifiable → test-first:** AC 1–14 above. Each has a precise answer writable before code.
- **Perceptual → Slice (ADR-0013):** "does this read as a correct governance document?" is
  recognizable on sight but not cheaply pre-specifiable. Justification for Slice: the design error
  this surfaces — a style definition that is technically conformant but visually wrong — is only
  visible in a rendered artifact.

### One growing acceptance test, not one test per stage or per AC (owner decision, 2026-09-10)

**Explicit departure from `document-export.md`'s precedent.** That plan's suite is 22 independent
`test_export_document_*` functions, one per AC, against a shared fixture-loading harness —
appropriate there because each AC checks an independently meaningful field of a read/analysis
output, and a failure in one says nothing about the others. This plan tests a single write
transform instead: each stage's output is the precondition the next stage's assertions depend on
being true, so 14 independently-green booleans would overstate confidence relative to one
accumulating pass/fail that actually reflects "is this document correctly formatted end to end."

**Mechanism:** one test function — `test_gc_style_test_docx_is_correctly_formatted` (exact home
TBD at stage `gc-slice`) — runs the full transform against
`document_format/fixtures/gc-style-test.docx` and asserts against the result. Each stage **adds
assertions to that same function**; it does not add a sibling test function or a new file. This is
`test-functional`'s coverage-inventory disposition (fully covered / **partially covered → extend**
/ no coverage → new) applied as standing policy for this plan, not decided fresh at each stage: by
construction, every stage after `gc-slice` finds partial coverage and extends it. Skipping the
coverage-inventory check because "the answer is always extend" is not license to skip *recording*
it (implementation-gate Step 4(a) still requires the recorded determination on each stage's issue).

**Second fixture is a parametrization of the same test, not a second test.** The synthetic fixture
this plan's §Testing posture flags as still-required (a `Procedure ##-##` line, comments, and
tracked changes, built on `document_export/fixtures/build_fixtures.py`'s model) becomes a second
`fixture_path` case parametrizing the one test function — covering AC 5/10/11 — rather than a
second independent test.

**What stays outside the one test:** the perceptual Slice review (stage `gc-slice`'s "does this
read as a correct governance document?" gate) is human judgment on a rendered artifact and cannot
be folded into an automated pass/fail — it is a separate, explicitly-scoped step, not a stage-5
assertion added to the growing test.

## Stages

### 1 — gc-slice
Tier A geometry plus the `styles.xml` definition pass. No classification. Produces a reviewable
document quickly. **Slice fidelity**; gate output freezes the style definitions as contract.
Authors the one test function with its initial assertions (margins, footer, style definitions) and
its human-judgment Slice review, kept separate per above.

### 2 — gc-classify
Heading classification (D3) and bold lead-in (D8). **Extends** the stage-1 test with AC 3–6
assertions; does not add a new test function.

### 3 — gc-strip
Property-scoped strip (D5) and style assignment. **Extends** the same test with the AC 8/9
invariants (no stray direct formatting; italic/super-sub/hyperlink survive).

### 4 — gc-cleanup
Guarded blank-paragraph removal (D7). **Extends** the same test with AC 10/11 (comment and image
anchors survive) — this is where the synthetic-fixture parametrization above becomes necessary,
since the real-world sample has neither comments nor tracked changes to guard.

### 5 — gc-report
Tier C findings plus the change report backing OD1. **Extends** the same test with AC 14
(report-only, no mutation) and the idempotency check (AC 12) and Heading 1/2 exclusion (AC 13).

### 6 — gc-harden
Hardening `[TST]` against the frozen AC, run against both fixture parametrizations. Blocking on
stage 1's slice per ADR-0013. Not a new test suite — verifies the one grown test is complete
against every AC in §Acceptance criteria and closes any gap found.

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
