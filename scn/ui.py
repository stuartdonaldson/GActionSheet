"""
ui.py — Playwright page-object UI driver (GTaskSheet-5vwu.10).

Spec: docs/atdd/atdd-lifecycle.md §16.8, §16.11 #8
Design: docs/atdd/scenario-harness-design.md §3.8

Public API exposed as scn.ui (attach to ScenarioSession after creation):
    scn.ui = UiDriver(page, doc_id=scn.doc_id)

  locate(*, text, alt, occurrence, next) -> Locator
  hover(locator, *, timeout) -> Card
  hover_until(locator, *, timeout) -> Card
  click(locator, *, timeout) -> None
  mouse_down_hold(locator, *, timeout) -> None
  set_status(card, status) -> None
  create_action(target) -> None
  expect_visible(card, *, timeout) -> None
  expect_alt(locator, text, *, severity) -> None

Ownership rule (§16.8): this driver owns ALL selectors, iframe traversal, and
wait/timeout knowledge — scenarios call named intents only; no Playwright objects
leak up to the scenario layer.

Locator convention (GTaskSheet-3zl5): get_by_role(..., name=...) matches the
ARIA ACCESSIBLE NAME, not the visible text — and CardService's .setAltText()
sets that accessible name independently of .setText(), so the two can
diverge (e.g. the homepage Import button is labelled "Import" but its
altText/accessible name is "View unresolved actions and import them"). Know
which one a given locator is testing:
  - Text-bearing button, locating by its on-screen label: match TEXT CONTENT —
    frame.get_by_role("button").filter(has_text=re.compile(rf"^{re.escape(label)}$"))
    not frame.get_by_role("button", name=label, exact=True), which silently
    breaks the moment an altText override is added.
  - Icon-only / image button with no visible text: accessible name (alt/
    aria-label) is the ONLY signal available — name= matching is correct and
    necessary there.
There is no universally-correct choice between the two; pick based on what
the button actually renders.

playwright package is a runtime dependency only when using a live browser.
Unit tests may mock the Page object; playwright need not be installed.
"""
from __future__ import annotations

import json
import pathlib
import re
import time
import warnings
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from playwright.sync_api import FrameLocator as _PwFrameLocator
    from playwright.sync_api import Locator as _PwLocator
    from playwright.sync_api import Page as _PwPage

from scn.ai import ai
from scn.engine import Severity

# ---------------------------------------------------------------------------
# Add-on display name — matches addOns.common.name in src/appsscript.json.
# Google Docs uses this string as the aria-label for the panel icon.
# Derived at import time so it stays in sync with the manifest automatically.
# ---------------------------------------------------------------------------
_APPSSCRIPT = pathlib.Path(__file__).parent.parent / "src" / "appsscript.json"
try:
    _ADDON_NAME: str = json.loads(_APPSSCRIPT.read_text())["addOns"]["common"]["name"]
except Exception:
    _ADDON_NAME = "GActionSheet"  # fallback if manifest is unreadable

# ---------------------------------------------------------------------------
# Private selector constants — scenarios never see these
# ---------------------------------------------------------------------------

# GAS card iframe pattern (link-preview card rendered by onLinkPreview).
# addons.gsuite.google.com hosts the onLinkPreview CardService card
# (GTaskSheet-cug8) — the legacy script.google* patterns are kept for any
# other card surface that may still use them.
_CARD_IFRAME = (
    'iframe[src*="script.googleusercontent.com"], '
    'iframe[src*="script.google.com"], '
    'iframe[src*="addons.gsuite.google.com"]'
)
# Add-on iframe that hosts the @-menu Create-action form (addons.gsuite.google.com)
_ADDON_FORM_IFRAME = 'iframe[src*="addons.gsuite.google.com"]'
# Anything inside a rendered card
_CARD_BODY = 'body, [role="main"]'
# GTaskSheet-s9so: locate the action chip's link anchor in the doc body. The
# AI-N token is inserted as linked text whose href carries the chip URL
# (?c=view&globalId=…). Given the located text element's bbox, return the
# anchor rect overlapping it (preferred) or the first action anchor on the page.
_CHIP_ANCHOR_JS = """(bbox) => {
  const anchors = [...document.querySelectorAll('a[href*="globalId"], a[href*="action"]')];
  const overlaps = (r) => !(r.right < bbox.x || r.left > bbox.x + bbox.width ||
                            r.bottom < bbox.y || r.top > bbox.y + bbox.height);
  let hit = null;
  for (const a of anchors) {
    const r = a.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (overlaps(r)) { hit = r; break; }
    if (!hit) hit = r;  // first sized anchor as fallback
  }
  return hit ? {x: hit.x, y: hit.y, width: hit.width, height: hit.height} : null;
}"""
# GTaskSheet-s9so diagnostic: dump doc-body chip/anchor/person-chip DOM so a
# hover-target miss is interpretable without a headed run.
_CHIP_DOM_PROBE_JS = """() => {
  const fmt = (el) => {
    const r = el.getBoundingClientRect();
    return {tag: el.tagName, cls: (el.className || '').toString().slice(0, 60),
            href: el.getAttribute && el.getAttribute('href'),
            text: (el.textContent || '').trim().slice(0, 40),
            x: Math.round(r.x), y: Math.round(r.y),
            w: Math.round(r.width), h: Math.round(r.height)};
  };
  const anchors = [...document.querySelectorAll('a[href*="globalId"], a[href*="action"]')].map(fmt);
  const persons = [...document.querySelectorAll('[href*="contacts"], [data-hovercard-id], .kix-smart-canvas-person, [role="link"][aria-label*="@"]')].slice(0, 8).map(fmt);
  return {anchors, persons};
}"""
# Busy/loading spinner that may appear after a card status click
_BUSY = '[aria-label="Loading"], .A8Shqc, [role="progressbar"]'
# Workspace Add-on icon button in the Google Docs right side-panel
_SIDEBAR_ICON_TMPL = '[aria-label*="{name}"], [data-tooltip*="{name}"]'
# Google Docs content editable area
_DOC_CONTENT = '.kix-appview-editor'
# @-menu "Create action" item
_AT_MENU_CREATE = (
    '[role="option"]:has-text("Create action"), '
    '[role="menuitem"]:has-text("Create action")'
)
# Action-creation form — assignee input
_FORM_ASSIGNEE = (
    'input[aria-label*="ssignee"], '
    'input[placeholder*="ssignee"], '
    '[role="dialog"] input'
)
# Action-creation form — action-text input
_FORM_TEXT = (
    'textarea[aria-label*="ction"], '
    'input[aria-label*="ction"], '
    '[role="dialog"] textarea'
)
# Action-creation form — submit button (the add-on form labels it "Create";
# "Insert"/submit kept as fallbacks for other entry points)
_FORM_SUBMIT = (
    'button[aria-label="Create"], '
    'button:has-text("Create"), '
    'button[aria-label*="nsert"], '
    'button:has-text("Insert"), '
    'button[type="submit"]'
)
# Sidebar homepage card — Sync button
_SIDEBAR_SYNC = (
    'button:text-is("Sync"), '
    '[aria-label="Sync"], '
    'button:text-is("Sync now"), '
    '[aria-label="Sync now"]'
)
# Sidebar homepage card — Insert Tracker button
_SIDEBAR_INSERT_TRACKER = (
    'button:text-is("Insert Tracker"), '
    'button:text-is("Insert tracker"), '
    '[aria-label*="Insert Tracker"], '
    '[aria-label*="Insert tracker"], '
    '[aria-label*="tracker"]'
)
# Visible-text labels for text-bearing CardService buttons (gts-tjzn). These are
# regexes, not CSS: see _text_button() for why neither a CSS tag selector nor
# get_by_role(name=...) works on these elements.
_SYNC_LABEL_RE = re.compile(r"^\s*Sync( now)?\s*$", re.I)
_SELECT_ALL_LABEL_RE = re.compile(r"^\s*Select all\s*$", re.I)
_INSERT_TRACKER_LABEL_RE = re.compile(r"^\s*Insert [Tt]racker\s*$", re.I)
_IMPORT_SUBMIT_LABEL_RE = re.compile(r"^\s*Import selected\s*$", re.I)
# Sidebar homepage card — per-row Delete action button
_SIDEBAR_DELETE = '[aria-label="Delete action"]'
# Sidebar homepage card — BUILD_INFO.version footer. Three shapes are accepted because the
# deploy pipeline moved onto GAS-Core's gas-deploy package (RECOMMENDATION.md Stage 3), then
# dropped the leading "v" entirely with the gas-static conversion (GAS-Core-rgh — see
# tests/test_sidebar.py::test_sidebar_shell_controls's matching comment/regex):
#   current: "0.2.3.65"                                 — bare semver + build counter, no "v"
#   prior:   "v0.2.2.7"                                  — semver + build counter (#6), "v"-prefixed
#   legacy:  "v0.2.1 (Rev. Jun 9, 2026 22:06) (TEST)"   — pre-package stamp format
# The leading "v" is optional (gts-34fb: read_version()'s locator never matched a bare-stamped
# footer, since this regex previously required "v" — every call timed out deterministically,
# not flakily, once the stamp format dropped it) so a session against any deployment generation
# still reads its version.
_VERSION_FOOTER_RE = re.compile(
    r"v?\d+\.\d+\.\d+(?:\.\d+|\s*\(Rev\.[^)]*\)(?:\s*\([A-Za-z]+\))?)?"
)


# ---------------------------------------------------------------------------
# _parse_timeout
# ---------------------------------------------------------------------------

_TIMEOUT_RE = re.compile(r"^(\d+(?:\.\d+)?)(s|ms)$")


def _text_button(frame, label_re):
    """Locate a text-bearing CardService button by its VISIBLE TEXT.

    Two properties of CardService's rendering make the obvious locators wrong
    here, and both were observed live (gts-tjzn):

    1. ``.setAltText()`` sets the ARIA accessible name independently of
       ``.setText()``, so ``get_by_role("button", name="Sync")`` matches the
       alt text ("Scan this document for actions and…"), not the label.
    2. The elements carry ``role="button"`` but are not ``<button>`` tags, so a
       CSS ``button:text-is("Sync")`` selector matches nothing either.

    Role + has_text filter is the one form that survives both — the shape
    scn/ui.py's own GTaskSheet-3zl5 convention block prescribes. Callers that
    need a single element take ``.first``.
    """
    return frame.get_by_role("button").filter(has_text=label_re)


def text_button(frame, label: str):
    """Public wrapper for ``_text_button()`` — the sanctioned call site for
    test bodies that need a text-bearing CardService button Locator directly
    (gts-1vho).

    Compiles an exact, case-insensitive, whitespace-tolerant match on
    ``label`` and delegates to ``_text_button``. Test code MUST route through
    this (or another named UiDriver intent) instead of a raw
    ``frame.get_by_role("button", name=...)`` — see the Locator convention
    (GTaskSheet-3zl5) in this module's docstring for why ``name=`` silently
    breaks the moment a button's ``.setAltText()`` diverges from its label.
    """
    return _text_button(frame, re.compile(rf"^\s*{re.escape(label)}\s*$", re.I))


def any_visible(locator) -> bool:
    """True if any element matched by ``locator`` is currently visible.

    CardService's card-stack navigation (``UiDriver.show_tab``) pushes a new
    card onto the DOM without removing the previous one (gts-1vho/gts-ybnd
    intent review) — so a Locator captured against a card's ``.frame`` can
    keep matching elements that belong to a card no longer on top of the
    stack, even once nothing renders. ``locator.count() == 0`` and
    ``locator.wait_for(state="detached")`` both check DOM PRESENCE, which is
    the wrong question once a stale card is in the picture — several such
    assertions in tests/test_sidebar.py were satisfied VACUOUSLY by a
    zero-match locator before gts-1vho, and remain wrong-shaped even once the
    locator itself is fixed to actually match. Visibility is the property
    that reflects what is actually on screen; use this (or
    ``wait_for_hidden``/``wait_for_visible`` below) instead of a bare
    ``count()`` comparison for a "not currently shown"/"currently shown"
    assertion against a CardService surface.
    """
    return any(el.is_visible() for el in locator.all())


def wait_for_hidden(locator, *, timeout: int = 10000) -> None:
    """Poll until no element matched by ``locator`` is visible.

    Playwright's own ``Locator.wait_for()`` requires the locator to resolve
    to exactly one element (strict mode), which a card-stack Locator cannot
    guarantee (see ``any_visible``) — so this polls ``any_visible()`` instead
    of delegating to a single-element wait. Raises ``TimeoutError`` if a
    visible match still exists when ``timeout`` (ms) elapses.
    """
    deadline = time.monotonic() + timeout / 1000
    while True:
        if not any_visible(locator):
            return
        if time.monotonic() >= deadline:
            raise TimeoutError(
                f"Locator still has a visible match after {timeout}ms"
            )
        time.sleep(0.1)


def wait_for_visible(locator, *, timeout: int = 10000) -> None:
    """Poll until at least one element matched by ``locator`` is visible.

    Companion to ``wait_for_hidden`` — see there for why this polls rather
    than delegating to ``Locator.wait_for(state="visible")`` directly.
    """
    deadline = time.monotonic() + timeout / 1000
    while True:
        if any_visible(locator):
            return
        if time.monotonic() >= deadline:
            raise TimeoutError(
                f"Locator has no visible match after {timeout}ms"
            )
        time.sleep(0.1)


def describe_visible_buttons(frames) -> str:
    """Per-frame list of visible button accessible names, for failure diagnostics.

    CardService (and the rest of this add-on's UI) renders real ARIA roles, so
    reading them directly is strictly better than OCR-ing a screenshot: exact
    text, no misreads on small/iconographic buttons, and it's the same
    role/name signature bounded waits already query via get_by_role(). Shared
    by UiDriver.capture_failure() and pytest's UI-failure report hook
    (tests/conftest.py) so a failure log always shows what was actually
    clickable at the moment of failure, not just a static image a human has
    to squint at. Per-frame errors (cross-origin/detached frames are routine
    in a live Docs UI) are swallowed so one bad frame doesn't blank the report.

    @param frames  Iterable of Playwright Frame objects (e.g. page.frames).
    @returns        Newline-joined "<frame url>: buttons=[...]" lines, or a
                     placeholder if no frame yielded any visible button.
    """
    lines = []
    for f in frames:
        try:
            names = f.get_by_role("button").all_inner_texts()
        except Exception as e:
            lines.append(f"  {getattr(f, 'url', '?')}: (probe error: {e!r})")
            continue
        if names:
            lines.append(f"  {getattr(f, 'url', '?')}: buttons={names!r}")
    return "\n".join(lines) if lines else "  (no visible buttons found in any frame)"


def _parse_timeout(t: str) -> int:
    """Parse a timeout string ('5s', '500ms') into milliseconds.

    >>> _parse_timeout('5s')
    5000
    >>> _parse_timeout('250ms')
    250
    """
    m = _TIMEOUT_RE.match(t)
    if not m:
        raise ValueError(
            f"Invalid timeout: {t!r}. Expected a value like '5s' or '500ms'."
        )
    val, unit = m.groups()
    return int(float(val) * (1000 if unit == "s" else 1))


# ---------------------------------------------------------------------------
# Card — handle to a popped preview card
# ---------------------------------------------------------------------------


class Card:
    """Handle to a popped GAS link-preview card.

    Wraps the FrameLocator for the card iframe so callers interact with it
    via named intents, never via raw iframe selectors.
    """

    def __init__(self, frame: _PwFrameLocator) -> None:
        self._frame = frame

    @property
    def frame(self) -> _PwFrameLocator:
        return self._frame


# ---------------------------------------------------------------------------
# UiDriver — page-object layer
# ---------------------------------------------------------------------------


class UiDriver:
    """Playwright page-object driver for §16.8 scenario journeys.

    Owns all selectors, iframe traversal, and timing knowledge (§16.11 #8).
    Scenarios call named intents only — no Playwright objects leak up.

    Attach to a ScenarioSession after creation:
        scn.ui = UiDriver(page, doc_id=scn.doc_id)
    """

    def __init__(self, page: _PwPage, *, doc_id: str) -> None:
        self._page = page
        self._doc_id = doc_id
        self._current_card: Card | None = None  # context for next=True locate()
        # Wired by ScenarioSession.ui setter: trace sink + back-ref for the
        # post-act fail-fast GAS-error check. Defaults keep UiDriver usable alone.
        from scn.reporter import NullReporter
        self.reporter = NullReporter()
        self._session = None
        # gts-lirp instrumentation: fence captured by show_tab() immediately
        # before its click, consumed by read_import_list() to distinguish "no
        # server round trip happened" from "round trip happened but the DOM
        # read raced a stale render" the next time the Import-tab flake fires.
        self._last_show_tab_fence: float | None = None

    def _post_act_check(self) -> None:
        """Run the session's fail-fast GAS-error scan after a UI entry-point act."""
        if self._session is not None:
            self._session._check_gas_errors()

    def capture_failure(self, label: str, *, probes: dict | None = None) -> str:
        """Capture a screenshot + frame/locator diagnostics for a UI failure (GTaskSheet-3tkf).

        The single, reusable failure-capture mechanism for bounded UI waits: saves
        a full-page PNG under test-results/, attaches it to Allure, and returns a
        human-readable diagnostic block (screenshot path, every page.frames URL,
        every frame's visible button names via describe_visible_buttons(), and
        — for each {name: selector} in `probes` — the per-frame match-count /
        is_visible / bounding_box of that selector). The returned string is meant
        to be embedded in the TimeoutError/RuntimeError the caller raises, so a
        human can interpret the failure without re-running. Never raises —
        diagnostics must not mask the original failure.
        """
        slug = (re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-") or "ui-failure")[:60]
        shot = f"test-results/{slug}.png"
        try:
            self._page.screenshot(path=shot, full_page=True)
        except Exception:
            shot = "(screenshot capture failed)"
        try:
            self.reporter.attach_screenshot(self._page, name=label)
        except Exception:
            pass
        lines = [f"Screenshot: {shot}"]
        if probes:
            for name, sel in probes.items():
                hits = []
                for f in self._page.frames:
                    try:
                        cnt = f.locator(sel).count()
                        if cnt:
                            loc = f.locator(sel).first
                            hits.append(
                                f"{f.url}\n        match_count={cnt} "
                                f"is_visible={loc.is_visible()} bbox={loc.bounding_box()}"
                            )
                    except Exception as _e:
                        hits.append(f"{f.url}\n        PROBE-ERROR: {_e!r}")
                lines.append(
                    f"{name} (selector {sel!r}):\n      "
                    + ("\n      ".join(hits) if hits else "(no frame matched)")
                )
        try:
            lines.append("Frames seen:\n  " + "\n  ".join(f.url for f in self._page.frames))
        except Exception:
            pass
        try:
            lines.append("Visible buttons:\n" + describe_visible_buttons(self._page.frames))
        except Exception:
            pass
        return "\n".join(lines)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _doc_url(self) -> str:
        return f"https://docs.google.com/document/d/{self._doc_id}/edit"

    def _ensure_doc(self) -> None:
        """Navigate to the journey doc if the page is not already there."""
        if not self._page.url.startswith(
            f"https://docs.google.com/document/d/{self._doc_id}"
        ):
            self._page.goto(self._doc_url())
            self._page.wait_for_selector(".docs-title-outer", timeout=30000)

    def reload(self) -> None:
        """Reload the current page and wait for the Docs editor to be ready.

        REST-API-applied changes (e.g. a chip inserted via batchUpdate during
        an INTEGRITY checkpoint) are not reflected in an already-open editor
        tab without a reload.
        """
        self._page.reload()
        self._page.wait_for_selector(".docs-title-outer", timeout=30000)

    def _wait_card_body_populated(self, card_frame: _PwFrameLocator, timeout_ms: int) -> None:
        """Wait until the card iframe body is visible AND has rendered text.

        GTaskSheet-4d50: a stale or mid-render card iframe body can satisfy
        state="visible" before its content has actually painted (dismissed
        card's frame lingering, or the replacement card's content not yet
        flushed) — polling callers that treat "visible" alone as "ready"
        return a card whose body reads as empty. Require non-empty text too.
        """
        body = card_frame.locator(_CARD_BODY).first
        body.wait_for(state="visible", timeout=timeout_ms)
        deadline = time.monotonic() + timeout_ms / 1000.0
        while not body.inner_text().strip():
            if time.monotonic() >= deadline:
                raise TimeoutError("card body visible but empty")
            time.sleep(0.1)

    # ------------------------------------------------------------------
    # locate — builds a Playwright locator (lazy, no DOM touch)
    # ------------------------------------------------------------------

    def locate(
        self,
        *,
        text: str | None = None,
        alt: str | None = None,
        occurrence: int = 1,
        next: bool = False,  # noqa: A002  (matches §16.8 API verbatim)
    ) -> _PwLocator:
        """Build a locator for a UI target without touching the DOM.

        text= + occurrence=: the nth element containing this string/id
            (occurrence=1 → first, occurrence=2 → second, …).
        alt=: element by aria-label, alt, or title attribute.
        next=True: scope inside the last-popped preview card context.
        """
        ctx = (
            self._current_card.frame
            if (next and self._current_card)
            else self._page
        )

        if text is not None:
            # nth(occurrence - 1) for the nth-occurrence targeting rule.
            return ctx.get_by_text(text, exact=False).nth(occurrence - 1)

        if alt is not None:
            # Union of stable identity attributes; stable alt-text is preferred
            # for icon buttons (§16.8 "stable alt-text like 'In Progress'").
            return ctx.locator(
                f'[aria-label="{alt}"], [alt="{alt}"], [title="{alt}"]'
            ).first

        raise ValueError("locate() requires text= or alt=")

    # ------------------------------------------------------------------
    # Gestures
    # ------------------------------------------------------------------

    def hover(self, locator: _PwLocator, *, timeout: str = "5s") -> Card:
        """Hover over a locator; return the preview card that pops up.

        Waits up to timeout for the element to be visible and for the GAS
        link-preview card iframe to render its body.
        Sets the current card context for subsequent next=True locate() calls.

        GTaskSheet-o5py: force=True bypasses Playwright's "receives pointer
        events" actionability check. The Docs editor renders its own hover
        chrome (a <span jsslot> overlay) on top of smart-chip links, which
        intercepts the synthetic hover event even though the element itself
        is visible and present.

        GTaskSheet-s9so: a single locator.hover(force=True) dispatches one
        mouseenter/mousemove at the element centre. Google Docs' smart-chip
        hover detection — which is what fires the onLinkPreview add-on trigger
        and pops the card — needs a realistic pointer trajectory plus dwell;
        without it the preview card never renders (times out identically at 5s
        and 15s). Drive the real mouse: approach the chip in steps, dwell, and
        re-nudge each poll so the hover-intent timer keeps re-arming while the
        cold onLinkPreview round trip completes.
        """
        ms = _parse_timeout(timeout)
        locator.wait_for(state="visible", timeout=ms)

        box = locator.bounding_box()
        card_frame = self._page.frame_locator(_CARD_IFRAME).first

        # GTaskSheet-s9so: get_by_text(action_id) resolves a wide text element
        # whose centre overlaps the adjacent assignee PERSON chip — hovering it
        # fired Google's contacts hovercard, never our onLinkPreview card. The
        # fragment is `[status image, linked][AI-N: text, linked][person chip]…`
        # (EditorAddonCard._applyActionFragment), so the chip URL link lives on
        # the LEFT (the AI-N token), the person chip on the right. Target the
        # actual link anchor (href carries globalId) to land on the link, not
        # the person chip; fall back to the left edge of the text element.
        cx = cy = None
        if box is not None:
            anchor = None
            try:
                anchor = self._page.evaluate(_CHIP_ANCHOR_JS, box)
            except Exception:
                anchor = None
            if anchor is not None:
                cx = anchor["x"] + anchor["width"] / 2
                cy = anchor["y"] + anchor["height"] / 2
            else:
                # Left edge of the text element — the AI-N: token sits here,
                # before the person chip.
                cx = box["x"] + min(box["width"], 24) / 2
                cy = box["y"] + box["height"] / 2
            # Start off the chip so the move generates a real trajectory of
            # mousemove events, then glide onto the link in steps.
            self._page.mouse.move(max(cx - 120, 0), max(cy - 80, 0))
            self._page.mouse.move(cx, cy, steps=12)
        else:
            # No bounding box (detached/zero-size) — fall back to the o5py gesture.
            locator.hover(force=True)

        deadline = time.monotonic() + ms / 1000.0
        last_err: Exception | None = None
        while time.monotonic() < deadline:
            try:
                self._wait_card_body_populated(card_frame, 1000)
                card = Card(card_frame)
                self._current_card = card
                return card
            except Exception as e:  # not yet rendered — re-arm hover intent
                last_err = e
                if cx is not None:
                    # 1px jiggle keeps the pointer on the chip while reissuing
                    # mousemove so Docs' dwell timer stays alive.
                    self._page.mouse.move(cx + 1, cy + 1)
                    self._page.mouse.move(cx, cy, steps=3)

        # Timeout — centralized capture (screenshot + frames, GTaskSheet-3tkf)
        # plus the hover-specific signal: whether ANY card-candidate frame
        # (script.google* / googleusercontent) exists. None → the onLinkPreview
        # trigger never fired (gesture/conversion problem); present but body not
        # visible → a render/visibility problem.
        diag = self.capture_failure("link_preview hover timeout")
        card_frames = [
            f.url
            for f in self._page.frames
            if "script.google" in f.url or "googleusercontent" in f.url
        ]
        try:
            dom = self._page.evaluate(_CHIP_DOM_PROBE_JS)
        except Exception as _e:
            dom = {"probe_error": repr(_e)}
        raise TimeoutError(
            "hover: onLinkPreview card iframe body never became visible within "
            f"{timeout}.\n{diag}\n"
            f"chip bbox (located text element)={box}\n"
            f"hover point used=({cx}, {cy})\n"
            "Card-candidate frames (script.google*/googleusercontent): "
            + (", ".join(card_frames) if card_frames
               else "(NONE — onLinkPreview frame was never created)")
            + f"\nDoc-body action anchors: {dom.get('anchors') if isinstance(dom, dict) else dom}"
            + f"\nDoc-body person chips: {dom.get('persons') if isinstance(dom, dict) else ''}"
        ) from last_err

    def hover_until(self, locator: _PwLocator, *, timeout: str = "5s") -> Card:
        """Hover and wait until the preview card appears (semantic alias of hover)."""
        return self.hover(locator, timeout=timeout)

    def open_link_preview(self, action_id: str, *, timeout: str = "120s") -> Card:
        """Render the onLinkPreview card for action_id via keyboard cursor placement.

        GTaskSheet-cug8 (building on the native-bubble finding of 39jk):
        Ctrl+F -> type "{action_id}:" -> Enter -> Escape places the text cursor
        ON the chip link without any mouse hover, and fires the add-on's
        onLinkPreview trigger server-side (PREVIEW_CARD.lookup). The
        addons.gsuite.google.com card iframe does not render on the first such
        placement, but DOES render once the cursor is moved away (Ctrl+Home)
        and placed on the link again — confirmed reproducible headless. This
        retries that two-step sequence until the card body becomes visible or
        timeout elapses.

        Sets the current card context for subsequent next=True locate() calls,
        matching hover()'s contract.
        """
        ms = _parse_timeout(timeout)
        self._ensure_doc()
        card_frame = self._page.frame_locator(_CARD_IFRAME).first

        def _place_cursor_on_link() -> None:
            self._page.locator(".kix-appview-editor").click()
            self._page.keyboard.press("Control+f")
            self._page.wait_for_timeout(500)
            self._page.keyboard.type(f"{action_id}:")
            self._page.wait_for_timeout(1000)
            self._page.keyboard.press("Enter")
            self._page.wait_for_timeout(1000)
            self._page.keyboard.press("Escape")
            self._page.wait_for_timeout(500)

        def _move_cursor_away() -> None:
            self._page.locator(".kix-appview-editor").click()
            self._page.keyboard.press("Control+Home")
            self._page.wait_for_timeout(500)

        deadline = time.monotonic() + ms / 1000.0
        _place_cursor_on_link()
        while time.monotonic() < deadline:
            try:
                self._wait_card_body_populated(card_frame, 8000)
                card = Card(card_frame)
                self._current_card = card
                return card
            except Exception:
                _move_cursor_away()
                _place_cursor_on_link()

        diag = self.capture_failure("open_link_preview timeout")
        raise TimeoutError(
            f"open_link_preview: onLinkPreview card for {action_id!r} never "
            f"became visible within {timeout}.\n{diag}"
        )

    def open_sidebar(self, addon_name: str = _ADDON_NAME, *, timeout: str = "15s") -> Card:
        """Click the add-on icon to open the homepage card; return a Card handle.

        Idempotent: if the sidebar is already open (e.g. from an earlier call
        in the same journey), returns the existing card without re-clicking
        the icon — clicking it again toggles the panel closed.

        Polls all page frames for one that contains the 'Sync' button —
        the same detection strategy as JS findAddonFrame in _helpers.js.
        Handles the cold-start 'Refresh' button that can appear before the card
        loads (clicks it and waits 4 s before resuming the poll).

        Detection matches the button's TEXT via _SIDEBAR_SYNC, not its ARIA
        accessible name: the Sync button carries a .setAltText() override
        (WorkspaceAddonCard.js:131-132), so a get_by_role(name=...) lookup
        matches the alt text and silently misses a card that is rendered —
        exactly the failure the module docstring's GTaskSheet-3zl5 convention
        warns about, observed live as an open_sidebar timeout (gts-tjzn).
        """
        self._ensure_doc()
        ms = _parse_timeout(timeout)

        for frame in self._page.frames:
            try:
                if _text_button(frame, _SYNC_LABEL_RE).count():
                    card = Card(frame)
                    self._current_card = card
                    return card
            except Exception:
                pass

        btn = self._page.locator(_SIDEBAR_ICON_TMPL.format(name=addon_name)).first
        btn.wait_for(state="visible", timeout=ms)
        btn.click()

        # Allow the sidebar iframe to begin initialising (GAS cold start can
        # take 15–20 s; a brief initial wait avoids hammering too early).
        time.sleep(3.0)

        deadline = time.monotonic() + ms / 1000.0
        refresh_attempted = False
        while True:
            if time.monotonic() >= deadline:
                raise TimeoutError(
                    f"open_sidebar: sidebar card did not load within {timeout}"
                )
            for frame in self._page.frames:
                try:
                    if _text_button(frame, _SYNC_LABEL_RE).count():
                        card = Card(frame)
                        self._current_card = card
                        return card
                except Exception:
                    pass

            # Cold-start 'Refresh' button may appear before the card loads
            if not refresh_attempted:
                try:
                    refresh_btn = self._page.get_by_role(
                        "button", name=re.compile(r"^Refresh$", re.I)
                    )
                    if refresh_btn.count() > 0:
                        refresh_btn.click()
                        refresh_attempted = True
                        time.sleep(4.0)
                        continue
                except Exception:
                    pass

            time.sleep(0.5)

    def read_version(self, card: Card, *, timeout: str = "5s") -> str:
        """Read the BUILD_INFO.version footer text from a homepage card.

        Pre-flight smoke check: confirms the add-on test deployment installed
        in this Google account is serving the expected revision
        (tests/helpers/version.read_expected_version, src/Version.js).
        """
        ms = _parse_timeout(timeout)
        locator = card.frame.get_by_text(_VERSION_FOOTER_RE)
        locator.first.wait_for(state="visible", timeout=ms)
        return locator.first.inner_text()

    def click(self, locator: _PwLocator, *, timeout: str = "5s") -> None:
        """Click a locator after waiting up to timeout for it to be visible."""
        ms = _parse_timeout(timeout)
        locator.wait_for(state="visible", timeout=ms)
        locator.click()

    def mouse_down_hold(self, locator: _PwLocator, *, timeout: str = "5s") -> None:
        """Click and hold on a locator (useful for drag or selection gestures)."""
        ms = _parse_timeout(timeout)
        locator.wait_for(state="visible", timeout=ms)
        locator.click(button="left", delay=100)

    # ------------------------------------------------------------------
    # set_status — card interaction with busy-state wait (§16.11 #8)
    # ------------------------------------------------------------------

    def set_status(self, card: Card, status: str) -> None:
        """Click a status button inside the preview card; wait out the busy state (≤10s).

        The driver owns the busy→return timing knowledge (§16.11 #8, §16.8):
        after the click the card may briefly show a spinner while GAS processes
        the update.  The driver absorbs that wait; scenarios do not.
        """
        with self.reporter.step("UIACT", "set_status", f"card -> {status}"):
            # onLinkPreview card buttons use the 'Set {status}' aria-label
            # (GTaskSheet-cug8, matches sidebar_set_status's convention);
            # other cards may use the bare status text.
            status_btn = card.frame.locator(
                f'[aria-label="Set {status}"], [aria-label="{status}"], '
                f'button:has-text("{status}")'
            ).first
            status_btn.wait_for(state="visible", timeout=10000)
            status_btn.click()

            busy = card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=10000)
            except Exception:
                pass
        self._post_act_check()  # no spinner appeared; action completed synchronously

    # ------------------------------------------------------------------
    # create_action — @-menu form (§16.4 autocomplete path)
    # ------------------------------------------------------------------

    def create_action(self, target: ai) -> None:
        """Drive the @-menu Create-action form; fills assignee + action text.

        Autocomplete (§16.4): target.assignee is typed into the assignee field;
        if a suggestion appears (email in TEST_CONTACTS) it is accepted; otherwise
        the plain email is tabbed through and a severity=WARN is expected at
        verify time (§16.4 / §16.8).
        """
        detail = str(target.action_id or target.assignee or target.action or "")[:60]
        with self.reporter.step("UIACT", "create_action", detail):
            self._ensure_doc()

            self._page.locator(_DOC_CONTENT).click()
            # Move to a clean insertion point first. After an upstream
            # append_paragraph the doc has content; clicking the editor lands the
            # caret mid-text, where "@" does NOT start a smart-chip trigger.
            # Ctrl+End + a fresh line gives the trigger a clean line.
            self._page.keyboard.press("Control+End")
            self._page.keyboard.press("Enter")
            # Then type the @-trigger and query CONTINUOUSLY ("@create"), not "@"
            # then a pause then "Create": the add-on smart-chip provider
            # (createActionTriggers) only surfaces "Create action" for a live
            # @-query. Diagnosed 2026-06-10: post-append "@create" mid-doc ->
            # item ABSENT (18s); Ctrl+End + Enter + "@create" -> item present at
            # once. The wait_for below polls the server-side provider.
            self._page.keyboard.type("@create")

            # The provider is fetched server-side (cold start 5-15s); wait_for
            # polls until the "Create action" item becomes visible.
            item = self._page.locator(_AT_MENU_CREATE).first
            try:
                item.wait_for(state="visible", timeout=20000)
            except Exception as exc:
                raise RuntimeError(
                    "createActionTriggers 'Create action' not found in the @-menu after 20s. "
                    "The editor add-on must be installed as a test deployment: "
                    "Apps Script editor → Deploy → Test deployments → Install as Add-on."
                ) from exc
            item.click()

            # The Create-action form renders INSIDE the add-on iframe
            # (addons.gsuite.google.com), not the top-level page — operate within
            # that frame. Diagnosed 2026-06-10: the 'Action' / 'Assignee (optional)'
            # inputs live in that frame ~6s after the click; a top-level
            # wait_for_selector never finds them (25s timeout).
            # Multiple frames can match _ADDON_FORM_IFRAME once the homepage
            # sidebar (Act 3b) is open (sidebar iframe + Docs' own kix-appview
            # iframe), in addition to the Create-action form's iframe — so a
            # single frame_locator(...) is ambiguous (strict-mode violation).
            # Find the add-on form frame by querying its DOM directly (JS), which
            # is robust against transient frame re-renders during the autocomplete
            # form's cold boot. On a COLD add-on (no sidebar opened first, as in
            # test_ui_smoke) the editor form is slow AND variable to render — the
            # probe at the GTaskSheet-1rqm timeout showed the assignee input
            # present+visible (match_count=1, is_visible=True) only at ~77 s; the
            # journey doesn't hit this because Act 3b warms the add-on first. Budget
            # 120 s for the cold path. The assignee field is
            # <input role="combobox" aria-label="Assignee (optional)">.
            _assignee_visible_js = """() => {
              const el = document.querySelector(
                'input[aria-label*="ssignee"], input[placeholder*="ssignee"], [role="dialog"] input');
              return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
            }"""
            deadline = time.monotonic() + 120.0
            form = None
            while time.monotonic() < deadline:
                for frame in self._page.frames:
                    if "addons.gsuite.google.com" not in frame.url:
                        continue
                    try:
                        if frame.evaluate(_assignee_visible_js):
                            form = frame
                            break
                    except Exception:
                        continue
                if form is not None:
                    break
                time.sleep(0.5)
            if form is None:
                # Centralized failure capture (GTaskSheet-3tkf): screenshot +
                # per-frame _FORM_ASSIGNEE probe (match-count / is_visible / bbox
                # tells us selector/frame miss vs visibility-detection problem).
                diag = self.capture_failure(
                    "create_action timeout", probes={"_FORM_ASSIGNEE": _FORM_ASSIGNEE}
                )
                raise TimeoutError(
                    "create_action: no add-on iframe with a visible assignee input found.\n"
                    + diag
                )
            assignee = form.locator(_FORM_ASSIGNEE).first

            if target.assignee:
                assignee.fill(target.assignee)
                # Poll for the autocomplete option directly (no fixed pre-sleep).
                suggestion = form.locator('[role="option"]').first
                try:
                    suggestion.wait_for(state="visible", timeout=2000)
                    suggestion.click()
                except Exception:
                    # No autocomplete suggestion — plain email, tab to confirm.
                    assignee.press("Tab")

            if target.action:
                form.locator(_FORM_TEXT).first.fill(target.action)

            submit = form.locator(_FORM_SUBMIT).first
            submit.wait_for(state="visible", timeout=5000)
            submit.click()

            # Form closes (chip inserted into doc): the assignee input detaches.
            assignee.wait_for(state="hidden", timeout=10000)
        self._post_act_check()

    # ------------------------------------------------------------------
    # UI expectations (live mid-session; §16.8, §16.11 #8)
    # ------------------------------------------------------------------

    def expect_visible(self, card: Card, *, timeout: str = "5s") -> None:
        """Assert the preview card is visible within timeout.

        Called directly — not enqueued — because UI observations are live and
        bounded (§16.8: "if it only renders inside a popped card we may need a
        bounded wait").
        """
        ms = _parse_timeout(timeout)
        card.frame.locator(_CARD_BODY).first.wait_for(state="visible", timeout=ms)

    def expect_alt(
        self,
        locator: _PwLocator,
        text: str,
        *,
        severity: Severity = Severity.FAIL,
    ) -> None:
        """Assert aria-label / alt / title attribute of element equals text.

        severity=WARN records a warning without failing — used by §16.4
        autocomplete path where a missing contact is expected to produce a
        imperfect chip.
        """
        for attr in ("aria-label", "alt", "title"):
            val = locator.get_attribute(attr)
            if val is not None:
                if val == text:
                    return
                msg = f"expect_alt: expected {text!r}, got {val!r} (attr={attr!r})"
                if severity == Severity.FAIL:
                    raise AssertionError(msg)
                warnings.warn(msg, stacklevel=2)
                return
        msg = (
            f"expect_alt: no aria-label/alt/title attribute found on element "
            f"(expected {text!r})"
        )
        if severity == Severity.FAIL:
            raise AssertionError(msg)
        warnings.warn(msg, stacklevel=2)

    # ------------------------------------------------------------------
    # Private sidebar helpers
    # ------------------------------------------------------------------

    def _sidebar_card(self) -> Card:
        """Idempotently ensure the sidebar is open; return the current card."""
        if self._current_card is None:
            self._current_card = self.open_sidebar()
        return self._current_card

    def _sidebar_row(self, action_id: str) -> _PwLocator:
        """Return a Locator scoped to the per-row control widget for action_id.

        _buildActionListSection (src/WorkspaceAddonCard.js) renders each action
        as two sibling section widgets -- a DecoratedText label ("AI-N •
        assignee • status") and, immediately following it, a ButtonSet of
        per-row status/delete ImageButtons. There is no shared row container,
        so the label can't be used directly as a scope (it's a leaf text
        element with no descendants). Locate the label's widget ancestor
        ([data-is-uikit-widget]) then its next-sibling widget, which holds the
        controls.
        """
        assert self._current_card is not None
        label = self._current_card.frame.get_by_text(f"{action_id} •", exact=False)
        return label.locator(
            "xpath=ancestor::div[@data-is-uikit-widget][1]"
            "/following-sibling::div[@data-is-uikit-widget][1]"
        )

    # ------------------------------------------------------------------
    # Sidebar acts — real UI entry points (R2-impl §16.3 #1)
    # ------------------------------------------------------------------

    def sidebar_sync(self, *, timeout: str = "60s") -> None:
        """Click the homepage sidebar Sync Now button; wait out busy.

        Real call-site for scn.sync() (Sync Scenario C). Cold sync can be
        slow — 60s default. Does NOT poll the sheet; durable convergence is
        the journey's responsibility (§16.11 #4).
        """
        with self.reporter.step("UIACT", "sidebar_sync", f"waiting busy<={timeout}"):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            sync_btn = _text_button(self._current_card.frame, _SYNC_LABEL_RE).first
            sync_btn.wait_for(state="visible", timeout=ms)
            sync_btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def insert_tracker_button(self, *, timeout: str = "30s") -> None:
        """Click the homepage sidebar Insert tracker button; wait out busy.

        Real call-site for scn.insert_tracker(). Mutates the doc (tracker
        table inserted/refreshed).
        """
        with self.reporter.step("UIACT", "insert_tracker_button", f"waiting busy<={timeout}"):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            insert_btn = _text_button(self._current_card.frame, _INSERT_TRACKER_LABEL_RE).first
            insert_btn.wait_for(state="visible", timeout=ms)
            insert_btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def sidebar_delete(self, target: ai, *, timeout: str = "15s") -> None:
        """Click the per-row Delete action button for target.action_id; wait out busy.

        Real call-site for scn.delete(ai) (per-row sidebar Delete button).
        Identity addressing is by action_id (§16.11 #3).
        """
        with self.reporter.step("UIACT", "sidebar_delete", str(target.action_id or "")):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            row = self._sidebar_row(target.action_id or "")
            delete_btn = row.locator(_SIDEBAR_DELETE)
            delete_btn.wait_for(state="visible", timeout=ms)
            delete_btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def sidebar_set_status(
        self, target: ai, status: str, *, timeout: str = "15s"
    ) -> None:
        """Click the per-row status control for target.action_id; select status; wait out busy.

        Real call-site for scn.set_status(ai, status) (Sync Scenario A, per-row
        sidebar status control). DISTINCT from set_status(card, status), which
        operates on a hovered preview Card.
        """
        with self.reporter.step("UIACT", "sidebar_set_status", f"{target.action_id} -> {status}"):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            row = self._sidebar_row(target.action_id or "")
            # Per-row status controls are ImageButtons with setAltText('Set ' + status)
            # (_buildActionListSection, src/WorkspaceAddonCard.js) -- not the bare
            # status name.
            status_btn = row.locator(f'[aria-label="Set {status}"]')
            status_btn.wait_for(state="visible", timeout=ms)
            status_btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def show_tab(self, label: str, *, timeout: str = "30s") -> None:
        """Click a sidebar card button by visible label and wait for busy to clear.

        Used to navigate between the homepage and sub-cards (Import, Notify) or
        to click Back. label must exactly match the button TEXT rendered by
        CardService (e.g. "Import", "Notify", "Back") — matched on visible text,
        not accessible name, since CardService buttons may carry a richer
        a11y altText that legitimately diverges from their visible label (e.g.
        the homepage Import button's altText is "View unresolved actions and
        import them"; GTaskSheet-3zl5).
        """
        with self.reporter.step("UIACT", "show_tab", label):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            tab_btn = self._current_card.frame.get_by_role("button").filter(
                has_text=re.compile(rf"^{re.escape(label)}$")
            )
            tab_btn.wait_for(state="visible", timeout=ms)

            # gts-lirp: fence the GAS-side log stream immediately before the
            # click so read_import_list() can later confirm a fresh server
            # round trip actually happened, instead of trusting DOM state
            # alone. Best-effort — never let instrumentation itself break an
            # otherwise-passing show_tab() call.
            try:
                from tests.helpers.gas_log import clear_logs
                self._last_show_tab_fence = clear_logs(None)
            except Exception:
                self._last_show_tab_fence = None

            tab_btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def read_import_list(self) -> list[dict]:
        """Parse the rendered Import tab (AC-1, _buildImportTabSection).

        Each CardSection groups one source document: a header TextParagraph
        rendered as ``<a href="doc_url">doc_name</a>`` (Google rewrites this
        through a ``google.com/url?q=...`` redirect, but the doc_id is still
        present), followed by a CHECK_BOX SelectionInput rendered as
        ``<input type="checkbox" value=global_id aria-label="AI-N · action_text">``
        — value's docId prefix (before '/AI-N') groups items back to their
        source-doc header without relying on DOM nesting.

        Returns [{doc_name, doc_url, actions: [{label, global_id, n}]}] in
        render order (groups by doc_name ASC, actions by AI-N ASC — already
        sorted by the card builder). Returns [] if no group headers are
        rendered (empty-list / error placeholder text) AND the GAS-side log
        stream confirms that's a legitimate result (gts-lirp instrumentation,
        see _diagnose_empty_import_list) — raises instead if the log stream
        contradicts an empty DOM read, rather than silently returning a
        possibly-wrong [] the way this method used to.
        """
        if self._current_card is None:
            return []
        frame = self._current_card.frame

        def _parse() -> tuple[list[str], dict[str, dict]]:
            doc_order: list[str] = []
            doc_info: dict[str, dict] = {}
            links = frame.locator('a[href*="/document/d/"]')
            for i in range(links.count()):
                link = links.nth(i)
                href = link.get_attribute("href") or ""
                m = re.search(r"/document/d/([^/&]+)", href)
                if not m:
                    continue
                doc_id = m.group(1)
                if doc_id not in doc_info:
                    doc_info[doc_id] = {
                        "doc_name": (link.text_content() or "").strip(),
                        "doc_url": f"https://docs.google.com/document/d/{doc_id}/edit",
                        "actions": [],
                    }
                    doc_order.append(doc_id)

            items = frame.locator('input[type="checkbox"][value*="/AI-"]')
            for j in range(items.count()):
                item = items.nth(j)
                value = item.get_attribute("value") or ""
                m = re.match(r"(.+)/AI-(\d+)$", value)
                if not m:
                    continue
                doc_id, n = m.group(1), int(m.group(2))
                if doc_id not in doc_info:
                    continue
                label_text = (item.get_attribute("aria-label") or "").strip()
                doc_info[doc_id]["actions"].append({"label": label_text, "global_id": value, "n": n})
            return doc_order, doc_info

        # The Import card render (onShowImport/onImportSelectAll) is a server
        # round trip; poll briefly for the rendered result (link, checklist
        # item, or one of the placeholder texts) rather than assume the
        # button-click busy-spinner wait already covered it.
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            if (
                frame.locator('a[href*="/document/d/"]').count() > 0
                or frame.locator('input[type="checkbox"][value*="/AI-"]').count() > 0
                or frame.get_by_text("No open team actions to import.").count() > 0
                or frame.get_by_text("Unable to load importable actions").count() > 0
            ):
                break
            time.sleep(0.5)

        doc_order, doc_info = _parse()

        if not doc_order and self._last_show_tab_fence is not None:
            if self._diagnose_empty_import_list(frame):
                doc_order, doc_info = _parse()  # self-healed (gts-lirp mode 2) -- re-parse the now-settled DOM

        return [doc_info[d] for d in doc_order]

    def _diagnose_empty_import_list(self, frame: _PwFrameLocator) -> bool:
        """gts-lirp instrumentation: read_import_list() found no doc groups.

        Cross-references the GAS-side log stream (fence set by the preceding
        show_tab()) to tell a genuinely empty result apart from the two flake
        modes gts-lirp has documented:
          - mode 1 (stale-frame click): the click never produced a server
            round trip at all -- no importList.done/access_denied event.
          - mode 2 (stale-parse race): the round trip returned real rows
            (importList.done count>=1), but this process's DOM read raced the
            render before it settled.

        Never masks a genuinely empty result (importList.done count==0, or
        access_denied) -- returns False for those, same as today's silent [].
        For mode 2 only, takes one short evidence-gated settle retry (the log
        already proves there's something to see, unlike a blind retry on any
        empty result) and returns True if it self-heals so the caller
        re-parses; otherwise raises with a diagnostic distinguishing which
        mode fired, in place of today's opaque downstream "got []".

        Best-effort: if the diagnostic machinery itself fails (e.g. Axiom
        unreachable), returns False rather than masking the original silent
        empty result with an unrelated tooling error.
        """
        fence = self._last_show_tab_fence
        try:
            from tests.helpers.gas_log import collect_logs
            entries = collect_logs(
                None,
                lambda e: e.get("tag") in ("importList.done", "importList.access_denied"),
                after=fence,
            )
        except Exception:
            return False

        if not entries:
            diag = self.capture_failure("import-list-no-round-trip")
            raise RuntimeError(
                "read_import_list(): no importList.done/access_denied GAS log event "
                f"observed after show_tab('Import') (fence={fence}) -- the click did not "
                f"produce a server round trip (gts-lirp mode 1: stale-frame click).\n{diag}"
            )

        counts = [e.get("data", {}).get("count", 0) for e in entries if e.get("tag") == "importList.done"]
        if counts and max(counts) >= 1:
            time.sleep(2.0)  # evidence-gated settle retry -- see docstring
            if (
                frame.locator('a[href*="/document/d/"]').count() > 0
                or frame.locator('input[type="checkbox"][value*="/AI-"]').count() > 0
            ):
                return True
            diag = self.capture_failure("import-list-stale-parse")
            raise RuntimeError(
                f"read_import_list(): GAS confirmed importList.done count={max(counts)} "
                f"(fence={fence}) but the DOM never rendered any doc group, even after a "
                f"2s settle retry (gts-lirp mode 2: stale-parse race).\n{diag}"
            )

        return False  # confirmed legitimately empty (count==0, or access_denied)

    def select_import(self, action_ids: list[str] | str = "all", *, timeout: str = "15s") -> None:
        """Check Import-tab checklist items (AC-2, GTaskSheet-fgh4).

        The rendered CHECK_BOX item is an `<input type="checkbox">` wrapped in
        a Material widget div that owns the jsaction click handlers; the
        add-on framework's form-submission model is updated by that wrapper's
        click handler, not by toggling the `<input>`'s checked state directly
        (`.check()`/`.set_checked()` leave `e.formInputs` empty). So every path
        below clicks the `<input>`'s parent wrapper div.

        action_ids="all" clicks 'Select all' (onImportSelectAll) — a server
        round trip that re-renders the import card with every item pre-checked — then
        clicks the wrapper for any item whose <input> didn't end up checked
        (the server-side selected=true on addItem does not reliably translate
        into a submittable checked state). Otherwise clicks the wrapper(s) for
        the checkbox item(s) whose value equals one of the given global_id
        strings (fallback: match by the rendered 'AI-<n> · ...' label, derived
        from the id's trailing AI-N token, if value isn't matched directly).

        Known limitation (GTaskSheet-8qe5/EPIC GTaskSheet-pw5x): clicking the
        wrapper toggles `.checked` and the wrapper's CSS state, but the add-on
        host iframe's e.formInputs bridge does not reflect it, so
        `click_import()` still sees "no selection". AC-2/AC-3 currently drive
        the import via the `import_selected_for_test` testToken route instead
        of this method — kept for when UI form-state automation is solved.
        """
        with self.reporter.step("UIACT", "select_import", str(action_ids)):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            frame = self._current_card.frame

            if action_ids == "all":
                # Text-content match: 'Select all' carries a .setAltText()
                # override, so its accessible name is not its label (gts-tjzn).
                btn = _text_button(frame, _SELECT_ALL_LABEL_RE).first
                btn.wait_for(state="visible", timeout=ms)
                btn.click()

                busy = frame.locator(_BUSY)
                try:
                    busy.wait_for(state="visible", timeout=2000)
                    busy.wait_for(state="hidden", timeout=ms)
                except Exception:
                    pass

                items = frame.locator('input[type="checkbox"][value*="/AI-"]')
                for k in range(items.count()):
                    item = items.nth(k)
                    if not item.is_checked():
                        item.locator("xpath=..").click(force=True)
            else:
                ids = [action_ids] if isinstance(action_ids, str) else action_ids
                for target in ids:
                    item = frame.locator(f'input[type="checkbox"][value="{target}"]').first
                    if item.count() == 0:
                        m = re.search(r"AI-(\d+)$", target)
                        n = m.group(1) if m else ""
                        item = frame.locator(
                            f'input[type="checkbox"][aria-label^="AI-{n} ·"]'
                        ).first
                    item.wait_for(state="attached", timeout=ms)
                    item.locator("xpath=..").click(force=True)
        self._post_act_check()

    def click_import(self, *, timeout: str = "15s") -> None:
        """Click 'Import selected' (_submitImport, AC-2/AC-3)."""
        with self.reporter.step("UIACT", "click_import"):
            ms = _parse_timeout(timeout)
            self._sidebar_card()
            assert self._current_card is not None
            # Text-content match: 'Import selected' carries a .setAltText()
            # override, so its accessible name is not its label (gts-tjzn).
            btn = _text_button(self._current_card.frame, _IMPORT_SUBMIT_LABEL_RE).first
            btn.wait_for(state="visible", timeout=ms)
            btn.click()

            busy = self._current_card.frame.locator(_BUSY)
            try:
                busy.wait_for(state="visible", timeout=2000)
                busy.wait_for(state="hidden", timeout=ms)
            except Exception:
                pass
        self._post_act_check()

    def read_current(self) -> list[ai]:
        """Read the currently-rendered card as list[ai] for queue-drain (R1-impl §1).

        Returns [] if no card context or no 'AI-N:' header found.
        Reads action_id from the 'AI-N:' card header text and status from the rendered
        brand-NUUTS status icon (img[alt] preferred over non-button [aria-label], per G1).
        """
        if self._current_card is None:
            return []

        frame = self._current_card.frame
        action_id = None
        status = None

        try:
            # Match both preview-card "AI-N:" and homepage-sidebar "AI-N •" formats
            header = frame.get_by_text(re.compile(r"\bAI-\d+\b")).first
            header_text = header.text_content(timeout=2000) or ""
            m = re.search(r"\b(AI-\d+)\b", header_text)
            if m:
                action_id = m.group(1)
        except Exception:
            pass

        if not action_id:
            return []

        # Status is read from the row container that holds the action_id text.
        # Navigate from the action_id element to its closest ancestor that has an
        # img[alt] descendant (the decorated-text row widget).  This avoids reading
        # the add-on header logo image which appears earlier in the frame DOM.
        try:
            row_el = frame.get_by_text(re.compile(r"\bAI-\d+\b")).first
            row_container = row_el.locator("xpath=ancestor::*[.//img[@alt]][1]")
            for img in row_container.locator("img[alt]").all():
                alt = img.get_attribute("alt", timeout=1000)
                if alt and alt.strip():
                    status = alt.strip()
                    break
        except Exception:
            pass

        # Fallback: scan full frame img[alt], skipping the add-on logo image
        if status is None:
            try:
                for img in frame.locator("img[alt]").all():
                    alt = img.get_attribute("alt", timeout=1000)
                    if alt and alt.strip() and "logo" not in alt.lower():
                        status = alt.strip()
                        break
            except Exception:
                pass

        if status is None:
            try:
                for el in frame.locator('[aria-label]:not(button):not([role="button"])').all():
                    lbl = el.get_attribute("aria-label", timeout=1000)
                    if lbl and lbl.strip():
                        status = lbl.strip()
                        break
            except Exception:
                pass

        return [ai(action="", action_id=action_id, status=status)]
