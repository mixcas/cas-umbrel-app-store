#!/usr/bin/env bash
set -euo pipefail

STORE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UMBREL_APPS_DIR="${UMBREL_APPS_DIR:-$STORE_ROOT/../umbrel-apps}"

if [[ ! -d "$UMBREL_APPS_DIR" ]]; then
  echo "umbrel-apps checkout not found at $UMBREL_APPS_DIR. Set UMBREL_APPS_DIR." >&2
  exit 2
fi

UMBREL_APPS_DIR="$(cd "$UMBREL_APPS_DIR" && pwd)"
export UMBREL_APPS_DIR

if [[ ! -d "$UMBREL_APPS_DIR/node_modules/yaml" ]]; then
  echo "Installing umbrel-apps dependencies (npm ci --ignore-scripts)..."
  (cd "$UMBREL_APPS_DIR" && npm ci --ignore-scripts)
fi

exec node "$STORE_ROOT/scripts/check-apps.mjs" --root "$STORE_ROOT" "$@"
