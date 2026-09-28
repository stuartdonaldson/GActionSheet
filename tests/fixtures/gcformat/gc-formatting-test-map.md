# GC Formatting Test Fixture Map

Fixture: `gc-master-formatting-test-fixture.docx`

Purpose: provide deterministic inputs for every rule and structural behavior currently described in `gc-formatting-spec.md`. The fixture intentionally contains nonconforming formatting and report-only defects. It is test data, not governance language.

## Rule coverage

| Spec item | Fixture trigger | Expected formatter/report behavior |
|---|---|---|
| 1 — document title | Cover page `GOVERNANCE MANUAL` | Rule is currently deferred; no title-specific mutation assertion. Cover remains useful as front-matter regression input. |
| 2 — margins | Section beginning `[T02-SECT]` | Set section margins to 1" top/bottom and 0.75" left/right. |
| 3 — left/ragged right | `[T03-05-07-08]` | Remove direct justification so Normal style governs left/ragged-right text. |
| 4 — headings bold | `[T04-H1]` through `[T04-H4]` | Heading 1–4 paragraph styles and linked character styles become bold. |
| 4a — heading color black | Same heading targets; styles intentionally contain literal and theme colors | Force literal black and remove theme color/tint/shade attributes. |
| 4b — headings centered | Same heading targets | Heading 1–4 styles become centered. |
| 5 — body 12 pt TNR | `[T03-05-07-08]` and Normal style | Normal style becomes 12 pt Times New Roman; direct run font/size removed where strip applies. |
| 6 — 13/14 pt titles | `[T06-SIZE14]`, `[T06-SIZE13]` | Size-only 14 pt classifies Heading 3; size-only 13 pt classifies Heading 4. |
| 6 — policy/procedure titles | `Finance Committee Policy 98:` and `FIC Procedure 98-01:` | Policy pattern classifies Heading 3; procedure pattern classifies Heading 4. |
| 6a — H1/H2 size | `[T04-H1]`, `[T04-H2]` | Force Heading 1 to 16 pt and Heading 2 to 15 pt. |
| 6b — pattern precedence | `[T06-PATTERN-POLICY]`, `[T06-PATTERN-PROC]` | Pattern wins over conflicting direct size. |
| 7 — single spacing | `[T03-05-07-08]` and Normal/heading styles | Set line spacing to 240/auto. |
| 8 — paragraph spacing | `[T03-05-07-08]` and styles | Set after-spacing to 240 twips rather than relying on blank paragraphs. |
| 8a — bold lead-in | `Purpose: [T08A-1]`, `Related Governance: [T08A-2]`, `Very Short Label: [T08A-3]`, `*Discernment: [T08A-STAR]` | Bold only the recognized lead-in through the colon. |
| 8a exclusions | `This Label Has Six Tokens Right: [T08A-6]`, `https: [T08A-URL]`, Heading 4 `Purpose: [T08A-HEADING]` | Six-token label (rule 8a's cap is 5) and URL scheme are not lead-ins; heading classification wins. |
| 8b — numeric list spacing | `[T08B-L1-*]` and `[T08B-L2-*]` | Same-numId consecutive numeric items have 0 after-spacing except final item; numId boundary receives standard spacing. |
| 8b bullet exclusion | `[T08B-BULLET-*]` | Bullet list is not processed by numeric-list-specific spacing logic. |
| 9 — footer pagination | First/default footer split exists but `w:titlePg` is intentionally absent | Activate first-page footer split. Page 1 should use blank first footer; default footer with PAGE field begins on page 2. |
| 10 — bibliography | Exact `Bibliography` heading followed by Zulu, Adams, no-author entry | Report out-of-order bibliography; do not reorder source content. |
| 11 — footnotes | `[T11-FOOTNOTE]` | Report one true `w:footnoteReference`; do not mutate note content. |
| 11a — broken internal links | `[T11A-LINKS]` | Valid `fixture_valid_target` link passes; `fixture_missing_target` is reported with visible link text. |
| Front matter exclusion | Cover + TOC through complex TOC field end | Exclude from classification, lead-in mutation, direct-format strip, blank cleanup, and rule 10/11/11a scans. TOC cached broken links should not produce dangling-link findings. |
| Direct-format strip | `[T03-05-07-08]` | Remove run `rFonts/sz/szCs/b/bCs/color` and paragraph `jc/spacing`. |
| Preserve italics/sub/superscript | `[T-STRIP-PRESERVE]` | Preserve italic and `vertAlign` while stripping the targeted direct-format properties. |
| Preserve hyperlink formatting | `[T-HYPERLINK-PRESERVE]` | Do not strip formatting inside `<w:hyperlink>`. |
| Tracked insertion | `[T-TRACKED]` NEWTRACKED | Strip-governed like an ordinary inserted run. |
| Tracked deletion | `[T-TRACKED]` OLDTRACKED | Do not modify deleted run formatting. |
| Blank cleanup — removable | First blank paragraph after `[T-BLANK-BEGIN]` | Remove it. |
| Blank cleanup — bookmark | Blank paragraph containing `fixture_blank_bookmark` | Preserve it. |
| Blank cleanup — comment | Text-empty paragraph with comment range markers | Preserve it. |
| Blank cleanup — drawing | Text-empty paragraph containing transparent drawing | Preserve it. |
| Blank cleanup — field markers | Split PAGE field begin/instr/separate/end paragraphs | Preserve field-marker paragraphs. |
| Blank cleanup — sectPr | Blank section-break paragraph before `[T02-SECT]` | Preserve it. |
| Blank cleanup — final paragraph | Final body paragraph | Preserve it. |
| Idempotency | Entire fixture | Run transform twice; second-pass `document.xml` and `styles.xml` must be byte-identical to first-pass output. |

## Suggested automated assertions

1. Locate test cases by their `[T...]` markers rather than by paragraph index.
2. Verify style definitions and paragraph/run XML after the first transform.
3. Verify report findings for bibliography, footnote, broken link, and any footer setup warnings.
4. Run the transform a second time and byte-compare `word/document.xml` and `word/styles.xml`.
5. Keep this fixture immutable; create expected-output snapshots separately so a formatter bug cannot rewrite its own test input.

---

## Corrections against the committed fixture (2026-09-20)

Measured against `gc-master-formatting-test-fixture.docx`
(sha256 `5d04081a95885bb96d5fbb2ccc49cd8c70e9ccf750388b77219f8ef6a764d9f9`):

- **Rule 9 row** — "`w:titlePg` is intentionally absent" is true of **section 1 only**. The
  document has **two** `w:sectPr`: section 1 carries both footer references and no `w:titlePg`
  (the intended trigger); section 2 carries `w:titlePg` already and **no** footer references.
  Rule 9's assertion must name the section it is about.
- **Rule 2 row** — the two sections also differ in margins: section 1 is conformant
  (1"/1"/0.75"/0.75"), section 2 is not (1.25"/0.6"/1.35"/0.45"). The rule-2 assertion must check
  **every** section, not `doc.sections[0]`. See the multi-section defect this exposed.

This file is the reviewable manifest for a binary fixture. The fixture itself is immutable: its
sha256 is pinned by the integrity test, and every `[T...]` marker listed above is asserted present.
