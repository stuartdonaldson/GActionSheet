#!/usr/bin/env bash
# Export a Google Doc to LLM-ingestion JSON (scripts/export_document.py) and copy the
# outputs (JSON, images dir, source .docx) into DEST with PREFIX prepended to each name.
# export_document.py has no filename-prefix option, so it runs into a temp dir first.
#
# Usage: scripts/export_document_prefixed.sh DOC_ID PREFIX [DEST]
# Example (governance manual, committee draft):
#   scripts/export_document_prefixed.sh 1DiwSaw4Y7eH21gkmIqSm-a1BDuAT76hShLfPfRrL6Vs DA01- /mnt/c/tmp/doc-export
set -euo pipefail

DOC_ID="${1:?usage: $0 DOC_ID PREFIX [DEST]}"
PREFIX="${2:?usage: $0 DOC_ID PREFIX [DEST]}"
DEST="${3:-/mnt/c/tmp/doc-export}"
PYTHON="${PYTHON:-/mnt/c/dev/venvs/uv1/bin/python3}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

"$PYTHON" "$REPO/scripts/export_document.py" "$DOC_ID" --out-dir "$WORK"

mkdir -p "$DEST"
for f in "$WORK"/*; do
  cp -r "$f" "$DEST/${PREFIX}$(basename "$f")"
done
ls -la "$DEST" | grep -F -- "$PREFIX"
