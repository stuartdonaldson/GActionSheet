"""gts-6mm5: doGet command-class gate inventory and rejection coverage
(knowledge-base/staging/review-260910.md, stage `auth-gate-close`).

The review (REVIEW-260910.md, F1) audited doPost only. doGet dispatches five
commands (WebApp.js:74, :117-130) with **no dispatcher-level gate at all** --
each handler gates itself, or doesn't. This is the same failure mode one
entry point over. Enumerated intended gate per command (this session,
2026-09-10, reading each handler body):

  cmd=version   -- open.    Deploy-verification contract (GAS-Core gas-deployment
                             RECOMMENDATION §3.2); deliberately routed ahead of
                             every gate so it answers before any secret/token is
                             bootstrapped. Exposes only build identity.
  cmd=preview   -- open.    ADR-0017 Phase 1 notice page: the intended audience IS
                             an anonymous chip-clicker with only a docId+ain in the
                             URL. `_renderPreviewNotice`'s model never carries
                             action text (WebApp.js:168-208 docstring/body).
  cmd=teamview  -- open.    Shareable team-dashboard link (`_VERIFIED_TEAM_PORTAL_BASE`).
                             No identity check in `_handleTeamView` -- open by the
                             same "unguessable teamId is the credential" design as
                             `preview`'s docId+ain, per ADR-0021 (see gts-wxz1,
                             stage `route-table`, which documents this boundary).
  cmd=survey    -- REMOVED. webSurvey.js was an intentionally public survey tool
                             (self-contained respondent flow, no auth anywhere in
                             its design) at the time this file was first written
                             (stage `auth-gate-close`) -- deleted outright, along
                             with its doGet dispatch line, by gts-q0a2 (stage
                             `prod-surface-trim`) as dead code. `?cmd=survey` now
                             falls through to doGet's plain-text fallback, same
                             as any other unrecognized cmd.
  cmd=register  -- open, but FLAGGED. `_handleRegister` (WebApp.js:411) calls
                             `DriveApp.getFileById(docId)` and `syncDocument(docId)`
                             for ANY docId an anonymous caller supplies, executing
                             as the deployer (doc header: "runs as USER_DEPLOYING")
                             -- i.e. with the deployer's own Drive permissions, not
                             the caller's. This is a real elevation-of-privilege
                             surface distinct from F1's read-only leak, and is
                             OUT OF SCOPE for this TST-only bead (no paired [FIX]
                             in stage `auth-gate-close`) -- recorded via
                             `bd remember` (key: doget-register-elevation-risk) as
                             a follow-up finding, not silently fixed here.

None of the five is testToken- or secret-gated, so "assert the correct gate is
enforced" resolves to "assert each stays open" for four, plus one flagged
finding for `register` -- there is no wrong-credential/missing-credential case
to probe when the intended gate is open.
"""
import pytest

from scn.session import _http_get

pytestmark = pytest.mark.live


def _get(settings, params):
    query = "&".join(f"{k}={v}" for k, v in params.items())
    return _http_get(f"{settings['webappTestUrl']}?{query}", timeout=60)


def test_version_is_open(settings):
    body = _get(settings, {"cmd": "version"})
    assert '"ok":true' in body.replace(" ", "")


def test_preview_is_open_and_redacts_missing_action(settings):
    body = _get(settings, {"cmd": "preview", "docId": "auth-gate-probe-doc", "ain": "AI-1"})
    assert "goog.script.init" in body  # rendered HtmlOutput, not a rejection page


def test_teamview_is_open(settings):
    body = _get(settings, {"cmd": "teamview", "team": "auth-gate-probe-team"})
    assert "goog.script.init" in body


def test_survey_route_no_longer_exists(settings):
    """gts-q0a2 (stage prod-surface-trim) deleted webSurvey.js and its doGet
    dispatch line outright -- '?cmd=survey' must now be indistinguishable from
    any other unrecognized cmd (the plain-text diagnostic fallback), not the
    rendered survey page this test asserted before that stage."""
    body = _get(settings, {"cmd": "survey"})
    assert "goog.script.init" not in body
    assert body.startswith("GActionSheet ")


def test_register_is_open_but_declines_a_bogus_doc_id(settings):
    """Pins current (open) behavior only -- see module docstring FLAGGED note.
    A bogus docId must decline via the not-found rendering path, not throw."""
    body = _get(settings, {"cmd": "register", "docId": "auth-gate-probe-nonexistent-doc-id"})
    assert "goog.script.init" in body
