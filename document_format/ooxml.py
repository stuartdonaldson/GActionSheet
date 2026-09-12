"""Surgical fragment editing over OOXML parts (gts-qwj5).

Paragraph-matching regex bug (owner-reported bug, 2026-09-11, discovered via
frontmatter.freeze_front_matter_formatting): the shared `<w:{tag}...>` regex
used by replace_element/for_each_element/remove_elements used a GREEDY
`[^>]*` before the `(?:/>|>.*?</w:{tag}>)` alternation. For a truly
self-closing element (`<w:p .../>`, no children at all -- common for a
genuinely empty paragraph), `[^>]*` is free to also consume the `/` right
before the closing `>` (that `/` is not itself a `>`, so the character class
allows it), leaving only a bare `>` for the alternation to match against --
which fails the `/>` branch and falls through to `>.*?</w:{tag}>`, silently
merging that "self-closing" element with everything up to the NEXT literal
`</w:{tag}>` it can find, however many sibling elements away. Concretely:
three consecutive empty `<w:p/>` paragraphs followed by a real one holding a
lone `<w:bookmarkStart>`/`<w:bookmarkEnd>` pair got matched as ONE single
fragment spanning all four -- harmless for remove_elements (whose guard-
marker check just substring-scans the whole merged blob) but silently
dropped the bookmark once for_each_element parsed+reserialized that
merged blob through ElementTree. Fixed by making `[^>]*` lazy (`[^>]*?`):
a lazy quantifier stops extending as soon as the alternation can match, so
it stops right before the `/` instead of consuming it. Pre-existing since
gts-qwj5; only ever surfaced once a pass (freeze_front_matter_formatting)
started reparsing fragments this pattern could mismatch.

document_export/package.py deliberately only reads. This transform writes, but
a full parse-mutate-reserialize of an entire part (document.xml especially)
would rewrite namespace prefixes and whitespace throughout the file, breaking
byte-identity for content this pass never touches -- front-matter/TOC
paragraphs (document_format.frontmatter) and any paragraph a mutate()
callback declines to change. Instead we regex-isolate just the element
being changed (a <w:sectPr>, a <w:style>), parse *that fragment* under a
throwaway namespaced wrapper, mutate it with ElementTree, and splice the
serialized fragment back into the original text — everything outside the
matched span is untouched byte-for-byte.
"""
from __future__ import annotations

import re
from xml.etree import ElementTree as ET

from document_export.package import NS

ET.register_namespace("w", NS["w"])
ET.register_namespace("r", NS["r"])

W = NS["w"]
R = NS["r"]


def wtag(name: str) -> str:
    return f"{{{W}}}{name}"


def rattr(name: str) -> str:
    return f"{{{R}}}{name}"


class FragmentNotFound(Exception):
    pass


_NS_DECL_RE = re.compile(r'xmlns:([\w-]+)="([^"]*)"')


def _wrapper_open_tag(xml_text: str) -> str:
    """A `<root ...>` open tag carrying every `xmlns:*` declaration found on
    xml_text's own root element (document.xml/styles.xml commonly declare
    many -- w14 paraId/textId on <w:p> is the one that first exposed this;
    document.xml also carries wp/a/pic/mc/etc for drawings), so a fragment
    referencing any of those prefixes parses standalone instead of failing
    with 'unbound prefix'. The root start tag is always near the top of the
    part, so scanning a bounded prefix is enough and avoids a full-text
    regex scan on every call. Falls back to the historical w/r-only pair if
    no declarations are found (keeps this usable on a bare fragment in
    tests). Every found prefix is also registered with ElementTree so
    mutated fragments reserialize using the same prefixes as the source
    document rather than auto-generated ones -- except a prefix already
    shaped like ElementTree's own auto-generated form ("ns0", "ns3", ...),
    which register_namespace refuses outright (ValueError: "Prefix format
    reserved for internal use"). Such a prefix can appear in the scanned
    window when an earlier pass in this pipeline reserialized a `<w:p>`
    carrying a namespace ElementTree didn't have a "nice" prefix registered
    for (e.g. a drawing's drawingml/picture namespaces, declared locally on
    the reserialized element rather than on the document root) -- ET then
    auto-numbers it and writes that literal `xmlns:ns3=...` into the
    fragment text; gts-jra7's blank-paragraph removal exposed this by
    shifting such a fragment into the first-4000-char scan window that
    previously never reached it. The declaration is still included in the
    wrapper's attrs (the fragment needs it to parse), just not re-registered
    -- ET will auto-number it again on output, which is a no-op either way
    since nothing depends on that internal prefix spelling being stable."""
    head = xml_text[:4000]
    decls = _NS_DECL_RE.findall(head)
    if not decls:
        return f'<root xmlns:w="{W}" xmlns:r="{R}">'
    # dict, not list: a fragment already reserialized by an earlier pass in
    # this same pipeline run (e.g. classify's mutated <w:p>) can carry its
    # own standalone xmlns:w/xmlns:r declaration inside the scanned head
    # window, alongside the root <w:document>'s -- same prefix, same URI,
    # but a duplicate attribute on one constructed <root ...> tag either way.
    unique = dict(decls)
    for prefix, uri in unique.items():
        if re.match(r"ns\d+$", prefix):
            continue
        ET.register_namespace(prefix, uri)
    attrs = " ".join(f'xmlns:{p}="{u}"' for p, u in unique.items())
    return f"<root {attrs}>"


def replace_element(xml_text: str, tag: str, mutate, *, match_attr: tuple[str, str] | None = None) -> str:
    """Find the first top-level `<w:{tag} ...>...</w:{tag}>` (optionally
    filtered to one carrying `match_attr = (attr_local_name, value)`), parse
    it standalone, hand the parsed Element to `mutate(el)` for in-place
    editing, and splice the reserialized element back into `xml_text`.

    Raises FragmentNotFound if no matching element exists — callers decide
    whether that is a hard error or a "nothing to do" no-op.
    """
    pattern = re.compile(rf"<w:{tag}\b[^>]*?(?:/>|>.*?</w:{tag}>)", re.S)
    open_tag = _wrapper_open_tag(xml_text)
    for m in pattern.finditer(xml_text):
        fragment = m.group(0)
        if match_attr is not None:
            attr_name, attr_value = match_attr
            if f'w:{attr_name}="{attr_value}"' not in fragment:
                continue
        wrapped = f"{open_tag}{fragment}</root>"
        root = ET.fromstring(wrapped)
        el = root[0]
        mutate(el)
        new_fragment = ET.tostring(el, encoding="unicode")
        return xml_text[: m.start()] + new_fragment + xml_text[m.end() :]
    raise FragmentNotFound(f"no <w:{tag}> matching {match_attr!r} found")


def for_each_element(
    xml_text: str, tag: str, mutate, *, skip_predicate=None, skip_before: int = 0
) -> str:
    """Visit every top-level `<w:{tag} ...>...</w:{tag}>` fragment in
    document order, unlike `replace_element` which stops at the first match.

    `skip_predicate(fragment_text)`, when given, is checked against the raw
    (unparsed) fragment text before any XML parsing happens -- use it to
    leave a fragment completely untouched, byte-for-byte, without paying a
    parse. `skip_before`, when given, leaves every fragment starting before
    that character offset untouched the same way -- the front-matter/TOC
    boundary (document_format.frontmatter.front_matter_end) is the intended
    caller. `mutate(el)` receives the parsed element for in-place editing and
    must return a truthy value iff it actually changed something; a falsy
    return also leaves the original fragment bytes untouched (no reserialize
    round-trip drift), which is what keeps byte-identity guarantees honest
    for content this pass inspects but does not end up changing.
    """
    pattern = re.compile(rf"<w:{tag}\b[^>]*?(?:/>|>.*?</w:{tag}>)", re.S)
    open_tag = _wrapper_open_tag(xml_text)
    result: list[str] = []
    last_end = 0
    for m in pattern.finditer(xml_text):
        if m.start() < skip_before:
            continue
        fragment = m.group(0)
        if skip_predicate is not None and skip_predicate(fragment):
            continue
        wrapped = f"{open_tag}{fragment}</root>"
        root = ET.fromstring(wrapped)
        el = root[0]
        changed = mutate(el)
        if not changed:
            continue
        new_fragment = ET.tostring(el, encoding="unicode")
        result.append(xml_text[last_end : m.start()])
        result.append(new_fragment)
        last_end = m.end()
    result.append(xml_text[last_end:])
    return "".join(result)


def remove_elements(xml_text: str, tag: str, should_remove, *, skip_before: int = 0) -> str:
    """Delete every top-level `<w:{tag} ...>...</w:{tag}>` fragment for which
    `should_remove(fragment_text, is_last)` returns True.

    Operates on the raw (unparsed) fragment text -- no ElementTree
    parse/reserialize round-trip, since deletion doesn't require mutating
    survivors, so untouched fragments stay byte-for-byte identical. `is_last`
    is True only for the last matching fragment in document order, so a
    caller can guard the body's final paragraph (as D7 requires for blank-
    paragraph cleanup) without tracking indices itself. `skip_before`, when
    given, makes every fragment starting before that character offset
    ineligible for removal regardless of `should_remove` -- the front-matter/
    TOC boundary (document_format.frontmatter.front_matter_end) is the
    intended caller; `is_last` is still computed over the full, unfiltered
    match list so it keeps tracking the body's true final paragraph.
    """
    pattern = re.compile(rf"<w:{tag}\b[^>]*?(?:/>|>.*?</w:{tag}>)", re.S)
    matches = list(pattern.finditer(xml_text))
    if not matches:
        return xml_text
    last_index = len(matches) - 1
    parts: list[str] = []
    cursor = 0
    for i, m in enumerate(matches):
        if m.start() < skip_before:
            continue
        fragment = m.group(0)
        if should_remove(fragment, i == last_index):
            parts.append(xml_text[cursor : m.start()])
            cursor = m.end()
    parts.append(xml_text[cursor:])
    return "".join(parts)
