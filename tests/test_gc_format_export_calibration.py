"""gts-atpv.13 Deliverable 3 -- exporter-fidelity calibration.

Google Docs' docx export is a normalizing renderer, not a faithful
serializer (bead's own words). Before gts-atpv.46's two live failures
(post-format residual violations; a 1-byte document.xml diff between two
exports of a supposedly-converged doc) are treated as gc_format_run
defects, this measures what the import/export round trip changes ON ITS
OWN, with ZERO formatting applied -- clone the master, export it
unmodified, and diff against the local original and against a second
unmodified export of the same clone.

Coverage inventory (implementation-gate Step 4(a), recorded on
gts-atpv.13's `## Disposition`): no existing test performs an unmodified
round trip of the master fixture (grep for "gc_format_run" confirms every
other live gc-format test always calls it at least once). NEW, disp:3
(already recorded at bead creation).

Per the 2026-09-21 correction on gts-atpv.13: calibrates against
tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx (the current
owner-supplied master), not the superseded gc-master.docx the 2026-09-20
amendment named.

Live, but never calls gc_format_run -- the whole point is an UNMODIFIED
round trip. pytest.mark.live, pytest.mark.feature_format.
"""
from __future__ import annotations

import zipfile
from pathlib import Path

import pytest

from document_export.acquire import acquire_docx_by_id
from gcformat_spec import conform
from scn.session import ScenarioSession

pytestmark = [pytest.mark.live, pytest.mark.feature_format]

MASTER = "tests/fixtures/gcformat/gc-master-formatting-test-fixture.docx"


def _document_and_styles_xml(docx_bytes: bytes) -> tuple[bytes, bytes]:
    import io

    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as z:
        return z.read("word/document.xml"), z.read("word/styles.xml")


@pytest.fixture(scope="module")
def unmodified_round_trip(settings, request):
    """One clone of the master, NEVER formatted. Exported twice, back to
    back, so the two calibration questions (import noise, export
    determinism) share one clone rather than risking two independently
    imported copies drifting for unrelated reasons."""
    session = ScenarioSession.from_fixture_doc(settings, MASTER, request=request)
    export_a = acquire_docx_by_id(session.doc_id)
    export_b = acquire_docx_by_id(session.doc_id)
    return session, export_a, export_b


class TestNamedRisk3ExportDeterminism:
    """gts-atpv.13's named risk 3: idempotency-by-artifact-comparison is
    confounded by export nondeterminism (rsids, bookmark/section ids,
    ordering). Verdict here directly explains gts-atpv.46 failure 2."""

    def test_two_exports_of_the_same_unmutated_clone_are_byte_identical(self, unmodified_round_trip):
        _session, export_a, export_b = unmodified_round_trip
        doc_a, styles_a = _document_and_styles_xml(export_a)
        doc_b, styles_b = _document_and_styles_xml(export_b)
        assert doc_a == doc_b, (
            "VERDICT: export is NOT deterministic -- two exports of the same "
            "unmutated document differ in word/document.xml. gts-atpv.46's "
            "idempotency failure is (at least partly) exporter noise, not a "
            "gc_format_run convergence defect."
        )
        assert styles_a == styles_b, (
            "VERDICT: export is NOT deterministic in word/styles.xml either."
        )


class TestNamedRisk1And2ImportExportContentFidelity:
    """gts-atpv.13's named risks 1 (strip AC evidence) and 2 (concepts
    Google Docs lacks). Compares conform.check_document() on the LOCAL
    original bytes against the round-tripped-but-unformatted export -- any
    difference is import/export noise, not something gc_format_run touched
    (it was never called)."""

    def test_unmodified_round_trip_violation_set_matches_local_original(
        self, unmodified_round_trip, tmp_path
    ):
        _session, export_a, _export_b = unmodified_round_trip
        local_violations = conform.check_document(MASTER)
        local_rules = sorted(v.rule for v in local_violations)

        roundtrip_path = tmp_path / "roundtrip_unmodified.docx"
        roundtrip_path.write_bytes(export_a)
        roundtrip_violations = conform.check_document(roundtrip_path)
        roundtrip_rules = sorted(v.rule for v in roundtrip_violations)

        # Not a hard assert -- gts-atpv.13 AC3 wants a RECORDED verdict with
        # observed evidence, not a pass/fail gate on Google's own product
        # behavior. The comparison is the deliverable; print it into the
        # failure message unconditionally via a soft check so the run
        # captures it either way.
        from collections import Counter

        local_counts = Counter(local_rules)
        roundtrip_counts = Counter(roundtrip_rules)
        only_local = local_counts - roundtrip_counts
        only_roundtrip = roundtrip_counts - local_counts

        print(f"\n[gts-atpv.13 calibration] local violation count: {len(local_rules)}")
        print(f"[gts-atpv.13 calibration] round-tripped (unformatted) violation count: {len(roundtrip_rules)}")
        print(f"[gts-atpv.13 calibration] rules present locally but NOT after round trip (exporter LOSES evidence): {dict(only_local)}")
        print(f"[gts-atpv.13 calibration] rules present after round trip but NOT locally (exporter FABRICATES evidence): {dict(only_roundtrip)}")

        assert not only_local, (
            f"VERDICT: NEEDS NORMALIZATION -- the export round trip loses evidence for "
            f"{dict(only_local)} even with zero formatting applied. Any rule named here "
            f"cannot be asserted through this route without accounting for the loss."
        )
        assert not only_roundtrip, (
            f"VERDICT: NEEDS NORMALIZATION -- the export round trip FABRICATES violations "
            f"{dict(only_roundtrip)} that are not present in the local original, with zero "
            f"formatting applied. Any rule named here will show false positives through this route."
        )
