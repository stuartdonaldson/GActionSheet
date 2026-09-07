"""
Infrastructure tests for dd5: TriggerManager, MenuHandler, SheetSetup.
"""
import pathlib
import subprocess
import pytest

from tests.helpers.download import download_xlsx
from tests.helpers.sheet_inspect import load_sheet, headers
from tests.helpers.gas_log import clear_logs, wait_for_log
from tests.helpers import gas_invoke

_REPO_ROOT = pathlib.Path(__file__).parent.parent
_OPEN_SHEET_JS = _REPO_ROOT / "tests" / "playwright" / "open_sheet.js"

# Expected column orders (1-based positions must match this exact left-to-right sequence)
ACTIONS_HEADERS = [
    "globalId",
    "File Id",
    "ID",
    "Assignee Email",
    "Assignee Name",
    "Action",
    "Status",
    "Document",
    "Date Created",
    "Date Modified",
]

ARCHIVE_HEADERS = [
    "globalId",
    "File Id",
    "ID",
    "Assignee Email",
    "Assignee Name",
    "Action",
    "Status",
    "Document",
    "Date Created",
    "Date Modified",
]

TEAMDATA_HEADERS = ["Team Id", "Folder Id", "Contact"]

DOCDATA_HEADERS = [
    "FileId",
    "Doc Name",
    "Last Sync Time",
    "Doc Updated",
    "SyncStatus",
    "Team Id",
    "Action Count",
    "Resolved Count",
]


# ---------------------------------------------------------------------------
# TriggerManager
# ---------------------------------------------------------------------------

class TestInitializeTriggers:
    """dd5 / TriggerManager: idempotency guarantee."""

    def test_initialize_triggers_is_idempotent(self, test_sheet_id, gas_log_dir):
        """Calling initializeTriggers() twice must result in exactly 1 onEdit
        trigger and exactly 2 time-based triggers (syncAll,
        nightlyAdminScanAllTeams) -- not double that.

        gts-22ni B1 (AC restatement, ADR-0011 disposition on this bead):
        the asserted-against value used to be a HARDCODED LITERAL
        (onEditCount: 1, timeBasedCount: 2) baked unconditionally into
        src/TriggerManager.js's success-path log call -- not a count of
        anything. The assertion could not have detected a real duplicate-
        trigger regression: the log would report the same numbers whether
        initializeTriggers() actually installed 1-and-2 or silently
        double-installed. src/TriggerManager.js's initializeTriggers() now
        does a genuine ScriptApp.getProjectTriggers() read-back after
        installation and logs the real counts, so this assertion is a real
        oracle again. The literal '1' this test used to assert for
        timeBasedCount was independently stale on top of that: it predates
        nightlyAdminScanAllTeams (added alongside the admin-scan feature),
        which is a genuine third installed trigger, not a defect -- updated
        to 2 to match."""
        if gas_log_dir is None:
            pytest.skip("gasLogDir not configured")

        # First call
        # gts-u947 (stage regression-verify): timeout widened 30s -> 90s.
        # Observed failing once at 30s during a 61-minute full sweep with the
        # live 30-min syncAll trigger firing concurrently -- zero telemetry
        # was ever produced for that run (not delayed telemetry), consistent
        # with GAS-side trigger-quota/contention under load rather than pure
        # Axiom ingestion lag. TriggerManager.js's initializeTriggers() now
        # logs 'triggers.initializeFailed' and rethrows on any such
        # exception instead of silently skipping the log call, so a real
        # failure surfaces with a diagnosable trail; this wider budget gives
        # legitimate contention room to clear before the wait itself times
        # out. Standalone this call completes in a few seconds either way,
        # so the wider ceiling costs nothing on the common path.
        fence1 = clear_logs(gas_log_dir)
        gas_invoke.initialize_triggers()
        entry1 = wait_for_log(
            gas_log_dir,
            lambda e: e.get("tag") == "triggers.initialized",
            timeout_s=90,
            after=fence1,
        )

        # Second call — idempotency check
        fence2 = clear_logs(gas_log_dir)
        gas_invoke.initialize_triggers()
        entry2 = wait_for_log(
            gas_log_dir,
            lambda e: e.get("tag") == "triggers.initialized",
            timeout_s=90,
            after=fence2,
        )

        # The log entry on the second call must report exactly 1 onEdit + 2
        # time-based -- both now genuine ScriptApp.getProjectTriggers()
        # read-back counts (gts-22ni B1), not hardcoded literals.
        assert entry2["data"]["onEditCount"] == 1, (
            f"Expected 1 onEdit trigger after idempotent init, got {entry2['data']['onEditCount']}"
        )
        assert entry2["data"]["timeBasedCount"] == 2, (
            f"Expected 2 time-based triggers (syncAll, nightlyAdminScanAllTeams) "
            f"after idempotent init, got {entry2['data']['timeBasedCount']}"
        )


# ---------------------------------------------------------------------------
# SheetSetup — header layout
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session", autouse=True)
def sheet_structure_ready(settings):
    """Ensure the ActionSheet has the correct layout before header tests.

    Uses HTTP fixture invocation — no browser required.
    """
    from tests.helpers.fixture_invoke import invoke_fixture
    invoke_fixture("ensure_sheet_structure", settings["testDocId"], settings, timeout=60)


class TestSheetHeaders:
    """dd5 / SheetSetup: sheet tabs and header columns are created correctly."""

    def test_actions_sheet_headers(self, test_sheet_id):
        """'Actions' tab must exist with the required headers in exact left-to-right order."""
        xlsx = download_xlsx(test_sheet_id)
        ws = load_sheet(xlsx, sheet_name="Actions")
        actual = headers(ws)  # {header_name: col_index}

        # All required headers must be present
        missing = [h for h in ACTIONS_HEADERS if h not in actual]
        assert not missing, f"Actions tab missing headers: {missing}"

        # Headers must appear in the declared order (col indices must be strictly ascending)
        col_positions = [actual[h] for h in ACTIONS_HEADERS]
        assert col_positions == sorted(col_positions), (
            f"Actions headers are not in the expected order. "
            f"Got positions: {list(zip(ACTIONS_HEADERS, col_positions))}"
        )

    def test_archive_sheet_headers(self, test_sheet_id):
        """'Archive' tab must exist with the required headers in exact left-to-right order."""
        xlsx = download_xlsx(test_sheet_id)
        ws = load_sheet(xlsx, sheet_name="Archive")
        actual = headers(ws)

        missing = [h for h in ARCHIVE_HEADERS if h not in actual]
        assert not missing, f"Archive tab missing headers: {missing}"

        col_positions = [actual[h] for h in ARCHIVE_HEADERS]
        assert col_positions == sorted(col_positions), (
            f"Archive headers are not in the expected order. "
            f"Got positions: {list(zip(ARCHIVE_HEADERS, col_positions))}"
        )

    def test_teamdata_sheet_headers(self, test_sheet_id):
        """'TeamData' tab must exist with the required headers in exact left-to-right order."""
        xlsx = download_xlsx(test_sheet_id)
        ws = load_sheet(xlsx, sheet_name="TeamData")
        actual = headers(ws)

        missing = [h for h in TEAMDATA_HEADERS if h not in actual]
        assert not missing, f"TeamData tab missing headers: {missing}"

        col_positions = [actual[h] for h in TEAMDATA_HEADERS]
        assert col_positions == sorted(col_positions), (
            f"TeamData headers are not in the expected order. "
            f"Got positions: {list(zip(TEAMDATA_HEADERS, col_positions))}"
        )

    def test_docdata_sheet_headers(self, test_sheet_id):
        """'DocData' tab must exist with the required headers in exact left-to-right order."""
        xlsx = download_xlsx(test_sheet_id)
        ws = load_sheet(xlsx, sheet_name="DocData")
        actual = headers(ws)

        missing = [h for h in DOCDATA_HEADERS if h not in actual]
        assert not missing, f"DocData tab missing headers: {missing}"

        col_positions = [actual[h] for h in DOCDATA_HEADERS]
        assert col_positions == sorted(col_positions), (
            f"DocData headers are not in the expected order. "
            f"Got positions: {list(zip(DOCDATA_HEADERS, col_positions))}"
        )


# ---------------------------------------------------------------------------
# MenuHandler
# ---------------------------------------------------------------------------

class TestMenuHandler:
    """dd5 / MenuHandler: custom menu is registered on open."""

    def test_menu_item_exists(self):
        """onOpen() must register the Action Sync custom menu — verified by UI presence.
        Note: simple triggers cannot write to Drive, so log-based verification is not possible."""
        result = subprocess.run(["node", str(_OPEN_SHEET_JS)], cwd=str(_REPO_ROOT))
        assert result.returncode == 0, (
            "Action Sync menu not found after sheet opened — onOpen() did not run or failed"
        )
