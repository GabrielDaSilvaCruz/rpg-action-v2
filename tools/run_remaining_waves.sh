#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== ONDA F1 (4 retomadas multi-seed + Ossuary) ==="
"$SCRIPT_DIR/run_unirig_colab.sh" \
  human/aurencast_ivory_oathkeeper.glb \
  npcs/warrior_king.glb \
  female/eirvana_barbarian.glb \
  "humanoids/Ossuary Knight Horror.glb"

echo "=== ONDA F2 (Orcs + Monstros Humanoides) ==="
"$SCRIPT_DIR/run_unirig_colab.sh" \
  orc/female_orc_verdant_berserker.glb \
  orc/orc_warchief.glb \
  monsters/vulkaros_emberforged_golem.glb \
  monsters/werewolf_howling.glb

echo "=== ONDA F3 (Anjos / Demonios 1/2) ==="
"$SCRIPT_DIR/run_unirig_colab.sh" \
  demon/aetherion_nemesis_violet_seraph.glb \
  demon/aetherion_nemesis_violet_seraph_purified.glb \
  demon/fallen_angel_demon_knight.glb \
  demon/nyxarion_nemesis_violet_eclipse.glb \
  demon/razghul_crimson_hornlord.glb

echo "=== ONDA F4 (Demonios 2/2 + Mortos-Vivos) ==="
"$SCRIPT_DIR/run_unirig_colab.sh" \
  demon/varkessa_infernal_demoness.glb \
  demon/void_nemesis_abyssal_angel.glb \
  undead/skeletal_lich_king.glb \
  undead/vampire_countess.glb \
  undead/vampire_lord.glb \
  undead/verdant_reaper_green_harbinger.glb

echo "🎉 TODOS OS 19 HUMANOIDES FINAIS CONCLUIDOS!"
