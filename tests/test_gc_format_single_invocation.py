"""gts-v4d7: GC Format's classic-menu dialog run collapsed from four
gc_format_run_stage round trips into one gc_format_run invocation, plus
per-rule progress publishing to CacheService (verified separately, empirically,
by the bead's own A1 probe against live Stackdriver logs -- CacheService has
no HTTP-reachable read path for a Python test to assert against, so that half
of the design is not re-asserted here).

Coverage inventory (test-functional Step 1, run before authoring): no existing
test file references gc_format_run_stage or gc_format_document behaviourally
(grep -rl 'gc_format' tests/ scn/ turns up only test_route_table_contract_conformance.py,
which checks gate declarations generically, and scn/contract.py's route-name
enum). This file is NO-COVERAGE -> new file, not an extension.

Oracle: specifiable (the collapsed route's response shape, stage ordering, and
partial-failure record are all values this file states up front, before
running) -- test-first per the project's oracle-ordering rule. The per-rule
progress UI itself (GcFormatDialog.html) is a perceptual oracle and is
deliberately NOT covered here; see gts-v4d7's own bead for the Slice-path
hardening follow-up.

Live, mutating (dryRun is used everywhere it doesn't defeat the point) --
pytest.mark.live.
"""
import json
import time
import urllib.request

import pytest

from scn.session import ScenarioSession, _http_post

pytestmark = pytest.mark.live

_ALL_OPS = ["document_styles", "page_setup", "structure", "format", "report"]


def _post(settings, payload, timeout=180):
    body = dict(payload)
    body.setdefault("secret", settings["webappSecret"])
    return _http_post(settings["webappTestUrl"], body, timeout=timeout)


def _post_raw(settings, payload, timeout=180):
    """Like _post, but never raises on a top-level `error` key -- scn.session._http_post
    treats ANY `error` key (even alongside a well-formed {ok:false, error} envelope) as fatal,
    which is correct for fixture-setup calls but wrong for a test that specifically wants to
    inspect an expected ok:false response body (applied/failedStage/etc.) rather than just its
    error string.
    """
    body = dict(payload)
    body.setdefault("secret", settings["webappSecret"])
    req = urllib.request.Request(
        settings["webappTestUrl"],
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


@pytest.fixture
def doc(settings, request):
    session = ScenarioSession.new_doc(settings, request=request)
    session.append_paragraph("Plain body paragraph for GC Format single-invocation coverage.")
    return session


class TestGcFormatRunShape:
    """gc_format_run's own response contract -- one call, whole selection."""

    def test_dry_run_all_operations_returns_single_response(self, doc, settings):
        resp = _post(settings, {
            "action": "gc_format_run",
            "docId": doc.doc_id,
            "operations": _ALL_OPS,
            "options": {"dryRun": True},
        })
        assert resp["ok"] is True
        assert sorted(resp["operations"]) == sorted(_ALL_OPS)
        # Every ENFORCED rule group ran exactly once, in one call.
        for rule_id in ("3", "5", "7", "8", "4", "4a", "4b", "6a", "2"):
            assert rule_id in resp["applied"], f"rule {rule_id} missing from applied: {resp['applied']}"
        # The stage plan is still reported (format+report share the last stage) even
        # though the caller only ever made one HTTP call.
        stage_ids = [s["id"] for s in resp["stages"]]
        assert stage_ids == ["document_styles", "page_setup", "structure", "format_report"]
        assert resp["resolvedRange"]["source"] == "wholeBody"
        assert "opId" in resp and resp["opId"]

    def test_partial_operations_only_reports_requested_rules(self, doc, settings):
        resp = _post(settings, {
            "action": "gc_format_run",
            "docId": doc.doc_id,
            "operations": ["structure"],
            "options": {"dryRun": True},
        })
        assert resp["ok"] is True
        assert resp["operations"] == ["structure"]
        assert set(resp["applied"].keys()) == {"6"}
        assert [s["id"] for s in resp["stages"]] == ["structure"]

    def test_stage_failure_returns_shaped_partial_record(self, doc, settings):
        """A range descriptor with no addressable content fails the range-scoped
        `structure` stage. FINDING (not this bead's regression -- pre-existing in
        _gcFormatExecute, shared by gc_format_document/gc_format_run_stage too):
        _gcFormatResolveRange runs UNCONDITIONALLY at the top of _gcFormatExecute,
        before the per-operation dispatch, so a bad range fails a stage's call even
        when that stage's own operations (e.g. document_styles) never touch range.
        Concretely this means a genuinely out-of-bounds range fails EVERY stage of a
        multi-stage run equally, not just the range-scoped ones -- so this test
        cannot exercise "earlier whole-doc stage succeeded, later range-scoped stage
        failed" with a bad-range trigger (there is no fixture in this session that
        forces a failure inside one specific rule group instead). What it DOES
        assert: the failure envelope has the full partial-record SHAPE this bead
        introduced (failedStage/applied/findings/operations/opId all present, and
        the "which stage failed" field naming the ACTUAL failed stage -- here
        'document_styles', because it is first in run order and eager range
        resolution fails it too) rather than the old bare {ok:false,error}.
        """
        bogus_range = {"elements": [{"bodyContentIndex": 99999, "startOffset": -1,
                                      "endOffsetInclusive": -1, "partial": False}]}
        resp = _post_raw(settings, {
            "action": "gc_format_run",
            "docId": doc.doc_id,
            "operations": ["document_styles", "structure"],
            "range": bogus_range,
            "options": {"dryRun": True},
        })
        assert resp["ok"] is False
        assert resp["failedStage"] == "document_styles"
        assert resp["applied"] == {}
        assert resp["findings"] == []
        assert resp["operations"] == []
        assert resp["opId"]


class TestGcFormatRunVsStagedWallClock:
    """BEFORE/AFTER measurement (the point of gts-v4d7): one gc_format_run
    call against the same document as four sequential gc_format_run_stage
    calls, all dryRun so neither path mutates the document or the other's
    timing via a real batchUpdate.
    """

    def test_single_invocation_is_faster_than_four_staged_round_trips(self, doc, settings):
        t0 = time.monotonic()
        staged_resp = None
        for stage_index in range(4):
            staged_resp = _post(settings, {
                "action": "gc_format_run_stage",
                "docId": doc.doc_id,
                "operations": _ALL_OPS,
                "stageIndex": stage_index,
                "options": {"dryRun": True},
            })
            assert staged_resp["ok"] is True
        staged_elapsed = time.monotonic() - t0
        assert staged_resp["totalStages"] == 4

        t1 = time.monotonic()
        run_resp = _post(settings, {
            "action": "gc_format_run",
            "docId": doc.doc_id,
            "operations": _ALL_OPS,
            "options": {"dryRun": True},
        })
        single_elapsed = time.monotonic() - t1
        assert run_resp["ok"] is True

        print(f"\n[gts-v4d7] staged (4x gc_format_run_stage): {staged_elapsed:.1f}s | "
              f"single gc_format_run: {single_elapsed:.1f}s")
        assert single_elapsed < staged_elapsed
        # A2: collapsed run must stay well under the Apps Script execution limit.
        assert single_elapsed < 120, f"single-invocation run exceeded the 120s A2 budget: {single_elapsed:.1f}s"
