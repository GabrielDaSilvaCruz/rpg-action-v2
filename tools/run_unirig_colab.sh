#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Batch UniRig (VAST AI / SIGGRAPH) via Google Colab CLI (GPU T4 / L4 / A100)
#
# Uso:
#   ./tools/run_unirig_colab.sh fallen_paladin.glb        # testa 1 modelo
#   ./tools/run_unirig_colab.sh --all                     # processa todos os 52!
#
# Variaveis opcionais:
#   COLAB_KEEP_SESSION=1        (nao fecha a sessao no fim; padrao: fecha)
#   COLAB_SESSION=unirig-batch   (nome da sessao Colab CLI)
#   COLAB_GPU=A100               (T4 | L4 | A100 — padrao: T4)
#   UNIRIG_TARGET_FACES=40000    (faces alvo apos decimate)
#   UNIRIG_HIGH_QUALITY=1        (proxy reduzido apenas para rig; saida usa malha/PBR originais)
#   UNIRIG_SOURCE_DIR=...        (pasta de origem; padrao: characters_backup_original)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CHARS_DIR="$(cd "$REPO_DIR/../rpg-objetos-3d/characters" && pwd)"
BACKUP_DIR="$(cd "$REPO_DIR/../rpg-objetos-3d" && pwd)/characters_backup_original"
TMP_DIR="/tmp/unirig_batch_local"
SESSION="${COLAB_SESSION:-unirig-batch}"
GPU="${COLAB_GPU:-T4}"

# Usa python3.12 do pipx venv do google-colab-cli se disponivel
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

if [[ $# -lt 1 ]]; then
  echo "Uso: $0 <nome_ou_caminho.glb ...> | --all"
  exit 1
fi

mkdir -p "$TMP_DIR"
IN_ZIP="$TMP_DIR/characters_in.zip"
OUT_ZIP="$TMP_DIR/characters_rigged.zip"
rm -f "$IN_ZIP" "$OUT_ZIP"

# 1. Backup de seguranca (apenas uma vez, nunca sobrescreve os originais!)
if [[ ! -d "$BACKUP_DIR" ]]; then
  echo "💾 Criando backup dos personagens originais em $BACKUP_DIR..."
  cp -a "$CHARS_DIR" "$BACKUP_DIR"
else
  echo "💾 Backup original preservado em $BACKUP_DIR"
fi

# 2. Empacota os .glb selecionados a partir do BACKUP ORIGINAL (evita re-cortar modelos ja processados!)
# UNIRIG_SOURCE_DIR permite usar os originais sem perdas (ex.: ../rpg-objetos-3d-backup-originais/characters).
SOURCE_DIR="${UNIRIG_SOURCE_DIR:-$BACKUP_DIR}"
echo "📦 Empacotando modelos originais de $SOURCE_DIR para envio..."
python3 - "$SOURCE_DIR" "$IN_ZIP" "$@" <<'PY'
import os, sys, zipfile

chars_dir = sys.argv[1]
out_zip = sys.argv[2]
args = sys.argv[3:]
skip_native = {
    "skeleton_dragon.glb",
    "minotaur_berserker.glb",
    "scourger_beast.glb",
    "cursed_skeleton_knight.glb",
}

all_glbs = []
for root, _, fnames in os.walk(chars_dir):
    for fn in sorted(fnames):
        if fn.lower().endswith(".glb") and not fn.startswith("."):
            all_glbs.append(os.path.join(root, fn))

if "--all" in args:
    selected = [p for p in all_glbs if os.path.basename(p) not in skip_native]
else:
    selected = []
    for a in args:
        matches = [p for p in all_glbs if a in os.path.relpath(p, chars_dir)]
        selected.extend(matches)
    selected = sorted(set(selected))

if not selected:
    print("Nenhum arquivo .glb correspondente encontrado!", file=sys.stderr)
    sys.exit(1)

with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
    for p in selected:
        rel = os.path.relpath(p, chars_dir)
        zf.write(p, rel)
print(f"✅ {len(selected)} modelo(s) empacotados ({os.path.getsize(out_zip)/1e6:.2f} MB)")
PY

close_other_sessions
trap close_own_session EXIT

# 3. Cria ou reutiliza sessao GPU no Colab
if ! run_colab sessions 2>&1 | grep -q "\[$SESSION\]"; then
  echo "🚀 Criando sessao Colab '$SESSION' com GPU $GPU..."
  if ! run_colab new -s "$SESSION" --gpu "$GPU"; then
    if [[ "$GPU" != "T4" ]]; then
      echo "⚠️  GPU $GPU indisponivel; tentando T4..."
      GPU="T4"
      run_colab new -s "$SESSION" --gpu T4
    else
      exit 1
    fi
  fi
else
  echo "♻️  Reutilizando sessao Colab '$SESSION'..."
fi

# 4. Envia ZIP + normalizador HQ (proxy para rig; malha/PBR originais na saida)
echo "⬆️  Enviando lote e normalizador para o Colab..."
run_colab upload -s "$SESSION" "$IN_ZIP" /content/characters_in.zip
run_colab upload -s "$SESSION" "$SCRIPT_DIR/unirig_normalize_humanoid.py" /content/unirig_normalize_humanoid.py

# 5. Executa o pipeline UniRig + Normalizacao na GPU do Colab (sem timeout)
echo "🦴 Executando UniRig por proxy + Normalizacao HQ na GPU do Colab ($GPU)..."
run_colab exec -s "$SESSION" --timeout 0 \
  --env "UNIRIG_TARGET_FACES=${UNIRIG_TARGET_FACES:-50000}" \
  --env "UNIRIG_MAX_TEX=${UNIRIG_MAX_TEX:-1024}" \
  --env "UNIRIG_HIGH_QUALITY=${UNIRIG_HIGH_QUALITY:-1}" \
  --env "UNIRIG_EXPORT_IMAGE_FORMAT=${UNIRIG_EXPORT_IMAGE_FORMAT:-AUTO}" \
  --env "UNIRIG_STRIP_WEAPONS=${UNIRIG_STRIP_WEAPONS:-1}" \
  --env "UNIRIG_STRIP_CAPES=${UNIRIG_STRIP_CAPES:-1}" \
  --env "UNIRIG_APOSE=${UNIRIG_APOSE:-1}" \
  -f "$SCRIPT_DIR/unirig_remote_worker.py"

# 6. Baixa os .glb riggados e aplica na pasta do catalogo
echo "⬇️  Baixando modelos riggados..."
run_colab download -s "$SESSION" /content/characters_rigged.zip "$OUT_ZIP"

echo "📂 Aplicando modelos HQ riggados em $CHARS_DIR..."
python3 - "$OUT_ZIP" "$CHARS_DIR" <<'PY'
import os, sys, zipfile

zip_path, dst_dir = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path, "r") as zf:
    members = [m for m in zf.namelist() if m.lower().endswith(".glb")]
    for m in members:
        target = os.path.normpath(os.path.join(dst_dir, m))
        if not target.startswith(os.path.normpath(dst_dir) + os.sep):
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(m) as src, open(target, "wb") as out:
            out.write(src.read())
        print(f"  ✅ Atualizado: {m} ({os.path.getsize(target)/1e6:.2f} MB)")
print(f"\n🎉 {len(members)} personagem(ns) atualizados! De F5 no jogo para testar.")
PY
