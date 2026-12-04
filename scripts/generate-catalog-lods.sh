#!/usr/bin/env bash
set -euo pipefail

catalog_dir="${1:-../rpg-objetos-3d}"
catalog_dir="$(realpath "$catalog_dir")"
source_dir="$catalog_dir/scenarios"
output_dir="$catalog_dir/lod"

if [[ ! -d "$source_dir" ]]; then
  echo "Catalogo nao encontrado: $source_dir" >&2
  exit 1
fi

tool=(npx --yes @gltf-transform/cli@4.2.1)
temp_dir="$(mktemp -d /tmp/rpg-catalog-lod.XXXXXX)"
trap 'rm -rf -- "$temp_dir"' EXIT

generate_level() {
  local input="$1"
  local relative="$2"
  local level="$3"
  local ratio="$4"
  local error="$5"
  local target="$output_dir/$level/scenarios/$relative"
  local simplified="$temp_dir/${level}-$(basename "$relative")"

  mkdir -p "$(dirname "$target")"
  if [[ -f "$target" && "$target" -nt "$input" ]]; then
    return
  fi

  "${tool[@]}" simplify "$input" "$simplified" --ratio "$ratio" --error "$error"
  "${tool[@]}" draco "$simplified" "$target"
}

while IFS= read -r -d '' input; do
  relative="${input#"$source_dir/"}"
  echo "LOD: $relative"
  generate_level "$input" "$relative" medium 0.50 0.01
  generate_level "$input" "$relative" low 0.20 0.03
done < <(find "$source_dir" -type f -iname '*.glb' -print0 | sort -z)

echo "LODs gerados em: $output_dir"
