"""Offline coverage for `status_icon_sizes_pt` (gts-ng6z).

`tests/helpers/doc_inspect.status_icon_sizes_pt` had three call-sites, all in
`tests/test_status_icon_size_config.py`, all live-tier -- a pure XML-parsing
function reachable only through a 60s+ live Google round trip. Coverage
inventory (recorded on gts-ng6z's `## Disposition`): no existing offline test
file exercises it or its dimension-reading path; this is a new focused test
(disp:3).

gts-ng6z's diagnosis, confirmed against real synced-doc exports on disk
(/tmp/jobs/py21_clone.docx and others; not committed as fixtures -- see the
bead close notes): the status icon does NOT export as `wp:anchor`. It exports
as `wp:inline`, but SyncManager.js's `insertInlineImage` is immediately
followed by an `updateTextStyle` link request whose range starts at the
image, so the run holding the drawing ends up nested inside a `w:hyperlink`
-- a grandchild of `w:p`, not a direct child. That is what defeats
python-docx's `inline_shapes`, whose XPath (`//w:p/w:r/w:drawing/wp:inline`)
requires the run to be a *direct* child of `w:p`. The fixture below still
covers a genuine `wp:anchor` drawing too, since golden.docx independently
proves anchor drawings occur in this project's Google exports (just not, it
turns out, for the status icon) and `_has_image`'s reach (drawing OR pict,
any depth) is the contract `status_icon_sizes_pt` is being brought up to.

No network, no GAS, no local.settings.json.
"""
import pytest

from tests.helpers.doc_inspect import load_doc, status_icon_sizes_pt
from tests.helpers.docx_build import build_docx, image, para, text

pytestmark = pytest.mark.no_live_session


def _sizes(blocks):
    return status_icon_sizes_pt(load_doc(build_docx(blocks)))


def test_wp_inline_drawing_is_measured():
    sizes = _sizes([para(image(width_pt=16, height_pt=16))])
    assert sizes == [(16.0, 16.0)]


def test_wp_anchor_drawing_is_measured():
    sizes = _sizes([para(image(width_pt=24, height_pt=12, anchor=True))])
    assert sizes == [(24.0, 12.0)]


def test_drawing_nested_under_hyperlink_is_measured():
    # The real shape: insertInlineImage's run wrapped in a w:hyperlink by the
    # immediately-following updateTextStyle link request (SyncManager.js) --
    # a grandchild of w:p, not `inline_shapes`'s required direct child.
    sizes = _sizes([para(image(width_pt=11, height_pt=11, wrap_in_link=True))])
    assert sizes == [(11.0, 11.0)]


def test_zero_images_returns_empty_list():
    assert _sizes([para(text("no icon here"))]) == []


def test_multiple_images_in_document_order():
    sizes = _sizes([
        para(image(width_pt=11, height_pt=11)),
        para(text("between")),
        para(image(width_pt=24, height_pt=24, anchor=True)),
        para(image(width_pt=16, height_pt=16, wrap_in_link=True)),
    ])
    assert sizes == [(11.0, 11.0), (24.0, 24.0), (16.0, 16.0)]
