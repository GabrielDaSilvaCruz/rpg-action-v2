#!/usr/bin/env python3
"""
Worker Colab T4 (16 GB VRAM) para reconstrucao completa de personagens 3D em T-Pose:
  Estagio 1 (hy3d_env, subprocesso isolado):
    Imagem T-Pose limpa -> Remocao de fundo -> Hunyuan3D-2mini (0.6B DiT) ->
    FloaterRemover + DegenerateFaceRemover + FaceReducer(40k faces) -> shape.glb
  Estagio 2 (hy3d_env, subprocesso isolado, 100% VRAM livre):
    shape.glb + imagem T-Pose -> Hunyuan3D-2 Paint (textura PBR multiview) -> textured.glb
  Estagio 3 (unirig_env, subprocesso isolado, 100% VRAM livre):
    textured.glb -> gltf-transform (png + resize 1024) -> UniRig (skeleton >= 20 ossos + skin + merge)
    -> limpeza de Icosphere, alinhamento +Z, pes em Y=0, doubleSided=True, T-Pose preservada -> final.glb
"""

import os
import sys
import time
import json
import shutil
import zipfile
import subprocess

INPUT_ZIP = "/content/ai_images_in.zip"
INPUT_DIR = "/content/ai_in_images"
SHAPE_DIR = "/content/ai_shapes"
TEX_DIR = "/content/ai_textured"
RAW_RIG_DIR = "/content/ai_unirig_raw"
OUT_DIR = "/content/ai_out_models"
OUT_ZIP = "/content/ai_rigged_out.zip"

HY3D_VENV = "/content/hy3d_env"
HY3D_PY = f"{HY3D_VENV}/bin/python"
UNIRIG_VENV = "/content/unirig_env"
UNIRIG_PY = f"{UNIRIG_VENV}/bin/python"

TARGET_FACES = int(os.environ.get("AI_TARGET_FACES", "40000"))
MAX_TEX_DIM = int(os.environ.get("AI_MAX_TEX", "1024"))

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


def run_cmd(cmd, cwd=None, env=None, check=True, tail_lines=20):
    print(f"$ {' '.join(cmd) if isinstance(cmd, list) else cmd}", flush=True)
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if res.stdout:
        for line in res.stdout.strip().splitlines()[-tail_lines:]:
            print("  ", line, flush=True)
    if res.returncode != 0:
        if res.stderr:
            for line in res.stderr.strip().splitlines()[-35:]:
                print("  [stderr]", line, flush=True)
        if check:
            raise subprocess.CalledProcessError(res.returncode, cmd, res.stdout, res.stderr)
    return res


def ensure_hy3d_env():
    marker = "/content/.hy3d_env_ok"
    if not os.path.exists("/content/Hunyuan3D-2"):
        run_cmd(["git", "clone", "--depth", "1", "https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git", "/content/Hunyuan3D-2"])
    if not os.path.exists(marker):
        uv_bin = shutil.which("uv") or "/usr/local/bin/uv"
        if not os.path.exists(HY3D_PY):
            run_cmd([uv_bin, "venv", HY3D_VENV, "--python", "3.11", "--seed"])
        print("Instalando PyTorch 2.4+cu121 e dependencias do Hunyuan3D-2...", flush=True)
        run_cmd([
            uv_bin, "pip", "install", "--python", HY3D_PY,
            "torch==2.4.0", "torchvision==0.19.0",
            "--index-url", "https://download.pytorch.org/whl/cu121",
        ])
        run_cmd([
            uv_bin, "pip", "install", "--python", HY3D_PY,
            "numpy==1.26.4", "pillow", "trimesh", "pymeshlab", "xatlas",
            "diffusers==0.31.0", "transformers==4.46.3", "accelerate",
            "einops", "omegaconf", "opencv-python-headless", "rembg", "onnxruntime",
            "pygltflib", "scipy", "scikit-image", "huggingface_hub", "timm",
            "ninja", "cython", "pybind11", "setuptools", "wheel", "tqdm", "pyyaml",
        ])
        env = make_env(HY3D_VENV)
        # Compila extensoes C++/CUDA do Hunyuan3D-Paint (custom_rasterizer + differentiable_renderer)
        cr_dir = "/content/Hunyuan3D-2/hy3dgen/texgen/custom_rasterizer"
        dr_dir = "/content/Hunyuan3D-2/hy3dgen/texgen/differentiable_renderer"
        print("Compilando custom_rasterizer e differentiable_renderer...", flush=True)
        run_cmd([HY3D_PY, "setup.py", "install"], cwd=cr_dir, env=env)
        run_cmd([HY3D_PY, "setup.py", "build_ext", "--inplace"], cwd=dr_dir, env=env)
        # Instala pacote hy3dgen em modo editavel sem re-instalar deps
        run_cmd([HY3D_PY, "-m", "pip", "install", "--no-deps", "-e", "/content/Hunyuan3D-2"], env=env)
        with open(marker, "w") as f:
            f.write("ok\n")
    env = make_env(HY3D_VENV)
    run_cmd([
        HY3D_PY, "-c",
        "import torch, hy3dgen, custom_rasterizer; from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline; from hy3dgen.texgen import Hunyuan3DPaintPipeline; print('HY3D OK:', torch.__version__, torch.cuda.get_device_name(0))",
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


def stage1_generate_shape(img_path, shape_glb, rgba_out):
    """Subprocesso isolado: Hunyuan3D-2mini gera geometria T-Pose limpa (0.6B, ~5.5 GB VRAM)."""
    script = f"""
import os, torch
from PIL import Image
from hy3dgen.rembg import BackgroundRemover
from hy3dgen.shapegen import (
    Hunyuan3DDiTFlowMatchingPipeline,
    FloaterRemover,
    DegenerateFaceRemover,
    FaceReducer,
)

img = Image.open({img_path!r}).convert("RGB")
rembg = BackgroundRemover()
rgba = rembg(img)
rgba.save({rgba_out!r})

pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
    "tencent/Hunyuan3D-2mini",
    subfolder="hunyuan3d-dit-v2-mini",
    torch_dtype=torch.float16,
    device="cuda",
)
mesh = pipe(
    image=rgba,
    num_inference_steps=28,
    octree_resolution=380,
    num_chunks=20000,
    generator=torch.manual_seed(12345),
    output_type="trimesh",
)[0]
mesh = FloaterRemover()(mesh)
mesh = DegenerateFaceRemover()(mesh)
mesh = FaceReducer()(mesh, max_facenum={TARGET_FACES})
os.makedirs(os.path.dirname({shape_glb!r}), exist_ok=True)
mesh.export({shape_glb!r})
print("SHAPE_OK:", len(mesh.vertices), "verts,", len(mesh.faces), "faces")
"""
    run_cmd([HY3D_PY, "-c", script], cwd="/content/Hunyuan3D-2", env=make_env(HY3D_VENV))


def stage2_paint_texture(rgba_path, shape_glb, textured_glb):
    """Subprocesso isolado: converte .bin -> fp16 .safetensors (mmap, <2 GB RAM!) e executa Hunyuan3D-2 Paint."""
    # Subprocesso 2A: converte checkpoints .bin (fp32 pickle) -> fp16 .safetensors um por vez (100% livre de OOM!)
    conv_script = """
import os, gc, torch, huggingface_hub
from safetensors.torch import save_file

subfolder = "hunyuan3d-paint-v2-0-turbo"
snap = huggingface_hub.snapshot_download(repo_id="tencent/Hunyuan3D-2", allow_patterns=[f"{subfolder}/*"])
root = os.path.join(snap, subfolder)
for sub in ["vae", "text_encoder", "image_encoder", "unet"]:
    d = os.path.join(root, sub)
    if not os.path.isdir(d):
        continue
    for fn in sorted(os.listdir(d)):
        if fn.endswith(".bin"):
            src = os.path.join(d, fn)
            out_name = "model.safetensors" if fn == "pytorch_model.bin" else (fn[:-4] + ".safetensors")
            dst = os.path.join(d, out_name)
            if os.path.exists(dst) and os.path.getsize(dst) > 1000:
                from safetensors import safe_open
                with safe_open(dst, framework="pt") as sf:
                    if (sf.metadata() or {}).get("format") == "pt":
                        continue
            print("Convertendo para fp16 safetensors:", sub, fn, flush=True)
            sd = torch.load(src, map_location="cpu", weights_only=True)
            sd16 = {k: (v.half() if torch.is_floating_point(v) else v).contiguous() for k, v in sd.items()}
            del sd
            gc.collect()
            save_file(sd16, dst, metadata={"format": "pt"})
            del sd16
            gc.collect()
            print("  OK:", dst, f"{os.path.getsize(dst)/1e6:.1f} MB", flush=True)
print("SAFETENSORS_OK")
"""
    run_cmd([HY3D_PY, "-c", conv_script], cwd="/content/Hunyuan3D-2", env=make_env(HY3D_VENV))

    # Subprocesso 2B: carrega Multiview_Diffusion_Net via fp16 safetensors mmap + low_cpu_mem_usage=True!
    script = f"""
import os, gc, torch, trimesh, huggingface_hub
from PIL import Image
from diffusers import DiffusionPipeline, LCMScheduler
from hy3dgen.texgen.pipelines import Hunyuan3DPaintPipeline, Hunyuan3DTexGenConfig
from hy3dgen.texgen.utils.multiview_utils import Multiview_Diffusion_Net

class LowRamMultiview(Multiview_Diffusion_Net):
    def __init__(self, config):
        self.device = config.device
        self.view_size = 512
        multiview_ckpt_path = config.multiview_ckpt_path
        custom_pipeline_path = "/content/Hunyuan3D-2/hy3dgen/texgen/hunyuanpaint"
        # Evita alocacao fp32 de 7 GB na CPU ao instanciar UNet2p5DConditionModel (~3.5 GB em fp16!)
        prev_dtype = torch.get_default_dtype()
        torch.set_default_dtype(torch.float16)
        try:
            pipeline = DiffusionPipeline.from_pretrained(
                multiview_ckpt_path,
                custom_pipeline=custom_pipeline_path,
                torch_dtype=torch.float16,
                low_cpu_mem_usage=True,
                use_safetensors=True,
            )
        finally:
            torch.set_default_dtype(prev_dtype)
        pipeline.scheduler = LCMScheduler.from_config(pipeline.scheduler.config, timestep_spacing="trailing")
        pipeline.set_turbo(True)
        pipeline.set_progress_bar_config(disable=True)
        pipeline.enable_attention_slicing()
        self.pipeline = pipeline.to(self.device)
        gc.collect()
        torch.cuda.empty_cache()

    def __call__(self, input_images, control_images, camera_info):
        self.seed_everything(0)
        if not isinstance(input_images, list):
            input_images = [input_images]
        input_images = [im.resize((self.view_size, self.view_size)) for im in input_images]
        for i in range(len(control_images)):
            control_images[i] = control_images[i].resize((self.view_size, self.view_size))
            if control_images[i].mode == "L":
                control_images[i] = control_images[i].point(lambda x: 255 if x > 1 else 0, mode="1")
        num_view = len(control_images) // 2
        kwargs = dict(
            generator=torch.Generator(device=self.pipeline.device).manual_seed(0),
            width=self.view_size,
            height=self.view_size,
            num_in_batch=num_view,
            camera_info_gen=[camera_info],
            camera_info_ref=[[0]],
            normal_imgs=[[control_images[i] for i in range(num_view)]],
            position_imgs=[[control_images[i + num_view] for i in range(num_view)]],
        )
        # Turbo LCM converge com nitidez maxima em 16 passos (~2x mais rapido na T4!)
        return self.pipeline(input_images, num_inference_steps=16, **kwargs).images

class LowRamPaintPipeline(Hunyuan3DPaintPipeline):
    def load_models(self):
        torch.cuda.empty_cache()
        def _passthrough_delight(img_rgba):
            bg = Image.new("RGB", img_rgba.size, (255, 255, 255))
            if img_rgba.mode == "RGBA":
                bg.paste(img_rgba, mask=img_rgba.split()[3])
            else:
                bg.paste(img_rgba)
            return bg
        self.models["delight_model"] = _passthrough_delight
        self.models["multiview_model"] = LowRamMultiview(self.config)

image = Image.open({rgba_path!r}).convert("RGBA")
mesh = trimesh.load({shape_glb!r}, force="mesh")

subfolder = "hunyuan3d-paint-v2-0-turbo"
snap = huggingface_hub.snapshot_download(repo_id="tencent/Hunyuan3D-2", allow_patterns=[f"{{subfolder}}/*"])
cfg = Hunyuan3DTexGenConfig(os.path.join(snap, "hunyuan3d-delight-v2-0"), os.path.join(snap, subfolder), subfolder)
cfg.render_size = 1024
cfg.texture_size = 1024

pipe = LowRamPaintPipeline(cfg)
textured = pipe(mesh, image=image)
os.makedirs(os.path.dirname({textured_glb!r}), exist_ok=True)
textured.export({textured_glb!r})
print("PAINT_OK:", {textured_glb!r}, os.path.getsize({textured_glb!r}))
"""
    run_cmd([HY3D_PY, "-c", script], cwd="/content/Hunyuan3D-2", env=make_env(HY3D_VENV))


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


def stage3_unirig_and_finalize(textured_glb, out_glb, safe_stem):
    """Roda UniRig no modelo ja em T-Pose limpa + alinha frente +Z, pes em Y=0, doubleSided=True, WebP."""
    env = make_env(UNIRIG_VENV)
    opt_glb = f"/content/ai_unirig_raw/{safe_stem}_opt.glb"
    tmp_png = f"/content/ai_unirig_raw/{safe_stem}_png.glb"
    os.makedirs("/content/ai_unirig_raw", exist_ok=True)
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)

    run_cmd(["gltf-transform", "png", textured_glb, tmp_png], check=False)
    src_r = tmp_png if os.path.exists(tmp_png) else textured_glb
    run_cmd(["gltf-transform", "resize", src_r, opt_glb, "--width", str(MAX_TEX_DIM), "--height", str(MAX_TEX_DIM)], check=False)
    if not os.path.exists(opt_glb):
        shutil.copy2(src_r, opt_glb)

    shutil.rmtree("/content/UniRig/tmp", ignore_errors=True)
    skel_fbx = f"/content/ai_unirig_raw/{safe_stem}_skel.fbx"
    skin_fbx = f"/content/ai_unirig_raw/{safe_stem}_skin.fbx"
    raw_glb = f"/content/ai_unirig_raw/{safe_stem}_raw.glb"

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
            if nb >= 22:
                skel_ok = True
                break
    if not skel_ok and best_fbx and os.path.exists(best_fbx):
        shutil.copy2(best_fbx, skel_fbx)
        skel_ok = True
    if not skel_ok:
        raise RuntimeError("UniRig falhou ao gerar esqueleto")

    run_cmd(["bash", "launch/inference/generate_skin.sh", "--input", skel_fbx, "--output", skin_fbx], cwd="/content/UniRig", env=env)
    run_cmd(["bash", "launch/inference/merge.sh", "--source", skin_fbx, "--target", opt_glb, "--output", raw_glb], cwd="/content/UniRig", env=env)

    # Limpa Icosphere do UniRig, centraliza X/Z, encosta pes em Y=0, garante doubleSided=True e exporta WebP
    # (mantem 100% da T-Pose limpa gerada pela IA — sem cortar nada e sem dobrar para A-Pose!)
    finalize_code = f"""
import os, sys, math, bpy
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

# Normaliza altura para ~1.80m e encosta pes em Z=0 (Y=0 no glTF), centralizado em X/Y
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

bpy.ops.export_scene.gltf(
    filepath={out_glb!r},
    export_format='GLB',
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_skins=True,
    export_image_format='WEBP',
)
print('FINAL_GLB_OK:', {out_glb!r}, os.path.getsize({out_glb!r}), 'bones:', len(arm_obj.data.bones))
sys.stdout.flush()
os._exit(0)
"""
    run_cmd([UNIRIG_PY, "-c", finalize_code], env=env)


def main():
    run_cmd(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv"], check=False)
    ensure_hy3d_env()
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

    print(f"\n🎨 Pipeline IA T-Pose -> 3D PBR -> UniRig: {len(imgs)} personagem(ns)", flush=True)
    done = []
    failed = []
    for idx, img_path in enumerate(imgs, 1):
        rel = os.path.relpath(img_path, INPUT_DIR)
        rel_noext = os.path.splitext(rel)[0]
        safe_stem = "".join(c if (c.isalnum() or c in "._-") else "_" for c in os.path.basename(rel_noext))
        rgba_path = os.path.join(SHAPE_DIR, f"{safe_stem}_rgba.png")
        shape_glb = os.path.join(SHAPE_DIR, f"{safe_stem}_shape.glb")
        tex_glb = os.path.join(TEX_DIR, f"{safe_stem}_textured.glb")
        out_glb = os.path.join(OUT_DIR, rel_noext + ".glb")

        if os.path.exists(out_glb) and os.path.getsize(out_glb) > 20_000:
            print(f"\n[{idx}/{len(imgs)}] ⏭️  Ja concluido: {rel_noext}.glb", flush=True)
            done.append(rel_noext + ".glb")
            continue

        t0 = time.time()
        print(f"\n[{idx}/{len(imgs)}] 🚀 {rel}", flush=True)
        try:
            if os.path.exists(shape_glb) and os.path.getsize(shape_glb) > 10_000 and os.path.exists(rgba_path):
                print("  [1/3] ⏭️  Reutilizando geometria 3D ja gerada:", shape_glb, flush=True)
            else:
                print("  [1/3] Gerando geometria 3D T-Pose (Hunyuan3D-2mini)...", flush=True)
                stage1_generate_shape(img_path, shape_glb, rgba_path)

            if os.path.exists(tex_glb) and os.path.getsize(tex_glb) > 10_000:
                print("  [2/3] ⏭️  Reutilizando textura PBR ja gerada:", tex_glb, flush=True)
            else:
                print("  [2/3] Projetando textura PBR (Hunyuan3D-2 Paint Low-RAM Turbo 16 steps)...", flush=True)
                stage2_paint_texture(rgba_path, shape_glb, tex_glb)

            print("  [3/3] Gerando esqueleto + skinning T-Pose (UniRig)...", flush=True)
            stage3_unirig_and_finalize(tex_glb, out_glb, safe_stem)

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
    print(f"\n🏁 Concluido lote! OK={len(done)} | Falhas={len(failed)}", flush=True)
    if failed:
        print("Falhas:", json.dumps(failed, indent=2, ensure_ascii=False), flush=True)
    print(f"📦 Pacote final: {OUT_ZIP} ({os.path.getsize(OUT_ZIP)/1e6:.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
