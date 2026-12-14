"""Menacing kiln rifleman for remote players. Adult proportions, closed helm, no face.

Run: blender -b -P tools/blender/runner.py
Writes public/models/fighter.glb
"""
import math
import os
import bpy
from mathutils import Euler, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models', 'fighter.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, metal, rough, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    if emission and 'Emission Color' in bsdf.inputs:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = strength
    elif emission and 'Emission' in bsdf.inputs:
        bsdf.inputs['Emission'].default_value = (*emission, 1)
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = strength
    return mat

CHAR = material('Charcoal', (0.11, 0.09, 0.08), 0.78, 0.34)
BONE = material('Bone', (0.78, 0.72, 0.62), 0.42, 0.4)
CARMINE = material('Carmine', (0.55, 0.08, 0.07), 0.2, 0.46)
VISOR_MAT = material('Visor', (0.05, 0.07, 0.02), 0.15, 0.18, (0.72, 0.9, 0.22), 4.0)
DARK = material('Receiver', (0.05, 0.045, 0.04), 0.55, 0.42)

def piece(name, loc, size, mat, bevel=0.008):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bev = obj.modifiers.new('Bevel', 'BEVEL')
    bev.width = bevel
    bev.segments = 2
    bev.limit_method = 'ANGLE'
    bev.angle_limit = math.radians(50)
    bpy.ops.object.modifier_apply(modifier='Bevel')
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj

def cyl(name, loc, radius, depth, mat, rot=(math.pi / 2, 0, 0), bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if bevel:
        bev = obj.modifiers.new('Bevel', 'BEVEL')
        bev.width = bevel
        bev.segments = 1
        bpy.ops.object.modifier_apply(modifier='Bevel')
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj

# Adult: about 1.84 m, head 0.23 m, roughly eight heads. Front is -Y.
parts = []
# Boots and greaves
parts.append(piece('Boot.R', (0.11, 0.02, 0.05), (0.11, 0.22, 0.1), CHAR, 0.01))
parts.append(piece('Boot.L', (-0.11, 0.02, 0.05), (0.11, 0.22, 0.1), CHAR, 0.01))
parts.append(piece('Greave.R', (0.11, 0.0, 0.28), (0.12, 0.14, 0.32), CHAR, 0.008))
parts.append(piece('Greave.L', (-0.11, 0.0, 0.28), (0.12, 0.14, 0.32), CHAR, 0.008))
parts.append(piece('Knee.R', (0.11, -0.02, 0.44), (0.1, 0.08, 0.08), BONE, 0.006))
parts.append(piece('Knee.L', (-0.11, -0.02, 0.44), (0.1, 0.08, 0.08), BONE, 0.006))
parts.append(piece('Thigh.R', (0.12, 0.0, 0.66), (0.15, 0.16, 0.36), CHAR, 0.01))
parts.append(piece('Thigh.L', (-0.12, 0.0, 0.66), (0.15, 0.16, 0.36), CHAR, 0.01))
# Torso
parts.append(piece('Pelvis', (0, 0.0, 0.92), (0.32, 0.2, 0.18), CHAR, 0.012))
parts.append(piece('Tasset', (0, -0.06, 0.84), (0.34, 0.08, 0.1), CARMINE, 0.006))
parts.append(piece('Chest', (0, -0.02, 1.22), (0.38, 0.2, 0.36), CHAR, 0.014))
parts.append(piece('Plastron', (0, -0.12, 1.24), (0.22, 0.04, 0.26), BONE, 0.006))
parts.append(piece('Collar', (0, -0.04, 1.42), (0.28, 0.14, 0.06), BONE, 0.004))
# Pauldrons, larger than the head so the silhouette reads as armor
parts.append(piece('Pauldron.R', (0.26, -0.02, 1.46), (0.18, 0.2, 0.1), CHAR, 0.01))
parts.append(piece('Pauldron.L', (-0.26, -0.02, 1.46), (0.18, 0.2, 0.1), CHAR, 0.01))
parts.append(piece('Arm.R', (0.24, 0.0, 1.22), (0.1, 0.11, 0.26), CHAR, 0.008))
parts.append(piece('Arm.L', (-0.24, 0.0, 1.22), (0.1, 0.11, 0.26), CHAR, 0.008))
parts.append(piece('Vambrace.R', (0.24, -0.04, 0.98), (0.09, 0.1, 0.22), CHAR, 0.007))
parts.append(piece('Vambrace.L', (-0.2, -0.16, 1.02), (0.08, 0.09, 0.18), CHAR, 0.007))
parts.append(piece('Gauntlet.R', (0.24, -0.12, 0.86), (0.08, 0.08, 0.08), BONE, 0.005))
parts.append(piece('Gauntlet.L', (-0.08, -0.28, 0.98), (0.07, 0.07, 0.07), BONE, 0.005))
# Closed helm. No eyes, no mouth. Visor is a separate emissive slit.
parts.append(piece('Helm', (0, -0.01, 1.66), (0.2, 0.22, 0.24), CHAR, 0.012))
parts.append(piece('Brow', (0, -0.1, 1.74), (0.18, 0.06, 0.05), CHAR, 0.004))
parts.append(piece('Cheek.R', (0.09, -0.08, 1.6), (0.04, 0.08, 0.1), CHAR, 0.003))
parts.append(piece('Cheek.L', (-0.09, -0.08, 1.6), (0.04, 0.08, 0.1), CHAR, 0.003))
visor = piece('Visor', (0, -0.128, 1.645), (0.15, 0.014, 0.036), VISOR_MAT, 0.001)
parts.append(visor)
# Rifle, held across the body in the rest pose, barrel toward -Y.
parts.append(piece('Stock', (0.16, 0.02, 0.9), (0.05, 0.16, 0.08), DARK, 0.004))
parts.append(piece('Receiver', (0.1, -0.14, 0.98), (0.07, 0.34, 0.08), DARK, 0.004))
parts.append(cyl('Barrel', (0.08, -0.46, 1.0), 0.016, 0.46, DARK, (math.pi / 2, 0, math.pi / 2)))
parts.append(piece('Mag', (0.1, -0.16, 0.88), (0.04, 0.06, 0.12), CARMINE, 0.003))
parts.append(piece('Grip', (0.16, -0.04, 0.86), (0.035, 0.04, 0.1), DARK, 0.003))

arm_data = bpy.data.armatures.new('Runner')
arm = bpy.data.objects.new('Runner', arm_data)
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')

def bone(name, head, tail, parent=None):
    b = arm_data.edit_bones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if parent:
        b.parent = arm_data.edit_bones[parent]
        b.use_connect = False
    return b

bone('Hips', (0, 0, 0.96), (0, 0, 1.08))
bone('Spine', (0, 0, 1.08), (0, 0, 1.28), 'Hips')
bone('Chest', (0, 0, 1.28), (0, 0, 1.48), 'Spine')
bone('Neck', (0, 0, 1.48), (0, 0, 1.56), 'Chest')
bone('Head', (0, 0, 1.56), (0, 0, 1.8), 'Neck')
bone('Shoulder.R', (0.06, 0, 1.46), (0.22, 0, 1.46), 'Chest')
bone('UpperArm.R', (0.24, 0, 1.44), (0.24, 0, 1.16), 'Shoulder.R')
bone('ForeArm.R', (0.24, -0.02, 1.14), (0.22, -0.1, 0.92), 'UpperArm.R')
bone('Hand.R', (0.22, -0.1, 0.92), (0.16, -0.16, 0.86), 'ForeArm.R')
bone('Shoulder.L', (-0.06, 0, 1.46), (-0.22, 0, 1.46), 'Chest')
bone('UpperArm.L', (-0.24, 0, 1.44), (-0.2, -0.08, 1.16), 'Shoulder.L')
bone('ForeArm.L', (-0.2, -0.08, 1.14), (-0.1, -0.22, 1.0), 'UpperArm.L')
bone('Hand.L', (-0.1, -0.22, 1.0), (-0.06, -0.3, 0.98), 'ForeArm.L')
bone('UpperLeg.R', (0.12, 0, 0.9), (0.12, 0, 0.5), 'Hips')
bone('LowerLeg.R', (0.12, 0, 0.48), (0.11, 0.02, 0.12), 'UpperLeg.R')
bone('Foot.R', (0.11, 0.02, 0.1), (0.11, -0.08, 0.04), 'LowerLeg.R')
bone('UpperLeg.L', (-0.12, 0, 0.9), (-0.12, 0, 0.5), 'Hips')
bone('LowerLeg.L', (-0.12, 0, 0.48), (-0.11, 0.02, 0.12), 'UpperLeg.L')
bone('Foot.L', (-0.11, 0.02, 0.1), (-0.11, -0.08, 0.04), 'LowerLeg.L')
bpy.ops.object.mode_set(mode='OBJECT')

GROUPS = {
    'Boot.R': 'Foot.R', 'Boot.L': 'Foot.L',
    'Greave.R': 'LowerLeg.R', 'Greave.L': 'LowerLeg.L',
    'Knee.R': 'LowerLeg.R', 'Knee.L': 'LowerLeg.L',
    'Thigh.R': 'UpperLeg.R', 'Thigh.L': 'UpperLeg.L',
    'Pelvis': 'Hips', 'Tasset': 'Hips',
    'Chest': 'Chest', 'Plastron': 'Chest', 'Collar': 'Chest',
    'Pauldron.R': 'Shoulder.R', 'Pauldron.L': 'Shoulder.L',
    'Arm.R': 'UpperArm.R', 'Arm.L': 'UpperArm.L',
    'Vambrace.R': 'ForeArm.R', 'Vambrace.L': 'ForeArm.L',
    'Gauntlet.R': 'Hand.R', 'Gauntlet.L': 'Hand.L',
    'Helm': 'Head', 'Brow': 'Head', 'Cheek.R': 'Head', 'Cheek.L': 'Head', 'Visor': 'Head',
    'Stock': 'Hand.R', 'Receiver': 'Hand.R', 'Barrel': 'Hand.R', 'Mag': 'Hand.R', 'Grip': 'Hand.R',
}
for obj in list(bpy.data.objects):
    if obj.type != 'MESH':
        continue
    bone_name = GROUPS.get(obj.name)
    if not bone_name:
        continue
    world = obj.matrix_world.copy()
    obj.parent = arm
    obj.parent_type = 'BONE'
    obj.parent_bone = bone_name
    obj.matrix_world = world

def clip(name, end, keys):
    act = bpy.data.actions.new(name)
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = act
    for bone_name, frames in keys.items():
        pb = arm.pose.bones[bone_name]
        pb.rotation_mode = 'XYZ'
        for frame, rot in frames:
            bpy.context.scene.frame_set(frame)
            pb.rotation_euler = Euler(rot, 'XYZ')
            pb.keyframe_insert('rotation_euler', frame=frame)
        if bone_name == 'Hips' and any(len(item) > 2 for item in frames):
            pass
    # hip bob stored as location on a parallel list
    act.frame_start = 1
    act.frame_end = end
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, act)
    strip.name = name
    arm.animation_data.action = None
    return act

def hip_bob(act, frames):
    arm.animation_data.action = act
    pb = arm.pose.bones['Hips']
    for frame, z in frames:
        bpy.context.scene.frame_set(frame)
        pb.location = (0, 0, z)
        pb.keyframe_insert('location', frame=frame)
    arm.animation_data.action = None

# Rest is the low-ready rifle pose. Clips are offsets from that.
idle = clip('Idle', 40, {
    'Spine': [(1, (0.04, 0, 0)), (20, (0.07, 0, 0.03)), (40, (0.04, 0, 0))],
    'Chest': [(1, (0.02, 0, 0)), (20, (-0.02, 0, -0.03)), (40, (0.02, 0, 0))],
    'Head': [(1, (0.05, 0, 0)), (20, (0.02, 0, 0)), (40, (0.05, 0, 0))],
})
hip_bob(idle, [(1, 0), (20, 0.012), (40, 0)])

run = clip('Run', 24, {
    'UpperLeg.R': [(1, (0.7, 0, 0)), (7, (0.1, 0, 0)), (13, (-0.55, 0, 0)), (19, (0.1, 0, 0)), (24, (0.7, 0, 0))],
    'UpperLeg.L': [(1, (-0.55, 0, 0)), (7, (0.1, 0, 0)), (13, (0.7, 0, 0)), (19, (0.1, 0, 0)), (24, (-0.55, 0, 0))],
    'LowerLeg.R': [(1, (0.2, 0, 0)), (7, (0.9, 0, 0)), (13, (0.25, 0, 0)), (19, (0.15, 0, 0)), (24, (0.2, 0, 0))],
    'LowerLeg.L': [(1, (0.25, 0, 0)), (7, (0.15, 0, 0)), (13, (0.2, 0, 0)), (19, (0.9, 0, 0)), (24, (0.25, 0, 0))],
    'UpperArm.R': [(1, (-0.35, 0, 0)), (13, (0.25, 0, 0)), (24, (-0.35, 0, 0))],
    'UpperArm.L': [(1, (0.25, 0, 0)), (13, (-0.35, 0, 0)), (24, (0.25, 0, 0))],
    'Spine': [(1, (0.08, 0, 0.08)), (13, (0.08, 0, -0.08)), (24, (0.08, 0, 0.08))],
    'Chest': [(1, (0.12, 0, 0)), (13, (0.12, 0, 0)), (24, (0.12, 0, 0))],
})
hip_bob(run, [(1, 0.02), (7, 0.05), (13, 0.02), (19, 0.05), (24, 0.02)])

strafe_l = clip('StrafeLeft', 24, {
    'UpperLeg.R': [(1, (0.15, 0, 0.35)), (12, (0.15, 0, -0.2)), (24, (0.15, 0, 0.35))],
    'UpperLeg.L': [(1, (0.15, 0, -0.2)), (12, (0.15, 0, 0.45)), (24, (0.15, 0, -0.2))],
    'LowerLeg.R': [(1, (0.2, 0, 0)), (12, (0.45, 0, 0)), (24, (0.2, 0, 0))],
    'LowerLeg.L': [(1, (0.45, 0, 0)), (12, (0.2, 0, 0)), (24, (0.45, 0, 0))],
    'Spine': [(1, (0.05, 0, 0.18)), (24, (0.05, 0, 0.18))],
    'Chest': [(1, (0.04, 0, 0.1)), (24, (0.04, 0, 0.1))],
})
strafe_r = clip('StrafeRight', 24, {
    'UpperLeg.R': [(1, (0.15, 0, -0.2)), (12, (0.15, 0, 0.45)), (24, (0.15, 0, -0.2))],
    'UpperLeg.L': [(1, (0.15, 0, 0.35)), (12, (0.15, 0, -0.2)), (24, (0.15, 0, 0.35))],
    'LowerLeg.L': [(1, (0.2, 0, 0)), (12, (0.45, 0, 0)), (24, (0.2, 0, 0))],
    'LowerLeg.R': [(1, (0.45, 0, 0)), (12, (0.2, 0, 0)), (24, (0.45, 0, 0))],
    'Spine': [(1, (0.05, 0, -0.18)), (24, (0.05, 0, -0.18))],
    'Chest': [(1, (0.04, 0, -0.1)), (24, (0.04, 0, -0.1))],
})

shoot = clip('Shoot', 14, {
    'UpperArm.R': [(1, (0, 0, 0)), (5, (-0.9, 0.2, -0.3)), (9, (-0.7, 0.15, -0.25)), (14, (0, 0, 0))],
    'ForeArm.R': [(1, (0, 0, 0)), (5, (-0.2, 0, 0)), (14, (0, 0, 0))],
    'UpperArm.L': [(1, (0, 0, 0)), (5, (-0.7, -0.15, 0.35)), (14, (0, 0, 0))],
    'ForeArm.L': [(1, (0, 0, 0)), (5, (-0.15, 0, 0)), (14, (0, 0, 0))],
    'Chest': [(1, (0, 0, 0)), (5, (0.05, 0, 0)), (8, (-0.04, 0, 0)), (14, (0, 0, 0))],
    'Head': [(1, (0, 0, 0)), (5, (-0.04, 0, 0)), (14, (0, 0, 0))],
})

death = clip('Death', 28, {
    'Hips': [(1, (0, 0, 0)), (10, (0.4, 0, 0.2)), (20, (1.1, 0, 0)), (28, (1.25, 0, 0))],
    'Spine': [(1, (0, 0, 0)), (12, (0.5, 0, 0.2)), (28, (0.7, 0, 0.1))],
    'Chest': [(1, (0, 0, 0)), (16, (0.4, 0, 0)), (28, (0.35, 0, 0))],
    'Head': [(1, (0, 0, 0)), (14, (0.6, 0, 0)), (28, (0.4, 0.2, 0))],
    'UpperArm.R': [(1, (0, 0, 0)), (18, (0.4, 0, -0.8)), (28, (0.2, 0, -1.0))],
    'UpperArm.L': [(1, (0, 0, 0)), (18, (0.3, 0, 0.9)), (28, (0.15, 0, 1.1))],
    'UpperLeg.R': [(1, (0, 0, 0)), (20, (0.3, 0, 0.2)), (28, (0.15, 0, 0.15))],
    'UpperLeg.L': [(1, (0, 0, 0)), (20, (-0.2, 0, -0.25)), (28, (-0.1, 0, -0.2))],
})

# Clear the posed frame so the export rest pose is the modeled stance.
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.select_all(action='SELECT')
bpy.ops.pose.transforms_clear()
bpy.ops.object.mode_set(mode='OBJECT')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    use_selection=False,
    export_apply=True,
    export_yup=True,
    export_animations=True,
    export_nla_strips=True,
    export_def_bones=False,
)
print('wrote', OUT, os.path.getsize(OUT))

# Front three-quarter still, used to judge the silhouette before the game shot.
bpy.ops.object.light_add(type='AREA', location=(1.4, -2.2, 2.4))
key = bpy.context.active_object
key.data.energy = 180
key.data.size = 2.2
bpy.ops.object.light_add(type='AREA', location=(-1.6, -1.2, 1.2))
fill = bpy.context.active_object
fill.data.energy = 40
fill.data.color = (1, 0.75, 0.62)
bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
ground = bpy.context.active_object
ground.data.materials.append(DARK)
for track in arm.animation_data.nla_tracks:
    track.mute = track.name != 'Idle'
bpy.context.scene.frame_set(1)
bpy.context.view_layer.update()
bpy.ops.object.camera_add(location=(0.35, -4.6, 0.9))
cam = bpy.context.active_object
cam.data.lens = 42
# 90° on X aims the camera (local -Z) along world +Y, straight at the figure.
cam.rotation_euler = Euler((math.radians(90), 0, 0), 'XYZ')
bpy.context.scene.camera = cam
zs = []
for obj in bpy.data.objects:
    if obj.type == 'MESH':
        for corner in obj.bound_box:
            zs.append((obj.matrix_world @ Vector(corner)).z)
for track in arm.animation_data.nla_tracks:
    track.mute = True
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.transforms_clear()
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.scene.frame_set(1)
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
for name in ('Helm', 'Boot.R', 'Chest'):
    src = bpy.data.objects[name]
    ev = src.evaluated_get(deps)
    mesh = ev.to_mesh()
    zs = [(ev.matrix_world @ v.co).z for v in mesh.vertices]
    print('eval', name, round(min(zs), 3), round(max(zs), 3))
    ev.to_mesh_clear()
for name in ('Helm', 'Boot.R', 'Chest', 'Barrel'):
    obj = bpy.data.objects.get(name)
    if obj:
        print(name, tuple(round(v, 3) for v in obj.matrix_world.translation))
print('height', min(zs), max(zs))
if bpy.context.scene.world is None:
    bpy.context.scene.world = bpy.data.worlds.new('Kiln')
bpy.context.scene.world.use_nodes = True
bpy.context.scene.render.engine = 'BLENDER_EEVEE'
bpy.context.scene.render.resolution_x = 960
bpy.context.scene.render.resolution_y = 1280
bpy.context.scene.render.film_transparent = False
bpy.context.scene.world.color = (0.08, 0.04, 0.035) if bpy.context.scene.world else (0.08, 0.04, 0.035)
if bpy.context.scene.world and bpy.context.scene.world.use_nodes:
    bg = bpy.context.scene.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.07, 0.035, 0.03, 1)
        bg.inputs[1].default_value = 1
bpy.context.scene.render.filepath = '/tmp/runner-front.png'
bpy.ops.render.render(write_still=True)
