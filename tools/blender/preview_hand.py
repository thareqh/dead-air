"""Look-development renders of the first-person hand on a stand-in torch.

Run (from the project root):
  blender -b -P tools/blender/preview_hand.py -- <output-dir>

Writes hand_fp.png (roughly the player's view) and hand_side.png.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'public', 'assets', 'models', 'hand')
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(ROOT, 'tools', 'blender', 'out')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, 'hand.glb'))


def textured(obj, albedo, normal, rough=None):
    mat = bpy.data.materials.new(obj.name + '_prev')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')

    def tex(name, colour):
        n = nodes.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(os.path.join(SRC, name))
        if not colour:
            n.image.colorspace_settings.name = 'Non-Color'
        return n

    links.new(tex(albedo, True).outputs['Color'], bsdf.inputs['Base Color'])
    nm = nodes.new('ShaderNodeNormalMap')
    links.new(tex(normal, False).outputs['Color'], nm.inputs['Color'])
    links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if rough:
        links.new(tex(rough, False).outputs['Color'], bsdf.inputs['Roughness'])
    else:
        bsdf.inputs['Roughness'].default_value = 0.85
    obj.data.materials.clear()
    obj.data.materials.append(mat)


for o in bpy.context.scene.objects:
    if o.type == 'MESH':
        if 'sleeve' in o.name:
            textured(o, 'sleeve_albedo.jpg', 'sleeve_normal.jpg')
        else:
            textured(o, 'hand_albedo.jpg', 'hand_normal.jpg', 'hand_rough.jpg')

# stand-in torch: the grip axis is glTF -Z, which is Blender +Y
bpy.ops.mesh.primitive_cylinder_add(radius=0.0205, depth=0.13, location=(0, 0.03 - 0.055, 0), rotation=(math.pi / 2, 0, 0))
torch = bpy.context.active_object
tm = bpy.data.materials.new('torch')
tm.use_nodes = True
next(n for n in tm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.02, 0.022, 0.024, 1)
torch.data.materials.append(tm)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
except Exception:  # noqa: BLE001
    pass
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.resolution_x = 1000
scene.render.resolution_y = 560
scene.view_settings.view_transform = 'AgX'
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.022, 0.026, 1)
scene.world = world
key = bpy.data.lights.new('key', 'AREA')
key.energy = 4
key.size = 0.3
ko = bpy.data.objects.new('key', key)
ko.location = (-0.25, -0.2, 0.3)
ko.rotation_euler = (Vector((0, 0, 0)) - ko.location).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(ko)
fill = bpy.data.lights.new('fill', 'AREA')
fill.energy = 1.5
fill.size = 0.4
fo = bpy.data.objects.new('fill', fill)
fo.location = (0.3, -0.1, -0.1)
fo.rotation_euler = (Vector((0, 0, 0)) - fo.location).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(fo)
cam_data = bpy.data.cameras.new('cam')
cam_data.lens = 18
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def shot(name, eye, target):
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print('[preview] wrote ' + scene.render.filepath, flush=True)


# the game holds the torch 13 cm right, 12.5 cm down and 30 cm ahead of the eye, rolled so the
# back of the hand faces up and out; approximate that by looking from up-left-behind
shot('hand_fp.png', (-0.13, -0.35, 0.16), (0.0, 0.05, -0.02))
shot('hand_side.png', (0.35, 0.05, 0.05), (0, 0, 0))
shot('hand_axis.png', (0.0, -0.32, 0.0), (0, 0, 0))  # down the barrel: the wrap around the grip
