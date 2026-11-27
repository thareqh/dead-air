"""Generate the Listener's body: a real human mesh with a skeleton, made wrong.

Run (from the project root):
  blender -b -P tools/blender/make_listener.py

Needs the MPFB add-on (MakeHuman for Blender) installed as a user extension.
The base mesh and its morph targets are CC0; see docs/ASSETS.md.

Steps: build an old, tall, emaciated male from MakeHuman's macro targets, give
it the game-engine skeleton, then pose the skeleton into wrong proportions
(forearms far too long, neck thrust forward, narrow chest), freeze that pose
as the new rest shape, scale it to 2.3 m and export a skinned GLB.

Output: public/assets/models/listener/listener.glb
"""
import math
import os

import bmesh
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'models', 'listener')
os.makedirs(OUT, exist_ok=True)
HEIGHT = 2.3


def log(msg):
    print('[listener] ' + msg, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
MODULE = 'bl_ext.user_default.mpfb'
if MODULE not in bpy.context.preferences.addons:
    bpy.ops.preferences.addon_enable(module=MODULE)
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

# ---------------------------------------------------------------- body
macro = TargetService.get_default_macro_info_dict()
macro['gender'] = 1.0
macro['age'] = 0.9  # old
macro['muscle'] = 0.25
macro['weight'] = 0.0  # starved
macro['height'] = 0.5
macro['proportions'] = 0.35
# MPFB's skeleton does not follow non-default macro shapes, so the body starts as the average
# human and all the wrongness below comes from the skeleton.
log('macro keys: %s' % sorted(macro.keys()))
base = HumanService.create_human(mask_helpers=True, detailed_helpers=False, extra_vertex_groups=True, feet_on_ground=False, scale=0.1)
bpy.context.view_layer.objects.active = base
TargetService.bake_targets(base)
rig = HumanService.add_builtin_rig(base, 'game_engine', import_weights=True)
if rig is None:
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
log('bones: %s' % [b.name for b in rig.data.bones])


def report(tag):
    bpy.context.view_layer.update()
    zs_ = [(base.matrix_world @ v.co).z for v in base.data.vertices]
    hb = rig.matrix_world @ rig.data.bones['head'].head_local
    fb = rig.matrix_world @ rig.data.bones['foot_l'].head_local
    log('%-18s mesh z %.3f..%.3f | head bone %.3f foot bone %.3f | mesh loc %s scale %s parent %s | rig loc %s scale %s' % (
        tag, min(zs_), max(zs_), hb.z, fb.z, tuple(round(v, 3) for v in base.location), tuple(round(v, 3) for v in base.scale),
        base.parent.name if base.parent else None, tuple(round(v, 3) for v in rig.location), tuple(round(v, 3) for v in rig.scale)))


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


report('after rig')
# ---------------------------------------------------------------- strip helper geometry (joint cubes, clothing helpers)
activate(base)
for m in list(base.modifiers):
    if m.type == 'MASK':
        base.modifiers.remove(m)
body_group = base.vertex_groups.get('body')
if body_group is not None:
    gi = body_group.index
    bm = bmesh.new()
    bm.from_mesh(base.data)
    layer = bm.verts.layers.deform.verify()
    drop = [v for v in bm.verts if gi not in v[layer]]
    bmesh.ops.delete(bm, geom=drop, context='VERTS')
    bm.to_mesh(base.data)
    bm.free()
log('body: %d verts, %d faces' % (len(base.data.vertices), len(base.data.polygons)))

# The body mesh is closed: without eyeballs the sockets are already recessed, dark pockets.

report('helpers removed')
# ---------------------------------------------------------------- make it wrong: pose, then freeze the pose as the rest shape
activate(rig)
# each bone is stretched on its own: children move with it but are not themselves scaled
bpy.ops.object.mode_set(mode='EDIT')
for eb in rig.data.edit_bones:
    eb.inherit_scale = 'NONE'
bpy.ops.object.mode_set(mode='POSE')
pb = rig.pose.bones


def scale(name, along, across=1.0):
    for suffix in ('_l', '_r') if (name + '_l') in pb else ('',):
        b = pb.get(name + suffix)
        if b is not None:
            b.scale = (across, along, across)  # bone Y runs along the bone


def bend(name, deg, axis='X'):
    b = pb.get(name)
    if b is not None:
        b.rotation_mode = 'XYZ'
        setattr(b.rotation_euler, axis.lower(), math.radians(deg))


scale('lowerarm', 1.45, 0.82)  # forearms that reach the knees
scale('upperarm', 1.1, 0.85)
scale('hand', 1.3, 0.88)
for finger in ('index', 'middle', 'ring', 'pinky'):
    for k in ('_01', '_02', '_03'):
        scale(finger + k, 1.35, 0.85)  # long fingers
scale('calf', 1.12, 0.82)
scale('thigh', 1.06, 0.84)
scale('neck_01', 1.25, 0.82)
b = pb.get('spine_01')
if b is not None:
    b.scale = (0.84, 1.08, 0.76)  # wasted waist
for s in ('spine_02', 'spine_03'):
    b = pb.get(s)
    if b is not None:
        b.scale = (0.86, 1.06, 0.78)  # narrow, hollow chest
bpy.ops.object.mode_set(mode='OBJECT')

activate(base)
for m in list(base.modifiers):
    if m.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=m.name)
activate(rig)
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
mod = base.modifiers.new('Armature', 'ARMATURE')
mod.object = rig

report('pose frozen')
# ---------------------------------------------------------------- scale to height, tidy, material
bpy.context.view_layer.update()
zs = [(base.matrix_world @ v.co).z for v in base.data.vertices]
factor = HEIGHT / (max(zs) - min(zs))
# Unparent the mesh (keeping it where it is), scale both about the world origin, put the feet on
# the floor, then bake every transform into the data so the export has identity nodes in metres.
activate(base)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
from mathutils import Matrix  # noqa: E402
grow = Matrix.Scale(factor, 4)
for o in (rig, base):
    o.matrix_world = grow @ o.matrix_world
bpy.context.view_layer.update()
floor = min((base.matrix_world @ v.co).z for v in base.data.vertices)
for o in (rig, base):
    o.matrix_world = Matrix.Translation((0, 0, -floor)) @ o.matrix_world
bpy.context.view_layer.update()
for o in (rig, base):
    activate(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
log('transforms: rig %s %s, mesh %s %s' % (tuple(round(v, 3) for v in rig.location), tuple(round(v, 3) for v in rig.scale), tuple(round(v, 3) for v in base.location), tuple(round(v, 3) for v in base.scale)))
zs2 = [v.co.z for v in base.data.vertices]
log('mesh z range %.2f .. %.2f; head bone z %.2f, foot bone z %.2f' % (min(zs2), max(zs2), rig.data.bones['head'].head_local.z, rig.data.bones['foot_l'].head_local.z))
# ---------------------------------------------------------------- sculpt: gaping jaw, hollow face, starved belly
import sys  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from listener_sculpt import sculpt  # noqa: E402
from listener_skin import bake_skin  # noqa: E402

sculpt(base, log)
for p in base.data.polygons:
    p.use_smooth = True
mat = bpy.data.materials.new('listener_skin')
mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Base Color'].default_value = (0.19, 0.2, 0.21, 1)
bsdf.inputs['Roughness'].default_value = 0.6
base.data.materials.clear()
base.data.materials.append(mat)
# only the deforming vertex groups are needed in the export
keep = {b.name for b in rig.data.bones}
for g in list(base.vertex_groups):
    if g.name not in keep:
        base.vertex_groups.remove(g)
base.name = 'listener_body'
rig.name = 'listener_rig'
tris = sum(len(p.vertices) - 2 for p in base.data.polygons)
log('final: %d triangles, height %.2f m' % (tris, HEIGHT))

# ---------------------------------------------------------------- skin textures
bake_skin(base, mat, OUT, log)

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
base.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'listener.glb'),
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_skins=True,
    export_animations=False,
    export_materials='EXPORT',
    export_image_format='NONE',
    export_tangents=False,
    export_morph=False,
)
log('wrote listener.glb (%d bytes)' % os.path.getsize(os.path.join(OUT, 'listener.glb')))
