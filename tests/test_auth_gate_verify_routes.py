"""gts-68vz: Auth-gate class rejection coverage, re-scoped to the enumerable
route-class form (knowledge-base/staging/review-260910.md, stage
`auth-gate-close`).

Live coverage for gts-u8eg's fix. Before that fix, `verify_action_rows` and
`verify_chip_integrity` dispatched in WebApp.js's doPost above the
WEBAPP_SECRET gate and neither handler called `_checkTestToken`
(WebApp.js:753, :756 pre-fix; handler bodies :1610, :1624) -- an anonymous
POST returned that doc's assignee emails, action text and statuses under the
deployer's OAuth token, with no credential of any kind required.

Red run (proven-to-fail, project CLAUDE.md backstop rule): run this file
against a deployed build that predates gts-u8eg (e.g. `fcce703`,
`v0.2.5.13`) and `test_missing_credential_is_rejected` /
`test_wrong_test_token_is_rejected` for both routes fail (the anonymous POST
returns `rows`/`violations` data instead of raising). After `deploy:test`
picks up gts-u8eg's fix, the same file is green.

Must-not-break coverage: `test_secret_gated_path_still_serves_the_add_on`
pins the OTHER live credential -- the add-on sends `secret` and never
`testToken` (WorkspaceAddonCard.js:1030) -- against `verify_action_rows`'s
secret-gated branch at WebApp.js:843ish, which stage 1 makes reachable for
the first time (see review-260910.md stage 1 "Operator check").
`verify_chip_integrity` has no secret-gated alternative, so it is
testToken-only.
"""
import pytest

from scn.session import FixtureError, FixtureTokenError, _http_post

pytestmark = pytest.mark.live

_BOGUS_DOC_ID = "auth-gate-probe-nonexistent-doc-id"
_BOGUS_DOC_URL = "https://docs.google.com/document/d/" + _BOGUS_DOC_ID + "/edit"


def _post(settings, payload):
    return _http_post(settings["webappTestUrl"], payload, timeout=60)


class TestVerifyActionRowsAuthGate:
    """action: verify_action_rows -- dual-gated (testToken OR secret)."""

    def test_missing_credential_is_rejected(self, settings):
        with pytest.raises((FixtureTokenError, FixtureError)):
            _post(settings, {"action": "verify_action_rows", "docId": _BOGUS_DOC_ID})

    def test_wrong_test_token_is_rejected(self, settings):
        with pytest.raises(FixtureTokenError):
            _post(settings, {
                "action": "verify_action_rows",
                "docId": _BOGUS_DOC_ID,
                "testToken": "not-the-real-token",
            })

    def test_right_test_token_passes_the_gate(self, settings):
        result = _post(settings, {
            "action": "verify_action_rows",
            "docId": _BOGUS_DOC_ID,
            "testToken": settings["testToken"],
        })
        assert "rows" in result

    def test_secret_gated_path_still_serves_the_add_on(self, settings):
        """Must-not-break: the add-on's live credential (secret, no testToken)
        still reaches the same route via WebApp.js's later, secret-gated
        dispatch -- gts-u8eg's `payload.testToken &&` change must not shadow
        it out of the earlier block only to lock it out entirely."""
        result = _post(settings, {
            "action": "verify_action_rows",
            "docUrl": _BOGUS_DOC_URL,
            "secret": settings["webappSecret"],
        })
        assert "rows" in result


class TestVerifyChipIntegrityAuthGate:
    """action: verify_chip_integrity -- testToken-only, no secret alternative."""

    def test_missing_credential_is_rejected(self, settings):
        """No testToken means the early testToken-gated dispatch doesn't match
        at all, so this falls through to the generic WEBAPP_SECRET gate
        (JSON {error:'unauthorized'}, not the plain-text
        'test-token-unauthorized') -- still a rejection, no doc content."""
        with pytest.raises((FixtureTokenError, FixtureError)):
            _post(settings, {"action": "verify_chip_integrity", "docId": _BOGUS_DOC_ID})

    def test_wrong_test_token_is_rejected(self, settings):
        with pytest.raises(FixtureTokenError):
            _post(settings, {
                "action": "verify_chip_integrity",
                "docId": _BOGUS_DOC_ID,
                "testToken": "not-the-real-token",
            })

    def test_right_test_token_passes_the_gate(self, settings):
        """A bogus docId still fails downstream (Docs API 404) -- the point is
        only that it fails PAST the token gate, not with test-token-unauthorized."""
        try:
            _post(settings, {
                "action": "verify_chip_integrity",
                "docId": _BOGUS_DOC_ID,
                "testToken": settings["testToken"],
            })
        except FixtureTokenError:
            pytest.fail("a valid testToken must not be rejected at the auth gate")
        except FixtureError:
            pass  # downstream Docs API error for a nonexistent doc is expected past the gate


def test_version_route_stays_open_with_no_credential(settings):
    """AC: `?cmd=version` proven reachable with no credential in both doGet
    and doPost -- the open-gate control that pins the other two gate classes
    tested above are real restrictions, not a doPost-wide lockdown."""
    result = _post(settings, {"action": "version"})
    assert "version" in result
