"""gts-avan: Route table conforms to ContractSchema.js (review-260910.md
stage `route-table`).

F1 existed because ContractSchema.js declared gates the doPost dispatcher
did not implement, and nothing compared the two. gts-8v8w replaced the
scattered `payload.action === 'x'` if-chain with WEBAPP_ROUTE_TABLE (WebApp.js),
a flat object literal declaring every route's gate as data. This test is
what stops WEBAPP_ROUTE_TABLE and ContractSchema.js from silently diverging
again: it asserts BOTH directions between them, failing on either omission.

Extraction is regex-based, not a full JS parse — the same "cheap mechanical
extraction over structured source" approach scripts/check_entry_point_extraction.py
already uses for the menu/card/trigger classes, applied here to
WEBAPP_ROUTE_TABLE's own `key: { gate: 'value', ... }` shape.

Scope decision (documented departure from a fully literal reading of the
AC): ContractSchema.js's `webApp.routeNames`/`testRouteNames` lists only ever
modeled the WEBAPP_SECRET/TEST_TOKEN boundary specifically (see that file's
own docstring: "Per-route request/response shapes"). This test's bidirectional
check is therefore scoped to routes whose gate is 'secret', 'testToken', or
'testTokenOrSecret' -- the classes ContractSchema.js claims to cover. Routes
gated 'open', 'adminSecret', or 'signedAssertion' bypass WEBAPP_SECRET/
TEST_TOKEN by design (ADR-0021's identity boundary, Admin.js's own
ADMIN_SECRET) and are a SEPARATE, separately-documented auth boundary
(docs/security-architecture.md, gts-wxz1) -- folding them into
ContractSchema.js's contract would be scope creep beyond what "conforms to
ContractSchema.js" reasonably means, given that file's stated purpose.

Proven to fail (Backstop rule, project CLAUDE.md): reverting ContractSchema.js's
gts-8v8w reconciliation (moving run_fixture back into routeNames, or dropping
any of the newly-added testRouteNames entries) makes the corresponding
assertion below fail immediately -- confirmed by temporarily reverting that
edit during this test's development.
"""
import json
import pathlib
import re

import pytest

import scn.contract as contract

pytestmark = pytest.mark.no_live_session

_REPO = pathlib.Path(__file__).resolve().parent.parent
_WEBAPP_JS = (_REPO / "src" / "WebApp.js").read_text()

_ROUTE_TABLE_BLOCK_RE = re.compile(r"var WEBAPP_ROUTE_TABLE = \{(.*?)^\};", re.S | re.M)
# Matches a top-level `key: { gate: 'value'` pair; tolerates the gate field
# appearing anywhere on the entry's opening line (order of gate/handler/etc
# varies slightly across entries in the table).
_ROUTE_ENTRY_RE = re.compile(
    r"^  ([A-Za-z_][A-Za-z0-9_]*):\s*\{([^\n]*(?:\n(?!  [A-Za-z_])[^\n]*)*)",
    re.M,
)
_GATE_RE = re.compile(r"gate:\s*'([a-zA-Z]+)'")

# gts-8v8w's dispatch-order-independent gate classes ContractSchema.js's
# webApp.routeNames/testRouteNames lists are scoped to (see module docstring).
#
# 'secretOrSignedAssertion' joined _SECRET_GATES in gts-atpv.17. It is a DUAL gate of
# exactly the same shape as 'testTokenOrSecret' already in this set: WEBAPP_SECRET is one
# of the two accepted credentials, so such a route IS WEBAPP_SECRET-reachable and belongs
# in routeNames. gts-atpv.16 introduced the gate class (widening gc_format_document so the
# browser configurator page could reach it by signed assertion) without adding it here, so
# a route that had been correctly listed in routeNames since gts-atpv.2 started failing
# this assertion — a stale test, not a contract divergence. The reverse-direction test
# below deliberately does NOT require dual-gated routes to be listed: 'secret' and
# 'testToken' stay the strict classes there, so widening a gate can never be used to drop
# a route out of the contract silently while it remains secret-reachable.
_SECRET_GATES = {"secret", "testTokenOrSecret", "secretOrSignedAssertion"}
_TESTTOKEN_GATES = {"testToken", "testTokenOrSecret"}

# AtddContracts.js's sessionRouteNames -- no JSON export pipeline exists for
# this 2-entry list (unlike ContractSchema.js's export-contract.js), so it is
# named directly; both are testToken-gated (WebApp.js's _handleJourneySession).
_ATDD_SESSION_ROUTE_NAMES = frozenset(["begin_journey_session", "end_journey_session"])


def _extract_route_gates():
    """{action_name: gate} for every entry in WEBAPP_ROUTE_TABLE."""
    block = _ROUTE_TABLE_BLOCK_RE.search(_WEBAPP_JS)
    assert block, "WEBAPP_ROUTE_TABLE not found in src/WebApp.js -- extraction pattern is stale"
    gates = {}
    for m in _ROUTE_ENTRY_RE.finditer(block.group(1)):
        name, body = m.group(1), m.group(2)
        gate_m = _GATE_RE.search(body)
        assert gate_m, f"WEBAPP_ROUTE_TABLE entry {name!r} has no gate: field"
        gates[name] = gate_m.group(1)
    return gates


@pytest.fixture(scope="module")
def route_gates():
    gates = _extract_route_gates()
    # Sanity floor: a broken regex silently yielding an empty/tiny dict must
    # fail loudly here, not pass this test vacuously against nothing.
    assert len(gates) >= 40, (
        f"only extracted {len(gates)} routes from WEBAPP_ROUTE_TABLE -- extraction pattern "
        "likely broke against a WebApp.js restructuring, not a real shrink to <40 routes"
    )
    return gates


def test_every_contract_route_name_is_in_the_table_with_a_matching_gate(route_gates):
    for action in contract.ROUTE_NAMES:
        assert action in route_gates, (
            f"ContractSchema.js webApp.routeNames declares {action!r}, but it is absent "
            "from WEBAPP_ROUTE_TABLE (WebApp.js) -- the contract and the code have diverged"
        )
        assert route_gates[action] in _SECRET_GATES, (
            f"{action!r} is in ContractSchema.js webApp.routeNames (the WEBAPP_SECRET-reachable "
            f"list) but WEBAPP_ROUTE_TABLE declares gate {route_gates[action]!r}"
        )

    for action in contract.TEST_ROUTE_NAMES:
        assert action in route_gates, (
            f"ContractSchema.js webApp.testRouteNames declares {action!r}, but it is absent "
            "from WEBAPP_ROUTE_TABLE (WebApp.js) -- the contract and the code have diverged"
        )
        assert route_gates[action] in _TESTTOKEN_GATES, (
            f"{action!r} is in ContractSchema.js webApp.testRouteNames (the testToken-gated "
            f"list) but WEBAPP_ROUTE_TABLE declares gate {route_gates[action]!r}"
        )

    for action in _ATDD_SESSION_ROUTE_NAMES:
        assert action in route_gates
        assert route_gates[action] in _TESTTOKEN_GATES


def test_every_secret_or_testtoken_table_route_is_in_the_contract(route_gates):
    """Reverse direction: nothing in WEBAPP_ROUTE_TABLE's testToken/secret/
    dual gate classes may be absent from ContractSchema.js's corresponding
    list, or a NEW route added later could silently reintroduce F1's exact
    failure mode -- declared in code, undeclared everywhere else."""
    documented_secret = set(contract.ROUTE_NAMES)
    documented_testtoken = set(contract.TEST_ROUTE_NAMES) | _ATDD_SESSION_ROUTE_NAMES

    for action, gate in route_gates.items():
        if gate == "secret":
            assert action in documented_secret, (
                f"WEBAPP_ROUTE_TABLE declares {action!r} as gate='secret', but it is absent "
                "from ContractSchema.js webApp.routeNames"
            )
        elif gate == "testToken":
            assert action in documented_testtoken, (
                f"WEBAPP_ROUTE_TABLE declares {action!r} as gate='testToken', but it is absent "
                "from ContractSchema.js webApp.testRouteNames (or AtddContracts.js sessionRouteNames)"
            )
        elif gate == "testTokenOrSecret":
            assert action in documented_secret, (
                f"WEBAPP_ROUTE_TABLE declares {action!r} as gate='testTokenOrSecret' (a dual "
                "production+ATDD route), but it is absent from ContractSchema.js webApp.routeNames"
            )


def test_contract_json_export_matches_the_js_source():
    """ContractSchema.json (the Python-consumed export scn.contract reads)
    must be freshly regenerated after any ContractSchema.js edit -- this
    would have caught this stage's own reconciliation if `pnpm run
    export-contract` had been skipped."""
    exported = json.loads((_REPO / "ContractSchema.json").read_text())
    assert exported["webApp"]["routeNames"] == list(contract.ROUTE_NAMES)
    assert exported["webApp"]["testRouteNames"] == list(contract.TEST_ROUTE_NAMES)
    assert "run_fixture" not in exported["webApp"]["routeNames"], (
        "run_fixture is testToken-only in WEBAPP_ROUTE_TABLE, not WEBAPP_SECRET-gated -- "
        "it must live in testRouteNames, not routeNames (gts-8v8w reconciliation)"
    )
    assert "run_fixture" in exported["webApp"]["testRouteNames"]
