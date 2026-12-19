#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIST_DIR="${PROJECT_DIR}/dist"

UUID=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["uuid"])' "${PROJECT_DIR}/metadata.json")
VERSION=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version-name","0.0.0"))' "${PROJECT_DIR}/metadata.json")
ARCHIVE="${DIST_DIR}/${UUID}.shell-extension.zip"
VERSIONED_ARCHIVE="${DIST_DIR}/${UUID}-v${VERSION}.shell-extension.zip"

echo "Validating schema..."
glib-compile-schemas --strict "${PROJECT_DIR}/schemas"

rm -rf "${DIST_DIR}"
mkdir -p "${DIST_DIR}"

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

cp -r "${PROJECT_DIR}/metadata.json" \
      "${PROJECT_DIR}/extension.js" \
      "${PROJECT_DIR}/prefs.js" \
      "${PROJECT_DIR}/stylesheet.css" \
      "${PROJECT_DIR}/schemas" \
      "${PROJECT_DIR}/src" \
      "${STAGE_DIR}/"

for doc in LICENSE README.md; do
    if [[ -f "${PROJECT_DIR}/${doc}" ]]; then
        cp "${PROJECT_DIR}/${doc}" "${STAGE_DIR}/"
    fi
done

(
    cd "${STAGE_DIR}"
    zip -rq "${ARCHIVE}" . -x '*.swp' '*~'
)

cp "${ARCHIVE}" "${VERSIONED_ARCHIVE}"

(
    cd "${DIST_DIR}"
    sha256sum "$(basename "${ARCHIVE}")" "$(basename "${VERSIONED_ARCHIVE}")" > SHA256SUMS.txt
)

echo "Built:"
ls -lh "${DIST_DIR}"
cat "${DIST_DIR}/SHA256SUMS.txt"
