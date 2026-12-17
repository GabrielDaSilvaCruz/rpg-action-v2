#!/usr/bin/env python3
"""
Worker Colab: imagem de personagem (de preferencia em T-Pose, fundo limpo) -> GLB texturizado PBR
com o Microsoft TRELLIS.2-4B (https://github.com/microsoft/TRELLIS.2, licenca MIT).

Entrada: /content/trellis2_in.zip com imagens em <destino_relativo>.png/.jpg/.webp
         (ex.: female/skaldreya_shieldmaiden_barbarian.png)
Saida:   /content/trellis2_out.zip com <destino_relativo>.glb

Variaveis (passadas pelo run_trellis2_colab.sh):
  TRELLIS2_FACES   faces finais do GLB (padrao 300000)
  TRELLIS2_TEX     lado da textura PBR (padrao 2048)
  TRELLIS2_SEED    semente (padrao 42)
  HF_TOKEN         token Hugging Face, se algum modelo usado pelo pipeline for restrito
  TRELLIS_VERSION  2 (padrao, TRELLIS.2-4B; precisa de acesso ao DINOv3 restrito da Meta)
                   ou 1 (TRELLIS-image-large; usa DINOv2 aberto, nao precisa de aprovacao)
  TRELLIS1_SIMPLIFY  fracao de faces removidas no GLB do TRELLIS v1 (padrao 0.9)
  TRELLIS1_STEPS     passos de amostragem do TRELLIS v1 (padrao 25)

Requisitos do TRELLIS.2: GPU NVIDIA com >= 24 GB (verificado pelos autores em A100/H100),
PyTorch 2.6.0 + CUDA 12.4. O ambiente fica em /content/trellis2_env e e reaproveitado na sessao.
"""

import os
import shutil
import subprocess
import sys
import zipfile

IN_ZIP = "/content/trellis2_in.zip"
OUT_ZIP = "/content/trellis2_out.zip"
IN_DIR = "/content/trellis2_in"
OUT_DIR = "/content/trellis2_out"
REPO_DIR = "/content/TRELLIS.2"
EXT_DIR = "/content/trellis2_ext"
VENV_DIR = "/content/trellis2_env"
VENV_PY = f"{VENV_DIR}/bin/python"
MARKER = "/content/.trellis2_env_ok"
BASE_MARKER = "/content/.trellis_base_ok"
REPO1_DIR = "/content/TRELLIS"
MARKER1 = "/content/.trellis1_env_ok"
VERSION = os.environ.get("TRELLIS_VERSION", "2").strip()
SIMPLIFY1 = float(os.environ.get("TRELLIS1_SIMPLIFY", "0.9"))
STEPS1 = int(os.environ.get("TRELLIS1_STEPS", "25"))

FACES = int(os.environ.get("TRELLIS2_FACES", "300000"))
TEX = int(os.environ.get("TRELLIS2_TEX", "2048"))
SEED = int(os.environ.get("TRELLIS2_SEED", "42"))
PIPELINE = os.environ.get("TRELLIS2_PIPELINE", "1536_cascade").strip()
STEPS2 = int(os.environ.get("TRELLIS2_STEPS", "0"))  # 0 = padrao do modelo
MAX_TOKENS = int(os.environ.get("TRELLIS2_MAX_TOKENS", "65536"))
IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp")


def run_cmd(cmd, cwd=None, env=None, check=True):
    print(f"$ {' '.join(cmd)}", flush=True)
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    for line in (res.stdout or "").strip().splitlines()[-15:]:
        print("  ", line, flush=True)
    if res.returncode != 0 or "Traceback" in (res.stderr or ""):
        for line in (res.stderr or "").strip().splitlines()[-30:]:
            print("  [stderr]", line, flush=True)
    if check and res.returncode != 0:
        raise subprocess.CalledProcessError(res.returncode, cmd, res.stdout, res.stderr)
    return res


def gpu_arch():
    """Compute capability da GPU (ex.: 8.9 na L4, 8.0 na A100) para compilar so o necessario."""
    res = run_cmd(["nvidia-smi", "--query-gpu=name,memory.total,compute_cap", "--format=csv,noheader"], check=False)
    try:
        return res.stdout.strip().splitlines()[0].split(",")[-1].strip()
    except IndexError:
        return "8.0;8.6;8.9;9.0"


CUDA12_LIBS = ["cuda-nvcc", "cuda-cudart-dev", "cuda-cccl", "cuda-nvrtc-dev",
               "libcublas-dev", "libcusparse-dev", "libcusolver-dev", "libcurand-dev"]


def ensure_cuda12():
    """O PyTorch 2.6 do TRELLIS.2 e cu124: as extensoes precisam de um nvcc 12.x.

    Imagens recentes do Colab trazem CUDA 13, e o torch recusa compilar com major diferente
    (minor diferente so gera aviso). Usa um CUDA 12.x ja presente ou instala o 12.x mais novo
    do repositorio apt da NVIDIA (no Ubuntu 24.04 ele comeca no 12.5, nao ha 12.4).
    """
    import glob
    import re

    found = sorted(glob.glob("/usr/local/cuda-12.*/bin/nvcc"))
    if found:
        return os.path.dirname(os.path.dirname(found[-1]))
    ver = run_cmd(["bash", "-c", ". /etc/os-release && echo ${VERSION_ID//./}"], check=False).stdout.strip() or "2204"
    if not os.path.exists("/usr/share/keyrings/cuda-archive-keyring.gpg"):
        url = f"https://developer.download.nvidia.com/compute/cuda/repos/ubuntu{ver}/x86_64/cuda-keyring_1.1-1_all.deb"
        run_cmd(["wget", "-q", "-O", "/tmp/cuda-keyring.deb", url])
        run_cmd(["dpkg", "-i", "/tmp/cuda-keyring.deb"])
    run_cmd(["apt-get", "update", "-qq"])
    names = run_cmd(["apt-cache", "search", "--names-only", "^cuda-nvcc-12-[0-9]+$"], check=False).stdout
    minors = sorted({int(m) for m in re.findall(r"cuda-nvcc-12-(\d+)", names)})
    if not minors:
        raise RuntimeError("Nenhum cuda-nvcc-12-x no repositorio apt da NVIDIA")
    minor = minors[-1]
    print(f"🧰 Instalando CUDA 12.{minor} (nvcc + headers) para compilar as extensoes...", flush=True)
    run_cmd(["apt-get", "install", "-y", "-qq", "--no-install-recommends", *[f"{p}-12-{minor}" for p in CUDA12_LIBS]])
    home = f"/usr/local/cuda-12.{minor}"
    if not os.path.exists(f"{home}/bin/nvcc"):
        raise RuntimeError(f"nvcc 12.{minor} nao foi instalado")
    return home


def build_env():
    cuda_home = ensure_cuda12()
    env = os.environ.copy()
    env["PATH"] = f"{VENV_DIR}/bin:{cuda_home}/bin:" + env.get("PATH", "")
    env["VIRTUAL_ENV"] = VENV_DIR
    env["CUDA_HOME"] = cuda_home
    env["LD_LIBRARY_PATH"] = f"{cuda_home}/lib64:" + env.get("LD_LIBRARY_PATH", "")
    env["TORCH_CUDA_ARCH_LIST"] = gpu_arch()
    env["MAX_JOBS"] = env.get("MAX_JOBS", "8")
    env["PYTHONUNBUFFERED"] = "1"
    return env


def make_pip(env):
    uv = shutil.which("uv") or "/usr/local/bin/uv"
    if not os.path.exists(VENV_PY):
        run_cmd([uv, "venv", VENV_DIR, "--python", "3.10", "--seed"])

    def pip(*args):
        run_cmd([uv, "pip", "install", "--python", VENV_PY, *args], env=env)

    return pip


def ensure_base(env):
    """torch 2.6 cu124 + xformers + nvdiffrast + utils3d: comum ao TRELLIS v1 e ao TRELLIS.2."""
    if os.path.exists(BASE_MARKER) or os.path.exists(MARKER):
        return
    pip = make_pip(env)
    print("📦 Instalando PyTorch 2.6.0+cu124 (versao fixada pelo setup.sh do TRELLIS.2)...", flush=True)
    pip("torch==2.6.0", "torchvision==0.21.0", "--index-url", "https://download.pytorch.org/whl/cu124")
    # Atencao esparsa: xformers tem wheel pronto para torch 2.6 (flash-attn compilaria por ~1h).
    pip("xformers==0.0.29.post3", "--index-url", "https://download.pytorch.org/whl/cu124")
    pip(
        "imageio", "imageio-ffmpeg", "tqdm", "easydict", "opencv-python-headless", "ninja", "trimesh",
        "transformers>=4.56,<5", "pandas", "lpips", "zstandard", "kornia", "timm", "pillow", "huggingface_hub",
        "setuptools", "wheel",
    )
    pip("git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8")
    os.makedirs(EXT_DIR, exist_ok=True)
    dst = os.path.join(EXT_DIR, "nvdiffrast")
    if not os.path.exists(dst):
        run_cmd(["git", "clone", "-b", "v0.4.0", "https://github.com/NVlabs/nvdiffrast.git", dst])
    pip(dst, "--no-build-isolation")
    open(BASE_MARKER, "w").close()


def ensure_environment():
    env = build_env()
    if VERSION == "1":
        return ensure_environment_v1(env)
    if not os.path.exists(REPO_DIR):
        run_cmd(["git", "clone", "-b", "main", "--recursive", "https://github.com/microsoft/TRELLIS.2.git", REPO_DIR])
    if os.path.exists(MARKER):
        print("♻️  Ambiente TRELLIS.2 ja instalado nesta sessao.", flush=True)
        return env
    ensure_base(env)
    pip = make_pip(env)

    print("🔧 Compilando extensoes CUDA (nvdiffrec, CuMesh, FlexGEMM, o-voxel)...", flush=True)
    os.makedirs(EXT_DIR, exist_ok=True)
    sources = [
        ("nvdiffrec", ["git", "clone", "-b", "renderutils", "https://github.com/JeffreyXiang/nvdiffrec.git"]),
        ("CuMesh", ["git", "clone", "--recursive", "https://github.com/JeffreyXiang/CuMesh.git"]),
        ("FlexGEMM", ["git", "clone", "--recursive", "https://github.com/JeffreyXiang/FlexGEMM.git"]),
    ]
    # Marcador por extensao: se a execucao cair no meio, a proxima nao recompila o que ja terminou.
    for name, clone in sources:
        dst = os.path.join(EXT_DIR, name)
        step = f"/content/.trellis2_ext_{name}_ok"
        if os.path.exists(step):
            continue
        if not os.path.exists(dst):
            run_cmd(clone + [dst])
        pip(dst, "--no-build-isolation")
        open(step, "w").close()
    ovoxel = os.path.join(EXT_DIR, "o-voxel")
    if not os.path.exists(ovoxel):
        shutil.copytree(os.path.join(REPO_DIR, "o-voxel"), ovoxel)
    pip(ovoxel, "--no-build-isolation")

    open(MARKER, "w").close()
    return env


KAOLIN_STUB = '''
# Stub minimo: o FlexiCubes do TRELLIS v1 so usa kaolin.utils.testing.check_tensor (validacao).
def check_tensor(tensor, shape=None, dtype=None, device=None, throw=True):
    return True
'''


def ensure_environment_v1(env):
    """TRELLIS v1 (microsoft/TRELLIS-image-large): DINOv2 aberto via torch.hub, sem repo restrito."""
    if not os.path.exists(REPO1_DIR):
        run_cmd(["git", "clone", "--recursive", "https://github.com/microsoft/TRELLIS.git", REPO1_DIR])
    if os.path.exists(MARKER1):
        print("♻️  Ambiente TRELLIS v1 ja instalado nesta sessao.", flush=True)
        return env
    ensure_base(env)
    pip = make_pip(env)
    print("📦 Instalando dependencias do TRELLIS v1...", flush=True)
    pip(
        "pillow", "imageio", "imageio-ffmpeg", "tqdm", "easydict", "opencv-python-headless", "scipy", "ninja",
        "rembg", "onnxruntime", "trimesh", "open3d", "xatlas", "pyvista", "pymeshfix", "igraph", "transformers",
        "spconv-cu120",
    )
    res = run_cmd([uv_bin(), "pip", "install", "--python", VENV_PY, "kaolin",
                   "-f", "https://nvidia-kaolin.s3.us-east-2.amazonaws.com/torch-2.6.0_cu124.html"], env=env, check=False)
    if res.returncode != 0:
        print("⚠️  kaolin sem wheel para torch 2.6: usando stub de check_tensor.", flush=True)
        site = run_cmd([VENV_PY, "-c", "import sysconfig; print(sysconfig.get_paths()['purelib'])"]).stdout.strip()
        os.makedirs(os.path.join(site, "kaolin", "utils"), exist_ok=True)
        for f in ("kaolin/__init__.py", "kaolin/utils/__init__.py"):
            open(os.path.join(site, f), "w").close()
        with open(os.path.join(site, "kaolin", "utils", "testing.py"), "w") as fh:
            fh.write(KAOLIN_STUB)

    print("🔧 Compilando diff-gaussian-rasterization (mip-splatting) para o bake da textura...", flush=True)
    mip = os.path.join(EXT_DIR, "mip-splatting")
    if not os.path.exists(mip):
        run_cmd(["git", "clone", "https://github.com/autonomousvision/mip-splatting.git", mip])
    dgr = os.path.join(mip, "submodules", "diff-gaussian-rasterization")
    hdr = os.path.join(dgr, "cuda_rasterizer", "rasterizer_impl.h")
    txt = open(hdr).read()
    if "<cstdint>" not in txt:  # gcc 13 (Ubuntu 24.04) nao inclui cstdint implicitamente
        open(hdr, "w").write("#include <cstdint>\n" + txt)
    pip(dgr, "--no-build-isolation")

    open(MARKER1, "w").close()
    return env


def uv_bin():
    return shutil.which("uv") or "/usr/local/bin/uv"


INFER_CODE = r"""
import inspect, json, os, sys, traceback
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
os.environ.setdefault("ATTN_BACKEND", "xformers")
sys.path.insert(0, REPO_DIR)
from PIL import Image
import torch
from trellis2.pipelines import Trellis2ImageTo3DPipeline
from trellis2.modules import image_feature_extractor
import o_voxel
import transformers

# O checkpoint oficial do TRELLIS.2 aponta para o DINOv3 da Meta com acesso
# controlado. Sem HF_TOKEN, usa os mesmos pesos DINOv3-L/16 publicados pelo
# projeto timm no Hugging Face (licenca DINOv3), incluindo o QKV bias zerado
# para corresponder a implementacao original do transformers.
if not os.environ.get("HF_TOKEN"):
    import numpy as np
    import timm
    import torch.nn.functional as F
    from torchvision import transforms

    class OpenTimmDinoV3FeatureExtractor:
        def __init__(self, model_name: str, image_size=512):
            self.model_name = "timm/vit_large_patch16_dinov3_qkvb.lvd1689m"
            print(f"DINOv3 oficial restrito sem HF_TOKEN; usando {self.model_name}", flush=True)
            self.model = timm.create_model(
                f"hf_hub:{self.model_name}", pretrained=True, num_classes=0,
            )
            self.model.eval()
            self.image_size = image_size
            self.transform = transforms.Compose([
                transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
            ])

        def to(self, device):
            dtype = torch.bfloat16 if str(device).startswith("cuda") else torch.float32
            self.model.to(device=device, dtype=dtype)
            return self

        def cuda(self):
            # O checkpoint timm e distribuido em fp32. BF16 reduz pela metade a
            # VRAM/RAM durante a carga na L4 sem alterar a dimensao dos tokens.
            self.model.to(device="cuda", dtype=torch.bfloat16)
            return self

        def cpu(self):
            self.model.to(device="cpu", dtype=torch.float32)
            return self

        @torch.no_grad()
        def __call__(self, image):
            if isinstance(image, torch.Tensor):
                assert image.ndim == 4, "Image tensor should be batched (B, C, H, W)"
            elif isinstance(image, list):
                assert all(isinstance(i, Image.Image) for i in image)
                image = [i.resize((self.image_size, self.image_size), Image.LANCZOS) for i in image]
                image = [np.array(i.convert("RGB")).astype(np.float32) / 255 for i in image]
                image = torch.stack([torch.from_numpy(i).permute(2, 0, 1).float() for i in image])
            else:
                raise ValueError(f"Unsupported type of image: {type(image)}")
            image = self.transform(image).cuda()
            dtype = next(self.model.parameters()).dtype
            features = self.model.forward_features(image.to(dtype))
            if isinstance(features, dict):
                for key in ("x_prenorm", "x_norm_patchtokens", "last_hidden_state"):
                    if key in features:
                        features = features[key]
                        break
                else:
                    raise RuntimeError(f"Saida DINOv3 timm desconhecida: {features.keys()}")
            if features.ndim == 4:
                features = features.flatten(2).transpose(1, 2)
            if features.ndim != 3 or features.shape[-1] != 1024:
                raise RuntimeError(f"Saida DINOv3 timm invalida: {tuple(features.shape)}")
            return F.layer_norm(features, features.shape[-1:])

    image_feature_extractor.DinoV3FeatureExtractor = OpenTimmDinoV3FeatureExtractor

# O removedor de fundo padrao (briaai/RMBG-2.0) e restrito no Hugging Face. Usa o BiRefNet
# original (ZhengPeng7/BiRefNet, MIT, aberto), modelo base do RMBG-2.0.
_seg_from_pretrained = transformers.AutoModelForImageSegmentation.from_pretrained
def _open_rembg(name, *args, **kwargs):
    if str(name).startswith("briaai/RMBG"):
        name = "ZhengPeng7/BiRefNet"
        kwargs["trust_remote_code"] = True
    model = _seg_from_pretrained(name, *args, **kwargs)
    # O BiRefNet aberto pode vir em fp16: converte a entrada para o dtype dos pesos.
    _forward = model.forward
    def _forward_cast(x, *a, **k):
        dtype = next(model.parameters()).dtype
        return _forward(x.to(dtype) if hasattr(x, "to") else x, *a, **k)
    model.forward = _forward_cast
    return model
transformers.AutoModelForImageSegmentation.from_pretrained = _open_rembg

jobs = json.loads(JOBS)
pipe = Trellis2ImageTo3DPipeline.from_pretrained("microsoft/TRELLIS.2-4B")
pipe.cuda()
run_params = inspect.signature(pipe.run).parameters
print("TRELLIS.2 run() aceita:", ", ".join(run_params), flush=True)

failed = []
for src, dst in jobs:
    try:
        print(f"🎨 {os.path.basename(src)} -> {dst}", flush=True)
        image = Image.open(src)
        kwargs = {"seed": SEED} if "seed" in run_params else {}
        if PIPELINE and "pipeline_type" in run_params:
            kwargs["pipeline_type"] = PIPELINE
        if MAX_TOKENS and "max_num_tokens" in run_params:
            kwargs["max_num_tokens"] = MAX_TOKENS
        if STEPS2:
            for k in ("sparse_structure_sampler_params", "shape_slat_sampler_params", "tex_slat_sampler_params"):
                if k in run_params:
                    kwargs[k] = {"steps": STEPS2}
        print("   run kwargs:", kwargs, flush=True)
        mesh = pipe.run(image, **kwargs)[0]
        mesh.simplify(16777216)  # limite do nvdiffrast
        glb = o_voxel.postprocess.to_glb(
            vertices=mesh.vertices,
            faces=mesh.faces,
            attr_volume=mesh.attrs,
            coords=mesh.coords,
            attr_layout=mesh.layout,
            voxel_size=mesh.voxel_size,
            aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
            decimation_target=FACES,
            texture_size=TEX,
            remesh=True,
            remesh_band=1,
            remesh_project=0,
            verbose=True,
        )
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        glb.export(dst, extension_webp=True)
        print(f"  ✅ {dst} ({os.path.getsize(dst)/1e6:.2f} MB)", flush=True)
        del mesh, glb
        import gc; gc.collect()
        torch.cuda.empty_cache()
    except Exception:
        traceback.print_exc()
        failed.append(src)
print("FAILED:", json.dumps(failed), flush=True)
"""


INFER_CODE_V1 = r"""
import json, os, sys, traceback
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
os.environ.setdefault("ATTN_BACKEND", "xformers")
os.environ.setdefault("SPCONV_ALGO", "native")
sys.path.insert(0, REPO_DIR)
from PIL import Image
import torch
from trellis.pipelines import TrellisImageTo3DPipeline
from trellis.utils import postprocessing_utils

jobs = json.loads(JOBS)
pipe = TrellisImageTo3DPipeline.from_pretrained("microsoft/TRELLIS-image-large")
pipe.cuda()

failed = []
for src, dst in jobs:
    try:
        print(f"🎨 {os.path.basename(src)} -> {dst}", flush=True)
        image = Image.open(src)
        out = pipe.run(
            image,
            seed=SEED,
            formats=["gaussian", "mesh"],
            sparse_structure_sampler_params={"steps": STEPS, "cfg_strength": 7.5},
            slat_sampler_params={"steps": STEPS, "cfg_strength": 3.0},
        )
        glb = postprocessing_utils.to_glb(
            out["gaussian"][0], out["mesh"][0], simplify=SIMPLIFY, texture_size=TEX, verbose=True,
        )
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        glb.export(dst)
        print(f"  ✅ {dst} ({os.path.getsize(dst)/1e6:.2f} MB, {len(glb.faces):,} faces)", flush=True)
        torch.cuda.empty_cache()
    except Exception:
        traceback.print_exc()
        failed.append(src)
print("FAILED:", json.dumps(failed), flush=True)
"""


def main():
    if not os.path.exists(IN_ZIP):
        raise FileNotFoundError(IN_ZIP)
    for d in (IN_DIR, OUT_DIR):
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
    with zipfile.ZipFile(IN_ZIP) as zf:
        zf.extractall(IN_DIR)

    jobs = []
    for root, _, files in os.walk(IN_DIR):
        for fn in sorted(files):
            if fn.lower().endswith(IMAGE_EXTS):
                src = os.path.join(root, fn)
                rel = os.path.splitext(os.path.relpath(src, IN_DIR))[0] + ".glb"
                jobs.append((src, os.path.join(OUT_DIR, rel)))
    if not jobs:
        raise RuntimeError("Nenhuma imagem no zip de entrada")
    print(f"🖼️  TRELLIS v{VERSION} | {len(jobs)} imagem(ns) | faces={FACES:,} textura={TEX}px seed={SEED}", flush=True)

    env = ensure_environment()
    # Dependencias leves que entraram depois do ambiente base (BiRefNet aberto usa einops);
    # roda sempre, e rapido quando ja estao instaladas.
    # TRELLIS.2 usa a estrutura do DINOv3 do transformers 4.x (a 5.x mudou os atributos internos).
    make_pip(env)("einops", "kornia", "timm", "transformers>=4.56,<5")
    import json

    repo = REPO1_DIR if VERSION == "1" else REPO_DIR
    pipeline = PIPELINE
    try:
        mem = int(subprocess.run(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"],
                                 capture_output=True, text=True).stdout.split()[0])
    except Exception:
        mem = 0
    if pipeline == "1536_cascade" and 0 < mem < 40000:
        pipeline = "1024_cascade"  # GPUs < 40 GB (L4) caem ao carregar o 1536
        print(f"GPU com {mem} MiB: usando pipeline {pipeline}", flush=True)
    code = (
        f"REPO_DIR={repo!r}\nJOBS={json.dumps(json.dumps(jobs))}\nSEED={SEED}\nFACES={FACES}\nTEX={TEX}\nPIPELINE={pipeline!r}\nSTEPS2={STEPS2}\nMAX_TOKENS={MAX_TOKENS}\n"
        f"SIMPLIFY={SIMPLIFY1}\nSTEPS={STEPS1}\n"
        + (INFER_CODE_V1 if VERSION == "1" else INFER_CODE)
    )
    print(f"🚀 Iniciando inferencia TRELLIS v{VERSION} (log em tempo real)...", flush=True)
    res = subprocess.run([VENV_PY, "-c", code], cwd=repo, env=env)

    done = []
    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_STORED) as zf:
        for _, dst in jobs:
            if os.path.exists(dst):
                zf.write(dst, os.path.relpath(dst, OUT_DIR))
                done.append(dst)
    print(f"🏁 Gerados {len(done)}/{len(jobs)} | pacote {OUT_ZIP} ({os.path.getsize(OUT_ZIP)/1e6:.2f} MB)", flush=True)
    if not done:
        sys.exit(res.returncode or 1)


if __name__ == "__main__":
    main()
