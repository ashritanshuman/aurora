#!/usr/bin/env bash
set -euo pipefail

UUID="aurora@aurora.dev"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"
MODE="${1:-copy}"

echo "Validating metadata.json..."
python3 - <<'PY' "${PROJECT_DIR}/metadata.json"
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as f:
    meta = json.load(f)
assert meta.get("uuid") == "aurora@aurora.dev", "Unexpected UUID"
assert "shell-version" in meta and isinstance(meta["shell-version"], list)
print(f"OK: {meta['name']} {meta.get('version-name', '')} ({meta['uuid']})")
PY

echo "Compiling GSettings schema..."
glib-compile-schemas --strict "${PROJECT_DIR}/schemas"

mkdir -p "${HOME}/.local/share/gnome-shell/extensions"

if [[ "${MODE}" == "--symlink" ]]; then
    if [[ -e "${TARGET_DIR}" && ! -L "${TARGET_DIR}" ]]; then
        echo "Error: ${TARGET_DIR} exists and is not a symlink. Remove it first or run without --symlink." >&2
        exit 1
    fi
    ln -sfn "${PROJECT_DIR}" "${TARGET_DIR}"
    echo "Symlinked ${PROJECT_DIR} -> ${TARGET_DIR}"
else
    rm -rf "${TARGET_DIR}"
    mkdir -p "${TARGET_DIR}"
    cp -r "${PROJECT_DIR}/metadata.json" \
          "${PROJECT_DIR}/extension.js" \
          "${PROJECT_DIR}/prefs.js" \
          "${PROJECT_DIR}/stylesheet.css" \
          "${PROJECT_DIR}/schemas" \
          "${PROJECT_DIR}/src" \
          "${TARGET_DIR}/"
    echo "Installed extension files to ${TARGET_DIR}"
fi

echo ""
echo "Done! Next steps:"
echo "  1. Enable AURORA: gnome-extensions enable ${UUID}"
echo "  2. Open preferences: gnome-extensions prefs ${UUID}"
echo "  3. Note: On Ubuntu, ubuntu-dock@ubuntu.com may be enabled simultaneously."
echo "     AURORA never disables other extensions automatically."
echo "     To use only AURORA: gnome-extensions disable ubuntu-dock@ubuntu.com"
echo "  4. On Wayland, log out and log back in if GNOME Shell does not discover a newly installed extension."
