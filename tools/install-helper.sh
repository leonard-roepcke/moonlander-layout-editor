#!/usr/bin/env bash
set -euo pipefail

readonly tools_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly unit_dir="$HOME/.config/systemd/user"
readonly unit_file="$unit_dir/moonlander-build-helper.service"

node_binary() {
  readlink -f "$(command -v node)"
}

write_unit() {
  mkdir -p "$unit_dir"
  cat > "$unit_file" <<UNIT
[Unit]
Description=Moonlander Layout Editor build helper (compiles keymaps for the Flash button)

[Service]
ExecStart=$(node_binary) $tools_dir/build-server.mjs
Environment=PATH=$(dirname "$(node_binary)"):$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
}

main() {
  write_unit
  systemctl --user daemon-reload
  systemctl --user enable --now moonlander-build-helper.service
  systemctl --user restart moonlander-build-helper.service
  sleep 1
  curl -fsS http://127.0.0.1:7654/health && echo
  echo "Build helper installed and running. It starts automatically at login."
}

main "$@"
