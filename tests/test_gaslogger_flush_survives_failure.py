"""gts-3y8q: flush() no longer discards buffered entries on a failed Axiom
POST (review-260910.md stage `route-table`).

Live, safe fault injection: the `axiom_probe` route's `forceAxiomFailCount`
field (added this stage, WebApp.js) sets GasLogger's own test-only fault-
injection counter (mirrors RetryUtil.js's established Script-Properties-
counter pattern, `_gasRetryTestShouldForceFailure`) so this test forces
exactly ONE synthetic `_postToAxiom` failure -- no real network call, no real
Axiom credentials ever touched -- then confirms the logged sentinel was NOT
discarded: a second, real `flush()` (triggered by a follow-up `axiom_probe`
call) successfully delivers the FIRST sentinel to Axiom, proving it survived
in the buffer across the forced failure.

Proven to fail (Backstop rule, project CLAUDE.md): reverting GasLogger.js's
flush() to its pre-gts-3y8q shape (`_entries = []` unconditionally after
`_postToAxiom`, regardless of its return value) makes this test fail -- the
forced-failure sentinel never reaches Axiom, because the buffer was cleared
out from under it before the real flush() got a chance to retry. Confirmed
during this test's development (see stage 5 handoff for the exact revert
used and the resulting timeout).
"""
import uuid

import pytest

from scn.session import _http_post
from tests.helpers.gas_log import clear_logs, wait_for_log

pytestmark = pytest.mark.live


def test_failed_flush_keeps_the_entry_for_the_next_flush(settings, gas_log_dir):
    fence = clear_logs(gas_log_dir)
    sentinel = "gts-3y8q-proof-" + uuid.uuid4().hex

    forced = _http_post(
        settings["webappTestUrl"],
        {"action": "axiom_probe", "secret": settings["webappSecret"],
         "sentinel": sentinel, "forceAxiomFailCount": 1},
        timeout=60,
    )
    assert forced["ok"] is True
    assert forced["flushOk"] is False, "forced failure should have made this flush() return false"

    # A second, unforced axiom_probe call triggers a real flush() -- if the
    # forced-failure entry survived in the buffer (the fix), it rides along
    # and reaches Axiom now; if it was discarded (the pre-fix bug), it never
    # will, no matter how long the poll below waits.
    followup = _http_post(
        settings["webappTestUrl"],
        {"action": "axiom_probe", "secret": settings["webappSecret"],
         "sentinel": "gts-3y8q-followup-" + uuid.uuid4().hex},
        timeout=60,
    )
    assert followup["ok"] is True
    assert followup["flushOk"] is True

    entry = wait_for_log(
        gas_log_dir,
        lambda e: e.get("tag") == "test.axiom_probe" and (e.get("data") or {}).get("sentinel") == sentinel,
        timeout_s=60,
        after=fence,
    )
    assert entry is not None
