#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_ID="io.github.tr33k.stremio-premium"

if ! command -v flatpak >/dev/null 2>&1; then
    echo "flatpak is required to run flatpak-builder-lint." >&2
    exit 1
fi

if ! flatpak info --user org.flatpak.Builder//stable >/dev/null 2>&1; then
    echo "Installing org.flatpak.Builder..."
    flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo
    flatpak install --user --noninteractive -y flathub org.flatpak.Builder//stable
fi

echo "[lint-flatpak] Linting AppStream metainfo..."
# This one opens the links and screenshots in the file, so a short network problem fails it too.
for attempt in 1 2 3; do
    flatpak run --user --filesystem="${ROOT_DIR}" --command=flatpak-builder-lint org.flatpak.Builder \
        appstream "${ROOT_DIR}/flatpak/${APP_ID}.metainfo.xml" && break
    status=$?
    [[ "${attempt}" == 3 ]] && exit "${status}"
    echo "[lint-flatpak] AppStream check failed, trying again in 20 seconds..."
    sleep 20
done

echo "[lint-flatpak] Linting Flathub manifest..."
flatpak run --user --filesystem="${ROOT_DIR}" --command=flatpak-builder-lint org.flatpak.Builder \
    manifest "${ROOT_DIR}/flatpak/${APP_ID}.yml"

if [[ -d "${ROOT_DIR}/flatpak-build" ]]; then
    echo "[lint-flatpak] Linting flatpak-build..."
    flatpak run --user --filesystem="${ROOT_DIR}" --command=flatpak-builder-lint org.flatpak.Builder \
        builddir "${ROOT_DIR}/flatpak-build"
fi

if [[ -d "${ROOT_DIR}/flatpak-repo" ]]; then
    if command -v ostree >/dev/null 2>&1 && ostree refs --repo="${ROOT_DIR}/flatpak-repo" | grep -q '^screenshots/'; then
        echo "[lint-flatpak] Linting flatpak-repo..."
        flatpak run --user --filesystem="${ROOT_DIR}" --command=flatpak-builder-lint org.flatpak.Builder \
            repo "${ROOT_DIR}/flatpak-repo"
    else
        echo "[lint-flatpak] Skipping repo lint (no mirrored screenshots/ ref in local flatpak-repo; Flathub CI mirrors screenshots)."
    fi
fi

echo "[lint-flatpak] All checks passed!"
