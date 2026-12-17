#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Imagem -> modelo 3D texturizado (PBR) com Microsoft TRELLIS.2-4B no Google Colab.
#
# Uso:
#   ./tools/run_trellis2_colab.sh <imagem> <destino.glb> [<imagem> <destino.glb> ...]
#
# Exemplo:
#   ./tools/run_trellis2_colab.sh ref/skaldreya_tpose.png female/skaldreya_shieldmaiden_barbarian.glb
#
# Use imagens de corpo inteiro, de frente, em T-Pose, com fundo limpo e boa luz:
# a pose da imagem vira a pose do modelo (e o rig depois nao precisa dobrar os bracos).
#
# Os GLBs saem em $TRELLIS2_OUT_DIR (padrao /tmp/trellis2_out), sem tocar no catalogo.
# Depois, para riggar mantendo a T-Pose:
#   UNIRIG_SOURCE_DIR=/tmp/trellis2_out UNIRIG_APOSE=0 UNIRIG_STRIP_WEAPONS=0 \
#     ./tools/run_unirig_colab.sh female/skaldreya_shieldmaiden_barbarian.glb
#
# Variaveis opcionais:
#   COLAB_KEEP_SESSION=1        (nao fecha a sessao no fim; padrao: fecha)
#   COLAB_SESSION=trellis2   COLAB_GPU=A100 (preferida; depois tenta A100/L4 sem repetir)
#   COLAB_GPU_ONLY=1         usa so a COLAB_GPU (sem cair para outra GPU)
#   COLAB_CLI_RETRIES=1      tentativas internas por GPU (padrao: 1, para falhar rapido)
#   TRELLIS2_FACES=300000    TRELLIS2_TEX=2048    TRELLIS2_SEED=42
#   TRELLIS2_PIPELINE=1536_cascade (512 | 1024 | 1024_cascade | 1536_cascade)  TRELLIS2_STEPS=0 (0 = padrao)  TRELLIS2_MAX_TOKENS=65536
#   HF_TOKEN=...             (repassado ao Colab se algum modelo do Hugging Face for restrito)
#   TRELLIS_VERSION=1        usa o TRELLIS v1 (TRELLIS-image-large, DINOv2 aberto, sem aprovacao da Meta);
#                            saida padrao /tmp/trellis1_out.  TRELLIS1_SIMPLIFY=0.9 (fracao de faces removidas)  TRELLIS1_STEPS=25
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="/tmp/trellis2_local"
TRELLIS_VERSION="${TRELLIS_VERSION:-2}"
OUT_DIR="${TRELLIS2_OUT_DIR:-/tmp/trellis${TRELLIS_VERSION}_out}"
SESSION="${COLAB_SESSION:-trellis2}"
GPU="${COLAB_GPU:-A100}"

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

# Sessoes Colab: fecha sessoes antigas antes de abrir/usar a nossa e fecha a nossa ao terminar
# (sucesso ou erro), para nao deixar GPU ociosa gastando cota. COLAB_KEEP_SESSION=1 mantem a
# sessao aberta (reaproveita o ambiente ja instalado numa proxima rodada).
close_other_sessions() {
  local s
  for s in $(run_colab sessions 2>/dev/null | grep ' | Hardware:' | sed -E 's/^\[([^]]+)\].*/\1/'); do
    if [[ "$s" != "$SESSION" ]]; then
      echo "🧹 Fechando sessao Colab ociosa '$s'..."
      run_colab stop -s "$s" >/dev/null 2>&1 || true
    fi
  done
}
close_own_session() {
  if [[ "${COLAB_KEEP_SESSION:-0}" != "1" ]]; then
    echo "🧹 Fechando sessao Colab '$SESSION'..."
    run_colab stop -s "$SESSION" >/dev/null 2>&1 || true
  fi
}

if [[ $# -lt 2 || $(( $# % 2 )) -ne 0 ]]; then
  echo "Uso: $0 <imagem> <destino.glb> [<imagem> <destino.glb> ...]"
  exit 1
fi

mkdir -p "$TMP_DIR" "$OUT_DIR"
IN_ZIP="$TMP_DIR/trellis2_in.zip"
OUT_ZIP="$TMP_DIR/trellis2_out.zip"
rm -f "$IN_ZIP" "$OUT_ZIP"

# 1. Empacota cada imagem com o nome do destino (female/x.glb -> female/x.png)
python3 - "$IN_ZIP" "$@" <<'PY'
import os, sys, zipfile
out_zip, pairs = sys.argv[1], sys.argv[2:]
with zipfile.ZipFile(out_zip, "w") as zf:
    for img, dst in zip(pairs[0::2], pairs[1::2]):
        if not os.path.isfile(img):
            sys.exit(f"Imagem nao encontrada: {img}")
        ext = os.path.splitext(img)[1].lower()
        name = os.path.splitext(dst.strip("/"))[0] + ext
        zf.write(img, name)
        print(f"  🖼️  {img} -> {name}")
PY

close_other_sessions
trap close_own_session EXIT

# 2. Sessao Colab: GPU mais forte liberada na conta (A100 -> L4; L4 tem 24 GB,
# o minimo oficial do TRELLIS.2). A lista e deduplicada para COLAB_GPU=A100 nao
# causar duas tentativas longas da mesma GPU.
if ! run_colab sessions 2>&1 | grep -q "\[$SESSION\]"; then
  created=""
  declare -A seen_gpus=()
  gpu_candidates=()
  fallback=(A100 L4); [[ "${COLAB_GPU_ONLY:-0}" == "1" ]] && fallback=()
  for g in "$GPU" "${fallback[@]}"; do
    [[ -n "${seen_gpus[$g]:-}" ]] && continue
    seen_gpus[$g]=1
    gpu_candidates+=("$g")
  done
  for g in "${gpu_candidates[@]}"; do
    echo "🚀 Criando sessao Colab '$SESSION' com GPU $g..."
    if COLAB_CLI_RETRIES="${COLAB_CLI_RETRIES:-1}" \
       COLAB_CLI_RETRY_BACKOFF="${COLAB_CLI_RETRY_BACKOFF:-3}" \
       run_colab new -s "$SESSION" --gpu "$g"; then
      created="$g"
      break
    fi
    echo "⚠️  $g indisponivel."
  done
  if [[ -z "$created" ]]; then
    echo "❌ O Colab recusou todas as GPUs compativeis (Service Unavailable/cota)."
    echo "   As imagens de entrada estao preservadas. Tente novamente mais tarde."
    exit 1
  fi
else
  echo "♻️  Reutilizando sessao Colab '$SESSION'..."
fi

# 3. Envia, gera e baixa
run_colab upload -s "$SESSION" "$IN_ZIP" /content/trellis2_in.zip
ENV_ARGS=(--env "TRELLIS2_FACES=${TRELLIS2_FACES:-300000}" --env "TRELLIS2_TEX=${TRELLIS2_TEX:-2048}" --env "TRELLIS2_SEED=${TRELLIS2_SEED:-42}" --env "TRELLIS2_PIPELINE=${TRELLIS2_PIPELINE:-1536_cascade}" --env "TRELLIS2_STEPS=${TRELLIS2_STEPS:-0}" --env "TRELLIS2_MAX_TOKENS=${TRELLIS2_MAX_TOKENS:-65536}"
  --env "TRELLIS_VERSION=$TRELLIS_VERSION" --env "TRELLIS1_SIMPLIFY=${TRELLIS1_SIMPLIFY:-0.9}" --env "TRELLIS1_STEPS=${TRELLIS1_STEPS:-25}")
if [[ -n "${HF_TOKEN:-}" ]]; then
  ENV_ARGS+=(--env "HF_TOKEN=$HF_TOKEN")
fi
echo "🎨 Executando TRELLIS v$TRELLIS_VERSION (a primeira vez instala e compila o ambiente, ~15-25 min)..."
run_colab exec -s "$SESSION" --timeout 0 "${ENV_ARGS[@]}" -f "$SCRIPT_DIR/trellis2_remote_worker.py"

echo "⬇️  Baixando GLBs..."
run_colab download -s "$SESSION" /content/trellis2_out.zip "$OUT_ZIP"
python3 - "$OUT_ZIP" "$OUT_DIR" <<'PY'
import os, sys, zipfile
zp, dst = sys.argv[1], sys.argv[2]
n = 0
with zipfile.ZipFile(zp) as zf:
    for m in zf.namelist():
        target = os.path.normpath(os.path.join(dst, m))
        if not m.lower().endswith(".glb") or not target.startswith(os.path.normpath(dst) + os.sep):
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(m) as s, open(target, "wb") as o:
            o.write(s.read())
        print(f"  ✅ {target} ({os.path.getsize(target)/1e6:.2f} MB)")
        n += 1
if n == 0:
    sys.exit("❌ Nenhum GLB gerado")
PY
