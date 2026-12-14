# Original Impulse Arena Skitter.
# Arachnid-beetle kiln creature: plates, ridges, fangs, eye cluster, eight jointed legs.
# Run: blender --background --python tools/blender/skitter.py -- preview
#      blender --background --python tools/blender/skitter.py -- export
#      npx @gltf-transform/cli optimize public/models/skitter.glb public/models/skitter.glb --compress meshopt
#      blender --background --python tools/blender/skitter.py -- turntable

import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'skitter.glb')
ART = os.environ.get('SKITTER_ART', '/opt/cursor/artifacts')

MODE = 'preview'
if '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1 :]
    if args:
        MODE = args[0]

CHARCOAL = (0.045, 0.028, 0.026, 1)
BONE = (0.28, 0.24, 0.20, 1)
EMBER = (1.0, 0.16, 0.04, 1)
CHARTREUSE = (0.72, 0.86, 0.16, 1)
SOCKET = (0.012, 0.008, 0.008, 1)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.render.fps = 24
    scene.frame_start = 1
    scene.frame_end = 48


def new_bmesh():
    return bmesh.new()


def cube(bm, loc, scale, bevel=0.0, segments=1):
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret['verts']
    bmesh.ops.scale(bm, verts=verts, vec=scale)
    if bevel > 0:
        edges = list(bm.edges)
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=segments, profile=0.5, affect='EDGES')
        verts = list(bm.verts)
    bmesh.ops.translate(bm, verts=verts, vec=loc)
    return list(bm.verts)


def cone(bm, loc, radius, depth, segments, direction):
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=True,
        segments=segments,
        radius1=radius,
        radius2=0.0,
        depth=depth,
    )
    verts = ret['verts']
    quat = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=quat.to_matrix().to_4x4())
    mid = loc + direction.normalized() * (depth * 0.5)
    bmesh.ops.translate(bm, verts=verts, vec=mid)
    return verts


def prism(bm, p0, p1, r0, r1, sides):
    direction = p1 - p0
    length = direction.length
    if length < 1e-5:
        return []
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=sides,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    verts = ret['verts']
    quat = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    center = (p0 + p1) * 0.5
    rot = quat.to_matrix().to_4x4()
    bmesh.ops.transform(bm, verts=verts, matrix=Matrix.Translation(center) @ rot)
    return verts


def uvsphere(bm, loc, radius, u, v):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=radius)
    bmesh.ops.translate(bm, verts=ret['verts'], vec=loc)
    return ret['verts']


PACK = {'i': 0}
PACK_COLS = 12


def box_uv(bm):
    layer = bm.loops.layers.uv.new('UVMap')
    for face in bm.faces:
        normal = face.normal
        if abs(normal.z) >= abs(normal.x) and abs(normal.z) >= abs(normal.y):
            axes = (0, 1)
        elif abs(normal.x) >= abs(normal.y):
            axes = (1, 2)
        else:
            axes = (0, 2)
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = (co[axes[0]], co[axes[1]])
    coords = [loop[layer].uv for face in bm.faces for loop in face.loops]
    if not coords:
        return
    min_u = min(uv.x for uv in coords)
    max_u = max(uv.x for uv in coords)
    min_v = min(uv.y for uv in coords)
    max_v = max(uv.y for uv in coords)
    span_u = max(max_u - min_u, 1e-5)
    span_v = max(max_v - min_v, 1e-5)
    index = PACK['i']
    PACK['i'] += 1
    col = index % PACK_COLS
    row = index // PACK_COLS
    cell = 1.0 / PACK_COLS
    margin = 0.003
    for uv in coords:
        u = (uv.x - min_u) / span_u
        v = (uv.y - min_v) / span_v
        uv.x = col * cell + margin + u * (cell - 2 * margin)
        uv.y = row * cell + margin + v * (cell - 2 * margin)


def append(dst, src, group, material):
    box_uv(src)
    layer = dst.verts.layers.deform.verify()
    src_uv = src.loops.layers.uv.active
    dst_uv = dst.loops.layers.uv.verify()
    mapping = {}
    for face in src.faces:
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
        new_face.smooth = face.smooth
        for loop, src_loop in zip(new_face.loops, face.loops):
            loop[dst_uv].uv = src_loop[src_uv].uv.copy()
    src.free()


def mark_sharp(bm, degrees=38):
    limit = math.radians(degrees)
    for edge in bm.edges:
        if len(edge.link_faces) == 2 and edge.calc_face_angle(0) > limit:
            edge.smooth = False
    for face in bm.faces:
        face.smooth = True


def mesh_object(name, bm, materials, groups):
    mark_sharp(bm)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for mat in materials:
        obj.data.materials.append(mat)
    ordered = sorted(groups, key=groups.get)
    for group_name in ordered:
        obj.vertex_groups.new(name=group_name)
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def principled(name, color, roughness, metallic, emission=None, emission_strength=0.0, bump=0.0):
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
    if emission and emission_strength > 0:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if bump > 0:
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 48.0
        noise.inputs['Detail'].default_value = 6.0
        bump_node = nodes.new('ShaderNodeBump')
        bump_node.inputs['Strength'].default_value = bump
        bump_node.inputs['Distance'].default_value = 0.02
        links.new(noise.outputs['Fac'], bump_node.inputs['Height'])
        links.new(bump_node.outputs['Normal'], bsdf.inputs['Normal'])
        wave = nodes.new('ShaderNodeTexWave')
        wave.inputs['Scale'].default_value = 18.0
        wave.inputs['Distortion'].default_value = 1.4
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'FLOAT'
        mix.inputs['Factor'].default_value = 0.45
        links.new(noise.outputs['Fac'], mix.inputs['A'])
        links.new(wave.outputs['Fac'], mix.inputs['B'])
        links.new(mix.outputs['Result'], bump_node.inputs['Height'])
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def carapace_material():
    mat = principled('Carapace', CHARCOAL, 0.78, 0.18, bump=0.28)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 7.0
    noise.inputs['Detail'].default_value = 3.0
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[0].color = (0.03, 0.018, 0.016, 1)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.09, 0.055, 0.045, 1)
    voro = nodes.new('ShaderNodeTexVoronoi')
    voro.feature = 'DISTANCE_TO_EDGE'
    voro.inputs['Scale'].default_value = 5.5
    crack = nodes.new('ShaderNodeValToRGB')
    crack.color_ramp.elements[0].position = 0.0
    crack.color_ramp.elements[0].color = EMBER
    crack.color_ramp.elements[1].position = 0.008
    crack.color_ramp.elements[1].color = (0, 0, 0, 1)
    links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(voro.outputs['Distance'], crack.inputs['Fac'])
    links.new(crack.outputs['Color'], bsdf.inputs['Emission Color'])
    crack.color_ramp.elements[1].position = 0.004
    bsdf.inputs['Emission Strength'].default_value = 0.45
    return mat


def build_creature():
    groups = {}

    def grp(name):
        if name not in groups:
            groups[name] = len(groups)
        return groups[name]

    body = new_bmesh()

    def add(part, group, material):
        append(body, part, grp(group), material)

    def scute(loc, scale, group, lift=0.045):
        rim = new_bmesh()
        cube(rim, loc, scale, bevel=0.014, segments=1)
        add(rim, group, carapace)
        plate = new_bmesh()
        inner = (scale[0] * 0.84, scale[1] * 0.7, scale[2] * 0.42)
        raised = (loc[0], loc[1], loc[2] + lift)
        cube(plate, raised, inner, bevel=0.008, segments=1)
        add(plate, group, carapace)
        crack = new_bmesh()
        cube(crack, (loc[0], loc[1] - scale[1] * 0.48, loc[2] + 0.01), (scale[0] * 0.88, 0.01, 0.008))
        add(crack, group, ember)

    carapace = 0
    bone = 1
    ember = 2
    socket = 3

    # Cephalothorax: a wide hunting wedge, brow over a recessed face.
    shell = new_bmesh()
    cube(shell, (0, -0.28, 0.26), (0.78, 0.52, 0.26), bevel=0.04, segments=2)
    add(shell, 'thorax', carapace)
    scute((0, -0.22, 0.38), (0.62, 0.34, 0.06), 'thorax')
    scute((-0.24, -0.30, 0.34), (0.22, 0.22, 0.05), 'thorax', 0.03)
    scute((0.24, -0.30, 0.34), (0.22, 0.22, 0.05), 'thorax', 0.03)
    brow = new_bmesh()
    cube(brow, (0, -0.50, 0.34), (0.58, 0.10, 0.07), bevel=0.016, segments=1)
    add(brow, 'thorax', carapace)
    for side in (-1, 1):
        horn = new_bmesh()
        cone(horn, Vector((side * 0.22, -0.42, 0.40)), 0.028, 0.09, 5, Vector((side * 0.2, -0.35, 0.9)))
        add(horn, 'thorax', bone)

    # Pinched waist, then a raised segmented abdomen.
    waist = new_bmesh()
    cube(waist, (0, 0.02, 0.22), (0.28, 0.16, 0.14), bevel=0.02, segments=1)
    add(waist, 'thorax', socket)

    tergites = [
        (0.18, 0.50, 0.22, 0.30),
        (0.36, 0.62, 0.24, 0.38),
        (0.54, 0.56, 0.22, 0.34),
        (0.70, 0.42, 0.18, 0.28),
    ]
    for index, (y, width, length, height) in enumerate(tergites):
        belly = new_bmesh()
        cube(belly, (0, y, height - 0.10), (width * 0.72, length, 0.12), bevel=0.02, segments=1)
        add(belly, 'abdomen', socket)
        scute((0, y, height), (width, length, 0.07), 'abdomen', 0.04)
        ridge = new_bmesh()
        cube(ridge, (0, y, height + 0.07), (0.045, length * 0.7, 0.03), bevel=0.008)
        add(ridge, 'abdomen', carapace)
        spine = new_bmesh()
        cone(spine, Vector((0, y, height + 0.08)), 0.022, 0.08 + (0.03 if index == 1 else 0), 5, Vector((0, -0.2, 1)))
        add(spine, 'abdomen', bone)
        groove = new_bmesh()
        cube(groove, (0, y - length * 0.55, height - 0.01), (width * 0.7, 0.018, 0.02))
        add(groove, 'abdomen', ember)
        for side in (-1, 1):
            spur = new_bmesh()
            cone(spur, Vector((side * width * 0.48, y, height)), 0.016, 0.055, 4, Vector((side, 0.05, 0.4)))
            add(spur, 'abdomen', bone)

    # Legs. Forward is -Y. Spread angles fan from the thorax.
    leg_plan = [
        (-1, 0, -0.42, -0.42),
        (-1, 1, -0.95, -0.18),
        (-1, 2, -1.7, 0.12),
        (-1, 3, -2.35, 0.22),
        (1, 0, 0.42, -0.42),
        (1, 1, 0.95, -0.18),
        (1, 2, 1.7, 0.12),
        (1, 3, 2.35, 0.22),
    ]
    chains = []
    for side, index, spread, along in leg_plan:
        direction = Vector((math.sin(spread), -math.cos(spread), 0)).normalized()
        name = f'leg.{"r" if side > 0 else "l"}.{index}'
        attach = Vector((side * 0.26, along, 0.22))
        coxa_end = attach + direction * 0.14 + Vector((0, 0, 0.02))
        femur_end = coxa_end + direction * 0.28 + Vector((0, 0, 0.16))
        tibia_end = femur_end + direction * 0.16 + Vector((0, 0, -0.36))
        tibia_end.z = 0.012
        chains.append((name, attach, coxa_end, femur_end, tibia_end))
        segments = (
            (f'{name}.coxa', attach, coxa_end, 0.05, 0.04, carapace),
            (f'{name}.femur', coxa_end, femur_end, 0.042, 0.03, carapace),
            (f'{name}.tibia', femur_end, tibia_end, 0.028, 0.014, carapace),
        )
        for bone_name, p0, p1, r0, r1, material in segments:
            part = new_bmesh()
            prism(part, p0, p1, r0, r1, 7)
            add(part, bone_name, material)
            knob = new_bmesh()
            uvsphere(knob, tuple(p0), r0 * 0.85, 8, 5)
            add(knob, bone_name, carapace)
        claw = new_bmesh()
        hook = tibia_end + direction * 0.06 + Vector((0, 0, -0.04))
        prism(claw, tibia_end, hook, 0.016, 0.004, 5)
        add(claw, f'{name}.tibia', bone)
        spur = new_bmesh()
        cone(spur, femur_end, 0.014, 0.055, 4, (direction + Vector((0, 0, 0.85))).normalized())
        add(spur, f'{name}.femur', bone)

    # Mandibles: two sickles under the brow.
    mandibles = []
    for side, label in ((-1, 'l'), (1, 'r')):
        hinge = Vector((side * 0.08, -0.50, 0.20))
        mid = Vector((side * 0.14, -0.66, 0.10))
        tip = Vector((side * 0.04, -0.78, 0.0))
        part = new_bmesh()
        prism(part, hinge, mid, 0.05, 0.032, 5)
        prism(part, mid, tip, 0.03, 0.006, 5)
        add(part, f'mandible.{label}', carapace)
        fang = new_bmesh()
        cone(fang, tip, 0.012, 0.05, 4, (tip - mid).normalized())
        add(fang, f'mandible.{label}', bone)
        mandibles.append((label, hinge, tip))

    # Eye cluster, small and numerous, set in a dark socket.
    eyes = new_bmesh()
    eye_points = [
        (-0.06, -0.50, 0.30, 0.018),
        (0.06, -0.50, 0.30, 0.018),
        (-0.025, -0.505, 0.33, 0.012),
        (0.025, -0.505, 0.33, 0.012),
        (-0.10, -0.49, 0.28, 0.011),
        (0.10, -0.49, 0.28, 0.011),
        (0.0, -0.51, 0.275, 0.012),
        (0.0, -0.495, 0.345, 0.009),
    ]
    for x, y, z, radius in eye_points:
        uvsphere(eyes, (x, y, z), radius, 8, 6)
    eye_layer = eyes.verts.layers.deform.verify()
    for vert in eyes.verts:
        vert[eye_layer][0] = 1.0
    eye_obj_bm = eyes

    materials = [
        carapace_material(),
        principled('Bone', BONE, 0.42, 0.28, bump=0.08),
        principled('Ember', (0.05, 0.01, 0.008, 1), 0.35, 0.0, EMBER, 6.0),
        principled('Socket', SOCKET, 0.9, 0.05),
    ]
    body_obj = mesh_object('SkitterBody', body, materials, groups)

    eye_groups = {'thorax': 0}
    eye_mat = principled('Eye', (0.45, 0.62, 0.08, 1), 0.28, 0.0, CHARTREUSE, 1.6)
    eye_obj = mesh_object('SkitterEyes', eye_obj_bm, [eye_mat], eye_groups)

    arm_obj = build_armature(chains, mandibles)
    for obj in (body_obj, eye_obj):
        obj.parent = arm_obj
        modifier = obj.modifiers.new('Armature', 'ARMATURE')
        modifier.object = arm_obj
    animate(arm_obj)
    return arm_obj, body_obj


def build_armature(chains, mandibles):
    arm_data = bpy.data.armatures.new('SkitterArm')
    arm = bpy.data.objects.new('Skitter', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    bones = arm_data.edit_bones

    def bone(name, head, tail, parent=None):
        edit = bones.new(name)
        edit.head = head
        edit.tail = tail if (tail - head).length > 0.02 else head + Vector((0, 0.02, 0.04))
        edit.align_roll(Vector((0, 0, 1)))
        if parent:
            edit.parent = parent
        return edit

    root = bone('root', Vector((0, 0, 0.02)), Vector((0, 0, 0.08)))
    thorax = bone('thorax', Vector((0, -0.1, 0.22)), Vector((0, -0.42, 0.34)), root)
    bone('crown', Vector((0, -0.08, 0.46)), Vector((0, -0.08, 0.56)), thorax)
    abdomen = bone('abdomen', Vector((0, 0.15, 0.24)), Vector((0, 0.9, 0.36)), root)
    bone('tail', Vector((0, 0.9, 0.36)), Vector((0, 1.05, 0.30)), abdomen)
    for label, hinge, tip in mandibles:
        bone(f'mandible.{label}', hinge, tip, thorax)
    for name, attach, coxa_end, femur_end, tibia_end in chains:
        coxa = bone(f'{name}.coxa', attach, coxa_end, thorax)
        femur = bone(f'{name}.femur', coxa_end, femur_end, coxa)
        tibia = bone(f'{name}.tibia', femur_end, tibia_end, femur)
        bone(f'{name}.tip', tibia_end, tibia_end + Vector((0, 0, -0.02)), tibia)
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def key_euler(pose_bone, frame, xyz):
    pose_bone.rotation_mode = 'XYZ'
    pose_bone.rotation_euler = Euler(xyz)
    pose_bone.keyframe_insert('rotation_euler', frame=frame)


def key_loc(pose_bone, frame, loc):
    pose_bone.location = loc
    pose_bone.keyframe_insert('location', frame=frame)


def new_action(arm, name):
    arm.animation_data_create()
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    return action


def leg_names():
    names = []
    for side in ('l', 'r'):
        for index in range(4):
            names.append(f'leg.{side}.{index}')
    return names


def animate(arm):
    pb = arm.pose.bones
    legs = leg_names()
    # Tripod sets: front/mid-rear alternate with the opposite side.
    phase = {name: (0 if (index + (0 if 'l' in name else 1)) % 2 == 0 else 1) for index, name in enumerate(
        [n for n in legs]
    )}
    # Recompute phase by leg index so neighbours alternate.
    phase = {}
    for side in ('l', 'r'):
        for index in range(4):
            phase[f'leg.{side}.{index}'] = (index + (0 if side == 'l' else 1)) % 2

    # Idle: breathe, mandible twitch, a slow weight shift.
    new_action(arm, 'Idle')
    for frame in (1, 13, 25, 37, 48):
        wave = math.sin((frame / 48) * math.tau)
        key_loc(pb['thorax'], frame, (0, 0, 0.008 * wave))
        key_euler(pb['abdomen'], frame, (0.05 * wave, 0, 0.03 * math.sin((frame / 48) * math.tau * 2)))
        key_euler(pb['mandible.l'], frame, (0.08 * wave, 0, 0.05 * wave))
        key_euler(pb['mandible.r'], frame, (0.08 * wave, 0, -0.05 * wave))
        for name, offset in phase.items():
            twitch = 0.04 * math.sin((frame / 48) * math.tau + offset)
            key_euler(pb[f'{name}.coxa'], frame, (0, 0, twitch))

    # Walk: alternating tripod, feet lift then plant.
    new_action(arm, 'Walk')
    for frame in range(1, 17):
        t = (frame - 1) / 16
        key_loc(pb['thorax'], frame, (0, 0, 0.012 * abs(math.sin(t * math.tau))))
        key_euler(pb['abdomen'], frame, (0.04 * math.sin(t * math.tau), 0, 0.06 * math.sin(t * math.tau)))
        for name, offset in phase.items():
            local = (t + offset * 0.5) % 1
            if local < 0.5:
                swing = math.sin(local / 0.5 * math.pi)
                key_euler(pb[f'{name}.coxa'], frame, (0, 0, 0.38 * swing - 0.12))
                key_euler(pb[f'{name}.femur'], frame, (-0.45 * swing, 0, 0))
                key_euler(pb[f'{name}.tibia'], frame, (0.35 * swing, 0, 0))
            else:
                plant = (local - 0.5) / 0.5
                key_euler(pb[f'{name}.coxa'], frame, (0, 0, 0.26 * (1 - plant) - 0.18 * plant))
                key_euler(pb[f'{name}.femur'], frame, (0.05 * plant, 0, 0))
                key_euler(pb[f'{name}.tibia'], frame, (-0.08 * plant, 0, 0))

    # Attack: coil, then lunge and bite. ~0.75s so it covers windup plus lunge.
    new_action(arm, 'Attack')
    for frame, coil, bite in ((1, 0, 0), (8, 1, 0), (12, 0.15, 1), (18, 0.4, 0.2)):
        key_loc(pb['thorax'], frame, (0, -0.06 * (1 - coil) * bite, -0.04 * coil))
        key_euler(pb['thorax'], frame, (0.25 * coil - 0.35 * bite, 0, 0))
        key_euler(pb['abdomen'], frame, (-0.2 * coil, 0, 0))
        key_euler(pb['mandible.l'], frame, (-0.5 * coil + 0.9 * bite, 0, 0.3 * bite))
        key_euler(pb['mandible.r'], frame, (-0.5 * coil + 0.9 * bite, 0, -0.3 * bite))
        for name in phase:
            key_euler(pb[f'{name}.femur'], frame, (-0.35 * coil + (0.4 if '0' in name or '1' in name else 0) * bite, 0, 0))
            key_euler(pb[f'{name}.tibia'], frame, (0.4 * coil, 0, 0))

    # Hit: a short twist and recoil.
    new_action(arm, 'Hit')
    for frame, kick in ((1, 0), (3, 1), (6, 0.35), (10, 0)):
        key_loc(pb['thorax'], frame, (0.03 * kick, 0.05 * kick, 0.02 * kick))
        key_euler(pb['thorax'], frame, (-0.2 * kick, 0, 0.45 * kick))
        key_euler(pb['abdomen'], frame, (0.15 * kick, 0.2 * kick, -0.3 * kick))
        for name in phase:
            key_euler(pb[f'{name}.coxa'], frame, (0, 0, 0.2 * kick))

    # Death: drop and curl the legs inward.
    new_action(arm, 'Death')
    for frame, t in ((1, 0), (8, 0.45), (16, 0.8), (24, 1)):
        key_loc(pb['root'], frame, (0, 0, -0.06 * t))
        key_euler(pb['thorax'], frame, (0.4 * t, 0, 0.2 * t))
        key_euler(pb['abdomen'], frame, (-0.7 * t, 0, 0))
        key_euler(pb['mandible.l'], frame, (0.6 * t, 0, 0.4 * t))
        key_euler(pb['mandible.r'], frame, (0.6 * t, 0, -0.4 * t))
        for name in phase:
            key_euler(pb[f'{name}.coxa'], frame, (0.2 * t, 0, 0))
            key_euler(pb[f'{name}.femur'], frame, (-1.1 * t, 0, 0))
            key_euler(pb[f'{name}.tibia'], frame, (1.3 * t, 0, 0))

    # Leave idle as the rest action for export discovery; all actions have fake users.
    arm.animation_data.action = bpy.data.actions['Idle']


def look_at(obj, target):
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def render_preview(path, location, target, lens=48):
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'LIGHT', 'CAMERA'}:
            bpy.data.objects.remove(obj, do_unlink=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.eevee.taa_render_samples = 24
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = path
    world = bpy.data.worlds.new('Kiln')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.11, 0.035, 0.02, 1)
    bg.inputs[1].default_value = 0.55

    def light(name, loc, energy, color, size=0.4):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = energy
        data.color = color
        data.size = size
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
        look_at(obj, Vector((0, 0.15, 0.28)))
        return obj

    light('Key', Vector((1.4, -1.6, 1.5)), 55, (1, 0.78, 0.64), 0.9)
    light('Rim', Vector((-1.3, 1.2, 0.9)), 28, (0.85, 0.28, 0.14), 0.6)
    light('Fill', Vector((-0.4, -1.4, 0.5)), 14, (0.55, 0.58, 0.62), 1.4)

    cam_data = bpy.data.cameras.new('Cam')
    cam_data.lens = lens
    cam = bpy.data.objects.new('Cam', cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = location
    look_at(cam, target)
    scene.camera = cam
    bpy.ops.render.render(write_still=True)
    print('rendered', path)


def tri_count():
    total = 0
    for obj in bpy.context.scene.objects:
        if obj.type == 'MESH':
            mesh = obj.data
            mesh.calc_loop_triangles()
            count = len(mesh.loop_triangles)
            total += count
            print(f'tris {obj.name} {count}')
    print(f'tris total {total}')
    return total


def bake_and_export():
    body = bpy.data.objects['SkitterBody']
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 8
    scene.render.bake.use_clear = True

    bpy.context.view_layer.objects.active = body
    body.select_set(True)

    size = 1024
    images = {}
    for label in ('base', 'normal', 'rough', 'emit'):
        image = bpy.data.images.new(f'skitter_{label}', size, size, alpha=False)
        image.colorspace_settings.name = 'Non-Color' if label in ('normal', 'rough') else 'sRGB'
        images[label] = image

    def target(image):
        for mat in body.data.materials:
            nodes = mat.node_tree.nodes
            node = nodes.new('ShaderNodeTexImage')
            node.image = image
            nodes.active = node
            node.select = True

    def bake(kind, image, extra=None):
        target(image)
        kwargs = {'type': kind, 'use_clear': True, 'margin': 8}
        if extra:
            kwargs.update(extra)
        bpy.ops.object.bake(**kwargs)
        image.pack()

    bake('DIFFUSE', images['base'], {'pass_filter': {'COLOR'}})
    bake('NORMAL', images['normal'])
    bake('ROUGHNESS', images['rough'])
    bake('EMIT', images['emit'])

    baked = bpy.data.materials.new('SkitterPBR')
    baked.use_nodes = True
    nodes = baked.node_tree.nodes
    links = baked.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    def tex(image, colorspace, noncolor=False):
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
        if noncolor:
            node.image.colorspace_settings.name = 'Non-Color'
        return node

    base = tex(images['base'], 'sRGB')
    normal_tex = tex(images['normal'], 'Non-Color', True)
    rough = tex(images['rough'], 'Non-Color', True)
    emit = tex(images['emit'], 'sRGB')
    normal = nodes.new('ShaderNodeNormalMap')
    normal.inputs['Strength'].default_value = 0.85
    links.new(normal_tex.outputs['Color'], normal.inputs['Color'])
    links.new(normal.outputs['Normal'], bsdf.inputs['Normal'])
    links.new(base.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(rough.outputs['Color'], bsdf.inputs['Roughness'])
    links.new(emit.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.6
    bsdf.inputs['Metallic'].default_value = 0.16
    body.data.materials.clear()
    body.data.materials.append(baked)

    for image, suffix, fmt in (
        (images['base'], 'base', 'JPEG'),
        (images['rough'], 'rough', 'JPEG'),
        (images['normal'], 'normal', 'PNG'),
        (images['emit'], 'emit', 'PNG'),
    ):
        image.filepath_raw = os.path.join('/tmp', f'skitter_{suffix}.{fmt.lower()}')
        image.file_format = fmt
        image.save()

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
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


def render_turntable():
    os.makedirs(ART, exist_ok=True)
    scene = bpy.context.scene
    arm = bpy.data.objects['Skitter']
    center = Vector((0, 0.15, 0.28))
    frames = []
    for index in range(12):
        angle = index / 12 * math.tau
        location = Vector((math.sin(angle) * 1.85, -math.cos(angle) * 1.85, 0.72))
        path = os.path.join('/tmp', f'skitter-turn-{index:02d}.png')
        # Reuse the camera from the last preview if present.
        render_preview(path, location, center, lens=50)
        frames.append(path)
    still = os.path.join(ART, 'skitter-blender.png')
    render_preview(still, Vector((1.15, -1.7, 0.62)), center, lens=55)
    side = os.path.join(ART, 'skitter-blender-side.png')
    render_preview(side, Vector((1.9, 0.05, 0.48)), center, lens=50)
    print('turntable frames', len(frames))


def main():
    reset_scene()
    build_creature()
    tri_count()
    print('uv islands', PACK['i'])
    if MODE == 'preview':
        os.makedirs(ART, exist_ok=True)
        render_preview(
            os.path.join(ART, 'skitter-preview.png'),
            Vector((1.55, -2.15, 0.78)),
            Vector((0, 0.08, 0.24)),
            lens=52,
        )
        render_preview(
            os.path.join(ART, 'skitter-preview-side.png'),
            Vector((2.3, 0.2, 0.62)),
            Vector((0, 0.12, 0.24)),
            lens=50,
        )
        return
    if MODE == 'turntable':
        render_turntable()
        return
    bake_and_export()


if __name__ == '__main__':
    main()
