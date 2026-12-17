import bpy, bmesh, sys, numpy as np
from mathutils import Vector
cur, tre, tex4k, out = sys.argv[sys.argv.index("--")+1:][:4]
s, dx, dy, dz = np.load("hy/align.npy")
ARM_DY, ARM_DZ = 0.14, 0.04
CUT_CUR, CUT_TRE = 0.285, 0.23
SKIN_CUT = 0.22
SHRED_MAX = 6000

def img_np(im):
    a=np.empty(im.size[0]*im.size[1]*4,np.float32); im.pixels.foreach_get(a); return a.reshape(im.size[1],im.size[0],4)
def base_img(mat):
    for n in mat.node_tree.nodes:
        if n.type=='BSDF_PRINCIPLED' and n.inputs['Base Color'].links:
            l=n.inputs['Base Color'].links[0].from_node
            while l.type!='TEX_IMAGE' and l.inputs and l.inputs[0].links: l=l.inputs[0].links[0].from_node
            return l.image
def sample(obj, pred, maxn=40000):
    me=obj.data; uv=me.uv_layers.active.data; out=[]
    for p in me.polygons:
        c=obj.matrix_world@p.center
        if pred(c):
            for li in p.loop_indices: out.append((uv[li].uv[0],uv[li].uv[1], p.material_index))
    return np.array(out[:maxn*3])
def vcols(bm, im_a):
    uvl=bm.loops.layers.uv.active; H,W,_=im_a.shape; out={}
    for v in bm.verts:
        acc=np.zeros(3); n=0
        for l in v.link_loops:
            u=l[uvl].uv; acc+=im_a[min(int((u.y%1)*H),H-1), min(int((u.x%1)*W),W-1), :3]; n+=1
        out[v]=acc/max(n,1)
    return out
def is_skin(c): return (c[0]-c[2])>0.10 and c[0]>0.25 and (c[0]-c[1])>0.04
def colors(im_a, uvs):
    H,W,_=im_a.shape; x=np.clip((uvs[:,0]%1)*W,0,W-1).astype(int); y=np.clip((uvs[:,1]%1)*H,0,H-1).astype(int)
    return im_a[y,x,:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=cur)
for o in list(bpy.context.scene.objects):
    if o.name.startswith("Icosphere"): bpy.data.objects.remove(o)
body=[o for o in bpy.context.scene.objects if o.type=='MESH'][0]
bpy.context.view_layer.objects.active=body; body.select_set(True)
for m in list(body.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
mw=body.matrix_world.copy(); body.parent=None; body.matrix_world=mw
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o is not body: bpy.data.objects.remove(o)
import os
for im in (bpy.data.images if os.path.exists(tex4k) else []):
    im.filepath=tex4k; im.reload(); im.pack(); print("tex", im.size[:])
cur_img=base_img(body.data.materials[0]); cur_a=img_np(cur_img)
cs=colors(cur_a, sample(body, lambda c: 0.42<abs(c.x)<0.68 and 1.45<c.z<1.62))
print('cur skin', cs.mean(0), cs.std(0), len(cs))
# --- delete original arms
bm=bmesh.new(); bm.from_mesh(body.data)
vc=vcols(bm, cur_a)
kill=[v for v in bm.verts if 1.30<v.co.z<1.72 and (abs(v.co.x)>CUT_CUR or (abs(v.co.x)>SKIN_CUT and is_skin(vc[v])))]
bmesh.ops.delete(bm, geom=kill, context='VERTS')
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
seen=set(); junk=[]; sizes=[]
for v in bm.verts:
    if v in seen: continue
    comp=[v]; seen.add(v); i=0
    while i<len(comp):
        for e in comp[i].link_edges:
            w=e.other_vert(comp[i])
            if w not in seen: seen.add(w); comp.append(w)
        i+=1
    cx=sum(abs(q.co.x) for q in comp)/len(comp); cz=sum(q.co.z for q in comp)/len(comp)
    if len(comp)<SHRED_MAX and cx>0.2 and 1.30<cz<1.75: junk+=comp; sizes.append(len(comp))
print("shreds removed", len(sizes), sorted(sizes)[-10:])
bmesh.ops.delete(bm, geom=junk, context='VERTS'); bm.to_mesh(body.data); bm.free()
print("cur removed", len(kill))
# --- trellis arms
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.import_scene.gltf(filepath=tre)
arm=[o for o in bpy.context.selected_objects if o.type=='MESH'][0]
bpy.context.view_layer.objects.active=arm
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me=arm.data; zmin=min(v.co.z for v in me.vertices)
bm=bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
cz=None
for v in bm.verts:
    c=v.co*s; c.z-=zmin*s; c.x+=dx; c.y+=dy; v.co=c
zbase=min(v.co.z for v in bm.verts)
for v in bm.verts: v.co.z += -zbase  # feet at 0 like cur
tim=base_img(me.materials[0]); tvc=vcols(bm, img_np(tim))
keep=set()
for v in bm.verts:
    ax=abs(v.co.x)
    if ax<=CUT_TRE or v.co.z<1.30 or v.co.z>1.70: continue
    if ax<0.42:
        r=((v.co.y-(-0.085))**2+(v.co.z-1.49)**2)**0.5
        if r>0.095: continue
        if not is_skin(tvc[v]): continue
        if ax<0.37 and r>0.060: continue
    keep.add(v)
print('keep',len(keep), 'zr', min(v.co.z for v in bm.verts), max(v.co.z for v in bm.verts));bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
# drop small islands
bm.verts.ensure_lookup_table(); seen=set(); drop=[]
for v in bm.verts:
    if v in seen: continue
    comp=[v]; seen.add(v); i=0
    while i<len(comp):
        for e in comp[i].link_edges:
            w=e.other_vert(comp[i])
            if w not in seen: seen.add(w); comp.append(w)
        i+=1
    print('island',len(comp)) if len(comp)>1000 else None
    if len(comp)<2000: drop+=comp
bmesh.ops.delete(bm, geom=drop, context='VERTS')
bnd=[e for e in bm.edges if e.is_boundary]
bmesh.ops.holes_fill(bm, edges=bnd, sides=0)
for v in bm.verts: v.co.y+=ARM_DY; v.co.z+=ARM_DZ
bm.to_mesh(me); bm.free()
print("arm verts", len(me.vertices))
timg=base_img(me.materials[0]); ta=img_np(timg)
ts=colors(ta, sample(arm, lambda c: (0.33<abs(c.x)<0.40) or (0.66<abs(c.x)<0.85)))
print('tre skin', ts.mean(0), ts.std(0), len(ts))
k=np.clip(cs.std(0)/np.maximum(ts.std(0),1e-3),0.6,1.6)
ta[...,:3]=np.clip((ta[...,:3]-ts.mean(0))*k+cs.mean(0),0,1)
timg.pixels.foreach_set(ta.ravel()); timg.update(); timg.pack()
# join
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); arm.select_set(True)
bpy.context.view_layer.objects.active=body; bpy.ops.object.join()
body.name="skaldreya"
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='WEBP', export_image_quality=92, use_selection=False)
print("faces", len(body.data.polygons))
