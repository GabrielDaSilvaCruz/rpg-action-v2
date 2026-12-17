#!/usr/bin/env python3
"""
Normalizador automatico de personagens humanoides riggados pelo UniRig (Blender bpy):
  1. Remove objetos auxiliares sem skin (ex.: Icosphere do UniRig).
  2. Alinha o modelo para frente (+Z no glTF / -Y no Blender) usando rotY do catalogo.
  3. Mapeia automaticamente os ossos do esqueleto UniRig (pelvis, coluna, cabeca, bracos, maos, pernas).
  4. Remove cirurgicamente armas fundidas (espadas, machados, cajados, escudos) e capas atras das costas,
     usando os pesos neurais do UniRig + capsulas anatomicas ao redor dos ossos + poda de ilhas flutuantes.
  5. Re-posiciona os membros em uma A-Pose simetrica limpa (estilo Mixamo/AccuRIG) e aplica como nova
     Rest Pose (facilita qualquer animacao de andar/correr/atacar e equipar armas na mao!).
  6. Em modo HQ, transfere o rig do proxy para a malha/PBR originais e exporta sem perdas.
"""

import os
import sys
import math
import json
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion


def map_unirig_armature(arm_obj):
    """Mapeia os ossos do UniRig (bone_0..N) por topologia 3D no espaco mundial do Blender (Z=up, -Y=frente, +X=esquerda)."""
    bones = list(arm_obj.data.bones)
    if len(bones) < 8:
        return None

    # No Blender apos alinhar frente para -Y (glTF +Z):
    #   U = (0, 0, 1)  (cima)
    #   F = (0, -1, 0) (frente)
    #   L = U x F = (1, 0, 0) (esquerda do personagem)
    U = Vector((0.0, 0.0, 1.0))
    F = Vector((0.0, -1.0, 0.0))
    L = Vector((1.0, 0.0, 0.0))

    pos = {}
    tail = {}
    children = {b.name: [] for b in bones}
    for b in bones:
        pos[b.name] = arm_obj.matrix_world @ b.head_local
        tail[b.name] = arm_obj.matrix_world @ b.tail_local
        if b.parent:
            children[b.parent.name].append(b.name)

    zs = [p.z for p in pos.values()]
    h_min, h_max = min(zs), max(zs)
    H = max(1e-4, h_max - h_min)
    ac = sum(p.dot(L) for p in pos.values()) / len(pos)
    cc = sum(p.dot(F) for p in pos.values()) / len(pos)

    def norm_xyz(name):
        p = pos[name]
        return ((p.dot(L) - ac) / H, (p.dot(U) - h_min) / H, (p.dot(F) - cc) / H)

    def subtree(name):
        out = [name]
        for c in children.get(name, []):
            out.extend(subtree(c))
        return out

    def bounds(name):
        st = subtree(name)
        xs = [norm_xyz(n)[0] for n in st]
        ys = [norm_xyz(n)[1] for n in st]
        return min(xs), max(xs), min(ys), max(ys), len(st)

    # 1. Pelvis
    pelvis = None
    best_score = -1e9
    for b in bones:
        x, y, _ = norm_xyz(b.name)
        if abs(x) > 0.14 or y < 0.28 or y > 0.72:
            continue
        _, _, min_y, max_y, _ = bounds(b.name)
        if min_y > 0.25 or max_y < 0.65:
            continue
        sc = (2.0 if len(children[b.name]) >= 3 else 1.0) - abs(y - 0.56) * 3.0 - abs(x) * 4.0
        if sc > best_score:
            best_score = sc
            pelvis = b.name
    if not pelvis:
        return None

    used = {pelvis}
    mapped = {"pelvis": pelvis}

    # 2. Legs (tenta filhos diretos da pelvis; se nao achar 2 pernas, desce 1 nivel e fallback por subarvore inferior)
    leg_cands = []
    for ch in children[pelvis]:
        _, _, min_y, max_y, _ = bounds(ch)
        if min_y < 0.25 and max_y < 0.76:
            leg_cands.append(ch)
    if len(leg_cands) < 2:
        for ch in children[pelvis]:
            if norm_xyz(ch)[1] <= norm_xyz(pelvis)[1] + 0.06:
                for gch in children[ch]:
                    _, _, min_y, max_y, _ = bounds(gch)
                    if min_y < 0.25 and max_y < 0.76 and gch not in leg_cands:
                        leg_cands.append(gch)
    if len(leg_cands) < 2:
        for b in bones:
            if b.name == pelvis or b.name in leg_cands:
                continue
            bx, by, _ = norm_xyz(b.name)
            _, _, min_y, max_y, st_len = bounds(b.name)
            if 0.28 < by < 0.64 and abs(bx) > 0.03 and min_y < 0.22 and max_y < 0.72 and st_len >= 2:
                # Evita escolher filho de outro candidato ja presente
                if not b.parent or b.parent.name not in leg_cands:
                    leg_cands.append(b.name)

    def follow_down(start):
        chain = [start]
        cur = start
        while children[cur] and len(chain) < 8:
            nxt = sorted(children[cur], key=lambda c: bounds(c)[2])[0]
            if norm_xyz(nxt)[1] > norm_xyz(cur)[1] + 0.04:
                break
            chain.append(nxt)
            cur = nxt
        return chain

    left_leg_root = sorted(
        [c for c in leg_cands if norm_xyz(c)[0] > 0.015 or bounds(c)[1] > 0.04],
        key=lambda c: bounds(c)[2],
    )
    right_leg_root = sorted(
        [c for c in leg_cands if c not in left_leg_root[:1] and (norm_xyz(c)[0] < -0.015 or bounds(c)[0] < -0.04)],
        key=lambda c: bounds(c)[2],
    )

    for is_left, roots in [(True, left_leg_root), (False, right_leg_root)]:
        if not roots:
            continue
        chain = follow_down(roots[0])
        sfx = "L" if is_left else "R"
        mapped[f"thigh{sfx}"] = chain[0]
        used.add(chain[0])
        rest = chain[1:]
        if rest:
            shin = sorted(rest, key=lambda n: abs(norm_xyz(n)[1] - 0.26))[0]
            mapped[f"shin{sfx}"] = shin
            used.add(shin)
            below = [n for n in rest if n != shin and norm_xyz(n)[1] < norm_xyz(shin)[1] - 0.04]
            if below:
                foot = sorted(below, key=lambda n: abs(norm_xyz(n)[1] - 0.05))[0]
                mapped[f"foot{sfx}"] = foot
                used.add(foot)

    # 3. Torso + Head
    torso_chain = []
    cur = pelvis
    while len(torso_chain) < 10:
        up_kids = [
            c
            for c in children[cur]
            if c not in used and abs(norm_xyz(c)[0]) < 0.12 and norm_xyz(c)[1] >= norm_xyz(cur)[1] - 0.02
        ]
        if not up_kids:
            break
        up_kids.sort(key=lambda c: bounds(c)[3], reverse=True)
        nxt = up_kids[0]
        torso_chain.append(nxt)
        cur = nxt

    arm_hub = None
    for node in reversed(torso_chain):
        lat_kids = [
            c
            for c in children[node]
            if c not in torso_chain and c not in used and (bounds(c)[1] - bounds(c)[0]) > 0.06
        ]
        if len(lat_kids) >= 2:
            arm_hub = node
            break

    if arm_hub:
        mapped["chest"] = arm_hub
        used.add(arm_hub)
        hub_idx = torso_chain.index(arm_hub)
        if hub_idx > 0:
            mapped["spine"] = torso_chain[0]
            used.add(torso_chain[0])
        above = torso_chain[hub_idx + 1 :]
        if len(above) >= 2:
            mapped["neck"] = above[0]
            mapped["head"] = above[-2] if len(above) >= 3 else above[-1]
        elif len(above) == 1:
            mapped["head"] = above[0]
    elif torso_chain:
        mapped["spine"] = torso_chain[0]
        mapped["chest"] = torso_chain[min(1, len(torso_chain) - 1)]
        mapped["head"] = torso_chain[-1]

    # 4. Arms (detects clavicle -> uarm -> fore -> hand + all finger subtrees)
    arm_hubs = [arm_hub] if arm_hub else [n for n in torso_chain if 0.55 < norm_xyz(n)[1] < 0.96]
    arm_branches = []
    for h in arm_hubs:
        for c in children[h]:
            if c in used or c in torso_chain:
                continue
            min_x, max_x, _, _, _ = bounds(c)
            if max(abs(min_x), abs(max_x)) > 0.14:
                arm_branches.append(c)

    def follow_arm(start, sgn):
        chain = [start]
        cur = start
        while children[cur] and len(chain) < 7:
            nxt = sorted(
                children[cur],
                key=lambda c: (bounds(c)[1] if sgn > 0 else -bounds(c)[0]),
                reverse=True,
            )[0]
            chain.append(nxt)
            cur = nxt
            # Stop at hand root (node with >= 3 finger children)
            if len(children[cur]) >= 3:
                break
        return chain

    for is_left in [True, False]:
        sgn = 1 if is_left else -1
        sfx = "L" if is_left else "R"
        cands = [
            c
            for c in arm_branches
            if (bounds(c)[1] > 0.14 if is_left else bounds(c)[0] < -0.14)
        ]
        if not cands:
            continue
        cands.sort(key=lambda c: (bounds(c)[1] if is_left else -bounds(c)[0]), reverse=True)
        chain = follow_arm(cands[0], sgn)
        if len(chain) >= 3 and abs(norm_xyz(chain[0])[0]) < 0.085 and abs(norm_xyz(chain[1])[0]) > abs(norm_xyz(chain[0])[0]) + 0.025:
            mapped[f"clav{sfx}"] = chain[0]
            chain = chain[1:]
        if len(chain) >= 1:
            mapped[f"uarm{sfx}"] = chain[0]
        if len(chain) >= 2:
            mapped[f"fore{sfx}"] = chain[1]
        if len(chain) >= 3:
            mapped[f"hand{sfx}"] = chain[2]

    return {
        "mapped": mapped,
        "pos": pos,
        "tail": tail,
        "children": children,
        "subtree": subtree,
        "H": H,
        "h_min": h_min,
        "h_max": h_max,
        "ac": ac,
        "cc": cc,
        "U": U,
        "F": F,
        "L": L,
    }


def dist_point_to_seg(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-10:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    proj = a + ab * t
    return (p - proj).length


def strip_weapons_and_capes(
    mesh_obj,
    arm_obj,
    rig_info,
    strip_weapons=True,
    strip_capes=True,
    fill_holes=True,
    burly=False,
    preserve_details=False,
):
    """
    Remove armas fundidas (espadas, machados, cajados, escudos) e capas usando:
      1. Pesos neurais do UniRig + capsulas anatomicas conservadoras ao redor dos ossos reais
         (com protecao de nucleo de tronco/pernas e suporte a corpos robustos/largos).
      2. Poda de ilhas desconectadas/flutuantes + fechamento de lacunas (holes_fill).
    """
    H = rig_info["H"]
    h_min = rig_info["h_min"]
    U, F, L = rig_info["U"], rig_info["F"], rig_info["L"]
    pos, tail = rig_info["pos"], rig_info["tail"]
    mapped = rig_info["mapped"]
    subtree = rig_info["subtree"]
    vg_names = {g.index: g.name for g in mesh_obj.vertex_groups}

    # Segmentos anatomicos do corpo (cabeca, tronco, pernas, bracos)
    def bone_seg(bn):
        return (pos[bn], tail[bn])

    hand_bones = set()
    fore_bones = set()
    arm_segs = []
    hand_points = []
    for sfx in ["L", "R"]:
        u, f, h = mapped.get(f"uarm{sfx}"), mapped.get(f"fore{sfx}"), mapped.get(f"hand{sfx}")
        if u and f:
            arm_segs.append((pos[u], pos[f]))
        if f and h:
            arm_segs.append((pos[f], pos[h]))
            fore_bones.add(f)
        if h:
            st = subtree(h)
            hand_bones.update(st)
            for bn in st:
                arm_segs.append(bone_seg(bn))
                hand_points.append(pos[bn])
                hand_points.append(tail[bn])

    leg_bones = set()
    leg_segs = []
    leg_fwd_vals = []
    for sfx in ["L", "R"]:
        th, sh, ft = mapped.get(f"thigh{sfx}"), mapped.get(f"shin{sfx}"), mapped.get(f"foot{sfx}")
        for bn in [th, sh, ft]:
            if bn:
                leg_bones.add(bn)
                leg_fwd_vals.append(pos[bn].dot(F))
        if th and sh:
            leg_segs.append((pos[th], pos[sh]))
        if sh and ft:
            leg_segs.append((pos[sh], pos[ft]))
            # Extensao do pe para frente (+F) para proteger a ponta da bota
            leg_segs.append((pos[ft], pos[ft] + F * (0.095 * H)))

    has_both_legs = (
        mapped.get("thighL") is not None
        and mapped.get("thighR") is not None
        and len(leg_segs) >= 4
    )

    torso_segs = []
    spine_chain = [mapped.get(k) for k in ["pelvis", "spine", "chest", "neck", "head"] if mapped.get(k)]
    for i in range(len(spine_chain) - 1):
        torso_segs.append((pos[spine_chain[i]], pos[spine_chain[i + 1]]))
    if spine_chain:
        top_b = spine_chain[-1]
        torso_segs.append((pos[top_b], pos[top_b] + U * (0.14 * H)))

    pelvis_z = pos[mapped["pelvis"]].dot(U) if "pelvis" in mapped else h_min + 0.5 * H
    pelvis_l = pos[mapped["pelvis"]].dot(L) if "pelvis" in mapped else rig_info["ac"]
    chest_z = pos[mapped["chest"]].dot(U) if "chest" in mapped else h_min + 0.78 * H
    chest_f = pos[mapped["chest"]].dot(F) if "chest" in mapped else rig_info["cc"]
    pelvis_f = pos[mapped["pelvis"]].dot(F) if "pelvis" in mapped else rig_info["cc"]
    leg_back_ref = min(leg_fwd_vals) if leg_fwd_vals else pelvis_f

    # Raios de protecao anatomica (muito mais generosos em personagens largos/robustos como anao/orc/golem)
    arm_r = (0.125 if burly else 0.080) * H
    fore_far_r = (0.165 if burly else 0.118) * H
    torso_r = (0.240 if burly else 0.155) * H
    leg_r = (0.155 if burly else 0.125) * H
    core_x_r = (0.210 if burly else 0.165) * H
    core_f_r = (0.175 if burly else 0.145) * H

    del_verts = set()
    for v in mesh_obj.data.vertices:
        wp = mesh_obj.matrix_world @ v.co
        vh = (wp.dot(U) - h_min) / H
        vl = wp.dot(L)
        vf = wp.dot(F)
        w_hand = sum(g.weight for g in v.groups if vg_names.get(g.group) in hand_bones)
        w_fore = sum(g.weight for g in v.groups if vg_names.get(g.group) in fore_bones)
        w_leg = sum(g.weight for g in v.groups if vg_names.get(g.group) in leg_bones)

        d_arm = min((dist_point_to_seg(wp, a, b) for a, b in arm_segs), default=9.9)
        d_leg = min((dist_point_to_seg(wp, a, b) for a, b in leg_segs), default=9.9)
        d_torso = min((dist_point_to_seg(wp, a, b) for a, b in torso_segs), default=9.9)

        # Cilindro central de protecao das pernas/saias/vestes abaixo da cintura (NUNCA decepa pernas!)
        in_lower_core = (vh < 0.56) and (abs(vl - pelvis_l) < core_x_r) and (abs(vf - pelvis_f) < core_f_r)

        # A. Remover armas fundidas (espadas, cajados, machados, escudos)
        if strip_weapons:
            # 1) Vertice dominado por mao/dedos longe da mao/braco e do tronco
            if w_hand >= 0.35 and d_arm > arm_r and d_torso > torso_r and not in_lower_core:
                del_verts.add(v.index)
                continue
            # 1b) Lamina/escudo que recebeu peso do antebraco, mas esta MUITO fora do braco e do tronco
            if w_fore >= 0.45 and d_arm > fore_far_r and d_torso > torso_r and not in_lower_core:
                del_verts.add(v.index)
                continue
            # 2) Ponta inferior de espada/cajado ao lado das pernas — SOMENTE quando AMBAS pernas foram mapeadas!
            if has_both_legs and not in_lower_core and vh < 0.54 and d_leg > leg_r and d_torso > (torso_r + 0.02 * H) and d_arm > arm_r:
                del_verts.add(v.index)
                continue

        # B. Remover capas atras das costas e pernas (NUNCA perfura o tronco!)
        if strip_capes and d_torso > torso_r:
            above_waist = wp.dot(U) >= pelvis_z
            back_cut = min(chest_f, pelvis_f, leg_back_ref) - ((0.165 if burly else 0.140) * H if above_waist else 0.105 * H)
            if vf < back_cut and wp.dot(U) < chest_z + 0.02 * H and d_arm > arm_r:
                if above_waist or (has_both_legs and d_leg > 0.105 * H and not in_lower_core):
                    del_verts.add(v.index)
                    continue
            if not above_waist and has_both_legs and not in_lower_core and vf < leg_back_ref - 0.100 * H and d_leg > 0.100 * H and w_leg < 0.65:
                del_verts.add(v.index)
                continue

    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.verts.ensure_lookup_table()
    # Nao preencher aberturas que ja faziam parte do modelo (roupas, olhos, boca etc.).
    original_boundary = {
        tuple(sorted((e.verts[0].index, e.verts[1].index))) for e in bm.edges if e.is_boundary
    }

    faces_del = [f for f in bm.faces if sum(1 for v in f.verts if v.index in del_verts) >= 2]
    if faces_del:
        bmesh.ops.delete(bm, geom=faces_del, context="FACES")

    loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

    # Poda de ilhas flutuantes (ponta de espada solta / restos de capa!):
    # Agrupa vertices por proximidade espacial (grid 0.012*H) para superar seams de UV
    bm.verts.ensure_lookup_table()
    cell = max(1e-4, 0.012 * H)
    grid = {}
    for v in bm.verts:
        key = (int(math.floor(v.co.x / cell)), int(math.floor(v.co.y / cell)), int(math.floor(v.co.z / cell)))
        grid.setdefault(key, []).append(v.index)

    parent_uf = list(range(len(bm.verts)))
    def find(x):
        while parent_uf[x] != x:
            parent_uf[x] = parent_uf[parent_uf[x]]
            x = parent_uf[x]
        return x
    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent_uf[ra] = rb

    for e in bm.edges:
        union(e.verts[0].index, e.verts[1].index)
    for idxs in grid.values():
        first = idxs[0]
        for other in idxs[1:]:
            union(first, other)

    comp_counts = {}
    for i in range(len(bm.verts)):
        r = find(i)
        comp_counts[r] = comp_counts.get(r, 0) + 1

    scrap_verts = []
    if comp_counts and not preserve_details:
        main_root = max(comp_counts, key=comp_counts.get)
        main_size = comp_counts[main_root]
        # Remove qualquer ilha desconectada menor que 2.5% do corpo (ex.: ponta de espada flutuante!)
        scrap_verts = [v for v in bm.verts if comp_counts[find(v.index)] < max(25, int(main_size * 0.025))]
        if scrap_verts:
            bmesh.ops.delete(bm, geom=scrap_verts, context="VERTS")
        print(f"    Cleanup: removidas {len(faces_del)} faces arma/capa + {len(scrap_verts)} verts de ilhas soltas", flush=True)

    # Fecha automaticamente lacunas pequenas/medias abertas pelo corte de espada/capa.
    # Limita sides=48 e ignora malhas com milhares de bordas abertas nao-manifold (evita SIGSEGV do bpy 4.2).
    filled_count = 0
    if fill_holes:
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        boundary_edges = [
            e
            for e in bm.edges
            if e.is_boundary
            and tuple(sorted((e.verts[0].index, e.verts[1].index))) not in original_boundary
        ]
        if 0 < len(boundary_edges) <= 3500:
            if not preserve_details:
                boundary_verts = list({v for e in boundary_edges for v in e.verts})
                bmesh.ops.remove_doubles(bm, verts=boundary_verts, dist=max(1e-4, 0.002 * H))
                bm.verts.index_update()
                bm.edges.ensure_lookup_table()
                boundary_edges = [e for e in bm.edges if e.is_boundary]
            if 0 < len(boundary_edges) <= 3500:
                res = bmesh.ops.holes_fill(bm, edges=boundary_edges, sides=64)
                new_faces = res.get("faces") or []
                filled_count = len(new_faces)
                if new_faces:
                    bmesh.ops.triangulate(bm, faces=new_faces)
                    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    print(f"    🩹 Lacunas fechadas: {filled_count} buracos preenchidos!", flush=True)

    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()

    # Desativa backface culling (glTF doubleSided=true) para evitar qualquer transparencia em bordas de armadura/saia
    for mat in mesh_obj.data.materials:
        if mat:
            mat.use_backface_culling = False


def normalize_to_apose(mesh_objs, arm_obj, rig_info):
    """
    Ajusta suavemente bracos e pernas para uma A-Pose simetrica limpa (~28° de abertura nos bracos,
    pernas retas verticais) e grava como nova Rest Pose da Armature + malha!
    """
    mapped = rig_info["mapped"]
    U, F, L = rig_info["U"], rig_info["F"], rig_info["L"]

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
    bpy.context.view_layer.update()

    def aim_bone_towards(bone_name, child_name, target_dir_world, blend=0.85, max_deg=48.0):
        if not bone_name or not child_name:
            return
        pb = arm_obj.pose.bones.get(bone_name)
        cb = arm_obj.pose.bones.get(child_name)
        if not pb or not cb:
            return
        p0 = arm_obj.matrix_world @ pb.head
        p1 = arm_obj.matrix_world @ cb.head
        cur_dir = (p1 - p0)
        if cur_dir.length < 1e-5:
            return
        cur_dir.normalize()
        tgt = target_dir_world.normalized()
        rot_world = cur_dir.rotation_difference(tgt)
        angle = rot_world.angle
        if angle < 0.02:
            return
        capped = min(angle * blend, math.radians(max_deg))
        rot_world = Quaternion(rot_world.axis, capped)

        # Converte delta mundial para rotacao local do pose bone
        bone_world_q = (arm_obj.matrix_world @ pb.matrix).to_quaternion()
        delta_local = bone_world_q.inverted() @ rot_world @ bone_world_q
        pb.rotation_quaternion = (pb.rotation_quaternion @ delta_local).normalized()
        bpy.context.view_layer.update()

    # Alvos da A-Pose simetrica (28° para fora e reto para baixo!)
    rad = math.radians(28.0)
    a_left = (L * math.sin(rad) - U * math.cos(rad)).normalized()
    a_right = (-L * math.sin(rad) - U * math.cos(rad)).normalized()
    down = (-U).normalized()

    # 1. Bracos em A-Pose limpa (ombro -> cotovelo -> pulso)
    aim_bone_towards(mapped.get("uarmL"), mapped.get("foreL"), a_left, blend=0.85, max_deg=55.0)
    aim_bone_towards(mapped.get("foreL"), mapped.get("handL"), a_left, blend=0.80, max_deg=45.0)
    aim_bone_towards(mapped.get("uarmR"), mapped.get("foreR"), a_right, blend=0.85, max_deg=55.0)
    aim_bone_towards(mapped.get("foreR"), mapped.get("handR"), a_right, blend=0.80, max_deg=45.0)

    # 2. Pernas retas verticais (evita postura agachada/torta)
    aim_bone_towards(mapped.get("thighL"), mapped.get("shinL"), down, blend=0.75, max_deg=35.0)
    aim_bone_towards(mapped.get("shinL"), mapped.get("footL"), down, blend=0.75, max_deg=35.0)
    aim_bone_towards(mapped.get("thighR"), mapped.get("shinR"), down, blend=0.75, max_deg=35.0)
    aim_bone_towards(mapped.get("shinR"), mapped.get("footR"), down, blend=0.75, max_deg=35.0)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Aplica a A-Pose permanentemente na malha e na Rest Pose do esqueleto!
    # Grava a deformacao em todas as partes do personagem antes de trocar a Rest Pose.
    for mesh_obj in mesh_objs:
        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        arm_mod = next((m for m in mesh_obj.modifiers if m.type == "ARMATURE"), None)
        if arm_mod:
            bpy.ops.object.modifier_apply(modifier=arm_mod.name)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Reconecta o modificador Armature preservando 100% dos vertex groups neurais do UniRig!
    for mesh_obj in mesh_objs:
        new_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
        new_mod.object = arm_obj
    print("    ✅ A-Pose aplicada como nova Rest Pose!", flush=True)


def transfer_proxy_rig_to_highres(highres_glb, proxy_mesh, arm_obj):
    """Transfere pesos do proxy UniRig para a malha original sem tocar em UV/PBR/geometria."""
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=highres_glb)
    imported = [obj for obj in bpy.context.scene.objects if obj not in before]
    highres_meshes = [obj for obj in imported if obj.type == "MESH"]
    imported_armatures = [obj for obj in imported if obj.type == "ARMATURE"]
    if not highres_meshes:
        raise RuntimeError("Malha original HQ nao encontrada")
    if not proxy_mesh.vertex_groups:
        raise RuntimeError("Proxy UniRig sem pesos para transferir")

    # Descarta rigs antigos do arquivo original, preservando transformacao mundial das malhas.
    for mesh_obj in highres_meshes:
        if mesh_obj.parent and mesh_obj.parent.type == "ARMATURE":
            world = mesh_obj.matrix_world.copy()
            mesh_obj.parent = None
            mesh_obj.matrix_world = world
        for mod in list(mesh_obj.modifiers):
            if mod.type == "ARMATURE":
                mesh_obj.modifiers.remove(mod)
        for group in list(mesh_obj.vertex_groups):
            mesh_obj.vertex_groups.remove(group)
        for group in proxy_mesh.vertex_groups:
            mesh_obj.vertex_groups.new(name=group.name)

        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        transfer = mesh_obj.modifiers.new(name="UniRig_HQ_WeightTransfer", type="DATA_TRANSFER")
        transfer.object = proxy_mesh
        transfer.use_vert_data = True
        transfer.data_types_verts = {"VGROUP_WEIGHTS"}
        transfer.vert_mapping = "POLYINTERP_NEAREST"
        transfer.layers_vgroup_select_src = "ALL"
        transfer.layers_vgroup_select_dst = "NAME"
        transfer.mix_mode = "REPLACE"
        transfer.mix_factor = 1.0
        bpy.ops.object.modifier_apply(modifier=transfer.name)

        arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
        arm_mod.object = arm_obj
        for mat in mesh_obj.data.materials:
            if mat:
                mat.use_backface_culling = False

    for old_arm in imported_armatures:
        bpy.data.objects.remove(old_arm, do_unlink=True)

    total_tris = sum(len(obj.data.polygons) for obj in highres_meshes)
    print(
        f"    ✨ Rig transferido para malha HQ: {total_tris:,} triangulos, {len(highres_meshes)} objeto(s)",
        flush=True,
    )
    return highres_meshes


def process_file(
    src_glb,
    dst_glb,
    rot_y_deg=0.0,
    strip_weapons=True,
    strip_capes=True,
    apply_apose=True,
    fill_holes=True,
    burly=False,
    highres_glb="",
):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_glb)

    # Remove objetos auxiliares sem skin (ex.: Icosphere do UniRig)
    proxy_meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    for obj in list(proxy_meshes):
        if obj.type == "MESH" and (obj.name.startswith("Icosphere") or len(obj.vertex_groups) == 0):
            bpy.data.objects.remove(obj, do_unlink=True)

    arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    proxy_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not arm_obj or not proxy_meshes:
        raise RuntimeError("Armature ou Mesh nao encontrado no GLB do UniRig")

    proxy_mesh = max(proxy_meshes, key=lambda o: len(o.data.vertices))
    if highres_glb and os.path.exists(highres_glb):
        mesh_objs = transfer_proxy_rig_to_highres(highres_glb, proxy_mesh, arm_obj)
        for old_proxy in proxy_meshes:
            bpy.data.objects.remove(old_proxy, do_unlink=True)
    else:
        mesh_objs = proxy_meshes
    mesh_obj = max(mesh_objs, key=lambda o: len(o.data.vertices))

    # Alinha rotacao de frente (+Z no glTF = rotacao ao redor de Z no Blender!)
    if abs(rot_y_deg) > 0.5:
        root_objs = [o for o in bpy.context.scene.objects if o.parent is None]
        for r in root_objs:
            r.rotation_mode = "XYZ"
            r.rotation_euler.z += math.radians(rot_y_deg)
        bpy.context.view_layer.update()
        # Aplica rotacao na raiz para que o glTF ja saia virado para +Z (modelRotY = 0!)
        bpy.ops.object.select_all(action="DESELECT")
        for r in root_objs:
            r.select_set(True)
        bpy.context.view_layer.objects.active = arm_obj
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        bpy.context.view_layer.update()

    rig_info = map_unirig_armature(arm_obj)
    if not rig_info:
        print("    ⚠️ Nao foi possivel mapear esqueleto humanoide; exportando apenas limpo.", flush=True)
    else:
        print(
            f"    Mapeado: pelvis={rig_info['mapped'].get('pelvis')}, uarmL={rig_info['mapped'].get('uarmL')}, uarmR={rig_info['mapped'].get('uarmR')}, thighL={rig_info['mapped'].get('thighL')}, thighR={rig_info['mapped'].get('thighR')}",
            flush=True,
        )
        if strip_weapons or strip_capes:
            for part in list(mesh_objs):
                if len(part.data.vertices) == 0:
                    continue
                strip_weapons_and_capes(
                    part,
                    arm_obj,
                    rig_info,
                    strip_weapons=strip_weapons,
                    strip_capes=strip_capes,
                    fill_holes=fill_holes,
                    burly=burly,
                    preserve_details=bool(highres_glb),
                )
        else:
            # Garante doubleSided=True mesmo quando nao ha corte de arma/capa
            for part in mesh_objs:
                for mat in part.data.materials:
                    if mat:
                        mat.use_backface_culling = False
        if apply_apose:
            normalize_to_apose(mesh_objs, arm_obj, rig_info)

    # Centraliza X/Y na origem e encosta os pes em Z=0 (Y=0 no glTF)
    bpy.context.view_layer.update()
    min_x = min_y = min_z = float("inf")
    max_x = max_y = float("-inf")
    vertex_count = 0
    for obj in mesh_objs:
        for vertex in obj.data.vertices:
            co = obj.matrix_world @ vertex.co
            min_x, max_x = min(min_x, co.x), max(max_x, co.x)
            min_y, max_y = min(min_y, co.y), max(max_y, co.y)
            min_z = min(min_z, co.z)
            vertex_count += 1
    if vertex_count:
        cx = 0.5 * (min_x + max_x)
        cy = 0.5 * (min_y + max_y)
        shift = Vector((-cx, -cy, -min_z))
        roots = set()
        for obj in [arm_obj] + mesh_objs:
            root = obj
            while root.parent:
                root = root.parent
            roots.add(root)
        for root in roots:
            root.location += shift
        bpy.context.view_layer.update()

    os.makedirs(os.path.dirname(os.path.abspath(dst_glb)), exist_ok=True)
    # O original HQ foi previamente decodificado para PNG. AUTO faz o Blender
    # manter PNG sem perdas; "PNG" nao e um enum valido do exporter glTF 4.2.
    image_format = os.environ.get("UNIRIG_EXPORT_IMAGE_FORMAT", "AUTO").upper()
    if image_format not in {"JPEG", "WEBP", "AUTO", "NONE"}:
        image_format = "AUTO"
    bpy.ops.export_scene.gltf(
        filepath=dst_glb,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_image_format=image_format,
        export_image_quality=100,
    )
    print(f"    💾 Salvo: {dst_glb} ({os.path.getsize(dst_glb)/1e6:.2f} MB)", flush=True)


if __name__ == "__main__":
    # Uso: python ... <proxy_rig.glb> <dst.glb> [...] [burly=0] [highres_original.glb]
    # Tambem roda dentro do Blender: blender -b -P unirig_normalize_humanoid.py -- <args>
    if "--" in sys.argv:
        sys.argv = [sys.argv[0]] + sys.argv[sys.argv.index("--") + 1 :]
    src = sys.argv[1]
    dst = sys.argv[2]
    rot_y = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
    sw = (sys.argv[4] != "0") if len(sys.argv) > 4 else True
    sc = (sys.argv[5] != "0") if len(sys.argv) > 5 else True
    ap = (sys.argv[6] != "0") if len(sys.argv) > 6 else True
    fh = (sys.argv[7] != "0") if len(sys.argv) > 7 else True
    bu = (sys.argv[8] == "1") if len(sys.argv) > 8 else False
    highres = sys.argv[9] if len(sys.argv) > 9 else ""
    process_file(
        src,
        dst,
        rot_y_deg=rot_y,
        strip_weapons=sw,
        strip_capes=sc,
        apply_apose=ap,
        fill_holes=fh,
        burly=bu,
        highres_glb=highres,
    )
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)
