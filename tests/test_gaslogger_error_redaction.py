"""gts-ywbm: GasLogger.logError(tag, e, extra) is safe by construction
(knowledge-base/staging/review-260910.md, stage `lint-baseline`).

GasLogger.log() ships its data object to Axiom verbatim -- every catch block
that logged `e.message`/`String(e)` was an independent opportunity to leak
fetched document content (gts-gwyg's 2026-09-01 exportError incident: 86
events, real document text, sent to Axiom). `logError()` (src/GasLogger.js)
makes the mistake structurally unavailable: it only ever adds `errorName`
(e.name) and `errorKeyword` (a fixed-vocabulary classification of e.message
that returns a keyword, never a substring) to the logged payload -- e.message
and String(e) never appear.

This test proves that holds for a REAL exception object, not just by reading
the source: `_handleVerifyLogErrorRedaction` (WebApp.js, gts-ywbm test-support
route) throws `new Error('...' + marker)` with a UUID marker embedded in the
message, routes it through the real GasLogger.logError(), flushes, and this
test polls Axiom/the log file (tests/helpers/gas_log.py, backend-agnostic)
for the flushed entry and asserts the marker is ABSENT from its serialized
form while errorName/errorKeyword ARE present.

Proven to fail: reverting logError() to `log(tag, {msg: e.message, ...extra})`
(the pre-gts-ywbm pattern every other catch site in this repo still uses)
makes this test fail immediately -- the marker would appear verbatim in
`data.msg`.
"""
import json
import uuid

import pytest

from scn.session import _http_post
from tests.helpers.gas_log import clear_logs, wait_for_log

pytestmark = pytest.mark.live


def test_logerror_never_leaks_the_exception_message(settings, gas_log_dir):
    marker = "sensitive-marker-" + uuid.uuid4().hex
    # Not used to fence the query (see below) -- kept only so a stale entry
    # from a much older run can't be found by a since-forever query.
    fence = clear_logs(gas_log_dir) - 300

    result = _http_post(
        settings["webappTestUrl"],
        {
            "action": "verify_logerror_redaction",
            "testToken": settings["testToken"],
            "sensitiveText": marker,
        },
        timeout=60,
    )
    assert result.get("ok") is True
    tag = result["tag"]
    probe_id = result["probeId"]
    assert result["marker"] == marker

    # Matched on probeId (a fresh, non-sensitive uuid the GAS route mints and
    # echoes in both the response and the log payload), NOT on a wall-clock
    # fence: GAS's own clock read several seconds behind the test runner's in
    # practice, which starved a tight `after=clear_logs(...)` fence even
    # though the entry landed correctly and fast (confirmed via
    # scripts/query_axiom.py during this test's own development). probeId
    # makes "is this the entry THIS call produced" exact regardless of skew.
    entry = wait_for_log(
        gas_log_dir,
        lambda e: e.get("tag") == tag and (e.get("data") or {}).get("probeId") == probe_id,
        timeout_s=90,
        after=fence,
    )

    serialized = json.dumps(entry)
    assert marker not in serialized, (
        f"logError() leaked the exception message marker into the flushed "
        f"entry: {entry}"
    )

    data = entry.get("data") or {}
    assert data.get("errorName") == "Error"
    assert data.get("errorKeyword") == "other"  # this marker matches no fixed keyword pattern
    assert "msg" not in data
