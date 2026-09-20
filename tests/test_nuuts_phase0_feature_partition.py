"""test_nuuts_phase0_feature_partition.py — gts-pamd (twin [TST] for gts-x16f).

Tests two collection-time mechanisms in tests/conftest.py (NUUTS Phase 0)
that fail silently, from the outside, against the frozen contract in
pyproject.toml's `markers` registration and the bead's acceptance criteria —
NOT by reading the hook bodies (no-shared-context: gts-pamd is a [TST] bead
and must not read the [INF] implementation it verifies).

(a) The "UI EXCLUDED" report line is DERIVED from actual deselection, not a
    hardcoded banner: it must report a nonzero count with the exact
    remediation command when a `ui`-marked test is deselected by the active
    `-m` expression, and must say nothing when no `ui` test is deselected.
    Testing only the first case would pass against a hardcoded banner too —
    both are required (AC1, AC2).

(b) The default `feature_action` stamp applied to unmarked collected tests
    must skip any test carrying a *registered* exclusion marker (the
    `EXCLUSION_MARKERS` registry — today `doc_export_wip`), and must apply to
    a genuinely unmarked test (AC3, AC4). AC5 requires the skip to be proven
    through the registry mechanism itself, not through the `doc_export_wip`
    string specifically, so one case here adds a *second*, ad hoc exclusion
    marker to the registry at runtime and shows it is also skipped.

Mechanism: pytest's `pytester` fixture drives the real hooks
(`pytest_collection_modifyitems`, `pytest_deselected`,
`pytest_terminal_summary`) imported unmodified from `tests.conftest` into an
isolated sandbox conftest, run as a real subprocess pytest invocation against
synthetic test files. This exercises the actual implementation, not a
reimplementation of it, while keeping the sandbox physically separate from
the real suite (no scratch files left in tests/).
"""
import json
import pathlib

import pytest

pytest_plugins = ["pytester"]

pytestmark = pytest.mark.no_live_session

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _bridge_conftest(extra_marker: str | None = None) -> str:
    """Sandbox conftest.py source: import the real hooks unmodified.

    When `extra_marker` is given, it is merged into the real
    `EXCLUSION_MARKERS` registry object at runtime (AC5) — proving the skip
    is registry-driven, not a hardcoded check against "doc_export_wip".
    """
    lines = [
        "import json",
        "import sys",
        f"sys.path.insert(0, {str(REPO_ROOT)!r})",
        "",
        "from tests.conftest import (",
        "    pytest_collection_modifyitems,",
        "    pytest_deselected,",
        "    pytest_terminal_summary,",
        ")",
    ]
    if extra_marker:
        lines += [
            "import tests.conftest as _real_conftest",
            f"_real_conftest.EXCLUSION_MARKERS = frozenset(_real_conftest.EXCLUSION_MARKERS | {{{extra_marker!r}}})",
        ]
    lines += [
        "",
        "# Test-only dump hook (not part of the mechanism under test): records",
        "# each collected item's final marker set to a file the outer pytester",
        "# process can read after the subprocess run exits, since collection",
        "# state does not otherwise cross the process boundary.",
        "def pytest_collection_finish(session):",
        "    data = {item.nodeid: sorted(m.name for m in item.iter_markers()) for item in session.items}",
        "    with open('collected_markers.json', 'w') as f:",
        "        json.dump(data, f)",
    ]
    return "\n".join(lines) + "\n"


def _bridge_ini() -> str:
    # Register the same marker names the real pyproject.toml registers, plus
    # a scratch second exclusion marker for AC5, so pytest --strict-markers-
    # style hygiene (if ever turned on) and clean output aren't tripped by
    # unknown-marker warnings polluting stdout assertions.
    return (
        "[pytest]\n"
        "markers =\n"
        "    feature_format\n"
        "    feature_action\n"
        "    ui\n"
        "    doc_export_wip\n"
        "    second_exclusion_marker\n"
    )


# --- (a) UI EXCLUDED header is derived --------------------------------


def test_ui_excluded_header_reports_exact_count_when_ui_deselected(pytester):
    """AC1: a deselected ui test under feature_format produces the exact
    derived line naming the count and the format-ui remediation script."""
    pytester.makeconftest(_bridge_conftest())
    pytester.makeini(_bridge_ini())
    pytester.makepyfile(
        test_mod="""
        import pytest

        @pytest.mark.feature_format
        def test_kept():
            assert True

        @pytest.mark.feature_format
        @pytest.mark.ui
        def test_excluded_1():
            assert True

        @pytest.mark.feature_format
        @pytest.mark.ui
        def test_excluded_2():
            assert True
        """
    )
    result = pytester.runpytest_subprocess("-m", "feature_format and not ui")
    result.stdout.fnmatch_lines(
        ["*UI EXCLUDED: 2 feature_format ui test(s) not run. Run pnpm run test:regression:format-ui to cover them.*"]
    )


def test_ui_excluded_header_silent_when_no_ui_test_deselected(pytester):
    """AC2: nothing is deselected (no ui test present) -> no UI EXCLUDED
    line is emitted at all. This is the case that distinguishes a derived
    count from a hardcoded banner."""
    pytester.makeconftest(_bridge_conftest())
    pytester.makeini(_bridge_ini())
    pytester.makepyfile(
        test_mod="""
        import pytest

        @pytest.mark.feature_format
        def test_kept_1():
            assert True

        @pytest.mark.feature_format
        def test_kept_2():
            assert True
        """
    )
    result = pytester.runpytest_subprocess("-m", "feature_format and not ui")
    full_output = "\n".join(result.outlines)
    assert "UI EXCLUDED" not in full_output


# --- (b) default stamp skips registered exclusion markers --------------


def _read_collected_markers(pytester) -> dict[str, list[str]]:
    dump_path = pytester.path / "collected_markers.json"
    return json.loads(dump_path.read_text())


def test_exclusion_marker_collects_without_feature_action_stamp(pytester):
    """AC3: a test carrying the registered doc_export_wip exclusion marker
    collects WITH that marker and WITHOUT feature_action."""
    pytester.makeconftest(_bridge_conftest())
    pytester.makeini(_bridge_ini())
    pytester.makepyfile(
        test_mod="""
        import pytest

        @pytest.mark.doc_export_wip
        def test_excluded():
            assert True
        """
    )
    result = pytester.runpytest_subprocess("--collect-only", "-q")
    assert result.ret == 0
    collected = _read_collected_markers(pytester)
    assert len(collected) == 1
    marker_names = next(iter(collected.values()))
    assert "doc_export_wip" in marker_names
    assert "feature_action" not in marker_names


def test_unmarked_test_collects_with_feature_action_stamp(pytester):
    """AC4: a test carrying no marker at all is stamped feature_action by
    the default sweep."""
    pytester.makeconftest(_bridge_conftest())
    pytester.makeini(_bridge_ini())
    pytester.makepyfile(
        test_mod="""
        def test_plain():
            assert True
        """
    )
    result = pytester.runpytest_subprocess("--collect-only", "-q")
    assert result.ret == 0
    collected = _read_collected_markers(pytester)
    assert len(collected) == 1
    marker_names = next(iter(collected.values()))
    assert "feature_action" in marker_names


def test_second_registered_exclusion_marker_is_also_skipped(pytester):
    """AC5: the skip is driven through the EXCLUSION_MARKERS registry, not
    the doc_export_wip string. Register a brand-new marker into the real
    registry object at runtime and show a test carrying only that marker
    is also left un-stamped."""
    pytester.makeconftest(_bridge_conftest(extra_marker="second_exclusion_marker"))
    pytester.makeini(_bridge_ini())
    pytester.makepyfile(
        test_mod="""
        import pytest

        @pytest.mark.second_exclusion_marker
        def test_excluded_via_registry():
            assert True
        """
    )
    result = pytester.runpytest_subprocess("--collect-only", "-q")
    assert result.ret == 0
    collected = _read_collected_markers(pytester)
    assert len(collected) == 1
    marker_names = next(iter(collected.values()))
    assert "second_exclusion_marker" in marker_names
    assert "feature_action" not in marker_names
