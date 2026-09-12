"""Tier C detection (rule 10 bibliography order, rule 11 footnote usage,
broken internal links), stage gc-report (gts-lx1h) + owner follow-up
(2026-09-11).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Tier C rules never mutate content (plan's Rule taxonomy: "detect and
report; never mutate" -- reordering a bibliography or deleting a footnote
would destroy content the plan explicitly rules out touching). All three
scans here are pure read-only scans over word/document.xml text, returning
finding strings for report["findings"] -- the same list
geometry.apply_footer_pagination already appends can't-enforce warnings to.

Front matter (title page + TOC) is excluded from the rule 10/11 scans -- a
front_matter_end offset (document_format.frontmatter.front_matter_end), when
given, is used to skip any paragraph starting before it (owner decision
2026-09-11: "scanning" should also start after the TOC, same as the
paragraph-formatting passes).

broken_internal_link_findings deliberately does NOT follow that same
exclusion for the *anchors it collects as references* -- it only checks
hyperlink anchors from the body (post front_matter_end), never the TOC
field's own cached entries. This was empirically decided, not assumed:
inspecting document_format/fixtures/gc-style-test.docx directly showed the
TOC field alone references 230 unique heading anchors against only 55 real
<w:bookmarkStart> targets in the whole document -- 193 "missing". That is
not 193 real dangling cross-references; it is Google Docs' export leaving
the TOC's cached hyperlink entries unresolved against explicit bookmarks
(Docs' own live TOC navigation doesn't depend on them, and Word regenerates
TOC fields on open). Restricting the anchor scan to body-only hyperlinks
(genuine in-text cross-references like "see Policy 02") against the SAME
fixture drops that to 7 referenced anchors, 6 unmatched -- a small,
plausible, actually-actionable list. Bookmark *targets*, by contrast, are
collected from the whole document (front matter included) since a body
cross-reference can legitimately target a heading whose bookmark happens to
sit before the front-matter boundary.
"""
from __future__ import annotations

import re

_P_RE = re.compile(r"<w:p\b[^>]*(?:/>|>.*?</w:p>)", re.S)
_PSTYLE_RE = re.compile(r'<w:pStyle w:val="([^"]*)"')
_T_RE = re.compile(r"<w:t\b[^>]*>(.*?)</w:t>", re.S)
_HYPERLINK_RE = re.compile(
    r'<w:hyperlink\b[^>]*\bw:anchor="([^"]+)"[^>]*(?:/>|>.*?</w:hyperlink>)', re.S
)
_BOOKMARK_NAME_RE = re.compile(r'<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"')

HEADING_STYLES = {"Heading1", "Heading2", "Heading3", "Heading4", "Heading5", "Heading6"}


def _paragraph_text(fragment: str) -> str:
    return "".join(_T_RE.findall(fragment))


def _paragraph_style(fragment: str) -> str | None:
    m = _PSTYLE_RE.search(fragment)
    return m.group(1) if m else None


def footnote_usage_findings(document_xml: str, front_matter_end: int = 0) -> list[str]:
    """Rule 11: footnotes are not used. Report-only -- deleting a
    w:footnoteReference would silently drop content (Tier C disposition).
    front_matter_end, when non-zero, excludes any reference before that
    offset (front matter/TOC)."""
    body = document_xml[front_matter_end:]
    count = body.count("<w:footnoteReference")
    if count == 0:
        return []
    return [f"rule 11: {count} footnote reference(s) present — footnotes should not be used"]


def _bibliography_entries(document_xml: str, front_matter_end: int = 0) -> list[str]:
    """Every non-blank paragraph's text between a heading paragraph whose
    text is exactly "Bibliography" (case-insensitive) and the next heading
    paragraph (or end of document). front_matter_end, when non-zero, skips
    any paragraph starting before that offset."""
    entries: list[str] = []
    in_section = False
    for m in _P_RE.finditer(document_xml):
        if m.start() < front_matter_end:
            continue
        fragment = m.group(0)
        text = _paragraph_text(fragment).strip()
        is_heading = _paragraph_style(fragment) in HEADING_STYLES
        if in_section and is_heading:
            break
        if is_heading and text.casefold() == "bibliography":
            in_section = True
            continue
        if in_section and text:
            entries.append(text)
    return entries


def _sort_key(entry: str) -> str:
    """Rule 10's wording is "alphabetical by author's last name or, when
    there is no author, by title". A typical "Last, First. Title..." entry
    sorts on the text before its first comma (the last name); an entry with
    no comma (no stated author) sorts on its own full text, which is
    effectively the title."""
    head, sep, _ = entry.partition(",")
    return (head if sep else entry).strip().casefold()


def bibliography_order_findings(document_xml: str, front_matter_end: int = 0) -> list[str]:
    """Rule 10: bibliography entries alphabetical by author's last name (or
    title when there is no author). Report-only -- reordering the source
    text would be destructive (Tier C disposition). front_matter_end, when
    non-zero, excludes front matter/TOC from the scan."""
    entries = _bibliography_entries(document_xml, front_matter_end)
    findings = []
    for a, b in zip(entries, entries[1:]):
        if _sort_key(a) > _sort_key(b):
            findings.append(
                f"rule 10: bibliography entry {a[:60]!r} appears before {b[:60]!r} "
                "out of alphabetical order"
            )
    return findings


def broken_internal_link_findings(document_xml: str, front_matter_end: int = 0) -> list[str]:
    """Report-only (owner decision 2026-09-11): internal cross-reference
    hyperlinks (<w:hyperlink w:anchor="...">) in the body whose target
    bookmark (<w:bookmarkStart w:name="...">) no longer exists anywhere in
    the document -- a "see Policy 02" link left dangling after that heading
    was renamed, moved, or deleted. Never mutates; a dangling link is
    content the owner needs to fix by hand, not something safe to
    auto-repair (the correct target is ambiguous).

    Anchors are collected only from hyperlinks in the body (after
    front_matter_end) -- the TOC field's own cached entries are excluded by
    design, not merely by the same skip-before convention as rule 10/11; see
    module docstring for the empirical reason. Bookmark targets are
    collected from the whole document, front matter included.

    Each finding includes the link's own visible text (owner-reported
    2026-09-11: the anchor id alone gave no way to find the broken link
    in the document by searching) -- the first non-empty <w:t> found inside
    that <w:hyperlink>, or "(no visible text)" if the link wraps none. When
    the same anchor is referenced by more than one hyperlink, one finding is
    still emitted per distinct hyperlink location (not deduplicated to one
    per anchor), since each is a separate place in the document the owner
    needs to go fix."""
    body = document_xml[front_matter_end:]
    targets = set(_BOOKMARK_NAME_RE.findall(document_xml))
    findings = []
    for m in _HYPERLINK_RE.finditer(body):
        anchor = m.group(1)
        if anchor in targets:
            continue
        text = _paragraph_text(m.group(0)).strip() or "(no visible text)"
        findings.append(
            f"broken internal link: anchor {anchor!r} (link text: {text[:80]!r}) "
            "has no matching bookmark/heading target"
        )
    return findings
