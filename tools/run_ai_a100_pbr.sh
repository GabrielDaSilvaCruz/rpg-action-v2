#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   ./tools/run_ai_a100_pbr.sh <imagem_ou_dir> <destino_relativo_se_arquivo> <pasta_saida>

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="/tmp/ai_a100_pbr_local"
SESSION="${COLAB_SESSION:-unirig-a100}"
GPU="${COLAB_GPU:-A100}"

COLAB_PY="/usr/bin/python3.12"
COLAB_BIN="$HOME/.local/bin/colab"
COLAB_SITE="$HOME/.local/share/pipx/venvs/google-colab-cli/lib/python3.12/site-packages"

run_colab() {
  PYTHONPATH="$COLAB_SITE" "$COLAB_PY" "$COLAB_BIN" "$@"
}

SRC_INPUT="$1"
REL_TARGET="${2:-}"
OUT_DIR="${3:-/tmp/ai_a100_pbr_out}"

mkdir -p "$TMP_DIR" "$OUT_DIR"
IN_ZIP="$TMP_DIR/ai_pbr_in.zip"
OUT_ZIP="$TMP_DIR/ai_pbr_out.zip"
rm -f "$IN_ZIP" "$OUT_ZIP"

python3 - "$SRC_INPUT" "$REL_TARGET" "$IN_ZIP" <<'PY'
import os, sys, zipfile
src, rel_target, out_zip = sys.argv[1], sys.argv[2], sys.argv[3]
with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
    if os.path.isfile(src):
        ext = os.path.splitext(src)[1].lower() or ".png"
        arc = (rel_target + ext) if rel_target else os.path.basename(src)
        zf.write(src, arc)
        print(f"📦 Empacotado: {arc}")
    elif os.path.isdir(src):
        cnt = 0
        for r, _, fs in os.walk(src):
            for fn in sorted(fs):
                if fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                    full = os.path.join(r, fn)
                    zf.write(full, os.path.relpath(full, src))
                    cnt += 1
        print(f"📦 Empacotadas {cnt} imagens de {src}")
    else:
        raise FileNotFoundError(src)
PY

if ! run_colab sessions 2>&1 | grep -q "\[$SESSION\]"; then
  echo "🚀 Criando sessao Colab Pro '$SESSION' (tentando A100 -> H100 -> L4)..."
  if run_colab new -s "$SESSION" --gpu A100; then
    GPU="A100"
  elif run_colab new -s "$SESSION" --gpu A100 --high-mem; then
    GPU="A100-HM"
  elif run_colab new -s "$SESSION" --gpu H100; then
    GPU="H100"
  else
    echo "⚠️  A100/H100 indisponiveis no momento; usando L4 (24 GB VRAM)..."
    GPU="L4"
    run_colab new -s "$SESSION" --gpu L4
  fi
else
  echo "♻️  Reutilizando sessao Colab Pro '$SESSION'..."
fi

echo "⬆️  Enviando imagem(ns) T-Pose HD para o Colab Pro ($GPU)..."
run_colab upload -s "$SESSION" "$IN_ZIP" /content/ai_pbr_in.zip

echo "💎 Executando Hunyuan3D-2.1 FULL PBR (3.3B + Metallic/Roughness 2K) + UniRig na $GPU..."
run_colab exec -s "$SESSION" --timeout 0 \
  --env "AI_PBR_FACES=${AI_PBR_FACES:-85000}" \
  --env "AI_PBR_VIEWS=${AI_PBR_VIEWS:-8}" \
  --env "AI_PBR_RES=${AI_PBR_RES:-768}" \
  --env "AI_PBR_OCTREE=${AI_PBR_OCTREE:-512}" \
  --env "AI_PBR_MAX_TEX=${AI_PBR_MAX_TEX:-2048}" \
  -f "$SCRIPT_DIR/ai_tpose_a100_pbr_worker.py"

echo "⬇️  Baixando GLB Full PBR 2K..."
run_colab download -s "$SESSION" /content/ai_pbr_out.zip "$OUT_ZIP"

python3 - "$OUT_ZIP" "$OUT_DIR" <<'PY'
import os, sys, zipfile
zp, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zp, "r") as zf:
    for m in zf.namelist():
        if m.lower().endswith(".glb"):
            target = os.path.join(dst, m)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with zf.open(m) as src, open(target, "wb") as out:
                out.write(src.read())
            print(f"  ✅ Extraido Full PBR: {target} ({os.path.getsize(target)/1e6:.2f} MB)")
PY
