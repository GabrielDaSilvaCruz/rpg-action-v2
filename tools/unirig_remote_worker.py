#!/usr/bin/env python3
"""
Worker remoto para rodar no Google Colab (GPU T4/L4/A100) via `colab exec`.
Usa `uv` + Python 3.11 isolado (/content/unirig_env) com wheels pre-compilados
(torch 2.4+cu121, spconv-cu121, torch_scatter, bpy==4.2, open3d) e shim SDPA
automatico para flash_attn em GPUs Turing (T4 SM 7.5).
"""

import os
import sys
import time
import shutil
import zipfile
import subprocess
import json

INPUT_ZIP = "/content/characters_in.zip"
INPUT_DIR = "/content/in_models"
UNCOMP_DIR = "/content/uncomp_models"
OPT_DIR = "/content/opt_models"
WORK_DIR = "/content/unirig_work"
OUT_DIR = "/content/out_models"
OUT_ZIP = "/content/characters_rigged.zip"
VENV_DIR = "/content/unirig_env"
VENV_PY = f"{VENV_DIR}/bin/python"
TARGET_FACES = int(os.environ.get("UNIRIG_TARGET_FACES", "40000"))
MAX_TEX_DIM = int(os.environ.get("UNIRIG_MAX_TEX", "1024"))
ENABLE_DECIMATE = os.environ.get("UNIRIG_DECIMATE", "1") != "0"

SKIP_RIG_NAMES = {
    "skeleton_dragon.glb",
    "minotaur_berserker.glb",
    "scourger_beast.glb",
    "cursed_skeleton_knight.glb",
}

FLASH_ATTN_SHIM_INIT = """
import torch
import torch.nn.functional as F

def flash_attn_varlen_qkvpacked_func(qkv, cu_seqlens, max_seqlen, dropout_p=0.0, softmax_scale=None, causal=False):
    # qkv: [total_n, 3, num_heads, head_dim]
    out = torch.empty((qkv.shape[0], qkv.shape[2], qkv.shape[3]), dtype=qkv.dtype, device=qkv.device)
    seqlens = cu_seqlens.tolist()
    for i in range(len(seqlens) - 1):
        s, e = seqlens[i], seqlens[i + 1]
        if e <= s:
            continue
        q = qkv[s:e, 0].transpose(0, 1).unsqueeze(0)
        k = qkv[s:e, 1].transpose(0, 1).unsqueeze(0)
        v = qkv[s:e, 2].transpose(0, 1).unsqueeze(0)
        o = F.scaled_dot_product_attention(q, k, v, dropout_p=0.0, is_causal=causal, scale=softmax_scale)
        out[s:e] = o.squeeze(0).transpose(0, 1)
    return out
"""

FLASH_ATTN_SHIM_MHA = """
import torch
from torch import nn
import torch.nn.functional as F

class MHA(nn.Module):
    def __init__(self, embed_dim, num_heads, cross_attn=False, bias=True, dropout=0.0, **kwargs):
        super().__init__()
        self.embed_dim = embed_dim
        self.num_heads = num_heads
        self.head_dim = embed_dim // num_heads
        self.cross_attn = cross_attn
        if cross_attn:
            self.Wq = nn.Linear(embed_dim, embed_dim, bias=bias)
            self.Wkv = nn.Linear(embed_dim, 2 * embed_dim, bias=bias)
        else:
            self.Wqkv = nn.Linear(embed_dim, 3 * embed_dim, bias=bias)
        self.out_proj = nn.Linear(embed_dim, embed_dim, bias=bias)

    def forward(self, x, x_kv=None, **kwargs):
        B, Sq, C = x.shape
        if self.cross_attn:
            if x_kv is None:
                x_kv = x
            Sk = x_kv.shape[1]
            q = self.Wq(x).view(B, Sq, self.num_heads, self.head_dim).transpose(1, 2)
            kv = self.Wkv(x_kv).view(B, Sk, 2, self.num_heads, self.head_dim)
            k = kv[:, :, 0].transpose(1, 2)
            v = kv[:, :, 1].transpose(1, 2)
        else:
            qkv = self.Wqkv(x).view(B, Sq, 3, self.num_heads, self.head_dim)
            q = qkv[:, :, 0].transpose(1, 2)
            k = qkv[:, :, 1].transpose(1, 2)
            v = qkv[:, :, 2].transpose(1, 2)
        out = F.scaled_dot_product_attention(q, k, v)
        out = out.transpose(1, 2).contiguous().view(B, Sq, C)
        return self.out_proj(out)
"""


def venv_env():
    env = os.environ.copy()
    env["PATH"] = f"{VENV_DIR}/bin:" + env.get("PATH", "")
    env["VIRTUAL_ENV"] = VENV_DIR
    env["PYTHONUNBUFFERED"] = "1"
    return env


def run_cmd(cmd, cwd=None, env=None, check=True):
    print(f"$ {' '.join(cmd) if isinstance(cmd, list) else cmd}", flush=True)
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if res.stdout:
        tail = res.stdout.strip().splitlines()[-12:]
        for line in tail:
            print("  ", line, flush=True)
    if res.returncode != 0:
        if res.stderr:
            for line in res.stderr.strip().splitlines()[-20:]:
                print("  [stderr]", line, flush=True)
        if check:
            raise subprocess.CalledProcessError(res.returncode, cmd, res.stdout, res.stderr)
    elif res.stderr and "Traceback" in res.stderr:
        for line in res.stderr.strip().splitlines()[-20:]:
            print("  [stderr]", line, flush=True)
    return res


def ensure_environment():
    run_cmd(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv"], check=False)

    if not os.path.exists("/content/UniRig"):
        run_cmd(["git", "clone", "--depth", "1", "https://github.com/VAST-AI-Research/UniRig.git", "/content/UniRig"])

    marker = "/content/.unirig_py311_ok"
    if not os.path.exists(marker):
        uv_bin = shutil.which("uv") or "/usr/local/bin/uv"
        if not os.path.exists(VENV_PY):
            run_cmd([uv_bin, "venv", VENV_DIR, "--python", "3.11", "--seed"])

        print("Instalando PyTorch 2.4.0+cu121 e wheels binarios do UniRig em Python 3.11...", flush=True)
        run_cmd(
            [
                uv_bin,
                "pip",
                "install",
                "--python",
                VENV_PY,
                "torch==2.4.0",
                "torchvision==0.19.0",
                "--index-url",
                "https://download.pytorch.org/whl/cu121",
            ]
        )
        run_cmd(
            [
                uv_bin,
                "pip",
                "install",
                "--python",
                VENV_PY,
                "spconv-cu121",
                "torch_scatter",
                "torch_cluster",
                "-f",
                "https://data.pyg.org/whl/torch-2.4.0+cu121.html",
            ]
        )
        run_cmd(
            [
                uv_bin,
                "pip",
                "install",
                "--python",
                VENV_PY,
                "numpy==1.26.4",
                "transformers==4.51.3",
                "python-box",
                "einops",
                "omegaconf",
                "pytorch_lightning",
                "lightning",
                "addict",
                "timm",
                "fast-simplification",
                "bpy==4.2.0",
                "trimesh",
                "open3d",
                "pyrender",
                "huggingface_hub",
                "wandb",
                "psutil",
                "scipy",
                "scikit-learn",
            ]
        )

        # Instala shim SDPA para flash_attn (necessario na T4 SM 7.5; tambem funciona em A100/L4)
        site_dir = f"{VENV_DIR}/lib/python3.11/site-packages/flash_attn"
        os.makedirs(f"{site_dir}/modules", exist_ok=True)
        with open(f"{site_dir}/__init__.py", "w") as f:
            f.write(FLASH_ATTN_SHIM_INIT)
        with open(f"{site_dir}/modules/__init__.py", "w") as f:
            f.write("")
        with open(f"{site_dir}/modules/mha.py", "w") as f:
            f.write(FLASH_ATTN_SHIM_MHA)

        # Garante que PTv3Object use attention padrao/SDPA se estiver em GPU < SM 8.0 (T4)
        ptv3_path = "/content/UniRig/src/model/pointcept/models/PTv3Object.py"
        if os.path.exists(ptv3_path):
            src = open(ptv3_path).read()
            if "enable_flash=True" in src:
                src = src.replace("enable_flash=True", "enable_flash=False")
                with open(ptv3_path, "w") as f:
                    f.write(src)

        with open(marker, "w") as f:
            f.write("ok\n")

    # Patches sempre aplicados (idempotentes) para rodar liso em T4 SM 7.5 sem flash_attn CUDA
    for cfg_path in [
        "/content/UniRig/configs/model/unirig_ar_350m_1024_81920_float32.yaml",
    ]:
        if os.path.exists(cfg_path):
            txt = open(cfg_path).read()
            if "flash_attention_2" in txt:
                with open(cfg_path, "w") as f:
                    f.write(txt.replace("flash_attention_2", "sdpa"))

    ptv3_path = "/content/UniRig/src/model/pointcept/models/PTv3Object.py"
    if os.path.exists(ptv3_path):
        src = open(ptv3_path).read()
        if "enable_flash=True" in src:
            with open(ptv3_path, "w") as f:
                f.write(src.replace("enable_flash=True", "enable_flash=False"))

    if shutil.which("gltf-transform") is None:
        run_cmd(["npm", "install", "-g", "@gltf-transform/cli"])

    # Teste rapido de imports no venv 3.11
    run_cmd(
        [
            VENV_PY,
            "-c",
            "import torch, bpy, spconv, torch_scatter, open3d, flash_attn; from flash_attn.modules.mha import MHA; print('ENV OK:', torch.__version__, 'CUDA:', torch.cuda.is_available(), 'GPU:', torch.cuda.get_device_name(0))",
        ],
        env=venv_env(),
    )


def read_glb_triangle_count(glb_path):
    import struct

    with open(glb_path, "rb") as f:
        header = f.read(20)
        if len(header) < 20 or header[:4] != b"glTF":
            return 0
        json_len = struct.unpack("<I", header[12:16])[0]
        meta = json.loads(f.read(json_len).decode("utf-8"))
    tris = 0
    accessors = meta.get("accessors") or []
    for mesh in meta.get("meshes") or []:
        for prim in mesh.get("primitives") or []:
            if "indices" in prim:
                tris += accessors[prim["indices"]]["count"] // 3
            elif "POSITION" in (prim.get("attributes") or {}):
                tris += accessors[prim["attributes"]["POSITION"]]["count"] // 3
    return tris


def prepare_and_optimize_glb(src_path, dst_path, target_faces):
    """
    Usa @gltf-transform/cli (meshoptimizer C++/WASM):
      1. copy -> decodifica Draco
      2. png -> converte EXT_texture_webp para PNG padrao (evita crash do bpy 4.2)
      3. resize -> limita texturas a MAX_TEX_DIM (economiza 75% de VRAM na MX350)
      4. weld + simplify -> reduz malhas de 1M+ para ~target_faces preservando UVs e PBR
    """
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    tmp1 = dst_path + ".step1_copy.glb"
    tmp2 = dst_path + ".step2_png.glb"
    tmp3 = dst_path + ".step3_resize.glb"
    tmp4 = dst_path + ".step4_weld.glb"

    try:
        r1 = subprocess.run(["gltf-transform", "copy", src_path, tmp1], capture_output=True, text=True)
        if r1.returncode != 0 or not os.path.exists(tmp1):
            shutil.copy2(src_path, tmp1)

        r2 = subprocess.run(["gltf-transform", "png", tmp1, tmp2], capture_output=True, text=True)
        if r2.returncode != 0 or not os.path.exists(tmp2):
            shutil.copy2(tmp1, tmp2)

        r3 = subprocess.run(
            ["gltf-transform", "resize", tmp2, tmp3, "--width", str(MAX_TEX_DIM), "--height", str(MAX_TEX_DIM)],
            capture_output=True,
            text=True,
        )
        if r3.returncode != 0 or not os.path.exists(tmp3):
            shutil.copy2(tmp2, tmp3)

        tris = read_glb_triangle_count(tmp3)
        print(f"    Malha: {tris:,} triangulos", end="", flush=True)

        if ENABLE_DECIMATE and tris > int(target_faces * 1.15):
            ratio = max(0.015, min(0.95, target_faces / float(tris)))
            r4 = subprocess.run(["gltf-transform", "weld", tmp3, tmp4], capture_output=True, text=True)
            weld_in = tmp4 if (r4.returncode == 0 and os.path.exists(tmp4)) else tmp3
            r5 = subprocess.run(
                [
                    "gltf-transform",
                    "simplify",
                    weld_in,
                    dst_path,
                    "--ratio",
                    f"{ratio:.4f}",
                    "--error",
                    "0.02",
                ],
                capture_output=True,
                text=True,
            )
            if r5.returncode != 0 or not os.path.exists(dst_path):
                shutil.copy2(weld_in, dst_path)
            new_tris = read_glb_triangle_count(dst_path)
            print(f" -> {new_tris:,} triangulos ({os.path.getsize(dst_path)/1e6:.2f} MB)", flush=True)
        else:
            shutil.copy2(tmp3, dst_path)
            print(f" -> mantido ({os.path.getsize(dst_path)/1e6:.2f} MB)", flush=True)
    finally:
        for p in [tmp1, tmp2, tmp3, tmp4]:
            if os.path.exists(p):
                os.remove(p)


def main():
    ensure_environment()
    env = venv_env()

    for d in [INPUT_DIR, UNCOMP_DIR, OPT_DIR, WORK_DIR, OUT_DIR]:
        os.makedirs(d, exist_ok=True)

    if not os.path.exists(INPUT_ZIP):
        raise FileNotFoundError(f"Arquivo nao encontrado: {INPUT_ZIP}")

    shutil.rmtree(INPUT_DIR, ignore_errors=True)
    os.makedirs(INPUT_DIR, exist_ok=True)
    with zipfile.ZipFile(INPUT_ZIP, "r") as zf:
        zf.extractall(INPUT_DIR)

    glb_files = []
    for root, _, fnames in os.walk(INPUT_DIR):
        for fn in sorted(fnames):
            if fn.lower().endswith(".glb") and not fn.startswith("."):
                glb_files.append(os.path.join(root, fn))

    print(f"\n📦 Lote com {len(glb_files)} arquivo(s) .glb", flush=True)
    report = {"succeeded": [], "skipped": [], "failed": []}

    for idx, src in enumerate(glb_files, 1):
        rel = os.path.relpath(src, INPUT_DIR)
        base_name = os.path.basename(rel)
        stem = os.path.splitext(base_name)[0]
        uncomp = os.path.join(UNCOMP_DIR, rel)
        opt = os.path.join(OPT_DIR, rel)
        out_glb = os.path.join(OUT_DIR, rel)
        os.makedirs(os.path.dirname(out_glb), exist_ok=True)

        if os.path.exists(out_glb) and os.path.getsize(out_glb) > 10_000:
            print(f"[{idx}/{len(glb_files)}] ⏭️  Ja pronto: {rel}", flush=True)
            report["succeeded"].append(rel)
            continue

        if base_name in SKIP_RIG_NAMES:
            print(f"[{idx}/{len(glb_files)}] ⏭️  Mantendo rig nativo: {rel}", flush=True)
            report["skipped"].append(rel)
            continue

        t0 = time.time()
        print(f"\n[{idx}/{len(glb_files)}] 🦴 Processando {rel} ({os.path.getsize(src)/1e6:.2f} MB)...", flush=True)
        try:
            prepare_and_optimize_glb(src, opt, TARGET_FACES)

            # Limpa cache npz temporario do UniRig entre arquivos para evitar reutilizar dados antigos
            shutil.rmtree("/content/UniRig/tmp", ignore_errors=True)

            skel_fbx = os.path.join(WORK_DIR, f"{stem}_skeleton.fbx")
            skin_fbx = os.path.join(WORK_DIR, f"{stem}_skin.fbx")

            run_cmd(
                ["bash", "launch/inference/generate_skeleton.sh", "--force_override", "true", "--input", opt, "--output", skel_fbx],
                cwd="/content/UniRig",
                env=env,
            )
            run_cmd(
                ["bash", "launch/inference/generate_skin.sh", "--input", skel_fbx, "--output", skin_fbx],
                cwd="/content/UniRig",
                env=env,
            )
            run_cmd(
                ["bash", "launch/inference/merge.sh", "--source", skin_fbx, "--target", opt, "--output", out_glb],
                cwd="/content/UniRig",
                env=env,
            )

            if os.path.exists(out_glb) and os.path.getsize(out_glb) > 10_000:
                dt = time.time() - t0
                print(
                    f"  ✅ OK em {dt:.1f}s: {rel} ({os.path.getsize(src)/1e6:.2f} MB -> {os.path.getsize(out_glb)/1e6:.2f} MB)",
                    flush=True,
                )
                report["succeeded"].append(rel)
            else:
                raise RuntimeError("Arquivo GLB final nao gerado")
        except Exception as exc:
            print(f"  ❌ ERRO em {rel}: {exc}", flush=True)
            report["failed"].append({"file": rel, "error": str(exc)})

    with open("/content/unirig_report.json", "w") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, _, fnames in os.walk(OUT_DIR):
            for fn in sorted(fnames):
                full = os.path.join(root, fn)
                arc = os.path.relpath(full, OUT_DIR)
                zf.write(full, arc)

    print(
        f"\n🏁 Concluido! OK={len(report['succeeded'])} | Ignorados={len(report['skipped'])} | Falhas={len(report['failed'])}",
        flush=True,
    )
    print(f"📦 Pacote final: {OUT_ZIP} ({os.path.getsize(OUT_ZIP)/1e6:.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
