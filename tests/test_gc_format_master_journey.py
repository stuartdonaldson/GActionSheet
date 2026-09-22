"""gts-atpv.46 -- THE primary formatting test: one document, one journey.

    tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx  (committed, immutable)
      -> ScenarioSession.from_fixture_doc  clone_fixture_doc (gts-atpv.36)
      -> gc_format_run(dryRun=False)       pass 1, whole document, all five operations
      -> acquire_docx_by_id(clone)         document_export/acquire.py
      -> X1  conform.check_document(docx)  == EXPECTED_RESIDUAL_RULES
      -> gc_format_run(dryRun=False)       pass 2, same clone
      -> X3  zero operations applied, and byte-identical export

Coverage inventory (implementation-gate Step 4(a), recorded on gts-atpv.46's
`## Disposition`): NEW JOURNEY. No existing test drives a live Doc clone
through gc_format_run and then asserts via the exported docx --
test_gc_format_single_invocation.py covers gc_format_run's response SHAPE
against a plain new_doc(), dryRun only; test_gcformat_golden.py and
test_gcformat_conform_multisection.py both run offline against the static
master .docx bytes with no WebApp call. This file is the only one that
chains clone -> format -> export -> conform -> format again -> compare.

Two AC relaxations recorded on gts-atpv.46 (2026-09-21), both because the
frozen contract depends on work this bead does not do:

* AC4 ("findings located by [T...] marker, never paragraph index") wants
  location on gcformat_spec.conform.Violation, which only carries
  `.rule`/`.message` today -- marker attribution is gts-atpv.39's scope
  (open). This file asserts residual/cleared violations by RULE ID, and
  uses gcformat_spec.golden's marker-keyed paragraph dict (already built,
  gts-atpv.45) for the few assertions that do need marker precision
  (preserved italic/hyperlink context survives the strip), so AC4's intent
  is partially honored through an existing tool rather than deferred
  wholesale. Full AC4 conformance (locating every Violation by marker)
  waits on gts-atpv.39.
* AC3's literal "22-violation set" does not match the current fixture:
  conform.check_document() on the committed master returns 51 violations
  as of 2026-09-21 (spot-checked directly), and neither corpus.py nor
  gc-formatting-test-map.md contains the literal "22" -- the figure is
  stale, predating fixture edits recorded in gc-formatting-test-map.md's
  "2026-09-20 corrections" section. PRE_FORMAT_VIOLATION_COUNT below is the
  measured current baseline, named so a future fixture edit that silently
  loses a violation still fails loudly (the guard AC3 actually wants),
  without asserting a number nothing in this repo currently substantiates.

Oracle: specifiable -- the post-format rule-id set, the pre-format baseline
count, and the idempotency shape are all values stated here before running,
against gc_format_run's already-deployed, already-tested route contract
(test_gc_format_single_invocation.py) and conform.py's already-built checker
(gts-atpv.33/.40/.44). No implementation code is introduced by this bead.

Live, mutating (gc_format_run dryRun=False is the point -- X1/X3 both
require the document actually change), against a run-isolated fixture
clone -- pytest.mark.live. Marked feature_format and explicitly NOT ui
(gts-atpv.46 AC8): runs under `pnpm run test:regression:format`, no
Playwright.

No log-event assertions (gts-bvap is open, Axiom ingest 403) -- every
assertion below reads the route's JSON response or the exported docx
(gts-atpv.46 AC9).
"""
from __future__ import annotations

import json
import urllib.request
import zipfile

import pytest

from document_export.acquire import acquire_docx_by_id
from gcformat_spec import conform, golden
from scn.session import ScenarioSession, _http_post

pytestmark = [pytest.mark.live, pytest.mark.feature_format]

MASTER = "tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx"

_ALL_OPS = ["document_styles", "page_setup", "structure", "format", "report"]

# The report-only Tier C findings gc-formatting-spec.md documents as
# surviving formatting BY DESIGN (report.py's scanners are read-only --
# gc_format_run's `report` operation records them, never clears them).
# Named so a regression that silently STOPS REPORTING (e.g. a scanner
# returning [] instead of firing) reads as a residual-set MISMATCH here,
# not as a quieter, easier-to-miss pass (gts-atpv.46 AC2).
EXPECTED_RESIDUAL_RULES = frozenset({
    "rule10-bibliography-order",
    "rule11-footnote-usage",
    "broken-internal-link",
})

# Measured directly against the committed master fixture, 2026-09-21 (see
# module docstring). Re-check with `conform.check_document(MASTER)` if the
# fixture is deliberately edited -- a change here must be a reviewed,
# deliberate act in the same commit as the fixture edit, exactly like
# gts-atpv.37's pinned sha256.
PRE_FORMAT_VIOLATION_COUNT = 51


def _post(settings, payload, timeout=180):
    body = dict(payload)
    body.setdefault("secret", settings["webappSecret"])
    return _http_post(settings["webappTestUrl"], body, timeout=timeout)


def _post_raw(settings, payload, timeout=180):
    """Like _post, but never raises on a top-level `error` key -- mirrors
    test_gc_format_single_invocation.py's own _post_raw (prior art, same
    shape, not duplicated with different behavior)."""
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


def _document_and_styles_xml(docx_bytes: bytes) -> tuple[bytes, bytes]:
    import io

    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as z:
        return z.read("word/document.xml"), z.read("word/styles.xml")


@pytest.fixture(scope="module")
def formatted_clone(settings, request):
    """One clone, formatted once here (module scope): the whole journey
    (clone -> pass 1 -> export -> conform -> pass 2 -> export -> compare)
    shares a single Doc, because X3's idempotency claim is specifically
    about a SECOND pass against the SAME already-formatted document, not a
    fresh one. Yields (session, pass1_docx_bytes, pass2_response,
    pass2_docx_bytes) so each test asserts one slice without re-running the
    (slow, live) journey.
    """
    session = ScenarioSession.from_fixture_doc(settings, MASTER, request=request)

    pass1 = _post(settings, {
        "action": "gc_format_run",
        "docId": session.doc_id,
        "operations": _ALL_OPS,
        "options": {"dryRun": False},
    })
    assert pass1["ok"] is True, f"pass 1 gc_format_run failed: {pass1}"

    pass1_bytes = acquire_docx_by_id(session.doc_id)

    pass2 = _post(settings, {
        "action": "gc_format_run",
        "docId": session.doc_id,
        "operations": _ALL_OPS,
        "options": {"dryRun": False},
    })
    assert pass2["ok"] is True, f"pass 2 gc_format_run failed: {pass2}"

    pass2_bytes = acquire_docx_by_id(session.doc_id)

    return session, pass1_bytes, pass2, pass2_bytes


# ---------------------------------------------------------------------------
# Pre-format baseline (AC3) -- a fixture that has lost its violations tests
# nothing. Offline, against the committed bytes directly (no clone needed).
# ---------------------------------------------------------------------------


def test_pre_format_master_produces_the_measured_baseline():
    violations = conform.check_document(MASTER)
    assert len(violations) == PRE_FORMAT_VIOLATION_COUNT, (
        f"master fixture's unformatted violation count drifted: "
        f"expected {PRE_FORMAT_VIOLATION_COUNT}, got {len(violations)} "
        f"({sorted(v.rule for v in violations)})"
    )


# ---------------------------------------------------------------------------
# X1 -- rule-level: format once, export, conform. Residual == EXPECTED_RESIDUAL_RULES.
# ---------------------------------------------------------------------------


class TestX1RuleLevelConformance:
    def test_formatted_export_residual_rules_equal_expected_residual(self, formatted_clone, tmp_path):
        _session, pass1_bytes, _pass2, _pass2_bytes = formatted_clone
        docx_path = tmp_path / "pass1.docx"
        docx_path.write_bytes(pass1_bytes)

        violations = conform.check_document(docx_path)
        residual_rules = {v.rule for v in violations}

        assert residual_rules == EXPECTED_RESIDUAL_RULES, (
            f"post-format residual rule set does not match the report-only "
            f"Tier C set: got {sorted(residual_rules)}, "
            f"expected {sorted(EXPECTED_RESIDUAL_RULES)} "
            f"(missing={sorted(EXPECTED_RESIDUAL_RULES - residual_rules)}, "
            f"unexpected={sorted(residual_rules - EXPECTED_RESIDUAL_RULES)})"
        )

    def test_preserved_italic_and_vertalign_context_survives_the_strip(self, formatted_clone, tmp_path):
        """gc-formatting-spec.md's direct-formatting strip scope explicitly
        PRESERVES italic/vertAlign -- uses golden.py's marker-keyed paragraph
        dict (gts-atpv.45) rather than conform.Violation location, since
        Violation carries no marker attribution yet (AC4 relaxation, module
        docstring)."""
        _session, pass1_bytes, _pass2, _pass2_bytes = formatted_clone
        docx_path = tmp_path / "pass1_golden.docx"
        docx_path.write_bytes(pass1_bytes)

        data = golden.extract(docx_path)
        runs = data["paragraphs"]["[T-STRIP-PRESERVE]"]["runs"]
        r_prs = [r["rPr"] for r in runs if r["rPr"]]
        assert any(rpr.get("i") for rpr in r_prs), "italic must survive the strip under [T-STRIP-PRESERVE]"
        assert any("vertAlign" in rpr for rpr in r_prs), (
            "vertAlign (super/subscript) must survive the strip under [T-STRIP-PRESERVE]"
        )

    def test_hyperlink_interior_context_survives_the_strip(self, formatted_clone, tmp_path):
        _session, pass1_bytes, _pass2, _pass2_bytes = formatted_clone
        docx_path = tmp_path / "pass1_golden.docx"
        docx_path.write_bytes(pass1_bytes)

        data = golden.extract(docx_path)
        runs = data["paragraphs"]["[T-HYPERLINK-PRESERVE]"]["runs"]
        assert any(r["context"] == "hyperlink" for r in runs)


# ---------------------------------------------------------------------------
# X3 -- idempotency, both halves required.
# ---------------------------------------------------------------------------


class TestX3Idempotency:
    def test_second_pass_reports_zero_applied_operations(self, formatted_clone):
        """AC5. Rationale (AC7): trusts the reporter -- paired with the
        byte-identical export check below, which trusts the document
        instead."""
        _session, _pass1_bytes, pass2, _pass2_bytes = formatted_clone
        nonzero = {rule_id: count for rule_id, count in pass2["applied"].items() if count}
        assert nonzero == {}, f"second pass claims convergence but re-applied: {nonzero}"

    def test_second_pass_export_is_byte_identical_to_first(self, formatted_clone):
        """AC6. Rationale (AC7): trusts the document -- paired with the
        zero-applied check above, which trusts the reporter instead. Either
        alone can pass while the other half of convergence is broken."""
        _session, pass1_bytes, _pass2, pass2_bytes = formatted_clone
        doc1, styles1 = _document_and_styles_xml(pass1_bytes)
        doc2, styles2 = _document_and_styles_xml(pass2_bytes)
        assert doc1 == doc2, "word/document.xml changed on the second (converged) pass"
        assert styles1 == styles2, "word/styles.xml changed on the second (converged) pass"
