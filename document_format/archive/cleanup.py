r"""Guarded blank-paragraph removal (D7), stage gc-cleanup (gts-jra7).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Rule 8 (double-spacing between paragraphs) is satisfied by paragraph
spacing (styles.py / D4), so blank paragraphs previously inserted by hand
for visual spacing are now redundant and removed. D7's guard exists because
document_export/comments.py documents that an image-only paragraph reports
as empty visible text, and comment range markers can sit inside a
structurally-empty paragraph -- an unguarded delete on "no text" alone would
destroy anchored images and orphan comments.

A paragraph is removable only if ALL of:
  - it has no visible text (no non-whitespace inside any <w:t>)
  - it carries no comment range marker (w:commentRangeStart/End or
    w:commentReference)
  - it carries no bookmark (w:bookmarkStart/End)
  - it carries no drawing/picture/object (w:drawing, w:pict, w:object)
  - it carries no w:sectPr (a mid-document section break)
  - it carries no field-code marker (w:fldChar, w:instrText) -- see below
  - it is not the body's final paragraph (checked independently of the
    above -- Word requires the body to end in a paragraph or a bare sectPr,
    and the last paragraph is otherwise structurally load-bearing)

Field-code guard (owner-reported bug, 2026-09-11): a complex field's
begin/instrText/separate/end w:fldChar sequence is not required to stay
inside one paragraph -- Google Docs' export was observed splitting a
self-referencing heading's HYPERLINK field across THREE <w:p> elements: an
unrelated paragraph carrying the field's `begin` + instrText + `separate`,
a `pStyle="Heading2"` paragraph carrying only that field's `end` immediately
followed by a *second* field's `begin` (no visible text -- exactly what
`_is_blank` flags), and a third paragraph (inside a Google revision-history
`<w:sdt>`) carrying the second field's instrText + `separate` + the actual
displayed heading text. Deleting the middle (all-fldChar, blank-looking)
paragraph orphans both fields -- the surviving instrText is no longer
bounded by a `begin`/`separate` pair, so Word can no longer suppress it as
field source code, and it renders as literal visible text (` HYPERLINK \l
"_heading=h.xxxxxxx" ` concatenated with the heading's own text). This is
D7's blank-paragraph guard operating exactly as designed against a
structural pattern it didn't yet know to protect -- the same "structurally
non-blank despite empty visible text" class as the comment/bookmark/drawing
guards above, just discovered later.

Heading1/2 paragraphs were originally never removed regardless of blank
status, matching the plan Scope's original blanket exclusion of them from
all processing; owner review of real output (2026-09-11) reversed that --
blank Heading1/2 paragraphs are now subject to the same D7 guard as any
other paragraph. Front matter (title page + TOC) is excluded instead -- see
the front_matter_end parameter on apply_blank_paragraph_cleanup and
document_format.frontmatter.front_matter_end.

Pipeline position (plan's §Pipeline order): runs after the bold lead-in
(classify.apply_leadin) and before margins/footer (geometry.apply_margins /
apply_footer_pagination) -- see transform.py.
"""
from __future__ import annotations

from gcformat_spec.cleanup import should_remove as _should_remove
from nuuts_docx.ooxml import remove_elements

# gts-atpv.33: the blank-paragraph detection predicates (is_blank,
# has_guard_marker, should_remove) now live in gcformat_spec.cleanup (the
# oracle) -- this module imports should_remove rather than redefining it, so
# detection and removal cannot drift apart.


def apply_blank_paragraph_cleanup(document_xml: str, front_matter_end: int = 0) -> str:
    """D7: remove every guard-clear blank paragraph from word/document.xml.
    front_matter_end (document_format.frontmatter.front_matter_end), when
    non-zero, makes every paragraph before that offset ineligible for
    removal -- front matter/TOC paragraphs are left alone (owner decision
    2026-09-11)."""
    return remove_elements(document_xml, "p", _should_remove, skip_before=front_matter_end)
