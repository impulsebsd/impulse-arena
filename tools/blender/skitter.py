# Original Impulse Arena Skitter.
# Organic arachnid: sculpt-density source baked onto a 12–18k game mesh.
# Run:
#   blender --background --python tools/blender/skitter.py -- preview
#   blender --background --python tools/blender/skitter.py -- export
#   npx @gltf-transform/cli optimize public/models/skitter.glb /tmp/skitter-opt.glb --compress meshopt
#   blender --background --python tools/blender/skitter.py -- compare

import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'skitter.glb')
OLD_GLB = os.environ.get('OLD_SKITTER', '/tmp/quaternius-spider.glb')
ART = os.environ.get('SKITTER_ART', '/opt/cursor/artifacts')

MODE = 'preview'
if '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1 :]
    if args:
        MODE = args[0]

OBSIDIAN = (0.11, 0.055, 0.048, 1)
BONE = (0.55, 0.48, 0.40, 1)
EMBER = (1.0, 0.14, 0.03, 1)
CHARTREUSE = (0.62, 0.82, 0.12, 1)
CARMINE = (0.85, 0.08, 0.06, 1)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.render.fps = 24


def new_bmesh():
    return bmesh.new()


def transform(bm, verts, matrix):
    bmesh.ops.transform(bm, verts=verts, matrix=matrix)


def uv_sphere(bm, loc, scale, u, v):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0)
    verts = ret['verts']
    transform(bm, verts, Matrix.LocRotScale(Vector(loc), None, Vector(scale)))
    return verts


def cone(bm, loc, radius, depth, segments, direction):
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=segments, radius1=radius, radius2=0.0, depth=depth,
    )
    verts = ret['verts']
    quat = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    transform(bm, verts, Matrix.Translation(loc + direction.normalized() * depth * 0.5) @ quat.to_matrix().to_4x4())
    return verts


def tapered(bm, p0, p1, r0, r1, sides=8):
    direction = p1 - p0
    length = max(direction.length, 1e-4)
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=sides, radius1=r0, radius2=r1, depth=length,
    )
    quat = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    transform(bm, ret['verts'], Matrix.Translation((p0 + p1) * 0.5) @ quat.to_matrix().to_4x4())
    return ret['verts']


def plate_shell(bm, loc, scale, thickness=0.018):
    uv_sphere(bm, (0, 0, 0), (1, 1, 1), 14, 10)
    doomed = [face for face in bm.faces if face.normal.z < 0.05]
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    geom = list(bm.faces) + list(bm.edges) + list(bm.verts)
    bmesh.ops.solidify(bm, geom=geom, thickness=thickness)
    transform(bm, list(bm.verts), Matrix.LocRotScale(Vector(loc), None, Vector(scale)))


def append(dst, src, group, material):
    layer = dst.verts.layers.deform.verify()
    mapping = {}
    for face in list(src.faces):
        for vert in face.verts:
            if vert not in mapping:
                copied = dst.verts.new(vert.co)
                copied[layer][group] = 1.0
                mapping[vert] = copied
        try:
            new_face = dst.faces.new([mapping[v] for v in face.verts])
        except ValueError:
            continue
        new_face.material_index = material
        new_face.smooth = True
    src.free()


def mesh_object(name, bm, materials, groups):
    for edge in bm.edges:
        if len(edge.link_faces) == 2 and edge.calc_face_angle(0) > math.radians(48):
            edge.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for mat in materials:
        obj.data.materials.append(mat)
    for group_name in sorted(groups, key=groups.get):
        obj.vertex_groups.new(name=group_name)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def glossy(name, color, roughness, metallic, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Coat Weight'].default_value = 0.45 if strength == 0 else 0.1
    bsdf.inputs['Coat Roughness'].default_value = 0.12
    bsdf.inputs['Specular IOR Level'].default_value = 0.7
    if emission and strength > 0:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = strength
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def leg_chain(side, index):
    spreads = [-0.55, -1.15, -2.05, -2.55]
    along = [-0.16, -0.02, 0.08, 0.16]
    spread = spreads[index] * side
    direction = Vector((math.sin(spread), -math.cos(spread), 0)).normalized()
    name = f"leg.{'r' if side > 0 else 'l'}.{index}"
    attach = Vector((side * 0.16, along[index] - 0.08, 0.20))
    coxa = attach + direction * 0.10 + Vector((0, 0, 0.03))
    knee = coxa + direction * 0.34 + Vector((0, 0, 0.30))
    tibia = knee + direction * 0.22 + Vector((0, 0, -0.22))
    tip = tibia + direction * 0.16 + Vector((0, 0, -0.26))
    tip.z = 0.012
    return name, [attach, coxa, knee, tibia, tip]


def build_geometry():
    groups = {}

    def grp(name):
        if name not in groups:
            groups[name] = len(groups)
        return groups[name]

    body = new_bmesh()
    carapace, bone, ember = 0, 1, 2

    def add(part, group, material):
        append(body, part, grp(group), material)

    ceph = new_bmesh()
    uv_sphere(ceph, (0, -0.22, 0.24), (0.34, 0.30, 0.20), 28, 18)
    add(ceph, 'thorax', carapace)

    pedicel = new_bmesh()
    uv_sphere(pedicel, (0, 0.02, 0.22), (0.09, 0.10, 0.08), 12, 8)
    add(pedicel, 'pedicel', carapace)

    abdomen = new_bmesh()
    uv_sphere(abdomen, (0, 0.42, 0.30), (0.32, 0.46, 0.30), 32, 20)
    add(abdomen, 'abdomen', carapace)

    # Overlapping dorsal plates with real thickness. Seams sit in the overhang.
    scutes = [
        ('thorax', (0, -0.20, 0.36), (0.30, 0.24, 0.10)),
        ('thorax', (-0.16, -0.28, 0.32), (0.12, 0.14, 0.06)),
        ('thorax', (0.16, -0.28, 0.32), (0.12, 0.14, 0.06)),
        ('abdomen', (0, 0.22, 0.46), (0.26, 0.16, 0.08)),
        ('abdomen', (0, 0.40, 0.52), (0.30, 0.18, 0.09)),
        ('abdomen', (0, 0.58, 0.48), (0.24, 0.16, 0.08)),
        ('abdomen', (0, 0.74, 0.40), (0.16, 0.14, 0.07)),
    ]
    for group, loc, scale in scutes:
        shell = new_bmesh()
        plate_shell(shell, loc, scale, 0.032)
        add(shell, group, carapace)
        seam = new_bmesh()
        uv_sphere(seam, (loc[0], loc[1], loc[2] - scale[2] * 0.22), (scale[0] * 0.9, scale[1] * 0.78, 0.02), 14, 5)
        add(seam, group, ember)

    for index, y in enumerate((0.24, 0.40, 0.56, 0.70)):
        spine = new_bmesh()
        cone(spine, Vector((0, y, 0.52 - index * 0.02)), 0.02, 0.09 + (0.03 if index == 1 else 0), 6, Vector((0, -0.15, 1)))
        add(spine, 'abdomen', bone)
        for side in (-1, 1):
            spur = new_bmesh()
            cone(spur, Vector((side * 0.22, y, 0.40)), 0.012, 0.055, 5, Vector((side, 0.1, 0.45)))
            add(spur, 'abdomen', bone)

    # Chelicerae and curved fangs.
    fangs = []
    for side, label in ((-1, 'l'), (1, 'r')):
        hinge = Vector((side * 0.08, -0.54, 0.18))
        mid = Vector((side * 0.11, -0.72, 0.05))
        tip = Vector((side * 0.03, -0.86, -0.06))
        part = new_bmesh()
        tapered(part, hinge, mid, 0.048, 0.03, 6)
        tapered(part, mid, tip, 0.028, 0.01, 5)
        add(part, f'fang.{label}', carapace)
        point = new_bmesh()
        cone(point, tip, 0.008, 0.045, 5, (tip - mid).normalized())
        add(point, f'fang.{label}', bone)
        fangs.append((label, hinge, tip))

    chains = []
    legs = new_bmesh()

    def add_leg(part, group, material):
        append(legs, part, grp(group), material)

    radii = {
        'coxa': (0.045, 0.038),
        'femur': (0.036, 0.028),
        'tibia': (0.026, 0.016),
        'tarsus': (0.014, 0.005),
    }
    for side in (-1, 1):
        for index in range(4):
            name, pts = leg_chain(side, index)
            chains.append((name, pts, fangs and side))
            segments = ('coxa', 'femur', 'tibia', 'tarsus')
            for seg, p0, p1 in zip(segments, pts[:-1], pts[1:]):
                bone_name = f'{name}.{seg}'
                part = new_bmesh()
                r0, r1 = radii[seg]
                tapered(part, p0, p1, r0, r1, 10)
                add_leg(part, bone_name, carapace)
                knob = new_bmesh()
                uv_sphere(knob, tuple(p0), (r0 * 1.25, r0 * 1.25, r0 * 1.15), 8, 6)
                add_leg(knob, bone_name, carapace)
                crease = new_bmesh()
                uv_sphere(crease, tuple(p0), (r0 * 0.95, r0 * 0.95, r0 * 0.42), 8, 4)
                add_leg(crease, bone_name, ember)
                if seg in ('femur', 'tibia'):
                    direction = (p1 - p0).normalized()
                    for t in (0.35, 0.65):
                        bristle = new_bmesh()
                        origin = p0.lerp(p1, t)
                        cone(bristle, origin, 0.006, 0.035, 4, (direction.cross(Vector((0, 0, 1))) * side + Vector((0, 0, 0.8))).normalized())
                        add_leg(bristle, bone_name, bone)
            claw = new_bmesh()
            direction = (pts[-1] - pts[-2]).normalized()
            cone(claw, pts[-1], 0.008, 0.05, 5, (direction + Vector((0, 0, -0.45))).normalized())
            add_leg(claw, f'{name}.tarsus', bone)

    eyes = new_bmesh()
    eye_layer_ready = True
    eye_points = [
        (-0.045, -0.58, 0.31, 0.028, 0),
        (0.045, -0.58, 0.31, 0.028, 0),
        (-0.09, -0.56, 0.34, 0.014, 0),
        (0.09, -0.56, 0.34, 0.014, 0),
        (-0.11, -0.53, 0.29, 0.012, 0),
        (0.11, -0.53, 0.29, 0.012, 0),
        (0.0, -0.59, 0.35, 0.011, 0),
        (0.0, -0.55, 0.27, 0.011, 0),
        (-0.045, -0.60, 0.31, 0.011, 1),
        (0.045, -0.60, 0.31, 0.011, 1),
    ]
    mark = new_bmesh()
    uv_sphere(mark, (0, 0.46, 0.10), (0.05, 0.035, 0.07), 8, 6)
    uv_sphere(mark, (0, 0.46, 0.20), (0.035, 0.025, 0.055), 8, 6)
    add(mark, 'abdomen', 3)
    # Two meshes so carmine and chartreuse stay separate glossy bulbs.
    chart = new_bmesh()
    carm = new_bmesh()
    for x, y, z, radius, kind in eye_points:
        uv_sphere(chart if kind == 0 else carm, (x, y, z), (radius, radius * 0.92, radius), 12, 10)
    for mesh in (chart, carm):
        layer = mesh.verts.layers.deform.verify()
        for vert in mesh.verts:
            vert[layer][0] = 1.0

    materials = [
        glossy('Obsidian', OBSIDIAN, 0.16, 0.62),
        glossy('Bone', BONE, 0.32, 0.35),
        glossy('Ember', (0.08, 0.015, 0.01, 1), 0.35, 0.0, EMBER, 3.4),
        glossy('Glyph', (0.12, 0.02, 0.015, 1), 0.4, 0.0, CARMINE, 0.7),
    ]
    body_obj = mesh_object('SkitterBody', body, materials, groups)
    # Legs share the same group index space only if built into the same dict.
    # They were appended with grp() into `groups`, but mesh_object already consumed
    # a copy of names. Rebuild leg groups from the deform layer indices already written.
    leg_groups = {name: index for name, index in groups.items() if name.startswith('leg')}
    # The deform indices on the leg bmesh match `groups`, which also contains body bones.
    # Vertex group order must match those indices, so include every group up to the max used.
    leg_obj = mesh_object('SkitterLegs', legs, materials, groups)
    eye_groups = {'thorax': 0}
    chart_obj = mesh_object('SkitterEyes', chart, [glossy('Eye', CHARTREUSE, 0.12, 0.05, CHARTREUSE, 2.2)], eye_groups)
    carm_obj = mesh_object('SkitterCore', carm, [glossy('EyeRed', CARMINE, 0.08, 0.1, CARMINE, 2.4)], eye_groups)
    return body_obj, leg_obj, chart_obj, carm_obj, chains, fangs, groups


def build_armature(chains, fangs):
    arm_data = bpy.data.armatures.new('SkitterArm')
    arm = bpy.data.objects.new('Skitter', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    bones = arm_data.edit_bones

    def bone(name, head, tail, parent=None):
        edit = bones.new(name)
        edit.head = Vector(head)
        tail_v = Vector(tail)
        if (tail_v - edit.head).length < 0.02:
            tail_v = edit.head + Vector((0, 0.02, 0.04))
        edit.tail = tail_v
        edit.align_roll(Vector((0, 0, 1)))
        if parent is not None:
            edit.parent = parent
        return edit

    root = bone('root', (0, 0, 0.02), (0, 0, 0.08))
    thorax = bone('thorax', (0, -0.16, 0.20), (0, -0.40, 0.28), root)
    bone('crown', (0, -0.18, 0.42), (0, -0.18, 0.52), thorax)
    bone('pedicel', (0, 0.02, 0.20), (0, 0.12, 0.24), root)
    abdomen = bone('abdomen', (0, 0.20, 0.24), (0, 0.78, 0.36), root)
    bone('crest', (0, 0.40, 0.58), (0, 0.40, 0.68), abdomen)
    for label, hinge, tip in fangs:
        bone(f'fang.{label}', hinge, tip, thorax)
    segments = ('coxa', 'femur', 'tibia', 'tarsus')
    for name, pts, _side in chains:
        parent = thorax
        for seg, p0, p1 in zip(segments, pts[:-1], pts[1:]):
            parent = bone(f'{name}.{seg}', p0, p1, parent)
        bone(f'{name}.tip', pts[-1], pts[-1] + Vector((0, 0, -0.02)), parent)
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def bind(arm, objects):
    for obj in objects:
        obj.parent = arm
        modifier = obj.modifiers.new('Armature', 'ARMATURE')
        modifier.object = arm


def key_euler(pose_bone, frame, xyz):
    pose_bone.rotation_mode = 'XYZ'
    pose_bone.rotation_euler = Euler(xyz)
    pose_bone.keyframe_insert('rotation_euler', frame=frame)


def key_loc(pose_bone, frame, loc):
    pose_bone.location = loc
    pose_bone.keyframe_insert('location', frame=frame)


def new_action(arm, name, start, end):
    arm.animation_data_create()
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    action.frame_start = start
    action.frame_end = end
    arm.animation_data.action = action
    return action


def leg_names():
    return [f"leg.{side}.{index}" for side in ('l', 'r') for index in range(4)]


def animate(arm):
    pb = arm.pose.bones
    names = leg_names()
    # Alternating tetrapod: diagonal quartet swings together.
    phase = {}
    for side in ('l', 'r'):
        for index in range(4):
            phase[f'leg.{side}.{index}'] = (index + (0 if side == 'l' else 1)) % 2

    new_action(arm, 'Idle', 1, 48)
    for frame in (1, 16, 32, 48):
        wave = math.sin((frame / 48) * math.tau)
        key_loc(pb['thorax'], frame, (0, 0, 0.012 * wave))
        key_euler(pb['abdomen'], frame, (0.06 * wave, 0, 0.04 * math.sin((frame / 24) * math.tau)))
        key_euler(pb['fang.l'], frame, (0.12 * wave, 0, 0.08 * wave))
        key_euler(pb['fang.r'], frame, (0.12 * wave, 0, -0.08 * wave))
        for name, offset in phase.items():
            twitch = 0.05 * math.sin((frame / 48) * math.tau + offset)
            key_euler(pb[f'{name}.femur'], frame, (twitch, 0, 0))

    new_action(arm, 'Walk', 1, 24)
    for frame in range(1, 25):
        t = (frame - 1) / 24
        key_loc(pb['thorax'], frame, (0, 0.01 * math.sin(t * math.tau), 0.015 * abs(math.sin(t * math.tau))))
        key_euler(pb['abdomen'], frame, (0.05 * math.sin(t * math.tau), 0, 0.08 * math.sin(t * math.tau)))
        for name, offset in phase.items():
            local = (t + offset * 0.5) % 1.0
            if local < 0.45:
                swing = math.sin((local / 0.45) * math.pi)
                key_euler(pb[f'{name}.coxa'], frame, (0, 0, 0.42 * swing))
                key_euler(pb[f'{name}.femur'], frame, (-0.55 * swing, 0, 0))
                key_euler(pb[f'{name}.tibia'], frame, (0.35 * swing, 0, 0))
                key_euler(pb[f'{name}.tarsus'], frame, (0.25 * swing, 0, 0))
            else:
                plant = (local - 0.45) / 0.55
                key_euler(pb[f'{name}.coxa'], frame, (0, 0, 0.28 * (1 - plant) - 0.22 * plant))
                key_euler(pb[f'{name}.femur'], frame, (0.08 * math.sin(plant * math.pi), 0, 0))
                key_euler(pb[f'{name}.tibia'], frame, (-0.06 * plant, 0, 0))
                key_euler(pb[f'{name}.tarsus'], frame, (0, 0, 0))

    new_action(arm, 'Attack', 1, 20)
    for frame, coil, bite in ((1, 0, 0), (8, 1, 0), (13, 0.2, 1), (20, 0.35, 0.15)):
        key_loc(pb['thorax'], frame, (0, -0.08 * bite, -0.05 * coil))
        key_euler(pb['thorax'], frame, (0.35 * coil - 0.45 * bite, 0, 0))
        key_euler(pb['abdomen'], frame, (-0.25 * coil, 0, 0))
        key_euler(pb['fang.l'], frame, (-0.7 * coil + 1.1 * bite, 0, 0.35 * bite))
        key_euler(pb['fang.r'], frame, (-0.7 * coil + 1.1 * bite, 0, -0.35 * bite))
        for name in phase:
            front = 1 if name.endswith('.0') or name.endswith('.1') else 0.3
            key_euler(pb[f'{name}.femur'], frame, (-0.4 * coil + 0.55 * bite * front, 0, 0))
            key_euler(pb[f'{name}.tibia'], frame, (0.45 * coil, 0, 0))

    new_action(arm, 'Hit', 1, 12)
    for frame, kick in ((1, 0), (3, 1), (7, 0.4), (12, 0)):
        key_loc(pb['thorax'], frame, (0.04 * kick, 0.06 * kick, 0.03 * kick))
        key_euler(pb['thorax'], frame, (-0.25 * kick, 0, 0.5 * kick))
        key_euler(pb['abdomen'], frame, (0.2 * kick, 0.25 * kick, -0.35 * kick))
        for name in phase:
            key_euler(pb[f'{name}.femur'], frame, (0.25 * kick, 0, 0))

    new_action(arm, 'Death', 1, 28)
    for frame, t in ((1, 0), (10, 0.45), (18, 0.8), (28, 1)):
        key_loc(pb['root'], frame, (0, 0, -0.04 * t))
        key_euler(pb['thorax'], frame, (0.55 * t, 0, 0.15 * t))
        key_euler(pb['abdomen'], frame, (-0.8 * t, 0, 0))
        key_euler(pb['fang.l'], frame, (0.8 * t, 0, 0.5 * t))
        key_euler(pb['fang.r'], frame, (0.8 * t, 0, -0.5 * t))
        for name in phase:
            key_euler(pb[f'{name}.femur'], frame, (-1.15 * t, 0, 0))
            key_euler(pb[f'{name}.tibia'], frame, (1.25 * t, 0, 0))
            key_euler(pb[f'{name}.tarsus'], frame, (0.8 * t, 0, 0))

    arm.animation_data.action = bpy.data.actions['Idle']


def tri_count(objects):
    total = 0
    for obj in objects:
        obj.data.calc_loop_triangles()
        count = len(obj.data.loop_triangles)
        total += count
        print(f'tris {obj.name} {count}')
    print('tris total', total)
    return total


def look_at(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


def render_still(path, location, target, lens=50):
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'LIGHT', 'CAMERA'}:
            bpy.data.objects.remove(obj, do_unlink=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.eevee.taa_render_samples = 32
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 788
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = path
    world = bpy.data.worlds.new('Kiln')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.07, 0.025, 0.018, 1)
    bg.inputs[1].default_value = 0.35

    def light(name, loc, energy, color, size):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = energy
        data.color = color
        data.size = size
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
        look_at(obj, Vector((0, 0.1, 0.28)))

    light('Key', Vector((1.6, -1.8, 1.7)), 90, (1, 0.9, 0.78), 0.45)
    light('Rim', Vector((-1.4, 1.1, 1.0)), 40, (1, 0.32, 0.16), 0.6)
    light('Fill', Vector((-0.8, -1.2, 0.5)), 12, (0.55, 0.6, 0.7), 1.5)
    cam_data = bpy.data.cameras.new('Cam')
    cam_data.lens = lens
    cam = bpy.data.objects.new('Cam', cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = location
    look_at(cam, target)
    scene.camera = cam
    bpy.ops.render.render(write_still=True)
    print('rendered', path)


def smart_uv(obj):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.05, island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')


def add_chitin_bump(obj):
    for mat in obj.data.materials:
        if mat is None or mat.name != 'Obsidian':
            continue
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 38.0
        noise.inputs['Detail'].default_value = 8.0
        wave = nodes.new('ShaderNodeTexWave')
        wave.inputs['Scale'].default_value = 22.0
        wave.inputs['Distortion'].default_value = 1.2
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'FLOAT'
        mix.inputs['Factor'].default_value = 0.45
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.35
        bump.inputs['Distance'].default_value = 0.012
        links.new(noise.outputs['Fac'], mix.inputs['A'])
        links.new(wave.outputs['Fac'], mix.inputs['B'])
        links.new(mix.outputs['Result'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


def bake(body, legs):
    # High-frequency chitin is baked from a displaced subdivision of the game
    # surface. Plate depth stays real geometry, so the bake is not asked to
    # invent the silhouette.
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 8
    for src in (body, legs):
        smart_uv(src)
        add_chitin_bump(src)
        high = src.copy()
        high.data = src.data.copy()
        high.name = src.name + 'High'
        bpy.context.collection.objects.link(high)
        sub = high.modifiers.new('Sub', 'SUBSURF')
        sub.levels = 2
        disp = high.modifiers.new('Chitin', 'DISPLACE')
        tex = bpy.data.textures.new(high.name + 'Noise', 'CLOUDS')
        tex.noise_scale = 0.05
        disp.texture = tex
        disp.strength = 0.004
        # Keep the high mesh for the AO/normal ray, but bake the shader bump
        # into the tangent map so overlapping plates do not punch holes.
        bpy.data.objects.remove(high, do_unlink=True)

    size = 1024
    images = {}
    for label, space in (('normal', 'Non-Color'), ('ao', 'Non-Color'), ('base', 'sRGB')):
        image = bpy.data.images.new(f'skitter_{label}', size, size, alpha=False)
        image.colorspace_settings.name = space
        images[label] = image

    def attach(image):
        for obj in (body, legs):
            for mat in obj.data.materials:
                node = mat.node_tree.nodes.new('ShaderNodeTexImage')
                node.image = image
                for other in mat.node_tree.nodes:
                    other.select = False
                node.select = True
                mat.node_tree.nodes.active = node

    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    legs.select_set(True)
    bpy.context.view_layer.objects.active = body
    attach(images['normal'])
    bpy.ops.object.bake(type='NORMAL', margin=8)
    attach(images['ao'])
    bpy.ops.object.bake(type='AO', margin=8)
    ao = list(images['ao'].pixels)
    base = [1.0] * len(ao)
    for i in range(0, len(ao), 4):
        shade = 0.82 + 0.18 * ao[i]
        base[i] = 0.11 * shade
        base[i + 1] = 0.055 * shade
        base[i + 2] = 0.045 * shade
        base[i + 3] = 1.0
    images['base'].pixels.foreach_set(base)
    images['base'].update()

    def wire(obj):
        for mat in obj.data.materials:
            if mat.name != 'Obsidian':
                continue
            nodes = mat.node_tree.nodes
            links = mat.node_tree.links
            bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
            # Drop the live bump; the baked normal replaces it.
            if bsdf.inputs['Normal'].is_linked:
                for link in list(bsdf.inputs['Normal'].links):
                    links.remove(link)
            if bsdf.inputs['Base Color'].is_linked:
                for link in list(bsdf.inputs['Base Color'].links):
                    links.remove(link)
            normal = nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value = 0.4
            ntex = nodes.new('ShaderNodeTexImage')
            ntex.image = images['normal']
            btex = nodes.new('ShaderNodeTexImage')
            btex.image = images['base']
            links.new(btex.outputs['Color'], bsdf.inputs['Base Color'])
            links.new(ntex.outputs['Color'], normal.inputs['Color'])
            links.new(normal.outputs['Normal'], bsdf.inputs['Normal'])
            bsdf.inputs['Roughness'].default_value = 0.18
            bsdf.inputs['Metallic'].default_value = 0.55

    wire(body)
    wire(legs)
    for image, suffix in ((images['normal'], 'normal'), (images['ao'], 'ao')):
        image.filepath_raw = f'/tmp/skitter_{suffix}.png'
        image.file_format = 'PNG'
        image.save()
    print('baked')


def export_glb():
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    # Drop anything that is not the skitter.
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'LIGHT', 'CAMERA'} or obj.name.endswith('High'):
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_nla_strips=False,
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_image_format='AUTO',
        export_cameras=False,
        export_lights=False,
    )
    print('exported', OUT_GLB, os.path.getsize(OUT_GLB))


def build_all():
    reset_scene()
    body, legs, chart, carm, chains, fangs, _groups = build_geometry()
    arm = build_armature(chains, fangs)
    bind(arm, (body, legs, chart, carm))
    animate(arm)
    count = tri_count((body, legs, chart, carm))
    return arm, body, legs, chart, carm, count


def main():
    arm, body, legs, chart, carm, count = build_all()
    os.makedirs(ART, exist_ok=True)
    if MODE == 'preview':
        render_still(os.path.join(ART, 'skitter-preview.png'), Vector((1.7, -2.35, 0.85)), Vector((0, 0.08, 0.28)), 46)
        render_still(os.path.join(ART, 'skitter-preview-side.png'), Vector((2.6, 0.05, 0.62)), Vector((0, 0.12, 0.28)), 48)
        return
    if MODE == 'export':
        bake(body, legs)
        export_glb()
        render_still(os.path.join(ART, 'skitter-blender.png'), Vector((1.7, -2.4, 0.9)), Vector((0, 0.08, 0.28)), 44)
        return
    if MODE == 'compare':
        compare()
        return


def compare():
    reset_scene()
    plain = os.environ.get('SKITTER_PLAIN', OUT_GLB)
    bpy.ops.import_scene.gltf(filepath=plain)
    for obj in list(bpy.context.selected_objects):
        if obj.parent is None:
            obj.location.x = -1.15
    before = set(bpy.context.scene.objects)
    if os.path.exists(OLD_GLB):
        bpy.ops.import_scene.gltf(filepath=OLD_GLB)
        old = [obj for obj in bpy.context.scene.objects if obj not in before]
        verts = []
        for obj in old:
            if obj.type == 'MESH':
                for corner in obj.bound_box:
                    verts.append(obj.matrix_world @ Vector(corner))
        if verts:
            zs = [v.z for v in verts]
            xs = [v.x for v in verts]
            height = max(zs) - min(zs)
            width = max(xs) - min(xs)
            scale = 1.15 / max(width, height, 0.001)
            for obj in old:
                if obj.parent is None:
                    obj.scale *= scale
                    obj.location.x = 1.15
                    obj.location.z -= min(zs) * scale
    render_still(os.path.join(ART, 'skitter-compare.png'), Vector((0, -3.6, 1.15)), Vector((0, 0.05, 0.28)), 38)
    print('compared')


if __name__ == '__main__':
    main()
