"""
test_docdata_sync_action_rows_backfill.py — gts-qjnf (stage `docdata-eviction`,
knowledge-base/staging/docdata-litter-apt-speed.md).

Path B entry-point audit gap: `WebApp.js`'s `_handleSyncActionRows` (the
`sync_action_rows` webapp route, HTTP-POSTed by `SyncManager.js`'s
`_syncActionRows` on every regular `syncDocument()`/`scn.sync()` call, not
just the `syncAll()` 30-min sweep) carries its own gts-pz8o blank-docName
fallback at `WebApp.js:1421` -- independent of, and textually distinct from,
`SyncManager.js`'s integrity-pass fallback exercised by
`tests/test_sync_all.py`'s `[cduk AC2]`. Before this test, that fallback had
no durable-state assertion tagged to the `sync_action_rows` entry point
itself: `tests/test_globalid_write_routes.py`'s `[rz4k.2 sync_action_rows]` checks
only the Actions-row write, and `[cduk AC2]` reaches `WebApp.js:1421` only
transitively through a `sync_all_force_listing_miss` sweep, tagged to
`syncAll` instead.

This seeds a DocData row with a blank Doc Name (the sticky-default shape
`gts-pz8o` fixed), then syncs the doc directly (`scn.sync()`, no `syncAll`
sweep involved) and asserts the row is backfilled from the request's own
`docTitle` -- proving the `sync_action_rows` call site itself, not just the
`syncAll` sweep it is usually observed through.
"""
import datetime

from scn.session import ScenarioSession


def _docdata(scn):
    resp = scn._post_fixture("get_docdata_row")
    return (resp.get("data") or {}).get("row")


def test_sync_action_rows_backfills_blank_doc_name(settings, request):
    """[gts-qjnf] sync_action_rows (WebApp.js:1421) backfills a blank
    DocData.docName from the request's docTitle -- the same gts-pz8o
    contract test_sync_all.py's [cduk AC2] proves for the syncAll integrity
    pass, asserted here at its own entry point."""
    scn = ScenarioSession.new_doc(settings, request=request)
    try:
        scn.append_paragraph("AI-1: qjnf sync_action_rows backfill probe")
        scn.sync()

        before = _docdata(scn)
        assert before is not None, "[qjnf] DocData row missing after initial sync"
        assert before.get("docName"), (
            "[qjnf setup] expected a non-blank docName after the initial sync"
        )

        scn._post_fixture("set_docdata_row", {"docName": ""})
        blanked = _docdata(scn)
        assert blanked is not None and blanked.get("docName") == "", (
            f"[qjnf setup] set_docdata_row did not blank docName: {blanked!r}"
        )

        # entry_point: sync_action_rows -- scn.sync() drives syncDocument(),
        # which POSTs this route directly (SyncManager.js's _syncActionRows);
        # no syncAll() sweep is involved in this call path.
        scn.sync()

        after = _docdata(scn)
        assert after is not None, "[qjnf] DocData row missing after backfill sync"
        assert after.get("docName"), (
            f"[qjnf] sync_action_rows did not backfill a blank docName "
            f"(WebApp.js:1421 gts-pz8o fallback): {after!r}"
        )
    finally:
        scn.close()


# ---------------------------------------------------------------------------
# gts-hztp AC3 (restated) / gts-22ni B2 -- doc-scoped vs whole-sheet reader
# agreement, within one run, on a doc this test creates
# ---------------------------------------------------------------------------

def test_find_sheet_actions_agrees_with_sheet_rows_export(settings, request):
    """[gts-hztp AC3 restated, gts-22ni B2] find_sheet_actions() (the
    doc-scoped GAS-side reader) and sheet_rows() (the xlsx-export whole-sheet
    reader) must describe the SAME row identically on non-volatile fields,
    for a doc created within THIS run.

    Restated 2026-09-06 from a golden-file comparison
    (tests/test_hztp_actionsnapshot_read_coverage.py's former
    test_ac3_reader_output_byte_identical_to_pinned_baseline, now removed)
    that pinned a single live, shared, mutable doc/row and asserted full
    dict-equality against a JSON baseline captured days earlier. That was
    guaranteed to drift: the 30-min syncAll trigger sweeps every
    DocData-registered doc including the pinned one, two earlier tests in
    that same file synced the pinned doc before the comparison ran, and the
    Actions-sheet archive sweep in that same file's AC4 case reads/writes the
    same shared sheet. gts-22ni's 2026-09-06 triage found this test failing
    on exactly that basis on its 4th consecutive live-sweep reproduction
    ("find_sheet_actions() output changed for the same doc/row" --
    before=[{...}] after=[]).

    This form instead compares the two readers against EACH OTHER, within
    one run, on a doc this test itself creates and does not share with any
    other test -- a durable invariant (the AC this protects: a caching
    change to the Actions-sheet read path must not change reader output)
    with no time dependency and no cross-run/cross-test litter.

    ADJACENCY (gts-22ni B2's own placement note): placed here rather than in
    the bead-slug-named hztp file (which H11 already flags for eventual
    rename), alongside this project's other doc-vs-sheet reader-agreement
    checks -- this file already exercises find_sheet_actions() via
    scn.sync()'s call path and get_docdata_row, so the reader-agreement
    fixture shape (create doc, sync, read back two ways) is already this
    file's own pattern.

    Excludes modified_date/sync_status (gts-22ni B2's own restatement text):
    both are legitimately volatile between two independent HTTP round trips
    -- a background sweep, or the read itself, can tick them without that
    being a defect. created_date is NOT excluded, only normalized via
    scn.assertions._normalize_date/_DATE_TOLERANCE (same value, different
    on-the-wire representation: xlsx raw datetime vs webapp ISO string;
    scn/surfaces.py's SheetReader docstring names this exact normalization
    as the intended consumer-side handling).
    """
    from scn.assertions import _normalize_date, _DATE_TOLERANCE

    marker = "gts-22ni B2 reader-agreement probe"
    scn = ScenarioSession.new_doc(settings, request=request)
    try:
        scn.append_paragraph(f"AI: {marker}")
        scn.sync()

        doc_scoped = [r for r in scn.find_sheet_actions() if r.action == marker]
        whole_sheet = [r for r in scn.sheet_rows() if r.action == marker]
        assert len(doc_scoped) == 1, f"[gts-22ni B2] expected 1 doc-scoped row, got {doc_scoped!r}"
        assert len(whole_sheet) == 1, f"[gts-22ni B2] expected 1 whole-sheet row, got {whole_sheet!r}"
        a, b = doc_scoped[0], whole_sheet[0]

        for field in ("action_id", "global_id", "action", "assignee", "assignee_name",
                      "status", "doc_id", "doc_name"):
            av, bv = getattr(a, field, None), getattr(b, field, None)
            # ''/None both mean "blank" here -- find_sheet_actions() (JSON `|| ''`)
            # and sheet_rows() (openpyxl: an empty cell is None, per _cell_val)
            # represent an absent value differently on the wire; that is a
            # representation difference, not the reader-agreement defect this
            # test protects against (observed live 2026-09-06: assignee_name
            # '' vs None on an unassigned row).
            assert (av or "") == (bv or ""), (
                f"[gts-22ni B2] field {field!r} disagrees between readers: "
                f"doc-scoped(find_sheet_actions)={av!r} whole-sheet(sheet_rows)={bv!r}"
            )

        a_created = _normalize_date(a.created_date)
        b_created = _normalize_date(b.created_date)
        if isinstance(a_created, datetime.datetime) and isinstance(b_created, datetime.datetime):
            assert abs(a_created - b_created) <= _DATE_TOLERANCE, (
                f"[gts-22ni B2] created_date disagrees beyond tolerance: "
                f"doc-scoped={a.created_date!r} whole-sheet={b.created_date!r}"
            )
        else:
            assert a_created == b_created, (
                f"[gts-22ni B2] created_date disagrees: "
                f"doc-scoped={a.created_date!r} whole-sheet={b.created_date!r}"
            )
    finally:
        scn.close()
