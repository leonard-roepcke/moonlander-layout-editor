#!/usr/bin/env bash
set -euo pipefail

readonly cache_dir="${MOONLANDER_CACHE:-$HOME/.cache/moonlander-layout-editor}"
readonly qmk_dir="$cache_dir/qmk_firmware"
readonly qmk_branch="${QMK_BRANCH:-firmware25}"
readonly toolchain_dir="${ARM_TOOLCHAIN:-$HOME/.local/share/arm-gnu-toolchain}"
readonly tools_bin="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/bin"
readonly toolchain_url="https://developer.arm.com/-/media/Files/downloads/gnu/13.3.rel1/binrel/arm-gnu-toolchain-13.3.rel1-x86_64-arm-none-eabi.tar.xz"

usage() {
  echo "Usage: $(basename "$0") <keymap-folder> [reva|revb|both] [output-folder]" >&2
  echo "  keymap-folder: folder with keymap.c (and config.h, rules.mk, keymap.json)" >&2
  echo "  default revision: both; default output: <keymap-folder>/firmware (the app's Flash dialog finds it there)" >&2
  exit 1
}

log() {
  echo "==> $*" >&2
}

ensure_toolchain() {
  if [[ -x "$toolchain_dir/bin/arm-none-eabi-gcc" ]]; then return; fi
  if command -v arm-none-eabi-gcc >/dev/null; then return; fi
  log "Downloading ARM GCC toolchain to $toolchain_dir (one time, ~150 MB)"
  mkdir -p "$toolchain_dir" "$cache_dir"
  curl -fsSL -o "$cache_dir/arm-toolchain.tar.xz" "$toolchain_url"
  tar -xf "$cache_dir/arm-toolchain.tar.xz" -C "$toolchain_dir" --strip-components=1
  rm -f "$cache_dir/arm-toolchain.tar.xz"
}

ensure_qmk_cli() {
  if command -v qmk >/dev/null; then return; fi
  if ! command -v uv >/dev/null; then
    echo "The qmk command is missing. Install it with: uv tool install qmk (or pipx install qmk)" >&2
    exit 1
  fi
  log "Installing the qmk command with uv"
  uv tool install qmk >&2
}

ensure_firmware_source() {
  if [[ -d "$qmk_dir/.git" ]]; then return; fi
  log "Cloning ZSA's QMK fork ($qmk_branch) to $qmk_dir (one time)"
  mkdir -p "$cache_dir"
  git clone --quiet --depth 1 --branch "$qmk_branch" --recurse-submodules --shallow-submodules \
    https://github.com/zsa/qmk_firmware.git "$qmk_dir"
}

keymap_name_for() {
  local folder_name
  folder_name="$(basename "$1")"
  echo "layout_editor_$(echo "$folder_name" | tr -c 'a-zA-Z0-9_\n' '_' | tr 'A-Z' 'a-z')"
}

install_keymap() {
  local source_folder="$1" keymap_name="$2"
  local target="$qmk_dir/keyboards/zsa/moonlander/keymaps/$keymap_name"
  rm -rf "$target"
  mkdir -p "$target"
  cp "$source_folder"/*.c "$source_folder"/*.h "$source_folder"/*.mk "$source_folder"/*.json "$target"/ 2>/dev/null || true
  if [[ ! -f "$target/keymap.c" ]]; then
    echo "No keymap.c in $source_folder" >&2
    exit 1
  fi
}

compile_revision() {
  local revision="$1" keymap_name="$2" output_folder="$3"
  local target_name="zsa_moonlander_${revision}_${keymap_name}"
  log "Compiling zsa/moonlander/$revision"
  (cd "$qmk_dir" && PATH="$toolchain_dir/bin:$PATH:$tools_bin" make --jobs="$(nproc)" "zsa/moonlander/$revision:$keymap_name" >&2)
  local output_file="$output_folder/moonlander_${revision}.bin"
  cp "$qmk_dir/$target_name.bin" "$output_file"
  echo "$output_file"
}

main() {
  if [[ $# -lt 1 || ! -d "$1" ]]; then usage; fi
  local source_folder revision output_folder keymap_name
  source_folder="$(cd "$1" && pwd)"
  revision="${2:-both}"
  output_folder="${3:-$source_folder/firmware}"
  case "$revision" in reva | revb | both) ;; *) usage ;; esac
  ensure_toolchain
  ensure_qmk_cli
  ensure_firmware_source
  keymap_name="$(keymap_name_for "$source_folder")"
  install_keymap "$source_folder" "$keymap_name"
  mkdir -p "$output_folder"
  local revisions=("$revision")
  if [[ "$revision" == "both" ]]; then revisions=(reva revb); fi
  for each_revision in "${revisions[@]}"; do
    compile_revision "$each_revision" "$keymap_name" "$output_folder"
  done
  log "Done. Flash with Keymapp: open it, choose 'Flash' and select the .bin for your board revision."
}

main "$@"
