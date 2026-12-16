# Exporte la maquette d'assemblage (site-s5-maquette.blend) en UN maillage binaire.
# Lancement : blender.exe -b <blend> --factory-startup --python exporter_maquette_blender.py -- <sortie.bin> <sortie.json>
# Garde les objets visibles, hors collections "masqué" et hors "Terrain" (le terrain a sa propre couche).
# Une face = un triangle. Chaque objet Blender = une entrée "objets" (id = nom de l'objet), faces contiguës.
import bpy, bmesh, json, sys, struct
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
OUT_BIN, OUT_JSON = argv[0], argv[1]

def couleur_objet(o):
    for m in o.data.materials:
        if m is None:
            continue
        if m.use_nodes and m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    c = n.inputs['Base Color'].default_value
                    return [c[0], c[1], c[2]]
        return list(m.diffuse_color[:3])
    return [0.8, 0.8, 0.8]

def srgb(c):
    # couleur linéaire Blender -> sRGB approximatif (gamma 2.2), 0..255
    return [int(round(255 * (max(0.0, min(1.0, v)) ** (1 / 2.2)))) for v in c]

def garder(o):
    if o.type != 'MESH' or o.hide_render:
        return False
    if any(('masqué' in c.name) or ('Terrain' in c.name) for c in o.users_collection):
        return False
    if o.hide_viewport:
        return False
    return len(o.data.polygons) > 0

objets = [o for o in bpy.data.objects if garder(o)]
objets.sort(key=lambda o: o.name)
depsgraph = bpy.context.evaluated_depsgraph_get()

pos_chunks, col_chunks, idx_chunks, meta = [], [], [], []
nv_total, nf_total = 0, 0
for o in objets:
    ev = o.evaluated_get(depsgraph)
    me = ev.to_mesh()
    me.transform(o.matrix_world)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.ensure_lookup_table()
    v = np.array([tuple(x.co) for x in bm.verts], dtype=np.float64).reshape(-1, 3)
    f = np.array([[vv.index for vv in fa.verts] for fa in bm.faces], dtype=np.int64).reshape(-1, 3)
    bm.free()
    ev.to_mesh_clear()
    if len(f) == 0:
        continue
    c = np.tile(np.array(srgb(couleur_objet(o)), dtype=np.uint8), (len(v), 1))
    pos_chunks.append(v.astype(np.float32))
    col_chunks.append(c)
    idx_chunks.append((f + nv_total).astype(np.uint32))
    meta.append({"id": o.name, "debut_face": nf_total, "nb_faces": int(len(f)), "couleur": c[0].tolist(), "zone": o.users_collection[0].name if o.users_collection else ""})
    nv_total += len(v)
    nf_total += len(f)

P = np.concatenate(pos_chunks).astype('<f4')
C = np.concatenate(col_chunks).astype(np.uint8)
I = np.concatenate(idx_chunks).astype('<u4')
with open(OUT_BIN, 'wb') as fh:
    fh.write(P.tobytes())
    fh.write(C.tobytes())
    pad = (-(C.nbytes)) % 4
    fh.write(b'\x00' * pad)
    fh.write(I.tobytes())

bornes = [P.reshape(-1, 3).min(0).tolist(), P.reshape(-1, 3).max(0).tolist()]
json.dump({"nv": int(nv_total), "nf": int(nf_total), "couleurs": True, "objets": meta, "bornes": bornes,
           "nb_objets_ignores": len(bpy.data.objects) - len(objets)}, open(OUT_JSON, 'w', encoding='utf-8'), ensure_ascii=False)
print("EXPORT OK objets", len(meta), "nv", nv_total, "nf", nf_total, "bornes", bornes)
