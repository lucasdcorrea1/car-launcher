"""Turns the downloaded Lancer into the light model the launcher embeds, dressed like the owner's car.

blender -b -P prepare_car.py -- <source.glb> <output.glb>
Source: https://sketchfab.com/3d-models/mitsubishi-lancer-8d02638a33de4bbbb0b3be6b6d4e503e
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

SOURCE, OUTPUT = sys.argv[sys.argv.index('--') + 1:]
FINISH = {
    'Body_Color': 'paint',
    'Translucent_Glass_Gray': 'glass',
    'Chrome_Trim': 'chrome', 'Chrome_02': 'chrome', 'Turn_Signal_Reflector': 'chrome',
    'Tires': 'tire',
    'Brake_Calipers': 'caliper',
    'M_0133_Gray': 'metal', 'M_0132_LightGray': 'metal', 'M_0134_DimGray': 'metal',
    'M_0020_Red': 'tail', 'M_0021_DarkRed': 'tail', 'Color_A01': 'tail',
    'Turn_Signals': 'amber', 'Marker_Cover': 'amber',
    'Projector_Glass': 'lens', 'Turn_Signal_Cover': 'lens',
}
# Only visible through the windows, which are tinted dark.
INTERIOR = {
    'Interior_1', 'Interior_2', 'Leather_1', 'Leather_Stitching_1', 'Alcantara_Composite', 'evox_interior',
    'evox_interior01', 'evox_interior02', 'plastic__spec', 'alcantara__spec', 'Carpet', 'LCD_Screen',
    'cloth__spec', 'carpet__spec', 'vehiclelights', 'vehiclelights04', 'FrontColor',
}
# Replaced by the ten-spoke wheels built below.
WHEELS = {'Rims'}
# Not the launcher's Outfit: its overlapping outlines are filled wrongly by Blender.
FONT = 'C:/Windows/Fonts/arialbd.ttf'
WHEEL_CENTERS = [(x, side) for x in (-197.8, 194.4) for side in (-1, 1)]
WHEEL_Z = 48.5
DECIMATE = {'Black_Plastic': .5, 'M_0136_Charcoal': .5, 'Brake_Calipers': .5, 'M_0132_LightGray': .4}


def finish_at(name, center):
    """The front of the car points to -X in the source, in centimetre-like units."""
    base = FINISH.get(name, 'black')
    if base == 'glass':
        if center.x < -200 and center.z < 142:
            return 'headlamp'
        if center.x > 262 and center.z < 160:
            return 'taillamp'
    if name == 'Chrome_Trim' and center.x < -300 and center.z < 112:
        # Black grille frame; the emblem in the middle stays chrome.
        if 12 < abs(center.y) < 78 or center.z < 45:
            return 'black'
    if name == 'M_0133_Gray':
        if center.x > 285 and center.z > 125:
            return 'tail'
        if center.x < -285:
            return 'lens'
    return base


def add_mesh(finish, verts, faces, smooth=False):
    data = bpy.data.meshes.new(finish)
    data.from_pydata(verts, [], faces)
    name = 'car_' + finish
    data.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    data.polygons.foreach_set('use_smooth', [smooth] * len(faces))
    data.update()
    obj = bpy.data.objects.new(finish, data)
    bpy.context.scene.collection.objects.link(obj)


def add_wheel(center_x, side):
    """Points are (radius, angle, distance from the middle of the car)."""
    def at(radius, angle, depth):
        return (center_x + radius * math.cos(angle), side * depth, WHEEL_Z + radius * math.sin(angle))

    def quad(a, b, c, d):
        return (a, b, c, d) if side < 0 else (d, c, b, a)

    def lathe(finish, profile, steps):
        verts = [at(r, 2 * math.pi * i / steps, y) for i in range(steps) for r, y in profile]
        n = len(profile)
        faces = [quad(i * n + k, (i + 1) % steps * n + k, (i + 1) % steps * n + k + 1, i * n + k + 1)
                 for i in range(steps) for k in range(n - 1)]
        add_mesh(finish, verts, faces, True)

    lathe('rim', [(37, 131), (37, 135.2), (35.6, 135.6), (34.4, 134.6), (33.8, 130)], 60)
    lathe('barrel', [(33.8, 130), (33, 124), (33, 100)], 60)
    lathe('rim', [(11.5, 124), (11.5, 131), (10, 132.6), (5.4, 132.6), (4.6, 131)], 40)
    lathe('black', [(4.6, 130.5), (4.4, 132.8), (0.01, 133.2)], 24)
    for i in range(5):
        angle = 2 * math.pi * i / 5 + .3
        x, z = 7.7 * math.cos(angle), 7.7 * math.sin(angle)
        ring = [(center_x + x + r * math.cos(a), side * y, WHEEL_Z + z + r * math.sin(a))
                for r, y in ((1.2, 132), (1, 134)) for a in [math.pi * k / 3 for k in range(6)]]
        add_mesh('metal', ring, [quad(k, (k + 1) % 6, (k + 1) % 6 + 6, k + 6) for k in range(6)]
                 + [tuple(range(6, 12)) if side < 0 else tuple(range(11, 5, -1))])

    verts, faces = [], []
    for i in range(10):
        angle = 2 * math.pi * i / 10 + math.pi / 10
        base = len(verts)
        # Cross-sections from hub to rim: radius, half width at the back, half width at the face, back, face.
        for radius, back, face, y_back, y_face in ((9, 2, 1.6, 129, 132.4), (20, 1.8, 1.4, 131, 134),
                                                   (30, 2, 1.5, 131, 134.6), (34.6, 3, 2.2, 130, 134.6)):
            for half, y in ((-back, y_back), (-face, y_face), (face, y_face), (back, y_back)):
                verts.append(at(math.hypot(radius, half), angle + math.atan2(half, radius), y))
        for section in range(3):
            for k in range(3):
                a = base + section * 4 + k
                faces.append(quad(a, a + 4, a + 5, a + 1))
    add_mesh('rim', verts, faces)


def body_surface():
    verts, faces = [], []
    for obj in bpy.context.scene.objects:
        if obj.type == 'MESH' and {m.name for m in obj.data.materials} & {'car_paint', 'car_black'}:
            base = len(verts)
            verts += [obj.matrix_world @ v.co for v in obj.data.vertices]
            faces += [[base + i for i in p.vertices] for p in obj.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


def project(surface, start, direction, lift):
    hit = surface.ray_cast(Vector(start), direction)[0]
    return tuple(hit - direction * lift) if hit else None


def add_patch(surface, finish, place, direction, columns, rows, lift=.35):
    """Lays a grid over the bodywork; place(u, v) gives where each ray starts."""
    verts, index, faces = [], {}, []
    for c in range(columns + 1):
        for r in range(rows + 1):
            point = project(surface, place(c / columns, r / rows), direction, lift)
            if point:
                index[c, r] = len(verts)
                verts.append(point)
    for c in range(columns):
        for r in range(rows):
            corners = [(c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1)]
            if all(k in index for k in corners):
                faces.append([index[k] for k in corners])
    add_mesh(finish, verts, faces, True)


def add_skirt_stripe(surface, side):
    inward = Vector((0, -side, 0))
    add_patch(surface, 'silver', lambda u, v: (-118 + 236 * u, side * 300, 28.5 + 10.5 * v), inward, 60, 3)
    bpy.ops.object.text_add()
    text = bpy.context.view_layer.objects.active
    text.data.body = 'EVOLUTION'
    text.data.font = bpy.data.fonts.load(FONT)
    text.data.size = 11
    text.data.shear = .1
    text.data.space_character = 1.35
    text.data.align_x = 'CENTER'
    bpy.ops.object.select_all(action='DESELECT')
    text.select_set(True)
    bpy.ops.object.convert(target='MESH')
    text = bpy.context.view_layer.objects.active
    verts = [project(surface, (-side * v.co.x, side * 300, 30 + v.co.y), inward, 1.8) for v in text.data.vertices]
    faces = [tuple(p.vertices) for p in text.data.polygons]
    bpy.data.objects.remove(text)
    add_mesh('decal', verts, faces)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
for obj in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    name = obj.material_slots[0].name
    if name in INTERIOR | WHEELS:
        bpy.data.objects.remove(obj)
        continue
    world = obj.matrix_world.copy()
    if name == 'Brake_Calipers':
        # Pulled in a little so they stay behind the new spokes, and taller so the colour shows.
        world = (Matrix.Translation((0, 0, WHEEL_Z)) @ Matrix.Diagonal((1, .985, 1.15, 1))
                 @ Matrix.Translation((0, 0, -WHEEL_Z)) @ world)
    obj.parent = None
    obj.matrix_world = world
    if name in DECIMATE:
        modifier = obj.modifiers.new('decimate', 'DECIMATE')
        modifier.ratio = DECIMATE[name]
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=modifier.name)

    faces = [finish_at(name, world @ p.center) for p in obj.data.polygons]
    used = sorted(set(faces))
    obj.data.materials.clear()
    for finish in used:
        obj.data.materials.append(bpy.data.materials.get('car_' + finish) or bpy.data.materials.new('car_' + finish))
    obj.data.polygons.foreach_set('material_index', [used.index(f) for f in faces])

surface = body_surface()
for wheel in WHEEL_CENTERS:
    add_wheel(*wheel)
for side in (-1, 1):
    add_skirt_stripe(surface, side)
# Yellow mark on one corner of the front bumper.
corner = Vector((1, .75, 0)).normalized()
add_patch(surface, 'yellow', lambda u, v: Vector((-306, -122, 0)) - corner * 200
          + Vector((-corner.y, corner.x, 0)) * (18 * u - 9) + Vector((0, 0, 62 + 6 * v)), corner, 10, 3)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for obj in meshes:
    obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
car = bpy.context.view_layer.objects.active
car.name = 'car'
xs, ys, zs = zip(*[tuple(v.co) for v in car.data.vertices])
scale = 4.5 / (max(xs) - min(xs))
car.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(
    (-(max(xs) + min(xs)) / 2, -(max(ys) + min(ys)) / 2, -min(zs))))
for other in [o for o in bpy.context.scene.objects if o is not car]:
    bpy.data.objects.remove(other)
print('TRIANGLES', sum(len(p.vertices) - 2 for p in car.data.polygons), sorted(m.name for m in car.data.materials))
bpy.ops.export_scene.gltf(filepath=OUTPUT, export_format='GLB', export_texcoords=False, export_animations=False)
