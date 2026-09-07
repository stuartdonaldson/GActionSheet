"""test_conftest_outcome_classification.py — gts-9bua (H6 setup/teardown gap).

`tests/conftest.py::pytest_runtest_makereport` used to stamp `outcome_class`
(scn.outcomes.classify()) onto the call-phase report only. A setup-phase
failure (fixture/preflight error — exactly the population a BoundaryFault
lives in, per a live run's own duration-log records: 47 of 102 failures had
`outcome_class: null` and `call_s == 0.0`, i.e. never reached "call" at all)
therefore stamped nothing, and `pytest_runtest_logreport` never looked for it
outside the call-phase report either. `H8`'s boundary-fault rate and `H9`'s
uncovered/unreached split both read `outcome_class`, so a boundary fault in
setup silently vanished from both.

Direct unit tests against the hook functions with fake pytest report/call
objects (specifiable oracle, T12) — same pattern as
tests/test_conftest_test_doc_id_finalizer.py, not a pytester-based
subprocess run, per this project's existing convention for this module (see
tests/test_duration_instrumentation.py's header note).
"""
import pytest

from scn.outcomes import ASSERTION_FAILURE, BOUNDARY_FAULT, BoundaryFault
from tests import conftest as ct

pytestmark = pytest.mark.no_live_session


# --- fakes -------------------------------------------------------------

class _FakeExcInfo:
    def __init__(self, value):
        self.value = value


class _FakeOutcome:
    def __init__(self, report):
        self._report = report

    def get_result(self):
        return self._report


class _FakeReport:
    def __init__(self, when, failed, outcome, nodeid="synthetic.py::t", keywords=None,
                 duration=0.01):
        self.when = when
        self.failed = failed
        self.outcome = outcome
        self.user_properties = []
        self.nodeid = nodeid
        self.keywords = keywords or {}
        self.duration = duration


class _FakeCall:
    def __init__(self, excinfo=None):
        self.excinfo = excinfo


def _run_makereport(item, call, report):
    """Drive the pytest_runtest_makereport hookwrapper generator directly,
    the same way pytest's own hook-calling machinery would: advance to its
    `yield`, then send in the constructed outcome and let it run to
    completion (StopIteration once there is nothing left to yield)."""
    gen = ct.pytest_runtest_makereport(item, call)
    next(gen)
    try:
        gen.send(_FakeOutcome(report))
    except StopIteration:
        pass


def _props(report):
    return dict(report.user_properties)


# --- pytest_runtest_makereport: setup/teardown now classified -----------

def test_setup_boundary_fault_is_stamped_not_left_null():
    report = _FakeReport(when="setup", failed=True, outcome="failed")
    call = _FakeCall(excinfo=_FakeExcInfo(BoundaryFault("no JSON after 5 attempts", attempts=5)))
    _run_makereport(item=object(), call=call, report=report)
    assert _props(report).get("outcome_class") == BOUNDARY_FAULT


def test_setup_assertion_style_failure_is_stamped_assertion_failure():
    report = _FakeReport(when="setup", failed=True, outcome="failed")
    call = _FakeCall(excinfo=_FakeExcInfo(RuntimeError("fixture setup blew up")))
    _run_makereport(item=object(), call=call, report=report)
    assert _props(report).get("outcome_class") == ASSERTION_FAILURE


def test_teardown_boundary_fault_is_stamped():
    report = _FakeReport(when="teardown", failed=True, outcome="failed")
    call = _FakeCall(excinfo=_FakeExcInfo(BoundaryFault("teardown POST failed", attempts=5)))
    _run_makereport(item=object(), call=call, report=report)
    assert _props(report).get("outcome_class") == BOUNDARY_FAULT


def test_passing_setup_is_not_stamped_at_all():
    # A passing setup carries no exception to classify, and stamping PASS
    # unconditionally here would just be noise pytest_runtest_logreport's
    # own precedence guard would have to filter back out (see below) —
    # makereport simply does not stamp a non-failed setup/teardown report.
    report = _FakeReport(when="setup", failed=False, outcome="passed")
    call = _FakeCall(excinfo=None)
    _run_makereport(item=object(), call=call, report=report)
    assert _props(report) == {}


def test_passing_call_is_still_stamped_pass_unconditionally():
    # Existing H6 behaviour (gts-u6ew.6), unchanged: the call phase always
    # gets a class, pass or fail.
    from scn.outcomes import PASS
    report = _FakeReport(when="call", failed=False, outcome="passed")
    call = _FakeCall(excinfo=None)
    _run_makereport(item=object(), call=call, report=report)
    assert _props(report).get("outcome_class") == PASS


# --- pytest_runtest_logreport: the classification survives to the record ----

@pytest.fixture
def _no_op_persistence(monkeypatch):
    """Keep this test's synthetic records out of the real
    test-results/duration-log.jsonl and baseline file — this test drives
    conftest's real module-level hooks directly, which append/persist for
    real unless stubbed. Also force `_duration_enabled` True: `test:local`
    runs under `-n 4 --dist worksteal`, and on an xdist *worker* process
    `pytest_configure` sets it False (gts-xvgl — only the controller does
    the duration accounting, to avoid a last-writer-wins race on the
    baseline file); without this override, whichever worker happens to
    collect this test would see `pytest_runtest_logreport` no-op on its
    first line and every assertion below would fail on an empty `captured`
    for a reason unrelated to the classifier under test."""
    monkeypatch.setattr(ct.di, "append_jsonl", lambda record, path=None: None)
    monkeypatch.setattr(ct.di, "save_baseline", lambda baseline: None)
    monkeypatch.setattr(ct, "_duration_enabled", True)


def test_setup_phase_failure_reaches_the_record_non_null(_no_op_persistence, monkeypatch):
    """The exact regression named in gts-9bua/F-B: a setup-phase
    BoundaryFault must classify BOUNDARY_FAULT on the JSONL record, not
    outcome_class: null, and must not be clobbered by teardown's own
    (unrelated, passing) report that always follows it."""
    captured = {}
    monkeypatch.setattr(ct.di, "append_jsonl", lambda record, path=None: captured.update(record))

    nodeid = "synthetic_setup_fail.py::test_x"
    setup_report = _FakeReport(when="setup", failed=True, outcome="failed", nodeid=nodeid)
    setup_call = _FakeCall(excinfo=_FakeExcInfo(BoundaryFault("preflight failed", attempts=5)))
    _run_makereport(item=object(), call=setup_call, report=setup_report)
    ct.pytest_runtest_logreport(setup_report)

    # pytest skips "call" entirely when setup fails; only "teardown" follows,
    # and it typically succeeds (fixture cleanup ran fine even though the
    # fixture body itself never yielded).
    teardown_report = _FakeReport(when="teardown", failed=False, outcome="passed", nodeid=nodeid)
    ct.pytest_runtest_logreport(teardown_report)

    assert captured.get("outcome_class") == BOUNDARY_FAULT
    assert captured.get("outcome") == "failed"


def test_teardown_only_failure_overwrites_a_passing_call(_no_op_persistence, monkeypatch):
    """The inverse case: setup and call both pass, but teardown itself
    raises a BoundaryFault (e.g. a session-cleanup POST exhausts its
    retries). The record must carry teardown's own failure classification,
    not call's PASS."""
    captured = {}
    monkeypatch.setattr(ct.di, "append_jsonl", lambda record, path=None: captured.update(record))

    nodeid = "synthetic_teardown_fail.py::test_y"
    setup_report = _FakeReport(when="setup", failed=False, outcome="passed", nodeid=nodeid)
    ct.pytest_runtest_logreport(setup_report)

    call_report = _FakeReport(when="call", failed=False, outcome="passed", nodeid=nodeid)
    _run_makereport(item=object(), call=_FakeCall(excinfo=None), report=call_report)
    ct.pytest_runtest_logreport(call_report)

    teardown_report = _FakeReport(when="teardown", failed=True, outcome="failed", nodeid=nodeid)
    teardown_call = _FakeCall(excinfo=_FakeExcInfo(BoundaryFault("cleanup POST failed", attempts=5)))
    _run_makereport(item=object(), call=teardown_call, report=teardown_report)
    ct.pytest_runtest_logreport(teardown_report)

    assert captured.get("outcome_class") == BOUNDARY_FAULT
