#!/usr/bin/env bash
# Build and start the app, then print the address phones on the LAN can open.
set -euo pipefail
cd "$(dirname "$0")/.."

# The port published on the host. 80 is the default, so addresses read http://192.168.1.20/play without a port.
# Docker Desktop on macOS only publishes ports below 1024 on loopback, so phones on the LAN are refused: default to 8080 there.
if [[ "$(uname)" == "Darwin" ]]; then DEFAULT_PORT=8080; else DEFAULT_PORT=80; fi
PORT="${PORT:-$DEFAULT_PORT}"
PORT_SUFFIX=""
[[ "$PORT" == "80" ]] || PORT_SUFFIX=":$PORT"

detect_lan_ip() {
  local ip=""
  if [[ "$(uname)" == "Darwin" ]]; then
    local iface
    iface="$(route -n get default 2>/dev/null | awk '/interface:/ {print $2}' || true)"
    [[ -n "$iface" ]] && ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
  else
    # The source address of the default route is the LAN address, not a Docker bridge or VPN.
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") {print $(i + 1); exit}}' || true)"
  fi
  echo "$ip"
}

if [[ -z "${BASE_URL:-}" ]]; then
  ip="$(detect_lan_ip)"
  if [[ -z "$ip" ]]; then
    echo "Could not detect a LAN IP. Set BASE_URL, e.g. BASE_URL=http://192.168.1.20$PORT_SUFFIX $0" >&2
    exit 1
  fi
  BASE_URL="http://$ip$PORT_SUFFIX"
fi
HOST_UID="$(id -u)"
HOST_GID="$(id -g)"
export BASE_URL PORT HOST_UID HOST_GID

command -v docker >/dev/null || { echo "Docker is required." >&2; exit 1; }
mkdir -p data
docker compose up -d --build || {
  echo "Could not start the app. If port $PORT is already in use, pick another one, e.g. PORT=8080 $0" >&2
  exit 1
}

echo "Waiting for the app to become healthy..."
for _ in $(seq 1 60); do
  if curl -fs "http://localhost:$PORT/api/health" >/dev/null; then
    echo
    echo "Birthday Quiz is running."
    echo "  Phones on the same Wi-Fi: $BASE_URL/play"
    echo "  Host editor:              $BASE_URL/host"
    echo "  Presenter Screen:         $BASE_URL/present"
    exit 0
  fi
  sleep 1
done
echo "The app did not become healthy. See: docker compose logs" >&2
exit 1
