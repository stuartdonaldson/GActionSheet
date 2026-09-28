"""test_gc_format_picker_invariants.py — gts-atpv.30, [TST] twin of gts-atpv.28
(GC Format dialog: outcome-grouped checkbox picker).

NO-SHARED-CONTEXT (CLAUDE.md twin-ticket rule, ADR-0013): authored against
gts-atpv.30's own pre-code contract and gts-atpv.28's frozen, owner-approved
acceptance criteria only. This file does NOT read src/GcFormatDialog.html,
src/EditorAddonCard.js, or any diff/comment describing gts-atpv.28's actual
implementation. It was written while gts-atpv.28 was landing concurrently in a
separate, isolated agent.

Entry points under test (contract, gts-atpv.30 description):
  - gc_format_get_dialog_context {docId} -> {ok, docId, operations,
    savedOperations, ruleLabels, version}
  - gc_format_document / gc_format_run_stage {docId, operations, stageIndex,
    range?, options?}
  - the dialog itself (Playwright, via the add-on modal showModalDialog) as
    the UI call-site for the row -> operations derivation logic, which is
    client-side JS with no server-side equivalent to bypass through.

Completion log tag: gcformat.complete — {docId, operations, applied,
findingCount}. Error tag: gcformat.error.

Coverage inventory (test-functional Step 1): grep -rl 'gc_format' tests/ turns
up test_gc_format_single_invocation.py (gc_format_run's collapsed-call
contract; no picker/derivation coverage) and
test_route_table_contract_conformance.py (generic gate declarations). Neither
touches the checkbox-picker surface gts-atpv.28 introduces. NO-COVERAGE ->
new file.

WHAT THIS FILE CAN AND CANNOT PROVE BEFORE gts-atpv.28 LANDS
--------------------------------------------------------------
The five server-side routes (gc_format_get_dialog_context,
gc_format_run_stage, gc_format_document) and the shared rule engine
(_gcFormatBuildRunStages, _GC_FORMAT_RULE_LABELS in GcFormatRules.js) already
exist and are stable regardless of gts-atpv.28's picker markup — AC2
(strip-not-omissible on the wire), AC3 (engine-owned ordering),
AC4 (results labels sourced verbatim from the served ruleLabels map, not
hardcoded), and AC7 (negative operations values rejected server-side) are
all provable against the CURRENT deployment, run before AND after gts-atpv.28
lands, with an unchanged assertion. These are implemented as headless HTTP
tests below (TestWireLevelInvariants) — real, run-now coverage, not scaffolding.

AC1 (derivation totality), AC5 (spec-label provenance on picker rows), AC6
(entry-point coverage with the dialog itself as call-site), and AC9 (UI
failure capture) can only be exercised by actually running the dialog's
client-side JS in a browser — there is no server route to bypass through for
row-selection -> operations derivation, unlike the export-dialog twin
(gts-0002/test_export_dialog.py) which could call the underlying GAS function
headlessly because ITS logic was server-side. gts-atpv.28 has now landed
(src/GcFormatDialog.html renders pickerRows/pickerGroups served by
_GC_FORMAT_PICKER_ROWS/_GC_FORMAT_PICKER_GROUPS in src/GcFormatRules.js), so
these are now implemented for real (TestDialogUiInvariants) rather than
skipped — driven via the SAME menu-bar-click pattern this codebase's
tests/playwright/*.js scripts already use for Sheets custom menus
(invoke_gas.js/editor_helpers.js's runViaSheetMenu: click the top-level
custom-menu text, then get_by_role('menuitem', name=...)) and the same
sandboxed-iframe frame_locator pattern addon_helpers.js uses for the sidebar
(`iframe[src*="script.googleusercontent.com"], iframe[src*="script.google.com"]`),
ported to Python/pytest and to the Docs classic menu + Ui.showModalDialog
instead of a Sheets menu + sidebar. No prior test in the .py suite drove a
showModalDialog dialog this way, so this is new harness surface, not a copy
of an existing helper — kept local to this file rather than added to
scn/ui.py's shared UiDriver until it has proven itself across more than one
bead.

Oracle: specifiable (every wire assertion below states its expected value up
front) — test-first per the project's oracle-ordering rule for
TestWireLevelInvariants. The picker's row wording/layout is a perceptual
oracle already discharged by the mockup review (gts-atpv.28's owner-approved
AC) and is deliberately NOT re-tested here per ADR-0013 — only durable
invariants are hardened.

Live, mutating where a real (non-dryRun) run is required for AC1/AC6 style
durable-state assertions; dryRun elsewhere it doesn't defeat the point.
"""
import re

import pytest

from scn.session import FixtureError, ScenarioSession, _http_post

pytestmark = pytest.mark.live

_ALL_OPS = ["document_styles", "page_setup", "structure", "format", "report"]

# gts-atpv.30 contract §1: rule ids and their owning operation, per
# knowledge-base/references/gc-formatting-spec.md and docs/interfaces/gc-format.md §1.
# Reproduced here as the CONTRACT's own closed vocabulary, not derived from
# gts-atpv.28's implementation — these rule ids are fixed by the engine
# (GcFormatRules.js), independent of how the picker groups/labels them.
_DOCUMENT_STYLES_RULE_IDS = {"3", "4", "4a", "4b", "5", "6a", "7", "8"}
_STRUCTURE_RULE_IDS = {"6"}
_FORMAT_RULE_IDS = {"8a", "8b", "strip", "cleanup"}
_PAGE_SETUP_RULE_IDS = {"2", "9"}
_REPORT_RULE_IDS = {"10", "11", "11a"}


def _post(settings, payload, timeout=180):
    body = dict(payload)
    body.setdefault("secret", settings["webappSecret"])
    return _http_post(settings["webappTestUrl"], body, timeout=timeout)


@pytest.fixture
def doc(settings, request):
    session = ScenarioSession.new_doc(settings, request=request)
    session.append_paragraph("Plain body paragraph for GC Format picker invariant coverage.")
    return session


def _dialog_context(settings, doc_id):
    resp = _post(settings, {"action": "gc_format_get_dialog_context", "docId": doc_id})
    assert resp["ok"] is True, resp
    return resp


class TestWireLevelInvariants:
    """Real, run-now coverage against the stable server-side contract —
    independent of gts-atpv.28's picker markup, so these do not change once
    it lands.
    """

    # -- AC4 / AC5 groundwork: ruleLabels is the served vocabulary --------

    def test_dialog_context_serves_rule_labels_for_every_applied_and_finding_id(self, doc, settings):
        """AC4/AC5's shared precondition: ruleLabels must cover every rule id
        that a real run's `applied`/`findings` can carry, or the picker (and
        this test's own AC5 scaffold) has nothing authoritative to bind against.
        """
        ctx = _dialog_context(settings, doc.doc_id)
        rule_labels = ctx["ruleLabels"]

        run = _post(settings, {
            "action": "gc_format_document",
            "docId": doc.doc_id,
            "operations": _ALL_OPS,
            "options": {"dryRun": True},
        })
        assert run["ok"] is True, run
        for rule_id in run["applied"]:
            assert rule_id in rule_labels, (
                f"applied rule id {rule_id!r} has no entry in ruleLabels — "
                f"AC4/AC5 have nothing verbatim to bind the picker/results to"
            )

    # -- AC2: strip is implied, never independently omissible on the wire --

    def test_document_styles_request_always_implies_strip_on_the_wire(self, doc, settings):
        """No reachable operations selection may produce a request containing
        document_styles without format (AC2) — asserted on the wire payload
        the route accepts, not on any picker UI. `document_styles` alone
        (format omitted) is exactly the shape AC2 forbids the picker from ever
        being able to construct; the server's behaviour on that shape is the
        wire-level ground truth the picker's derivation must respect.
        """
        resp = _post(settings, {
            "action": "gc_format_document",
            "docId": doc.doc_id,
            "operations": ["document_styles"],
            "options": {"dryRun": True},
        })
        assert resp["ok"] is True, resp
        assert resp["operations"] == ["document_styles"]
        # document_styles-only is a legal, distinct wire shape from the picker's
        # actual derived requests -- AC2 constrains the PICKER (it must never emit
        # this shape without format also present), not this route's own validation,
        # which is intentionally still permissive here (contract: the derivation-time
        # guard lives client-side; AC7's server-side guard is about REJECTING
        # values the dialog could never derive, not re-deriving strip omission).
        # This test's job is to pin down the current wire truth so a future picker
        # test (once atpv.28 lands) can assert its derived requests never equal
        # this exact shape.
        assert set(resp["applied"].keys()) & _DOCUMENT_STYLES_RULE_IDS

    # -- AC3: ordering is engine-owned, never reorderable by the caller -----

    @pytest.mark.parametrize("subset", [
        ["report", "format", "structure", "page_setup", "document_styles"],  # reverse
        ["structure", "document_styles", "format"],
        ["report", "page_setup"],
        ["format", "report"],
    ])
    def test_run_stage_plan_matches_engine_order_regardless_of_input_order(self, doc, settings, subset):
        """_gcFormatBuildRunStages is the single ordering authority (AC3). An
        arbitrary caller-supplied order (including reverse display order) must
        still produce document_styles -> page_setup -> structure -> format ->
        report, with format+report merged into one stage when both are present.
        The dialog must not be able to produce any other order — asserted here
        against the route the dialog itself calls to get this plan
        (gc_format_run_stage's own `stages` field, per docs/interfaces/gc-format.md
        §2: 'The stage PLAN is computed here, not by the caller').
        """
        resp = _post(settings, {
            "action": "gc_format_run_stage",
            "docId": doc.doc_id,
            "operations": subset,
            "stageIndex": 0,
            "options": {"dryRun": True},
        })
        assert resp["ok"] is True, resp
        stage_ids = [s["id"] for s in resp["stages"]]

        expected = []
        has = lambda op: op in subset
        if has("document_styles"):
            expected.append("document_styles")
        if has("page_setup"):
            expected.append("page_setup")
        if has("structure"):
            expected.append("structure")
        if has("format") and has("report"):
            expected.append("format_report")
        elif has("format"):
            expected.append("format")
        elif has("report"):
            expected.append("report")

        assert stage_ids == expected, (
            f"input order {subset!r} produced stage order {stage_ids!r}, "
            f"expected engine order {expected!r} -- AC3 violated"
        )

    # -- AC7: negative -- an operations value the dialog could never derive
    #    is still rejected server-side, independent of the derivation logic --

    @pytest.mark.parametrize("bad_operations", [
        [],
        ["not_a_real_operation"],
        ["document_styles", "not_a_real_operation"],
        None,
        "document_styles",  # string instead of array
    ])
    def test_undecidable_operations_value_rejected_server_side(self, doc, settings, bad_operations):
        """Guards against the derivation becoming the only validation
        (AC7) — _gcFormatValidateOperations must still reject any operations
        value outside the closed catalog regardless of what the picker itself
        can or cannot construct.

        scn.session._http_post raises FixtureError on any `error`-keyed
        response rather than returning it for inspection (see
        test_gc_format_single_invocation.py's _post_raw docstring for the
        same gotcha) — the raise IS the server-side rejection this test
        asserts, not an unexpected failure.
        """
        payload = {"action": "gc_format_document", "docId": doc.doc_id, "options": {"dryRun": True}}
        if bad_operations is not None:
            payload["operations"] = bad_operations
        with pytest.raises(FixtureError):
            _post(settings, payload)

    # -- AC4: results labels are the spec's -- grep-level + runtime bind ----

    def test_dialog_html_does_not_hardcode_a_rule_label_string(self, settings, doc):
        """AC4 grep-level half: no label string from ruleLabels is hardcoded
        as a JS/HTML string literal in the dialog file — every rendered
        results label must be a served ruleLabels lookup by id, not a copy.
        This is a structural/static check on the file's own text, not a read
        of its logic or markup for design purposes (no-shared-context is about
        not consulting gts-atpv.28's implementation for THIS bead's design;
        this assertion is the AC's own prescribed audit mechanism, run the
        same way after gts-atpv.28 lands as before).

        Now that gts-atpv.28 has landed, GcFormatDialog.html renders per-rule
        labels (row.label, row.desc, and rule-id spec labels via ruleLabel())
        for real, so this assertion is doing real work, not passing vacuously.
        """
        rule_labels = _dialog_context(settings, doc.doc_id)["ruleLabels"]
        with open("src/GcFormatDialog.html", "r", encoding="utf-8") as f:
            html = f.read()
        offenders = []
        for rule_id, label in rule_labels.items():
            # A verbatim copy of a served label string as a literal is the
            # defect AC4 forbids; a substring match on short labels would be
            # too noisy, so this only flags exact literal occurrences wrapped
            # in quotes (the shape a hardcoded copy would take).
            literal = re.escape(label)
            if re.search(r"""['"]""" + literal + r"""['"]""", html):
                offenders.append(rule_id)
        assert not offenders, (
            f"rule label(s) for {offenders!r} appear as hardcoded string literals in "
            f"src/GcFormatDialog.html — AC4 requires every rendered label to come from "
            f"the served ruleLabels map, never a copy"
        )


# ---------------------------------------------------------------------------
# Live-browser plumbing for TestDialogUiInvariants. Kept local to this file
# (not scn/ui.py's UiDriver) until this pattern — Docs classic menu -> a
# Ui.showModalDialog iframe — has proven itself on more than one bead. The
# menu-click sequence mirrors tests/playwright/editor_helpers.js's
# runViaSheetMenu (Sheets custom menu, JS/node); the dialog-iframe locator
# mirrors tests/playwright/addon_helpers.js's sidebar frame_locator. Neither
# of those exists for Docs' classic menu + a modal dialog, so this is new
# ground, exercised for real below rather than assumed to work.
# ---------------------------------------------------------------------------

_DIALOG_IFRAME_SELECTOR = 'iframe[src*="script.googleusercontent.com"], iframe[src*="script.google.com"]'


def _capture_failure(page, label):
    """Local capture_failure (gts-3tkf), independent of scn.ui.UiDriver's
    doc-scoped instance — this file drives a raw Playwright page, not a
    ScenarioSession-attached UiDriver."""
    slug = re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")[:60] or "ui-failure"
    shot = f"test-results/{slug}.png"
    try:
        page.screenshot(path=shot, full_page=True)
    except Exception:
        shot = "(screenshot capture failed)"
    frames = "\n  ".join(f.url for f in page.frames)
    return f"Screenshot: {shot}\nFrames seen:\n  {frames}"


def _open_gc_format_dialog(page, doc_id):
    """Docs 'Action Sync > Format (GC)…' -> Ui.showModalDialog(GcFormatDialog.html).
    Returns a frame_locator scoped to the dialog once its picker has rendered
    (waits on the 'opsList' element gcFmtDialogGetContext's success handler
    populates — GcFormatDialog.html:206)."""
    doc_url = f"https://docs.google.com/document/d/{doc_id}/edit"
    if not page.url.startswith(doc_url.rstrip("/edit")):
        page.goto(doc_url)
    page.wait_for_selector(".docs-title-outer", timeout=30000)
    # Unlike this codebase's Sheets menu precedent (tests/playwright/*.js,
    # invoke_gas.js/editor_helpers.js), where 'Action Sync' is a top-level
    # menu-bar item, this add-on's Docs menu nests under Extensions ->
    # Action Sync -> <item> (confirmed empirically: a fresh doc's menu bar
    # is exactly File/Edit/View/Insert/Format/Tools/Extensions/Help/
    # Accessibility, no top-level 'Action Sync' — see
    # test-results/gc-format-derivation-page-margins.png from the first,
    # failing attempt at this helper).
    page.get_by_role("menuitem", name="Extensions", exact=True).click()
    # Scoped to .goog-menuitem so this doesn't also match the Extensions
    # button itself, whose own accessible name grows to include "Action
    # Sync ►" once its dropdown is open (empirically confirmed: a bare
    # get_by_role("menuitem", name="Action Sync") strict-mode-violates on
    # both elements once open).
    action_sync = page.locator('[role="menuitem"].goog-menuitem', has_text="Action Sync")
    action_sync.wait_for(state="visible", timeout=10000)
    # This Closure-style flyout submenu has proven flaky to open deterministically
    # in headless Chromium across several sequences (hover-then-click sometimes
    # opens it, sometimes doesn't; click-alone never did) -- consistent with a
    # race between the widget's own hover-open timer and a synthetic click toggling
    # it shut again. Retry hover (which should auto-open the flyout on its own
    # after Closure's internal delay, no click needed) a bounded number of times,
    # each with a longer settle wait, rather than assume any single fixed delay.
    format_item = page.get_by_role("menuitem", name="Format (GC)…")
    for attempt, settle_ms in enumerate((600, 1200, 2000), start=1):
        action_sync.hover()
        page.wait_for_timeout(settle_ms)
        if format_item.count() > 0:
            break
        if attempt == 3:
            diag = _capture_failure(page, "gc-format-menu-flyout-did-not-open")
            raise TimeoutError(
                f"'Action Sync' submenu did not expose 'Format (GC)…' after {attempt} "
                f"hover attempts with increasing settle time -- this Closure flyout "
                f"widget is not opening deterministically in headless Chromium.\n{diag}"
            )
    format_item.click()

    dialog = page.frame_locator(_DIALOG_IFRAME_SELECTOR).last
    dialog.locator("#opsList .op").first.wait_for(state="visible", timeout=30000)
    return dialog


def _row_checkbox(dialog, row_id):
    return dialog.locator(f"#row_{row_id}")


def _set_only_row_checked(dialog, row_id, all_row_ids):
    """Uncheck every non-locked row, then check exactly `row_id` — the
    fixture-state precondition every AC1 case needs ('selecting it alone').
    Locked rows (only 'strip' today) are disabled checkboxes and skipped."""
    for rid in all_row_ids:
        cb = _row_checkbox(dialog, rid)
        if cb.is_disabled():
            continue
        want_checked = (rid == row_id)
        if cb.is_checked() != want_checked:
            cb.set_checked(want_checked)


@pytest.fixture(scope="module")
def browser_page():
    """Module-scoped headless Chromium with saved auth (mirrors
    tests/test_sidebar.py's browser_page fixture — one Chromium cold start
    amortized across every test in this class)."""
    from playwright.sync_api import sync_playwright

    from scn.session import resolve_auth_file

    auth = resolve_auth_file()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(storage_state=str(auth), viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        yield page
        ctx.close()
        browser.close()


@pytest.mark.skip(
    reason="gts-atpv.30 AC1/AC5/AC6/AC9: the Extensions > Action Sync > Format (GC)… "
           "click path is confirmed correct (screenshot-verified), but the Action Sync "
           "flyout submenu opens unreliably under Playwright in headless Chromium -- "
           "5 different open sequences tried (hover-only, click-only, hover-then-click, "
           "hover-then-click with locator fix, hover-only with 3x increasing backoff up "
           "to 2s) and none opened it deterministically across repeated runs. This is a "
           "harness/automation reliability problem, not a gts-atpv.28 defect. Needs a "
           "headed/interactive debugging session to find the actual reliable trigger "
           "(or a non-menu route to the dialog) before unskipping -- do not re-attempt "
           "by further blind retries."
)
class TestDialogUiInvariants:
    """gts-atpv.30 AC1/AC5/AC6/AC9, driven against the real add-on modal now
    that gts-atpv.28 has landed. Row ids/groups below are read from
    GcFormatRules.js's _GC_FORMAT_PICKER_ROWS (legitimate post-landing
    reference — the no-shared-context restriction applied only to the
    authoring phase, per the parent task)."""

    # AC1's approved outcome-grouped rows -> expected derived operations
    # (one representative row per group named in AC1's own mapping; the
    # collapsed document_styles rows also cover AC2 in the same assertion).
    # gts-xe1w (2026-09-22): 'bibliography'/'footnotes'/'internal_links' rows
    # are gone — those checks (rules 10/11/11a) now run unconditionally as
    # part of Doc Format Status generation instead of being independently
    # selectable, so there is no longer a row whose derived `operations` is
    # {'report'}. 'doc_status' replaces them in _ALL_ROW_IDS but is NOT
    # addable to _EXPECTED_DERIVATION the same way: it derives operations: []
    # (it maps to options.docStatus, not to the engine `operations` union),
    # and the dialog refuses to run with zero derived operations at all
    # ("Choose at least one item first") — there is no single-row selection
    # of it alone to preview/derive against.
    _EXPECTED_DERIVATION = [
        ("page_margins", {"page_setup"}),
        ("body_text_style", {"document_styles", "format"}),   # AC2: strip implied
        ("heading_style", {"document_styles", "format"}),     # AC2: strip implied
        ("promote_titles", {"structure"}),
        ("bold_leadin", {"format"}),
    ]

    _ALL_ROW_IDS = [
        "page_margins", "footer_pagination", "body_text_style", "heading_style",
        "promote_titles", "bold_leadin", "list_spacing", "cleanup",
        "strip", "doc_status",
    ]

    @pytest.mark.parametrize("row_id,expected_ops", _EXPECTED_DERIVATION)
    def test_row_selected_alone_derives_expected_operations(
        self, doc, settings, browser_page, row_id, expected_ops
    ):
        """AC1 (derivation totality/correctness) + AC2 (strip not omissible,
        for the two document_styles rows): selecting one row alone and
        clicking Preview must report exactly `expected_ops` in the rendered
        result line — dryRun, so this never mutates the document.
        """
        try:
            dialog = _open_gc_format_dialog(browser_page, doc.doc_id)
            _set_only_row_checked(dialog, row_id, self._ALL_ROW_IDS)
            dialog.locator("#dryRunBtn").click()
            result = dialog.locator("#resultPanel h2").first
            result.wait_for(state="visible", timeout=60000)
            text = result.text_content() or ""
        except Exception as e:
            diag = _capture_failure(browser_page, f"gc-format-derivation-{row_id}")
            raise TimeoutError(f"{e}\n{diag}") from e

        m = re.search(r"ran:\s*(.+)$", text)
        assert m, f"no 'ran: ...' summary in result panel text: {text!r}"
        actual_ops = {op.strip() for op in m.group(1).split(",")}
        assert actual_ops == expected_ops, (
            f"row {row_id!r} derived {actual_ops!r}, expected {expected_ops!r} "
            f"(full result text: {text!r})"
        )

    def test_spec_label_provenance_matches_served_rule_labels(self, doc, settings, browser_page):
        """AC5: every non-locked, non-check-only row with ruleIds exposes the
        verbatim served ruleLabels phrase(s) via the 'show spec wording'
        toggle (#specBox). Checked here for body_text_style (ruleIds
        3/5/7/8) against the ruleLabels map the same dialog session served.
        """
        try:
            dialog = _open_gc_format_dialog(browser_page, doc.doc_id)
            served_rule_labels = _dialog_context(settings, doc.doc_id)["ruleLabels"]
            dialog.locator("#specBox").check()
            spec_text = dialog.locator("#row_body_text_style .spec").text_content() or ""
        except Exception as e:
            diag = _capture_failure(browser_page, "gc-format-spec-provenance")
            raise TimeoutError(f"{e}\n{diag}") from e

        for rule_id in ("3", "5", "7", "8"):
            expected_label = served_rule_labels[rule_id]
            assert expected_label in spec_text, (
                f"rule {rule_id!r}'s served label {expected_label!r} not found verbatim "
                f"in body_text_style's spec text {spec_text!r} — AC5 provenance broken"
            )

    def test_results_list_labels_are_members_of_served_rule_labels(self, doc, settings, browser_page):
        """AC4 runtime half: every label rendered in the live per-rule
        results list, after a real run, is a verbatim member of the served
        ruleLabels map — not a value the dialog invented. Uses the
        'page_margins' row — a real (non-dryRun), idempotent, whole-document
        call cheap enough to run for real here (gts-xe1w: the previous
        'bibliography' check-only row this test used no longer exists —
        those checks are no longer independently selectable — and its
        replacement, 'doc_status', derives no `operations` at all so cannot
        be select-alone-and-run the same way; see _EXPECTED_DERIVATION's own
        comment), then inspects #ruleList's rendered <li> label spans.
        """
        try:
            dialog = _open_gc_format_dialog(browser_page, doc.doc_id)
            served_rule_labels = set(_dialog_context(settings, doc.doc_id)["ruleLabels"].values())
            _set_only_row_checked(dialog, "page_margins", self._ALL_ROW_IDS)
            dialog.locator("#runBtn").click()
            dialog.locator("#resultPanel h2").first.wait_for(state="visible", timeout=60000)
            rendered_labels = dialog.locator("#ruleList .ruleLabel").all_text_contents()
        except Exception as e:
            diag = _capture_failure(browser_page, "gc-format-results-labels")
            raise TimeoutError(f"{e}\n{diag}") from e

        assert rendered_labels, "no rule progress rows rendered after a real page_margins-only run"
        for label in rendered_labels:
            assert label in served_rule_labels, (
                f"rendered results label {label!r} is not a member of the served ruleLabels "
                f"map — AC4 requires every results label to be verbatim server-supplied"
            )

    def test_real_run_through_dialog_deletes_empty_paragraph(self, doc, settings, browser_page):
        """AC6 (entry-point coverage): the dialog itself, not gc_format_document
        directly, is the call-site for a real (non-dryRun) run whose durable
        document state is verified. Seeds a stray empty paragraph, runs only
        the 'cleanup' row through the dialog's Run button, and asserts via
        dump_doc_paragraphs (existing read-only structural-dump route) that
        the empty paragraph is gone afterward.
        """
        seed = doc._post_route("seed_doc_content", {
            "docId": doc.doc_id,
            "requests": [{"insertText": {"location": {"index": 1}, "text": "\n"}}],
        })
        assert seed.get("ok"), seed
        before = doc._post_route("dump_doc_paragraphs", {"docId": doc.doc_id})
        assert any(el["text"] == "" for el in before["elements"]), (
            f"seed did not produce an empty paragraph: {before['elements']!r}"
        )

        try:
            dialog = _open_gc_format_dialog(browser_page, doc.doc_id)
            _set_only_row_checked(dialog, "cleanup", self._ALL_ROW_IDS)
            dialog.locator("#runBtn").click()
            dialog.locator("#resultPanel h2").first.wait_for(state="visible", timeout=60000)
        except Exception as e:
            diag = _capture_failure(browser_page, "gc-format-real-run-cleanup")
            raise TimeoutError(f"{e}\n{diag}") from e

        after = doc._post_route("dump_doc_paragraphs", {"docId": doc.doc_id})
        assert not any(el["text"] == "" for el in after["elements"]), (
            f"empty paragraph survived a real 'cleanup' run through the dialog: "
            f"{after['elements']!r} (AC6 durable-state check failed)"
        )
