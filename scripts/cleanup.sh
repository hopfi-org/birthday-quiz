#!/usr/bin/env bash
# Stop and remove everything setup.sh started. Keeps data/ unless --delete-data is given.
set -euo pipefail
cd "$(dirname "$0")/.."

export BASE_URL="${BASE_URL:-unused}" # compose requires it; irrelevant for teardown
DELETE_DATA=false
for arg in "$@"; do
  case "$arg" in
    --delete-data) DELETE_DATA=true ;;
    *) echo "Usage: $0 [--delete-data]" >&2; exit 2 ;;
  esac
done

docker compose down --rmi local --remove-orphans

if $DELETE_DATA; then
  rm -rf data
  echo "Removed containers, images and data/."
else
  echo "Removed containers and images. Kept data/ (pass --delete-data to remove it)."
fi
