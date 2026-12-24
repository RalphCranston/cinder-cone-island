"""Upgrades Cinder Cone Island WebXR GLB models in Blender 5.3.0 using free CC0
Kenney Pirate Kit & KayKit assets plus a sculpted 3D recurve wooden bow."""
import math
import os
import bpy
import bmesh
from mathutils import Euler, Vector

OUT_DIR = "/Users/christopherkeating/Documents/CinderConeIslandWebXR/public/assets/models"
KENNEY_DIR = "/Users/christopherkeating/Documents/CinderConeIsland/Assets/_Project/ThirdParty/Kenney_PirateKit"
KAYKIT_ADV = "/Users/christopherkeating/Documents/CinderConeIsland/Assets/_Project/ThirdParty/KayKit_Adventures"
KAYKIT_SKEL = "/Users/christopherkeating/Documents/CinderConeIsland/Assets/_Project/ThirdParty/KayKit_Skeletons"
TEX_DIR = "/Users/christopherkeating/Documents/CinderConeIslandWebXR/public/assets/textures"

os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.65, emission=None, emission_strength=0.0, tex_path=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if tex_path and os.path.exists(tex_path):
        img = bpy.data.images.load(tex_path, check_existing=True)
        img.pack()
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def export_glb(filename):
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_animations=True,
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="",
    )
    print(f"EXPORTED_OK: {filename} ({os.path.getsize(out_path)} bytes)")


def import_glb_objects(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def import_fbx_objects(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def set_root_parent(objs, parent):
    for o in objs:
        if o.parent is None:
            o.parent = parent


def apply_mat_recursive(objs, mat):
    for o in objs:
        if o.type == "MESH":
            o.data.materials.clear()
            o.data.materials.append(mat)
            for p in o.data.polygons:
                p.use_smooth = True


def build_pirate_boat():
    """Real Kenney Pirate Kit rowboat + cannon + barrel + chest + pirate flag + animated oars."""
    reset_scene()
    root = bpy.data.objects.new("PirateBoatRoot", None)
    bpy.context.collection.objects.link(root)

    # Hull
    hull_path = os.path.join(KENNEY_DIR, "boat-row-large.glb")
    if os.path.exists(hull_path):
        hull_objs = import_glb_objects(hull_path)
        hull_grp = bpy.data.objects.new("HullGrp", None)
        bpy.context.collection.objects.link(hull_grp)
        hull_grp.parent = root
        set_root_parent(hull_objs, hull_grp)
        hull_grp.scale = (2.25, 2.25, 2.25)
        hull_grp.rotation_euler = (0, 0, math.pi)  # bow faces +Y in Blender -> +Z in glTF

    # Bow cannon
    cannon_path = os.path.join(KENNEY_DIR, "cannon.glb")
    if os.path.exists(cannon_path):
        objs = import_glb_objects(cannon_path)
        grp = bpy.data.objects.new("CannonGrp", None)
        bpy.context.collection.objects.link(grp)
        grp.parent = root
        set_root_parent(objs, grp)
        grp.location = (0.0, 1.55, 0.85)
        grp.scale = (1.15, 1.15, 1.15)
        grp.rotation_euler = (0, 0, math.pi)

    # Gunpowder barrel
    barrel_path = os.path.join(KENNEY_DIR, "barrel.glb")
    if os.path.exists(barrel_path):
        objs = import_glb_objects(barrel_path)
        grp = bpy.data.objects.new("BarrelGrp", None)
        bpy.context.collection.objects.link(grp)
        grp.parent = root
        set_root_parent(objs, grp)
        grp.location = (-0.52, -0.75, 0.55)
        grp.scale = (1.1, 1.1, 1.1)

    # Treasure chest
    chest_path = os.path.join(KENNEY_DIR, "chest.glb")
    if os.path.exists(chest_path):
        objs = import_glb_objects(chest_path)
        grp = bpy.data.objects.new("ChestGrp", None)
        bpy.context.collection.objects.link(grp)
        grp.parent = root
        set_root_parent(objs, grp)
        grp.location = (0.48, -0.95, 0.52)
        grp.scale = (0.95, 0.95, 0.95)
        grp.rotation_euler = (0, 0, math.radians(-20))

    # Stern pirate pennant flag
    flag_path = os.path.join(KENNEY_DIR, "flag-pirate-high-pennant.glb")
    if os.path.exists(flag_path):
        objs = import_glb_objects(flag_path)
        grp = bpy.data.objects.new("FlagGrp", None)
        bpy.context.collection.objects.link(grp)
        grp.parent = root
        set_root_parent(objs, grp)
        grp.location = (0.0, -2.05, 0.65)
        grp.scale = (1.25, 1.25, 1.25)

    # Sculpted wooden oars with looping Row NLA animation
    mat_wood = make_mat("OarWood", (0.42, 0.25, 0.12, 1.0), roughness=0.72)
    mat_brass = make_mat("OarBrass", (0.82, 0.62, 0.22, 1.0), metallic=0.88, roughness=0.3)

    for side, name, sign in [(1.0, "OarLeft", 1.0), (-1.0, "OarRight", -1.0)]:
        oar = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(oar)
        oar.parent = root
        oar.location = (1.12 * side, -0.05, 0.88)

        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.045, depth=2.9, location=(1.15 * side, 0, 0), rotation=(0, math.pi / 2, 0))
        shaft = bpy.context.active_object
        shaft.name = f"{name}_Shaft"
        shaft.data.materials.append(mat_wood)
        for p in shaft.data.polygons: p.use_smooth = True
        shaft.parent = oar

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.45 * side, 0, 0))
        blade = bpy.context.active_object
        blade.name = f"{name}_Blade"
        blade.scale = (0.75, 0.04, 0.28)
        blade.data.materials.append(mat_wood)
        bpy.ops.object.transform_apply(scale=True)
        blade.parent = oar

        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.065, depth=0.14, location=(0.05 * side, 0, 0), rotation=(0, math.pi / 2, 0))
        collar = bpy.context.active_object
        collar.name = f"{name}_Collar"
        collar.data.materials.append(mat_brass)
        collar.parent = oar

        oar.animation_data_create()
        action = bpy.data.actions.new(name=f"Row_{name}")
        action.use_fake_user = True
        oar.animation_data.action = action
        for frame, rot in [
            (0,  (0.0, -0.18, -0.36 * sign)),
            (12, (0.26, -0.14, 0.14 * sign)),
            (22, (0.0,  0.18,  0.36 * sign)),
            (32, (-0.20, 0.10, -0.08 * sign)),
            (40, (0.0, -0.18, -0.36 * sign)),
        ]:
            oar.rotation_euler = rot
            oar.keyframe_insert(data_path="rotation_euler", frame=frame)
        oar.animation_data.action = None
        track = oar.animation_data.nla_tracks.new()
        track.name = "Row"
        track.strips.new("Row", 0, action)

    export_glb("pirate_boat.glb")


def build_recurve_bow():
    """Sculpted curved wooden recurve bow with wrapped leather grip, brass collars, bowstring & horn tips."""
    reset_scene()
    root = bpy.data.objects.new("BowRoot", None)
    bpy.context.collection.objects.link(root)

    mat_wood = make_mat("BowOak", (0.44, 0.24, 0.11, 1.0), roughness=0.52,
                        tex_path=os.path.join(TEX_DIR, "pirate_wood.jpg"))
    mat_leather = make_mat("BowLeather", (0.19, 0.10, 0.05, 1.0), roughness=0.82)
    mat_brass = make_mat("BowBrass", (0.86, 0.64, 0.22, 1.0), metallic=0.9, roughness=0.28)
    mat_horn = make_mat("BowHorn", (0.86, 0.80, 0.66, 1.0), roughness=0.38)
    mat_string = make_mat("BowString", (0.90, 0.86, 0.75, 1.0), roughness=0.9)

    # Smooth curved recurve spline along Z (height) curving backward along Y
    pts = [
        (0.0, -0.16, -0.68),
        (0.0, -0.22, -0.56),
        (0.0, -0.14, -0.36),
        (0.0, -0.02, -0.16),
        (0.0,  0.03,  0.00),
        (0.0, -0.02,  0.16),
        (0.0, -0.14,  0.36),
        (0.0, -0.22,  0.56),
        (0.0, -0.16,  0.68),
    ]
    curve_data = bpy.data.curves.new("RecurveBowLimb", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.resolution_u = 16
    curve_data.bevel_depth = 0.028
    curve_data.bevel_resolution = 6
    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(pts) - 1)
    for i, (x, y, z) in enumerate(pts):
        spline.points[i].co = (x, y, z, 1.0)
        # Taper limb thickness gently toward tips
        t = abs(z) / 0.68
        spline.points[i].radius = 1.05 - 0.52 * t
    spline.use_endpoint_u = True

    limb_obj = bpy.data.objects.new("BowLimbs", curve_data)
    bpy.context.collection.objects.link(limb_obj)
    limb_obj.data.materials.append(mat_wood)
    bpy.context.view_layer.objects.active = limb_obj
    limb_obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    limb_obj = bpy.context.active_object
    for p in limb_obj.data.polygons: p.use_smooth = True
    limb_obj.parent = root

    # Wrapped leather center grip
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.036, depth=0.20, location=(0.0, 0.025, 0.0))
    grip = bpy.context.active_object
    grip.name = "LeatherGrip"
    grip.data.materials.append(mat_leather)
    for p in grip.data.polygons: p.use_smooth = True
    grip.parent = root

    # Brass ferrules flanking the grip
    for z in (-0.11, 0.11):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.034, depth=0.035, location=(0.0, 0.01, z))
        ring = bpy.context.active_object
        ring.data.materials.append(mat_brass)
        for p in ring.data.polygons: p.use_smooth = True
        ring.parent = root

    # Carved horn tips
    for z in (-0.68, 0.68):
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.018, radius2=0.006, depth=0.08,
                                        location=(0.0, -0.175, z * 1.04),
                                        rotation=(math.radians(40 if z > 0 else -40), 0, 0))
        tip = bpy.context.active_object
        tip.data.materials.append(mat_horn)
        for p in tip.data.polygons: p.use_smooth = True
        tip.parent = root

    # Taut bowstring connecting both tips
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.004, depth=1.34, location=(0.0, -0.18, 0.0))
    bstr = bpy.context.active_object
    bstr.name = "Bowstring"
    bstr.data.materials.append(mat_string)
    bstr.parent = root

    # Anchor empties for BowController
    for name, loc in [("TopTip", (0, -0.18, 0.68)), ("BottomTip", (0, -0.18, -0.68)), ("NockRest", (0, -0.18, 0.0))]:
        e = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(e)
        e.location = loc
        e.parent = root

    export_glb("bow.glb")


def build_kaykit_weapon(fbx_name, tex_name, out_name, scale=0.65, rot=(0, 0, 0), loc=(0, 0, 0), source_dir=KAYKIT_ADV):
    fbx_path = os.path.join(source_dir, fbx_name)
    tex_path = os.path.join(source_dir, tex_name)
    if not os.path.exists(fbx_path):
        print(f"SKIP missing {fbx_path}")
        return
    reset_scene()
    root = bpy.data.objects.new("WeaponRoot", None)
    bpy.context.collection.objects.link(root)
    objs = import_fbx_objects(fbx_path)
    mat = make_mat(f"Mat_{out_name}", (0.85, 0.85, 0.88, 1.0), metallic=0.35, roughness=0.42, tex_path=tex_path)
    apply_mat_recursive(objs, mat)
    grp = bpy.data.objects.new("MeshGrp", None)
    bpy.context.collection.objects.link(grp)
    grp.parent = root
    set_root_parent(objs, grp)
    grp.scale = (scale, scale, scale)
    grp.rotation_euler = rot
    grp.location = loc
    export_glb(out_name)


def build_volcanic_rock(kenney_file, out_name):
    src = os.path.join(KENNEY_DIR, kenney_file)
    if not os.path.exists(src):
        print(f"SKIP missing {src}")
        return
    reset_scene()
    objs = import_glb_objects(src)
    tex = os.path.join(TEX_DIR, "volcanic_rocks_moss.jpg")
    if not os.path.exists(tex):
        tex = os.path.join(TEX_DIR, "volcanic_basalt.jpg")
    mat = make_mat("VolcanicBoulder", (0.24, 0.22, 0.21, 1.0), metallic=0.02, roughness=0.88, tex_path=tex)
    apply_mat_recursive(objs, mat)
    export_glb(out_name)


if __name__ == "__main__":
    build_pirate_boat()
    build_recurve_bow()
    build_kaykit_weapon("sword_1handed.fbx", "knight_texture.png", "sword.glb",
                        scale=0.58, rot=(math.radians(90), 0, 0), loc=(0, 0.1, 0))
    build_kaykit_weapon("shield_round_barbarian.fbx", "barbarian_texture.png", "shield.glb",
                        scale=0.68, rot=(0, 0, 0), loc=(0, 0, 0))
    build_volcanic_rock("rocks-a.glb", "rocks_a.glb")
    build_volcanic_rock("rocks-b.glb", "rocks_b.glb")
    build_volcanic_rock("rocks-c.glb", "rocks_c.glb")
    print("UPGRADE_MODELS_DONE")
