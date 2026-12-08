#!/usr/bin/env python3
"""
Converte em lote no Colab (usando bpy 4.2 do unirig_env, ~2s por modelo) os personagens
ja limpos e riggados pelo UniRig de A-Pose para T-Pose horizontal limpa (90°),
preservando 100% da malha, texturas PBR, ossos e pesos neurais do UniRig!
"""

import os
import sys
import math
import zipfile
import shutil
import subprocess

IN_ZIP = "/content/tpose_repose_in.zip"
IN_DIR = "/content/tpose_repose_in"
OUT_DIR = "/content/tpose_repose_out"
OUT_ZIP = "/content/tpose_repose_out.zip"
UNIRIG_PY = "/content/unirig_env/bin/python"

REPOSE_ONE = """
import os, sys, math, bpy
from mathutils import Vector, Quaternion

sys.path.insert(0, "/content")
from unirig_normalize_humanoid import map_unirig_armature

src, dst = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not arm_obj or not mesh_objs:
    shutil.copy2(src, dst)
    os._exit(0)

mesh_obj = max(mesh_objs, key=lambda o: len(o.data.vertices))
rig_info = map_unirig_armature(arm_obj)
if rig_info:
    mapped = rig_info["mapped"]
    U, F, L = rig_info["U"], rig_info["F"], rig_info["L"]
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
    bpy.context.view_layer.update()

    def aim_bone(bname, cname, tgt_dir, blend=0.92, max_deg=75.0):
        if not bname or not cname:
            return
        pb = arm_obj.pose.bones.get(bname)
        cb = arm_obj.pose.bones.get(cname)
        if not pb or not cb:
            return
        p0 = arm_obj.matrix_world @ pb.head
        p1 = arm_obj.matrix_world @ cb.head
        cur = p1 - p0
        if cur.length < 1e-5:
            return
        cur.normalize()
        tgt = tgt_dir.normalized()
        rot_w = cur.rotation_difference(tgt)
        if rot_w.angle < 0.02:
            return
        ang = min(rot_w.angle * blend, math.radians(max_deg))
        rot_w = Quaternion(rot_w.axis, ang)
        bwq = (arm_obj.matrix_world @ pb.matrix).to_quaternion()
        dloc = bwq.inverted() @ rot_w @ bwq
        pb.rotation_quaternion = (pb.rotation_quaternion @ dloc).normalized()
        bpy.context.view_layer.update()

    # T-Pose horizontal limpa (~84° para fora, pernas retas para baixo)
    rad = math.radians(84.0)
    t_left = (L * math.sin(rad) - U * math.cos(rad)).normalized()
    t_right = (-L * math.sin(rad) - U * math.cos(rad)).normalized()
    down = (-U).normalized()

    aim_bone(mapped.get("uarmL"), mapped.get("foreL"), t_left, blend=0.95, max_deg=80.0)
    aim_bone(mapped.get("foreL"), mapped.get("handL"), t_left, blend=0.90, max_deg=60.0)
    aim_bone(mapped.get("uarmR"), mapped.get("foreR"), t_right, blend=0.95, max_deg=80.0)
    aim_bone(mapped.get("foreR"), mapped.get("handR"), t_right, blend=0.90, max_deg=60.0)
    aim_bone(mapped.get("thighL"), mapped.get("shinL"), down, blend=0.70, max_deg=25.0)
    aim_bone(mapped.get("shinL"), mapped.get("footL"), down, blend=0.70, max_deg=25.0)
    aim_bone(mapped.get("thighR"), mapped.get("shinR"), down, blend=0.70, max_deg=25.0)
    aim_bone(mapped.get("shinR"), mapped.get("footR"), down, blend=0.70, max_deg=25.0)

    bpy.ops.object.mode_set(mode="OBJECT")
    for m_obj in mesh_objs:
        bpy.context.view_layer.objects.active = m_obj
        mod = next((m for m in m_obj.modifiers if m.type == "ARMATURE"), None)
        if mod:
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for m_obj in mesh_objs:
        new_mod = m_obj.modifiers.new(name="Armature", type="ARMATURE")
        new_mod.object = arm_obj
        for mat in m_obj.data.materials:
            if mat:
                mat.use_backface_culling = False

    # Re-encosta pes em Z=0
    bpy.context.view_layer.update()
    wverts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
    if wverts:
        min_z = min(v.z for v in wverts)
        cx = 0.5 * (min(v.x for v in wverts) + max(v.x for v in wverts))
        cy = 0.5 * (min(v.y for v in wverts) + max(v.y for v in wverts))
        shift = Vector((-cx, -cy, -min_z))
        arm_obj.location += shift
        if mesh_obj.parent is None:
            mesh_obj.location += shift
        bpy.context.view_layer.update()

os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_skins=True,
    export_image_format="WEBP",
)
print("  ✅ T-Pose:", os.path.basename(dst), f"{os.path.getsize(dst)/1e6:.2f} MB", flush=True)
sys.stdout.flush()
os._exit(0)
"""


def main():
    shutil.rmtree(IN_DIR, ignore_errors=True)
    shutil.rmtree(OUT_DIR, ignore_errors=True)
    os.makedirs(IN_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    with zipfile.ZipFile(IN_ZIP, "r") as zf:
        zf.extractall(IN_DIR)

    worker_py = "/content/_repose_one.py"
    with open(worker_py, "w") as f:
        f.write(REPOSE_ONE)

    glbs = []
    for r, _, fs in os.walk(IN_DIR):
        for fn in sorted(fs):
            if fn.lower().endswith(".glb"):
                glbs.append(os.path.join(r, fn))

    print(f"Convertendo {len(glbs)} modelos limpos para T-Pose horizontal...", flush=True)
    env = os.environ.copy()
    env["PATH"] = "/content/unirig_env/bin:" + env.get("PATH", "")
    done = []
    for i, src in enumerate(glbs, 1):
        rel = os.path.relpath(src, IN_DIR)
        dst = os.path.join(OUT_DIR, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        # Pula png/resize previo para evitar crash do bpy 4.2 com webp
        tmp_png = src + ".png.glb"
        subprocess.run(["gltf-transform", "png", src, tmp_png], capture_output=True)
        in_f = tmp_png if os.path.exists(tmp_png) else src
        print(f"[{i}/{len(glbs)}] {rel}", flush=True)
        r = subprocess.run([UNIRIG_PY, worker_py, in_f, dst], env=env, capture_output=True, text=True)
        if r.returncode != 0 or not os.path.exists(dst) or os.path.getsize(dst) < 10_000:
            print(f"  ⚠️ Fallback original em {rel}", flush=True)
            shutil.copy2(src, dst)
        else:
            for line in r.stdout.strip().splitlines()[-3:]:
                print(" ", line, flush=True)
        if os.path.exists(tmp_png):
            os.remove(tmp_png)
        done.append(rel)

    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in done:
            zf.write(os.path.join(OUT_DIR, rel), rel)
    print(f"🏁 Concluido! {len(done)} modelos em {OUT_ZIP} ({os.path.getsize(OUT_ZIP)/1e6:.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
