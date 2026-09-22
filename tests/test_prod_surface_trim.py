"""gts-u1xg: PROD surface -- fixture, spike and survey routes unreachable
(knowledge-base/staging/review-260910.md, stage `prod-surface-trim`).

Twin of gts-q0a2 (the PROD push exclusion). gts-q0a2 excludes `TestFixtures.js`
(4,698 lines) and `SPIKE-CommentPosition.js` from the PROD push via a
`.claspignore` a new `syncClaspIgnore` prePush hook (scripts/deploy-hooks.js)
writes/removes per target, and deletes `webSurvey.js`/`webSurveyPage.html`
outright (dead code, all targets).

**TestWebApp.js deliberately stays in every build** -- it holds
`_checkTestToken`, called unconditionally by a dozen+ production ATDD routes
in WebApp.js, not just `run_fixture`. Excluding it would need a `typeof`
guard at each of those call sites instead of the handful this stage actually
needed. See review-260910.md stage 2 handoff for the full accounting.

**Live-DEV verification could not be completed this session**: the bead's
own validation step (`--deploy-dev --prod-trim` against the excluded build,
probing `run_fixture`/`spike_comment_position`/`?cmd=survey` over HTTP) needs
a valid Playwright-authenticated `/dev` cookie session
(`node tests/playwright/auth.setup.js`, interactive Google sign-in) which is
expired in this environment -- `_http_get(devUrl + '?cmd=version')` redirects
to `accounts.google.com` instead of serving JSON. That is PROVEN-TO-FAIL's
"live red run genuinely unavailable" case (gts-tz3j precedent, project
CLAUDE.md): this file discharges it with a structural/static review instead
-- `clasp status` under the synthesized PROD `.claspignore` (empirically
confirmed against the real script project: filenames in `.claspignore` match
relative to `rootDir` ('src'), not the project root) plus a source-level
check that every dispatch site referencing an excluded global went through
gts-q0a2's `typeof` treatment rather than a bare reference. A human with a
fresh Playwright session should still run
`pnpm run push -- --prod-trim` (via `node manage-deployments.js --deploy-dev
--prod-trim`) and the live HTTP probe before this stage is treated as fully
verified against the real backend -- see the stage 2 handoff's "Not done"
note.
"""
import json
import pathlib
import re
import subprocess

import pytest

pytestmark = pytest.mark.no_live_session

_REPO = pathlib.Path(__file__).resolve().parent.parent
_WEBAPP_JS = (_REPO / "src" / "WebApp.js").read_text()
_MENU_JS = (_REPO / "src" / "MenuHandler.js").read_text()
_CLASPIGNORE = _REPO / ".claspignore"


def _sync_claspignore(target):
    """Calls scripts/deploy-hooks.js's syncClaspIgnore via a node subprocess
    (the module isn't importable from Python) -- same function the real
    prePush hook (manage-deployments.js) calls before every push."""
    subprocess.run(
        ["node", "-e",
         f"require('./scripts/deploy-hooks.js').syncClaspIgnore({target!r})"],
        cwd=_REPO, check=True, capture_output=True, text=True,
    )


@pytest.fixture(autouse=True)
def _restore_claspignore():
    """clasp status reads whatever .claspignore is on disk -- leave the repo
    exactly as this test found it (gitignored, but still real local state
    other tooling in this session reads)."""
    had_file = _CLASPIGNORE.exists()
    original = _CLASPIGNORE.read_text() if had_file else None
    yield
    if original is not None:
        _CLASPIGNORE.write_text(original)
    elif _CLASPIGNORE.exists():
        _CLASPIGNORE.unlink()


def test_prod_claspignore_excludes_exactly_the_intended_two_files():
    """`clasp status` is a local, read-only file-listing command (no push, no
    network) -- safe to shell out to for this structural check. Confirms
    empirically what gts-q0a2's docstring asserts: patterns in `.claspignore`
    match relative to `rootDir`, not the project root."""
    _sync_claspignore("production")
    result = subprocess.run(["clasp", "status"], cwd=_REPO, check=True,
                             capture_output=True, text=True)
    tracked_section, _, untracked_section = result.stdout.partition("Untracked files:")
    tracked = re.findall(r"^\W*(\S+\.(?:js|html))$", tracked_section, re.MULTILINE)
    untracked = re.findall(r"^\W*(\S+\.(?:js|html))$", untracked_section, re.MULTILINE)

    assert "src/TestFixtures.js" in untracked
    assert "src/SPIKE-CommentPosition.js" in untracked
    # Must-not-exclude (bead's explicit constraint): SPIKE.js holds the
    # production access cache (ADR-0021); PROBE.js's call sites are inline
    # and ungated; TestWebApp.js holds _checkTestToken (see module docstring).
    for must_stay in ("src/SPIKE.js", "src/PROBE.js", "src/TestWebApp.js", "src/WebApp.js"):
        assert must_stay in tracked, f"{must_stay} must not be excluded from PROD"
    assert "src/TestFixtures.js" not in tracked
    assert "src/SPIKE-CommentPosition.js" not in tracked


def test_dev_and_test_targets_get_no_claspignore():
    _sync_claspignore("test")
    assert not _CLASPIGNORE.exists()
    _sync_claspignore("dev")
    assert not _CLASPIGNORE.exists()


def test_websurvey_files_deleted():
    assert not (_REPO / "src" / "webSurvey.js").exists()
    assert not (_REPO / "src" / "webSurveyPage.html").exists()


def test_websurvey_dispatch_removed_from_doget():
    assert "cmd === 'survey'" not in _WEBAPP_JS
    assert "_handleSurvey" not in _WEBAPP_JS


def test_run_fixture_dispatch_is_guarded_against_the_exclusion():
    """A bare `_handleRunFixture` reference wouldn't crash (that function
    stays in TestWebApp.js) -- the guard has to be on setupTestFixtures
    (TestFixtures.js), the identifier _handleRunFixture actually calls.

    gts-8v8w (stage route-table) moved this guard from an inline
    `if (payload.action === 'run_fixture' && typeof ...)` condition into
    WEBAPP_ROUTE_TABLE's run_fixture entry's `enabledCheck` property -- same
    guarantee (the table-driven dispatcher treats a false enabledCheck as
    unmatched, falling through to the WEBAPP_SECRET-then-unknown-action path,
    same as a disabled route always did), different syntax."""
    assert re.search(
        r"run_fixture:\s*\{[^}]*\n\s*enabledCheck:\s*function\s*\(\)\s*\{\s*return\s+"
        r"typeof setupTestFixtures === 'function';",
        _WEBAPP_JS,
    ), "run_fixture's WEBAPP_ROUTE_TABLE entry must enabledCheck typeof setupTestFixtures"


def test_spike_comment_position_dispatch_is_guarded_against_the_exclusion():
    assert re.search(
        r"typeof SPIKE_COMMENT_POSITION_ENABLED !== 'undefined' && SPIKE_COMMENT_POSITION_ENABLED",
        _WEBAPP_JS,
    ), "spike_comment_position dispatch must typeof-guard the excluded-file global"


def test_bootstrap_route_is_guarded_against_the_exclusion():
    assert "typeof bootstrap !== 'function'" in _WEBAPP_JS


def test_menu_test_and_setup_submenus_are_guarded_against_the_exclusion():
    assert "function _buildTestSubMenu()" in _MENU_JS
    assert "function _buildSetupSubMenu()" in _MENU_JS
    assert "typeof setupTestFixtures === 'function'" in _MENU_JS
    assert "typeof bootstrap === 'function'" in _MENU_JS
    # onOpen must actually use the guarded builders, not the old inline chains
    assert "_buildSetupSubMenu()" in _MENU_JS.split("function onOpen")[1]
    assert "_buildTestSubMenu()" in _MENU_JS.split("function onOpen")[1]
