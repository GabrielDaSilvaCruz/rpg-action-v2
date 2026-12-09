#!/usr/bin/env python3
"""
Worker Colab Pro A100/H100/L4 (40-80 GB VRAM + High-RAM) de QUALIDADE MAXIMA AAA:
  Estagio 1 (hy3d21_env, Hunyuan3D-2.1 FULL 3.3B DiT):
    Imagem T-Pose HD -> rembg -> Hunyuan3D-2.1 (3.3B, octree=512, 50 passos) ->
    malha limpa de 85.000 triangulos esculpidos (vs 40k no 2mini!) -> shape.glb
  Estagio 2 (hy3d21_env, Hunyuan3D-PaintPBR-v2-1 + RealESRGAN x4):
    shape.glb + imagem T-Pose -> PBR COMPLETO (BaseColor + Metallic + Roughness em 2048px,
    8 vistas em resolucao 768px!) -> textured_pbr.glb
  Estagio 3 (unirig_env, UniRig na A100):
    textured_pbr.glb -> preserva 100% dos mapas PBR 2048px (Albedo + MetallicRoughness + Normal) ->
    UniRig (skeleton + skin + merge) -> T-Pose limpa, frente +Z, pes em Y=0, doubleSided=True -> final.glb
"""

import os
import sys
import time
import json
import shutil
import zipfile
import subprocess

INPUT_ZIP = "/content/ai_pbr_in.zip"
INPUT_DIR = "/content/ai_pbr_in"
SHAPE_DIR = "/content/ai_pbr_shapes"
TEX_DIR = "/content/ai_pbr_textured"
RAW_RIG_DIR = "/content/ai_pbr_unirig_raw"
OUT_DIR = "/content/ai_pbr_out"
OUT_ZIP = "/content/ai_pbr_out.zip"

HY21_DIR = "/content/Hunyuan3D-2.1"
HY21_VENV = "/content/hy3d21_env"
HY21_PY = f"{HY21_VENV}/bin/python"

UNIRIG_VENV = "/content/unirig_env"
UNIRIG_PY = f"{UNIRIG_VENV}/bin/python"

TARGET_FACES = int(os.environ.get("AI_PBR_FACES", "85000"))
PAINT_VIEWS = int(os.environ.get("AI_PBR_VIEWS", "8"))
PAINT_RES = int(os.environ.get("AI_PBR_RES", "768"))
OCTREE_RES = int(os.environ.get("AI_PBR_OCTREE", "512"))
MAX_TEX_DIM = int(os.environ.get("AI_PBR_MAX_TEX", "2048"))

FLASH_ATTN_SHIM_INIT = """
import torch
import torch.nn.functional as F

def flash_attn_varlen_qkvpacked_func(qkv, cu_seqlens, max_seqlen, dropout_p=0.0, softmax_scale=None, causal=False):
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


def make_env(venv_dir):
    env = os.environ.copy()
    env["PATH"] = f"{venv_dir}/bin:" + env.get("PATH", "")
    env["VIRTUAL_ENV"] = venv_dir
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
    return env


def run_cmd(cmd, cwd=None, env=None, check=True, tail_lines=25):
    print(f"$ {' '.join(cmd) if isinstance(cmd, list) else cmd}", flush=True)
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if res.stdout:
        for line in res.stdout.strip().splitlines()[-tail_lines:]:
            print("  ", line, flush=True)
    if res.returncode != 0:
        if res.stderr:
            for line in res.stderr.strip().splitlines()[-40:]:
                print("  [stderr]", line, flush=True)
        if check:
            raise subprocess.CalledProcessError(res.returncode, cmd, res.stdout, res.stderr)
    return res


def ensure_hy21_env():
    marker = "/content/.hy3d21_env_ok"
    if not os.path.exists(HY21_DIR):
        run_cmd(["git", "clone", "--depth", "1", "https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1.git", HY21_DIR])
    if not os.path.exists(marker):
        uv_bin = shutil.which("uv") or "/usr/local/bin/uv"
        need_pip = not os.path.exists(HY21_PY)
        if need_pip:
            run_cmd([uv_bin, "venv", HY21_VENV, "--python", "3.10", "--seed"])
        env = make_env(HY21_VENV)
        env["TORCH_CUDA_ARCH_LIST"] = "8.0;8.6;8.9;9.0"
        if need_pip:
            print("Instalando PyTorch 2.5.1+cu124 e Hunyuan3D-2.1 FULL PBR na GPU Pro...", flush=True)
            run_cmd([
                uv_bin, "pip", "install", "--python", HY21_PY,
                "torch==2.5.1", "torchvision==0.20.1", "torchaudio==2.5.1",
                "--index-url", "https://download.pytorch.org/whl/cu124",
            ])
            req_src = os.path.join(HY21_DIR, "requirements.txt")
            req_clean = "/content/hy21_req_clean.txt"
            lines = []
            for ln in open(req_src):
                s = ln.strip()
                if not s or s.startswith("#"):
                    continue
                low = s.lower()
                if any(low.startswith(p) for p in ["torch==", "torchvision==", "torchaudio==", "bpy", "custom_rasterizer"]):
                    continue
                lines.append(s)
            with open(req_clean, "w") as f:
                f.write("\n".join(lines) + "\n")
            run_cmd([uv_bin, "pip", "install", "--python", HY21_PY, "-r", req_clean])
            run_cmd([uv_bin, "pip", "install", "--python", HY21_PY, "pymeshlab", "xatlas", "ninja", "cython", "pybind11", "setuptools", "wheel"])

        # Compila custom_rasterizer e DifferentiableRenderer do Hunyuan3D-2.1 (ignora check de minor version CUDA 13.0 vs 12.4)
        cr_dir = os.path.join(HY21_DIR, "hy3dpaint", "custom_rasterizer")
        dr_dir = os.path.join(HY21_DIR, "hy3dpaint", "DifferentiableRenderer")
        print("Compilando custom_rasterizer (Hunyuan3D-2.1)...", flush=True)
        run_cmd([
            HY21_PY, "-c",
            "import sys, torch.utils.cpp_extension as ce; ce._check_cuda_version=lambda *a,**k: None; sys.argv=['setup.py','install']; exec(compile(open('setup.py').read(),'setup.py','exec'))",
        ], cwd=cr_dir, env=env)
        print("Compilando DifferentiableRenderer (Hunyuan3D-2.1)...", flush=True)
        if os.path.exists(os.path.join(dr_dir, "compile_mesh_painter.sh")):
            run_cmd(["bash", "compile_mesh_painter.sh"], cwd=dr_dir, env=env, check=False)
        if os.path.exists(os.path.join(dr_dir, "setup.py")):
            run_cmd([
                HY21_PY, "-c",
                "import sys, torch.utils.cpp_extension as ce; ce._check_cuda_version=lambda *a,**k: None; sys.argv=['setup.py','build_ext','--inplace']; exec(compile(open('setup.py').read(),'setup.py','exec'))",
            ], cwd=dr_dir, env=env, check=False)

        # Baixa RealESRGAN_x4plus.pth para super-resolucao de textura PBR 2048px
        ckpt_dir = os.path.join(HY21_DIR, "hy3dpaint", "ckpt")
        os.makedirs(ckpt_dir, exist_ok=True)
        esrgan = os.path.join(ckpt_dir, "RealESRGAN_x4plus.pth")
        if not os.path.exists(esrgan) or os.path.getsize(esrgan) < 10_000_000:
            run_cmd([
                "wget", "-q", "-O", esrgan,
                "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth",
            ])

        with open(marker, "w") as f:
            f.write("ok\n")

    env = make_env(HY21_VENV)
    uv_bin = shutil.which("uv") or "/usr/local/bin/uv"
    # Garante pkg_resources (setuptools<81) necessario para lightning_fabric / realesrgan
    if run_cmd([HY21_PY, "-c", "import pkg_resources"], env=env, check=False).returncode != 0:
        run_cmd([uv_bin, "pip", "install", "--python", HY21_PY, "setuptools==75.8.0"])
    # Garante bpy (compativel com Python 3.10) para convert_obj_to_glb com canais PBR
    if run_cmd([HY21_PY, "-c", "import bpy"], env=env, check=False).returncode != 0:
        r_bpy = run_cmd([uv_bin, "pip", "install", "--python", HY21_PY, "bpy==4.0.0", "--extra-index-url", "https://download.blender.org/pypi/"], check=False)
        if r_bpy.returncode != 0:
            run_cmd([uv_bin, "pip", "install", "--python", HY21_PY, "bpy==3.6.0"])
    # Garante mesh_inpaint_processor compilado EXATAMENTE para o Python 3.10 do venv (evita usar python3.12 do sistema!)
    dr_dir = os.path.join(HY21_DIR, "hy3dpaint", "DifferentiableRenderer")
    if run_cmd([HY21_PY, "-c", f"import sys; sys.path.insert(0, {dr_dir!r}); import mesh_inpaint_processor"], env=env, check=False).returncode != 0:
        compile_py = f"""
import os, sys, sysconfig, subprocess, pybind11
inc = [f'-I{{pybind11.get_include()}}', f'-I{{sysconfig.get_path("include")}}']
ext = sysconfig.get_config_var('EXT_SUFFIX') or '.so'
out = os.path.join({dr_dir!r}, 'mesh_inpaint_processor' + ext)
src = os.path.join({dr_dir!r}, 'mesh_inpaint_processor.cpp')
cmd = ['c++', '-O3', '-Wall', '-shared', '-std=c++11', '-fPIC'] + inc + [src, '-o', out]
print('COMPILING:', ' '.join(cmd), flush=True)
subprocess.check_call(cmd)
print('COMPILED OK:', out, flush=True)
"""
        run_cmd([HY21_PY, "-c", compile_py], cwd=dr_dir, env=env)
    run_cmd([
        HY21_PY, "-c",
        f"import sys, torch; sys.path.insert(0, {HY21_DIR+'/hy3dshape'!r}); sys.path.insert(0, {HY21_DIR+'/hy3dpaint'!r}); "
        "from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline; "
        "from textureGenPipeline import Hunyuan3DPaintPipeline, Hunyuan3DPaintConfig; "
        "print('HY3D-2.1 PBR OK:', torch.__version__, torch.cuda.get_device_name(0), f'{torch.cuda.get_device_properties(0).total_memory/1e9:.1f}GB')",
    ], env=env)


def ensure_unirig_env():
    if not os.path.exists("/content/UniRig"):
        run_cmd(["git", "clone", "--depth", "1", "https://github.com/VAST-AI-Research/UniRig.git", "/content/UniRig"])
    marker = "/content/.unirig_py311_ok"
    if not os.path.exists(marker):
        uv_bin = shutil.which("uv") or "/usr/local/bin/uv"
        if not os.path.exists(UNIRIG_PY):
            run_cmd([uv_bin, "venv", UNIRIG_VENV, "--python", "3.11", "--seed"])
        print("Instalando UniRig em Python 3.11...", flush=True)
        run_cmd([
            uv_bin, "pip", "install", "--python", UNIRIG_PY,
            "torch==2.4.0", "torchvision==0.19.0",
            "--index-url", "https://download.pytorch.org/whl/cu121",
        ])
        run_cmd([
            uv_bin, "pip", "install", "--python", UNIRIG_PY,
            "spconv-cu121", "torch_scatter", "torch_cluster",
            "-f", "https://data.pyg.org/whl/torch-2.4.0+cu121.html",
        ])
        run_cmd([
            uv_bin, "pip", "install", "--python", UNIRIG_PY,
            "numpy==1.26.4", "transformers==4.51.3", "python-box", "einops",
            "omegaconf", "pytorch_lightning", "lightning", "addict", "timm",
            "fast-simplification", "bpy==4.2.0", "trimesh", "open3d", "pyrender",
            "huggingface_hub", "wandb", "psutil", "scipy", "scikit-learn",
        ])
        site_dir = f"{UNIRIG_VENV}/lib/python3.11/site-packages/flash_attn"
        os.makedirs(f"{site_dir}/modules", exist_ok=True)
        with open(f"{site_dir}/__init__.py", "w") as f:
            f.write(FLASH_ATTN_SHIM_INIT)
        with open(f"{site_dir}/modules/__init__.py", "w") as f:
            f.write("")
        with open(f"{site_dir}/modules/mha.py", "w") as f:
            f.write(FLASH_ATTN_SHIM_MHA)
        with open(marker, "w") as f:
            f.write("ok\n")

    for cfg_path in ["/content/UniRig/configs/model/unirig_ar_350m_1024_81920_float32.yaml"]:
        if os.path.exists(cfg_path):
            txt = open(cfg_path).read()
            if "flash_attention_2" in txt:
                with open(cfg_path, "w") as f:
                    f.write(txt.replace("flash_attention_2", "sdpa"))
    ptv3 = "/content/UniRig/src/model/pointcept/models/PTv3Object.py"
    if os.path.exists(ptv3):
        txt = open(ptv3).read()
        if "enable_flash=True" in txt:
            with open(ptv3, "w") as f:
                f.write(txt.replace("enable_flash=True", "enable_flash=False"))
    if shutil.which("gltf-transform") is None:
        run_cmd(["npm", "install", "-g", "@gltf-transform/cli"])


def stage1_shape_21(img_path, shape_glb, rgba_out):
    """Hunyuan3D-2.1 FULL 3.3B DiT em octree=512 + reducao limpa para 85.000 faces esculpidas."""
    script = f"""
import os, sys, torch, pymeshlab, trimesh
from PIL import Image

sys.path.insert(0, {HY21_DIR + '/hy3dshape'!r})
from hy3dshape.rembg import BackgroundRemover
from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline

raw_tmp = {shape_glb!r} + ".raw.glb"
os.makedirs(os.path.dirname({shape_glb!r}), exist_ok=True)
if not (os.path.exists(raw_tmp) and os.path.getsize(raw_tmp) > 50_000):
    img = Image.open({img_path!r}).convert("RGB")
    rgba = BackgroundRemover()(img)
    os.makedirs(os.path.dirname({rgba_out!r}), exist_ok=True)
    rgba.save({rgba_out!r})

    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2.1")
    try:
        mesh = pipe(
            image=rgba,
            num_inference_steps=50,
            octree_resolution={OCTREE_RES},
            num_chunks=20000,
            generator=torch.manual_seed(12345),
            output_type="trimesh",
        )[0]
    except TypeError:
        mesh = pipe(image=rgba)[0]
    mesh.export(raw_tmp)

# Limpeza de floaters + decimacao preservando arestas/silhueta em {TARGET_FACES} faces
ms = pymeshlab.MeshSet()
ms.load_new_mesh(raw_tmp)
try:
    ms.meshing_remove_connected_component_by_diameter()
except Exception:
    pass
try:
    ms.meshing_remove_duplicate_faces()
    ms.meshing_remove_null_faces()
except Exception:
    pass
cur_f = ms.current_mesh().face_number()
print("RAW_SHAPE_FACES:", cur_f, flush=True)
if cur_f > {TARGET_FACES}:
    ms.meshing_decimation_quadric_edge_collapse(
        targetfacenum={TARGET_FACES},
        preserveboundary=True,
        preservenormal=True,
        preservetopology=True,
    )
cm = ms.current_mesh()
m_out = trimesh.Trimesh(vertices=cm.vertex_matrix(), faces=cm.face_matrix(), process=False)
m_out.export({shape_glb!r})
if os.path.exists(raw_tmp):
    os.remove(raw_tmp)
print("SHAPE_21_OK:", len(m_out.vertices), "verts,", len(m_out.faces), "faces")
"""
    run_cmd([HY21_PY, "-c", script], cwd=HY21_DIR, env=make_env(HY21_VENV))


def stage2_paint_pbr_21(rgba_path, shape_glb, textured_glb):
    """Hunyuan3D-2.1 FULL PBR Paint (Albedo + Metallic + Roughness + RealESRGAN x4 em 2048px!)."""
    script = f"""
import os, sys, shutil
sys.path.insert(0, {HY21_DIR + '/hy3dshape'!r})
sys.path.insert(0, {HY21_DIR + '/hy3dpaint'!r})

try:
    from torchvision_fix import apply_fix
    apply_fix()
except Exception:
    pass

from textureGenPipeline import Hunyuan3DPaintPipeline, Hunyuan3DPaintConfig

conf = Hunyuan3DPaintConfig({PAINT_VIEWS}, {PAINT_RES})
conf.realesrgan_ckpt_path = os.path.join({HY21_DIR!r}, "hy3dpaint", "ckpt", "RealESRGAN_x4plus.pth")
conf.multiview_cfg_path = os.path.join({HY21_DIR!r}, "hy3dpaint", "cfgs", "hunyuan-paint-pbr.yaml")
conf.custom_pipeline = os.path.join({HY21_DIR!r}, "hy3dpaint", "hunyuanpaintpbr")

pipe = Hunyuan3DPaintPipeline(conf)
os.makedirs(os.path.dirname({textured_glb!r}), exist_ok=True)
out_path = pipe(
    mesh_path={shape_glb!r},
    image_path={rgba_path!r},
    output_mesh_path={textured_glb!r},
)
# Algumas versoes salvam em .glb ou retornam caminho alternativo; garante textured_glb
if isinstance(out_path, str) and os.path.exists(out_path) and os.path.abspath(out_path) != os.path.abspath({textured_glb!r}):
    shutil.copy2(out_path, {textured_glb!r})
if not os.path.exists({textured_glb!r}):
    cand = os.path.splitext({textured_glb!r})[0] + ".glb"
    if os.path.exists(cand):
        shutil.copy2(cand, {textured_glb!r})
print("PAINT_PBR_21_OK:", {textured_glb!r}, os.path.getsize({textured_glb!r}))
"""
    run_cmd([HY21_PY, "-c", script], cwd=HY21_DIR, env=make_env(HY21_VENV))


def count_fbx_bones(fbx_path, env):
    code = f"""
import os, sys, bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath={fbx_path!r})
arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
print('BONES:', len(arm.data.bones) if arm else 0, flush=True)
sys.stdout.flush()
os._exit(0)
"""
    r = run_cmd([UNIRIG_PY, "-c", code], env=env, check=False, tail_lines=5)
    for line in (r.stdout or "").splitlines():
        if line.strip().startswith("BONES:"):
            try:
                return int(line.strip().split(":", 1)[1].strip())
            except ValueError:
                pass
    return 0


def stage3_unirig_preserve_pbr(textured_glb, out_glb, safe_stem):
    """Roda UniRig preservando 100% dos mapas PBR 2048px (BaseColor + MetallicRoughness + Normal)."""
    env = make_env(UNIRIG_VENV)
    opt_glb = f"/content/ai_pbr_unirig_raw/{safe_stem}_opt.glb"
    tmp_png = f"/content/ai_pbr_unirig_raw/{safe_stem}_png.glb"
    os.makedirs("/content/ai_pbr_unirig_raw", exist_ok=True)
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)

    # Garante texturas em PNG 2048px (sem reduzir para 1024!) para bpy 4.2 importar todos os canais PBR limpos
    run_cmd(["gltf-transform", "png", textured_glb, tmp_png], check=False)
    src_r = tmp_png if os.path.exists(tmp_png) else textured_glb
    run_cmd(["gltf-transform", "resize", src_r, opt_glb, "--width", str(MAX_TEX_DIM), "--height", str(MAX_TEX_DIM)], check=False)
    if not os.path.exists(opt_glb):
        shutil.copy2(src_r, opt_glb)

    shutil.rmtree("/content/UniRig/tmp", ignore_errors=True)
    skel_fbx = f"/content/ai_pbr_unirig_raw/{safe_stem}_skel.fbx"
    skin_fbx = f"/content/ai_pbr_unirig_raw/{safe_stem}_skin.fbx"
    raw_glb = f"/content/ai_pbr_unirig_raw/{safe_stem}_raw.glb"

    skel_ok = False
    best_fbx, best_bones = None, 0
    for seed in [12345, 42, 777, 2025, 999]:
        if os.path.exists(skel_fbx):
            os.remove(skel_fbx)
        run_cmd([
            "bash", "launch/inference/generate_skeleton.sh",
            "--force_override", "true", "--seed", str(seed),
            "--input", opt_glb, "--output", skel_fbx,
        ], cwd="/content/UniRig", env=env, check=False)
        if os.path.exists(skel_fbx) and os.path.getsize(skel_fbx) > 5000:
            nb = count_fbx_bones(skel_fbx, env)
            print(f"    🦴 Seed {seed}: {nb} ossos gerados", flush=True)
            if nb > best_bones:
                best_bones = nb
                best_fbx = skel_fbx + ".best.fbx"
                shutil.copy2(skel_fbx, best_fbx)
            if nb >= 24:
                skel_ok = True
                break
    if not skel_ok and best_fbx and os.path.exists(best_fbx):
        shutil.copy2(best_fbx, skel_fbx)
        skel_ok = True
    if not skel_ok:
        raise RuntimeError("UniRig falhou ao gerar esqueleto")

    run_cmd(["bash", "launch/inference/generate_skin.sh", "--input", skel_fbx, "--output", skin_fbx], cwd="/content/UniRig", env=env)
    run_cmd(["bash", "launch/inference/merge.sh", "--source", skin_fbx, "--target", opt_glb, "--output", raw_glb], cwd="/content/UniRig", env=env)

    # Finaliza preservando 100% dos canais PBR (BaseColor + MetallicRoughness + Normal) em alta qualidade!
    finalize_code = f"""
import os, sys, bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath={raw_glb!r})

for obj in list(bpy.context.scene.objects):
    if obj.type == 'MESH' and (obj.name.startswith('Icosphere') or len(obj.vertex_groups) == 0):
        bpy.data.objects.remove(obj, do_unlink=True)

arm_obj = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
mesh_objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mesh_obj = max(mesh_objs, key=lambda o: len(o.data.vertices))

for mat in mesh_obj.data.materials:
    if mat:
        mat.use_backface_culling = False

bpy.context.view_layer.update()
wverts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
min_z = min(v.z for v in wverts)
max_z = max(v.z for v in wverts)
H = max(1e-4, max_z - min_z)
scale_f = 1.80 / H
root_objs = [o for o in bpy.context.scene.objects if o.parent is None]
for r in root_objs:
    r.scale = (r.scale[0] * scale_f, r.scale[1] * scale_f, r.scale[2] * scale_f)
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for r in root_objs:
    r.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
bpy.context.view_layer.update()

wverts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
min_z = min(v.z for v in wverts)
cx = 0.5 * (min(v.x for v in wverts) + max(v.x for v in wverts))
cy = 0.5 * (min(v.y for v in wverts) + max(v.y for v in wverts))
shift = Vector((-cx, -cy, -min_z))
arm_obj.location += shift
if mesh_obj.parent is None:
    mesh_obj.location += shift
bpy.context.view_layer.update()

# Exporta com WebP qualidade 95% preservando todos os mapas PBR 2048px (Albedo + MetallicRoughness + Normal)
bpy.ops.export_scene.gltf(
    filepath={out_glb!r},
    export_format='GLB',
    export_texcoords=True,
    export_normals=True,
    export_tangents=True,
    export_materials='EXPORT',
    export_skins=True,
    export_image_format='WEBP',
    export_image_quality=95,
)
print('FINAL_A100_PBR_OK:', {out_glb!r}, os.path.getsize({out_glb!r}), 'bones:', len(arm_obj.data.bones), 'verts:', len(mesh_obj.data.vertices), 'polys:', len(mesh_obj.data.polygons))
sys.stdout.flush()
os._exit(0)
"""
    run_cmd([UNIRIG_PY, "-c", finalize_code], env=env)


def main():
    run_cmd(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv"], check=False)
    ensure_hy21_env()
    ensure_unirig_env()

    for d in [INPUT_DIR, SHAPE_DIR, TEX_DIR, RAW_RIG_DIR, OUT_DIR]:
        os.makedirs(d, exist_ok=True)

    shutil.rmtree(INPUT_DIR, ignore_errors=True)
    os.makedirs(INPUT_DIR, exist_ok=True)
    with zipfile.ZipFile(INPUT_ZIP, "r") as zf:
        zf.extractall(INPUT_DIR)

    imgs = []
    for root, _, fnames in os.walk(INPUT_DIR):
        for fn in sorted(fnames):
            if fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) and not fn.startswith("."):
                imgs.append(os.path.join(root, fn))

    print(f"\n💎 Pipeline Colab Pro A100 — Hunyuan3D-2.1 FULL PBR (3.3B + Metallic/Roughness 2K) + UniRig: {len(imgs)} modelo(s)", flush=True)
    done, failed = [], []
    for idx, img_path in enumerate(imgs, 1):
        rel = os.path.relpath(img_path, INPUT_DIR)
        rel_noext = os.path.splitext(rel)[0]
        safe_stem = "".join(c if (c.isalnum() or c in "._-") else "_" for c in os.path.basename(rel_noext))
        rgba_path = os.path.join(SHAPE_DIR, f"{safe_stem}_rgba.png")
        shape_glb = os.path.join(SHAPE_DIR, f"{safe_stem}_shape.glb")
        tex_glb = os.path.join(TEX_DIR, f"{safe_stem}_textured_pbr.glb")
        out_glb = os.path.join(OUT_DIR, rel_noext + ".glb")

        if os.path.exists(out_glb) and os.path.getsize(out_glb) > 50_000:
            print(f"\n[{idx}/{len(imgs)}] ⏭️  Ja concluido Full PBR 2K: {rel_noext}.glb", flush=True)
            done.append(rel_noext + ".glb")
            continue

        t0 = time.time()
        print(f"\n[{idx}/{len(imgs)}] 💎 {rel}", flush=True)
        try:
            if not (os.path.exists(shape_glb) and os.path.getsize(shape_glb) > 20_000 and os.path.exists(rgba_path)):
                print(f"  [1/3] Gerando geometria 3D HD (Hunyuan3D-2.1 3.3B, octree={OCTREE_RES}, {TARGET_FACES:,} faces)...", flush=True)
                stage1_shape_21(img_path, shape_glb, rgba_path)
            else:
                print("  [1/3] ⏭️  Reutilizando geometria 3D HD:", shape_glb, flush=True)

            if not (os.path.exists(tex_glb) and os.path.getsize(tex_glb) > 20_000):
                print(f"  [2/3] Gerando textura PBR COMPLETA (Albedo + Metallic + Roughness, {PAINT_VIEWS} vistas @{PAINT_RES}px + RealESRGAN 2K)...", flush=True)
                stage2_paint_pbr_21(rgba_path, shape_glb, tex_glb)
            else:
                print("  [2/3] ⏭️  Reutilizando textura PBR:", tex_glb, flush=True)

            print("  [3/3] Gerando esqueleto + skinning UniRig preservando 100% PBR 2K...", flush=True)
            stage3_unirig_preserve_pbr(tex_glb, out_glb, safe_stem)

            dt = time.time() - t0
            print(f"  ✅ Concluido em {dt:.1f}s: {rel_noext}.glb ({os.path.getsize(out_glb)/1e6:.2f} MB)", flush=True)
            done.append(rel_noext + ".glb")
        except Exception as exc:
            print(f"  ❌ ERRO em {rel}: {exc}", flush=True)
            failed.append({"file": rel, "error": str(exc)})

    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel_glb in done:
            full = os.path.join(OUT_DIR, rel_glb)
            if os.path.exists(full):
                zf.write(full, rel_glb)
    print(f"\n🏁 Concluido! OK={len(done)} | Falhas={len(failed)}", flush=True)
    if failed:
        print("Falhas:", json.dumps(failed, indent=2, ensure_ascii=False), flush=True)
    print(f"📦 Pacote final: {OUT_ZIP} ({os.path.getsize(OUT_ZIP)/1e6:.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
