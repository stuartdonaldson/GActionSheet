"""Heading classification (D3) and bold lead-in (D8), stage gc-classify
(gts-2sw4).

Concise current-state spec: knowledge-base/references/gc-formatting-spec.md

Both operations visit every paragraph once, in the order the plan's Pipeline
order section specifies: classify first, then -- for whichever paragraph did
NOT end up classified as a heading -- apply the bold lead-in (D8: "heading
classification precedes bold lead-in processing").

Heading 1 / Heading 2 paragraphs were originally excluded from this pass
entirely (plan's Scope section, AC13); owner review of real output
(2026-09-11) reversed that for styles.py's style-*definition* normalization,
but paragraphs already carrying pStyle Heading1/Heading2 still never get
*reclassified* by D3's pattern/size rules here -- they are recognized as
already-classified headings (see EXCLUDED_STYLES/_classify_only) exactly
like this module already treats a paragraph already styled Heading3/
Heading4 whose text/size doesn't warrant a change. The bold lead-in (D8)
still skips any paragraph carrying any Heading* style, via the generic
current_style.startswith("Heading") check in _leadin_only.

Front matter (title page + TOC) is excluded from both passes -- see
document_format.frontmatter.front_matter_end and the front_matter_end
parameter on apply_classification/apply_leadin below (owner decision
2026-09-11).

Two ordering notes carried forward from the plan, not yet load-bearing
because their neighbours don't exist yet:
  - "Classify before strip" -- the font-size fallback below reads whatever
    direct w:sz a run still carries. Stage gc-strip (stage 3) will remove
    that direct formatting; this stage must keep running before it does.
  - "Strip before lead-ins" -- stage 3's strip must not remove the bold this
    stage adds. Not exercised yet since strip does not exist.

Tracked-change interaction (gc-harden finding, gts-0hbx): a paragraph's live
text includes accepted-but-unreviewed insertions (<w:ins><w:r>...</w:r>
</w:ins>) as well as ordinary direct <w:r> children -- a Procedure/Policy
pattern or lead-in colon authored as part of a tracked-change insertion must
still classify. <w:del> children are excluded from every text collection
here: deleted text is leaving the document and must not influence what
survives. See _collect_runs_with_parent.
"""
from __future__ import annotations

import re
from xml.etree import ElementTree as ET

from nuuts_docx.ooxml import for_each_element, wtag

HEADING1 = "Heading1"
HEADING2 = "Heading2"
HEADING3 = "Heading3"
HEADING4 = "Heading4"

# Paragraphs already styled Heading1/Heading2 are never *reclassified* by D3
# pattern/size rules (owner decision 2026-09-11 -- see module docstring);
# this no longer means "excluded from all processing" (strip.py/cleanup.py
# now process them like any other heading), just "already a heading, D3
# does not override that".
EXCLUDED_STYLES = {HEADING1, HEADING2}

# Mirrors styles.HEADING3_SIZE_HALF_PT / HEADING4_SIZE_HALF_PT (14pt/13pt in
# half-points) -- duplicated as plain constants here rather than imported so
# this module has no dependency on the style-*definition* module; the two
# are independent facts that happen to share a value (D3 rule 3 vs D4).
HEADING3_SIZE_HALF_PT = 28  # 14pt
HEADING4_SIZE_HALF_PT = 26  # 13pt

# D3 rule 1: "<authority> Policy ##: <name>", alone on the paragraph. The
# authority is required to sit directly at the start of the paragraph (1-4
# Title-Case words) so a paragraph that only *mentions* a policy mid-sentence
# ("Coordination:  Also see Church Policy 04: ...") does not match -- ^
# anchors to the very first character, so no prefix words are tolerated.
_AUTHORITY = r"[A-Z][A-Za-z]*(?:\s+[A-Z][A-Za-z]*){0,3}"
POLICY_RE = re.compile(rf"^{_AUTHORITY}\s+Policy\s+\d+\s*:\s*\S.*$", re.S)

# D3 rule 2: "Procedure ##-##", same authority-prefix anchoring as above.
# Deliberately the literal singular "Procedure" per the plan's wording --
# "Procedures" (plural) is not this pattern.
PROCEDURE_RE = re.compile(rf"^{_AUTHORITY}\s+Procedure\s+\d+-\d+\b.*$", re.S)

# Bold lead-in (D8 / plan's "Bold lead-in rule" section): up to three
# leading alphabetic tokens immediately followed by a colon, the colon
# itself followed by whitespace or end-of-paragraph. An optional single
# leading "*" is tolerated directly against the first token (owner-reported
# 2026-09-11: source paragraphs like "*Discernment: ..." exist) and is
# itself included in the bold span -- owner decision: bold the asterisk
# along with the rest of the lead-in rather than special-casing it out.
_LEADIN_RE = re.compile(r"^\*?(?:[A-Za-z]+\s+){0,2}[A-Za-z]+:(?=\s|$)")

# URL schemes excluded even though "https:" alone would otherwise satisfy
# the single-token form of the pattern above (a genuine "scheme://..." URL
# is already excluded structurally -- the colon there is followed by "/",
# not whitespace/EOL -- this list catches the "scheme: text" edge case the
# plan calls out explicitly).
URL_SCHEMES = {"http", "https", "ftp", "ftps", "mailto", "file", "ssh", "tel", "data"}


def classify_style(text: str, direct_size_half_pt: int | None) -> str | None:
    """Pure D3 classification: given a paragraph's full text and the
    half-point size of its direct run formatting (or None if it has none),
    return the style_id this paragraph should be assigned, or None if
    nothing about it warrants a heading assignment. Text pattern outranks
    size (D3); an empty/whitespace-only text never classifies."""
    stripped = text.strip()
    if not stripped:
        return None
    if POLICY_RE.match(stripped):
        return HEADING3
    if PROCEDURE_RE.match(stripped):
        return HEADING4
    if direct_size_half_pt == HEADING3_SIZE_HALF_PT:
        return HEADING3
    if direct_size_half_pt == HEADING4_SIZE_HALF_PT:
        return HEADING4
    return None


def leadin_bold_length(text: str) -> int | None:
    """Pure D8 lead-in detection: given a paragraph's full text, return the
    number of leading characters (including the colon) that should be bold,
    or None if no lead-in applies. Excludes the single-token URL-scheme
    case explicitly."""
    m = _LEADIN_RE.match(text)
    if m is None:
        return None
    matched = m.group(0)
    tokens = matched[:-1].split()
    if len(tokens) == 1 and tokens[0].lower() in URL_SCHEMES:
        return None
    return len(matched)


def _run_text(run_el) -> str:
    t = run_el.find(wtag("t"))
    return (t.text or "") if t is not None and t.text else ""


def _collect_runs_with_parent(p_el):
    """Runs contributing live text for classification/lead-in purposes:
    direct <w:r> children of the paragraph, plus <w:r> children of any
    direct <w:ins> child -- an accepted tracked-change insertion is live
    document content and must count toward heading-pattern and lead-in
    decisions the same as ordinary text (gc-harden finding, gts-0hbx:
    "Northlake Procedure 02-01: ..." wrapped in w:ins was previously
    invisible to classify_style). <w:del> children are excluded entirely --
    deleted text is leaving the document and must not influence what stays.
    Returns (parent_el, run_el) tuples in document order so a caller can
    locate/mutate a run relative to its *actual* parent (p_el for a direct
    run, the w:ins element for a nested one) -- required because
    ElementTree's .remove()/.insert() are parent-relative operations."""
    pairs = []
    for child in list(p_el):
        if child.tag == wtag("r"):
            pairs.append((p_el, child))
        elif child.tag == wtag("ins"):
            for ins_child in list(child):
                if ins_child.tag == wtag("r"):
                    pairs.append((child, ins_child))
    return pairs


def _direct_size_half_pt(runs) -> int | None:
    for r in runs:
        rpr = r.find(wtag("rPr"))
        if rpr is None:
            continue
        sz = rpr.find(wtag("sz"))
        if sz is not None:
            val = sz.get(wtag("val"))
            if val is not None:
                try:
                    return int(val)
                except ValueError:
                    continue
    return None


def _current_style(p_el) -> str | None:
    ppr = p_el.find(wtag("pPr"))
    if ppr is None:
        return None
    pstyle = ppr.find(wtag("pStyle"))
    if pstyle is None:
        return None
    return pstyle.get(wtag("val"))


def _is_list_item(p_el) -> bool:
    """True when `p_el` carries a `<w:numPr>` (list membership -- numbered or
    bulleted, both: a list item's rendered text is never a structural
    "title" in GC 02-01's sense, list numbering/bullets are metadata, not
    part of the paragraph's own text). Owner decision, 2026-09-21: rule 6/6b
    classification must never act on list content, else a coincidental
    "<Authority> Policy ##:"/"<Authority> Procedure ##-##" text match inside
    a numbered list turns a list item into a Heading 3/4."""
    ppr = p_el.find(wtag("pPr"))
    if ppr is None:
        return False
    return ppr.find(wtag("numPr")) is not None


def _set_style(p_el, style_id: str) -> None:
    ppr = p_el.find(wtag("pPr"))
    if ppr is None:
        ppr = p_el.makeelement(wtag("pPr"), {})
        p_el.insert(0, ppr)
    pstyle = ppr.find(wtag("pStyle"))
    if pstyle is None:
        pstyle = ppr.makeelement(wtag("pStyle"), {})
        ppr.insert(0, pstyle)
    pstyle.set(wtag("val"), style_id)


def _add_bold(rpr) -> None:
    """Insert <w:b/> at the correct CT_RPr sequence position (right after
    w:rStyle/w:rFonts, ahead of everything else) -- mirrors styles.py's
    ordering care for the same schema constraint, at the run level instead
    of the style-definition level."""
    existing = rpr.find(wtag("b"))
    if existing is not None:
        rpr.remove(existing)
    insert_at = 0
    for i, child in enumerate(list(rpr)):
        if child.tag in (wtag("rStyle"), wtag("rFonts")):
            insert_at = i + 1
    rpr.insert(insert_at, rpr.makeelement(wtag("b"), {}))


def _clone(el):
    return ET.fromstring(ET.tostring(el, encoding="unicode"))


def _split_run(run_el, split_at: int):
    """Split a run whose <w:t> text is longer than split_at into (prefix,
    remainder) runs, both clones of run_el with the same rPr except the
    prefix will have bold added by the caller. xml:space=preserve is forced
    on both halves since either can now start/end with whitespace that
    would otherwise be collapsed."""
    prefix = _clone(run_el)
    remainder = _clone(run_el)
    prefix_t = prefix.find(wtag("t"))
    remainder_t = remainder.find(wtag("t"))
    full_text = prefix_t.text or ""
    prefix_t.text = full_text[:split_at]
    remainder_t.text = full_text[split_at:]
    for t_el in (prefix_t, remainder_t):
        t_el.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    return prefix, remainder


def _apply_leadin(p_el) -> bool:
    pairs = _collect_runs_with_parent(p_el)
    if not pairs:
        return False
    full_text = "".join(_run_text(r) for _, r in pairs)
    n = leadin_bold_length(full_text)
    if n is None:
        return False

    pos = 0
    changed = False
    for parent_el, run_el in pairs:
        text = _run_text(run_el)
        run_len = len(text)
        if run_len == 0:
            continue
        run_start = pos
        run_end = pos + run_len
        pos = run_end

        if run_start >= n:
            break

        if run_end <= n:
            rpr = run_el.find(wtag("rPr"))
            if rpr is None:
                rpr = run_el.makeelement(wtag("rPr"), {})
                run_el.insert(0, rpr)
            _add_bold(rpr)
            changed = True
            if run_end == n:
                break
            continue

        # Lead-in boundary falls inside this run's text -- split it. parent_el
        # is the run's real parent (p_el for a direct run, the enclosing
        # w:ins for one contributed by a tracked-change insertion).
        split_at = n - run_start
        idx = list(parent_el).index(run_el)
        prefix, remainder = _split_run(run_el, split_at)
        prefix_rpr = prefix.find(wtag("rPr"))
        if prefix_rpr is None:
            prefix_rpr = prefix.makeelement(wtag("rPr"), {})
            prefix.insert(0, prefix_rpr)
        _add_bold(prefix_rpr)
        parent_el.remove(run_el)
        parent_el.insert(idx, remainder)
        parent_el.insert(idx, prefix)
        changed = True
        break

    return changed


def _make_classify_only(reclassified: list[dict] | None):
    """Closure so apply_classification can thread an optional change-log
    list through for_each_element's single-arg mutate(el) callback."""

    def _classify_only(p_el) -> bool:
        """D3 style assignment only -- no lead-in. Split out of the original
        combined gts-2sw4 function (gc-strip, gts-uy6d) so transform.py can
        run document_format.strip's property-scoped strip between style
        assignment and bold lead-in, per the plan's Pipeline order ('strip
        before lead-ins')."""
        current_style = _current_style(p_el)
        if current_style in EXCLUDED_STYLES:
            return False  # already Heading1/2 -- D3 does not reclassify an existing heading
        if _is_list_item(p_el):
            return False  # owner decision 2026-09-21: list content is never classified

        pairs = _collect_runs_with_parent(p_el)
        runs = [r for _, r in pairs]
        text = "".join(_run_text(r) for r in runs)

        new_style = classify_style(text, _direct_size_half_pt(runs))
        if new_style is not None and new_style != current_style:
            _set_style(p_el, new_style)
            if reclassified is not None:
                reclassified.append(
                    {"text": text.strip()[:80], "from": current_style, "to": new_style}
                )
            return True
        return False

    return _classify_only


def _make_leadin_only(leadins_applied: list[str] | None):
    """Closure so apply_leadin can thread an optional change-log list
    through for_each_element's single-arg mutate(el) callback."""

    def _leadin_only(p_el) -> bool:
        """D8 bold lead-in only, reading the pStyle already assigned by
        apply_classification (or present in the source) to decide the
        classified-as-heading skip -- must run after apply_classification
        and, per the plan's Pipeline order, after strip (gts-uy6d) so the
        strip does not remove the bold this adds."""
        current_style = _current_style(p_el)
        if current_style is not None and current_style.startswith("Heading"):
            return False  # D8: classified-as-heading paragraphs skip lead-in (covers Heading1-4)
        changed = _apply_leadin(p_el)
        if changed and leadins_applied is not None:
            pairs = _collect_runs_with_parent(p_el)
            text = "".join(_run_text(r) for _, r in pairs)
            n = leadin_bold_length(text)
            if n is not None:
                leadins_applied.append(text[:n])
        return changed

    return _leadin_only


def apply_classification(
    document_xml: str, reclassified: list[dict] | None = None, front_matter_end: int = 0
) -> str:
    """Classify every paragraph (D3), assigning w:pStyle where warranted.
    Heading 1/2 paragraphs already carrying that style are never
    reclassified by D3 (see EXCLUDED_STYLES / module docstring, owner
    decision 2026-09-11) but ARE now parsed like any other paragraph.
    front_matter_end (document_format.frontmatter.front_matter_end), when
    non-zero, leaves every paragraph before that offset untouched --
    front-matter/TOC paragraphs are not classified. Does not apply the bold
    lead-in -- see apply_leadin, and transform.py's Pipeline-order
    sequencing of the two around document_format.strip.

    reclassified, when given, is appended with one {"text", "from", "to"}
    dict per paragraph whose style was actually changed -- D3/D8's
    change-log entry for the report."""
    return for_each_element(
        document_xml,
        "p",
        _make_classify_only(reclassified),
        skip_before=front_matter_end,
    )


def apply_leadin(
    document_xml: str, leadins_applied: list[str] | None = None, front_matter_end: int = 0
) -> str:
    """Apply the bold lead-in (D8) to every paragraph not classified as a
    heading (by pStyle already present, whether assigned by
    apply_classification or pre-existing in the source). Must run after
    document_format.strip.apply_direct_formatting_strip per the plan's
    Pipeline order ('strip before lead-ins'). front_matter_end, when
    non-zero, leaves front-matter/TOC paragraphs untouched (owner decision
    2026-09-11) -- see apply_classification.

    leadins_applied, when given, is appended with the bold lead-in text
    (tokens + colon) of every paragraph actually bolded -- the change-log
    entry for the report."""
    return for_each_element(
        document_xml,
        "p",
        _make_leadin_only(leadins_applied),
        skip_before=front_matter_end,
    )
