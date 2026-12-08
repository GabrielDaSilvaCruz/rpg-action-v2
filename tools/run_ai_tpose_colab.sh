#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   ./tools/run_ai_tpose_colab.sh <pasta_ou_imagem> <destino_relativo_ou_dir> [--apply]
# Exemplo piloto (salva em /tmp/ai_tpose_pilot_out sem sobrescrever o catalogo ainda):
#   ./tools/run_ai_tpose_colab.sh /path/to/pilot_draevyra_tpose.jpg female/draevyra_scarlet_oathblade

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="/tmp/ai_tpose_colab_local"
SESSION="${COLAB_SESSION:-unirig-batch}"
GPU="${COLAB_GPU:-T4}"

COLAB_PY="/usr/bin/python3.12"
COLAB_BIN="$HOME/.local/bin/colab"
COLAB_SITE="$HOME/.local/share/pipx/venvs/google-colab-cli/lib/python3.12/site-packages"

run_colab() {
  if [[ -x "$COLAB_PY" && -d "$COLAB_SITE" ]]; then
    PYTHONPATH="$COLAB_SITE" "$COLAB_PY" "$COLAB_BIN" "$@"
  else
    colab "$@"
  fi
}

SRC_INPUT="$1"
REL_TARGET="${2:-}"
OUT_DIR="${3:-/tmp/ai_tpose_pilot_out}"

mkdir -p "$TMP_DIR" "$OUT_DIR"
IN_ZIP="$TMP_DIR/ai_images_in.zip"
OUT_ZIP="$TMP_DIR/ai_rigged_out.zip"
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
  echo "🚀 Criando sessao Colab '$SESSION' com GPU $GPU..."
  run_colab new -s "$SESSION" --gpu "$GPU"
else
  echo "♻️  Reutilizando sessao Colab '$SESSION'..."
fi

echo "⬆️  Enviando imagem T-Pose para o Colab..."
run_colab upload -s "$SESSION" "$IN_ZIP" /content/ai_images_in.zip

echo "🎨 Executando Hunyuan3D-2mini + Paint + UniRig na GPU ($GPU)..."
run_colab exec -s "$SESSION" --timeout 0 \
  --env "AI_TARGET_FACES=${AI_TARGET_FACES:-40000}" \
  --env "AI_MAX_TEX=${AI_MAX_TEX:-1024}" \
  -f "$SCRIPT_DIR/ai_tpose_remote_worker.py"

echo "⬇️  Baixando GLB reconstruido e riggado..."
run_colab download -s "$SESSION" /content/ai_rigged_out.zip "$OUT_ZIP"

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
            print(f"  ✅ Extraido: {target} ({os.path.getsize(target)/1e6:.2f} MB)")
PY
