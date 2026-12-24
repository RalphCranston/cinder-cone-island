import bpy
import math
import os
from mathutils import Vector

out_dir = "/Users/christopherkeating/Documents/CinderConeIslandWebXR/public/assets/models/"
os.makedirs(out_dir, exist_ok=True)

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def create_material(name, color, metallic=0.0, roughness=0.5, emission_color=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        if "Base Color" in bsdf.inputs:
            bsdf.inputs["Base Color"].default_value = color
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = metallic
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = roughness
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.5
        
        if emission_color:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = emission_color
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat

def create_empty(name, parent=None, location=(0,0,0)):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = 'PLAIN_AXES'
    empty.empty_display_size = 0.1
    empty.location = location
    if parent:
        empty.parent = parent
        empty.matrix_parent_inverse = parent.matrix_world.inverted()
    bpy.context.collection.objects.link(empty)
    return empty

def uv_project(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    try:
        bpy.ops.uv.smart_project()
    except Exception as e:
        print(f"UV projection skipped for {obj.name}: {e}")
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)

def apply_smooth(obj):
    if hasattr(obj.data, "polygons"):
        for p in obj.data.polygons:
            p.use_smooth = True

def create_cube(name, size, mat=None, parent=None, location=(0,0,0), scale=(1,1,1)):
    bpy.ops.mesh.primitive_cube_add(size=size, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    uv_project(obj)
    apply_smooth(obj)
    return obj

def create_cylinder(name, radius, depth, mat=None, parent=None, location=(0,0,0), rot=(0,0,0)):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, location=location, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    uv_project(obj)
    apply_smooth(obj)
    return obj

def export_glb(filename):
    filepath = os.path.join(out_dir, filename)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        export_yup=True,
        export_materials='EXPORT',
        export_animations=True,
        export_nla_strips=True,
        export_nla_strips_merged_animation_name=""
    )
    print(f"Exported {filename}")

def build_skeleton(is_captain=False):
    reset_scene()
    scale_f = 1.38 if is_captain else 1.0
    
    mat_bone = create_material("Bone", (0.8, 0.8, 0.75, 1.0), roughness=0.7)
    mat_leather = create_material("Leather", (0.1, 0.05, 0.02, 1.0), roughness=0.9)
    mat_brass = create_material("Brass", (0.8, 0.6, 0.2, 1.0), metallic=1.0, roughness=0.3)
    mat_steel = create_material("Steel", (0.7, 0.7, 0.7, 1.0), metallic=1.0, roughness=0.4)
    mat_cloth = create_material("Cloth", (0.6, 0.1, 0.1, 1.0), roughness=0.9)
    
    eye_color = (1.0, 0.4, 0.0, 1.0) if is_captain else (1.0, 0.8, 0.2, 1.0)
    mat_eye = create_material("EyeGlow", eye_color, emission_color=eye_color[:3]+(1.0,), emission_strength=5.0)
    mat_coat = create_material("Coat", (0.05, 0.05, 0.15, 1.0), roughness=0.9)

    root = create_empty("Root", location=(0,0,0))
    pelvis = create_empty("Pelvis", root, (0, 0, 1.0 * scale_f))
    spine = create_empty("Spine", pelvis, (0, 0, 1.2 * scale_f))
    ribcage = create_empty("Ribcage", spine, (0, 0, 1.4 * scale_f))
    head = create_empty("Head", ribcage, (0, 0, 1.65 * scale_f))
    jaw = create_empty("Jaw", head, (0, -0.05 * scale_f, 1.6 * scale_f))
    
    l_arm = create_empty("LeftUpperArm", ribcage, (0.2 * scale_f, 0, 1.5 * scale_f))
    l_forearm = create_empty("LeftForearm", l_arm, (0.45 * scale_f, 0, 1.5 * scale_f))
    r_arm = create_empty("RightUpperArm", ribcage, (-0.2 * scale_f, 0, 1.5 * scale_f))
    r_forearm = create_empty("RightForearm", r_arm, (-0.45 * scale_f, 0, 1.5 * scale_f))
    
    l_thigh = create_empty("LeftThigh", pelvis, (0.15 * scale_f, 0, 0.9 * scale_f))
    l_shin = create_empty("LeftShin", l_thigh, (0.15 * scale_f, 0, 0.45 * scale_f))
    r_thigh = create_empty("RightThigh", pelvis, (-0.15 * scale_f, 0, 0.9 * scale_f))
    r_shin = create_empty("RightShin", r_thigh, (-0.15 * scale_f, 0, 0.45 * scale_f))
    
    create_cube("Skull", 0.15 * scale_f, mat_bone, head, head.location, (1, 1.2, 1))
    create_cube("JawMesh", 0.12 * scale_f, mat_bone, jaw, jaw.location, (1, 1.1, 0.5))
    create_cube("EyeL", 0.03 * scale_f, mat_eye, head, head.location + Vector((0.04, -0.08, 0.02))*scale_f)
    create_cube("EyeR", 0.03 * scale_f, mat_eye, head, head.location + Vector((-0.04, -0.08, 0.02))*scale_f)
    
    create_cylinder("SpineMesh", 0.04 * scale_f, 0.3 * scale_f, mat_bone, spine, spine.location)
    create_cube("PelvisMesh", 0.2 * scale_f, mat_bone, pelvis, pelvis.location, (1, 0.6, 0.6))
    
    # Ribs
    for i in range(3):
        create_cylinder(f"Rib_{i}", 0.15 * scale_f, 0.02 * scale_f, mat_bone, ribcage, ribcage.location + Vector((0, 0, (i*0.05 - 0.05)*scale_f)), (0, 1.57, 0))

    create_cylinder("LArmMesh", 0.04 * scale_f, 0.25 * scale_f, mat_bone, l_arm, l_arm.location + Vector((0.125,0,0))*scale_f, (0, 1.57, 0))
    create_cylinder("LForeMesh", 0.03 * scale_f, 0.25 * scale_f, mat_bone, l_forearm, l_forearm.location + Vector((0.125,0,0))*scale_f, (0, 1.57, 0))
    create_cylinder("RArmMesh", 0.04 * scale_f, 0.25 * scale_f, mat_bone, r_arm, r_arm.location + Vector((-0.125,0,0))*scale_f, (0, 1.57, 0))
    create_cylinder("RForeMesh", 0.03 * scale_f, 0.25 * scale_f, mat_bone, r_forearm, r_forearm.location + Vector((-0.125,0,0))*scale_f, (0, 1.57, 0))
    
    create_cylinder("LThighMesh", 0.05 * scale_f, 0.4 * scale_f, mat_bone, l_thigh, l_thigh.location + Vector((0,0,-0.2))*scale_f)
    create_cylinder("LShinMesh", 0.04 * scale_f, 0.4 * scale_f, mat_bone, l_shin, l_shin.location + Vector((0,0,-0.2))*scale_f)
    create_cylinder("RThighMesh", 0.05 * scale_f, 0.4 * scale_f, mat_bone, r_thigh, r_thigh.location + Vector((0,0,-0.2))*scale_f)
    create_cylinder("RShinMesh", 0.04 * scale_f, 0.4 * scale_f, mat_bone, r_shin, r_shin.location + Vector((0,0,-0.2))*scale_f)
    
    create_cube("BootL", 0.1 * scale_f, mat_leather, l_shin, l_shin.location + Vector((0, 0, -0.4))*scale_f, (1, 1.5, 1))
    create_cube("BootR", 0.1 * scale_f, mat_leather, r_shin, r_shin.location + Vector((0, 0, -0.4))*scale_f, (1, 1.5, 1))
    
    create_cylinder("Belt", 0.22 * scale_f, 0.1 * scale_f, mat_leather, pelvis, pelvis.location + Vector((0,0,0.1))*scale_f)
    create_cube("Buckle", 0.05 * scale_f, mat_brass, pelvis, pelvis.location + Vector((0,-0.22,0.1))*scale_f, (1.5, 0.2, 1))
    
    create_cylinder("CutlassGrip", 0.02 * scale_f, 0.15 * scale_f, mat_leather, r_forearm, r_forearm.location + Vector((-0.15, -0.1, 0))*scale_f, (1.57, 0, 0))
    create_cube("CutlassGuard", 0.08 * scale_f, mat_brass, r_forearm, r_forearm.location + Vector((-0.15, -0.18, 0))*scale_f, (1, 0.2, 1.2))
    create_cube("CutlassBlade", 0.04 * scale_f, mat_steel, r_forearm, r_forearm.location + Vector((-0.15, -0.4, 0))*scale_f, (0.2, 5.0, 1.0))
    
    if is_captain:
        create_cylinder("HatBrim", 0.3 * scale_f, 0.02 * scale_f, mat_coat, head, head.location + Vector((0,0,0.1))*scale_f)
        create_cylinder("HatTop", 0.15 * scale_f, 0.15 * scale_f, mat_coat, head, head.location + Vector((0,0,0.18))*scale_f)
        create_cube("Plume", 0.1 * scale_f, mat_cloth, head, head.location + Vector((0.2, 0, 0.15))*scale_f, (0.5, 2.0, 1.0))
        create_cylinder("CoatBody", 0.3 * scale_f, 0.6 * scale_f, mat_coat, spine, spine.location + Vector((0,0,-0.2))*scale_f)
        create_cube("EpauletteL", 0.1 * scale_f, mat_brass, l_arm, l_arm.location + Vector((0.05, 0, 0.05))*scale_f, (1.2, 1.2, 0.3))
        create_cube("EpauletteR", 0.1 * scale_f, mat_brass, r_arm, r_arm.location + Vector((-0.05, 0, 0.05))*scale_f, (1.2, 1.2, 0.3))
    else:
        create_cylinder("BandanaWrap", 0.16 * scale_f, 0.05 * scale_f, mat_cloth, head, head.location + Vector((0,0,0.08))*scale_f)
        create_cube("BandanaTails", 0.08 * scale_f, mat_cloth, head, head.location + Vector((0,0.15,0.05))*scale_f, (0.8, 1.5, 0.2))

    def push_action_track(obj, action_name, keyframe_fn):
        if not obj.animation_data:
            obj.animation_data_create()
        action = bpy.data.actions.new(name=action_name)
        action.use_fake_user = True
        obj.animation_data.action = action
        keyframe_fn(obj)
        obj.animation_data.action = None
        track = obj.animation_data.nla_tracks.new()
        track.name = action_name
        start_f = int(action.frame_range[0]) if hasattr(action, "frame_range") else 0
        strip = track.strips.new(action_name, start_f, action)
        strip.name = action_name

    def add_bone_anim(action_name, frames, pose_map):
        for bone_obj, keys in pose_map.items():
            if bone_obj is None:
                continue
            def _apply(target, _keys=keys):
                for frame, rot in _keys:
                    target.rotation_euler = rot
                    target.keyframe_insert(data_path="rotation_euler", frame=frame)
            push_action_track(bone_obj, f"{action_name}_{bone_obj.name}", _apply)

    # Multi-limb articulated NLA actions compatible with Blender 5.3.0
    add_bone_anim("Climb", 30, {
        pelvis: [(0, (0.28, 0, 0)), (15, (0.34, 0, 0.08)), (30, (0.28, 0, 0))],
        l_arm:  [(0, (-1.1, 0, 0)), (15, (-0.15, 0, 0)), (30, (-1.1, 0, 0))],
        r_arm:  [(0, (-0.15, 0, 0)), (15, (-1.1, 0, 0)), (30, (-0.15, 0, 0))],
        l_thigh:  [(0, (-0.7, 0, 0)), (15, (0.2, 0, 0)), (30, (-0.7, 0, 0))],
        r_thigh:  [(0, (0.2, 0, 0)), (15, (-0.7, 0, 0)), (30, (0.2, 0, 0))],
    })
    add_bone_anim("Walk", 28, {
        pelvis: [(0, (0.04, 0.06, 0)), (14, (0.04, -0.06, 0)), (28, (0.04, 0.06, 0))],
        l_arm:  [(0, (0.45, 0, 0)), (14, (-0.45, 0, 0)), (28, (0.45, 0, 0))],
        r_arm:  [(0, (-0.55, 0, 0)), (14, (0.35, 0, 0)), (28, (-0.55, 0, 0))],
        l_thigh:  [(0, (-0.55, 0, 0)), (14, (0.55, 0, 0)), (28, (-0.55, 0, 0))],
        r_thigh:  [(0, (0.55, 0, 0)), (14, (-0.55, 0, 0)), (28, (0.55, 0, 0))],
    })
    add_bone_anim("Windup", 18, {
        pelvis: [(0, (0, 0, 0)), (18, (-0.22, -0.35, 0))],
        r_arm:  [(0, (-0.3, 0, 0)), (18, (-2.15, 0, -0.25))],
    })
    add_bone_anim("Slash", 16, {
        pelvis: [(0, (-0.22, -0.35, 0)), (8, (0.25, 0.42, 0)), (16, (0.05, 0.1, 0))],
        r_arm:  [(0, (-2.15, 0, -0.25)), (8, (0.75, 0, 0.35)), (16, (-0.1, 0, 0.1))],
    })
    add_bone_anim("Stagger", 20, {
        pelvis: [(0, (0, 0, 0)), (8, (-0.42, 0, 0.12)), (20, (-0.18, 0, 0.05))],
        r_arm:  [(0, (0, 0, 0)), (8, (-0.9, 0, 0.5)), (20, (-0.5, 0, 0.2))],
    })
    add_bone_anim("Death", 24, {
        pelvis: [(0, (0, 0, 0)), (12, (-0.8, 0, 0.1)), (24, (-1.52, 0, 0.15))],
        l_arm:  [(0, (0, 0, 0)), (24, (-0.6, 0, -0.7))],
        r_arm:  [(0, (0, 0, 0)), (24, (-0.4, 0, 0.8))],
    })

    filename = "skeleton_captain.glb" if is_captain else "skeleton_pirate.glb"
    export_glb(filename)

def build_boat():
    reset_scene()
    mat_wood = create_material("Wood", (0.3, 0.15, 0.05, 1.0), roughness=0.8)
    mat_iron = create_material("Iron", (0.2, 0.2, 0.2, 1.0), metallic=0.9, roughness=0.6)
    mat_cloth = create_material("Cloth", (0.1, 0.1, 0.1, 1.0), roughness=0.9)
    
    create_cube("Hull", 1.0, mat_wood, location=(0,0,0.5), scale=(2.3, 5.4, 1.0))
    create_cylinder("CannonBase", 0.3, 1.5, mat_iron, location=(0, 2.0, 1.2), rot=(1.57, 0, 0))
    create_cube("CannonCarriage", 0.5, mat_wood, location=(0, 2.0, 0.8), scale=(1.2, 1.5, 0.8))
    
    create_cylinder("Barrel", 0.4, 1.0, mat_wood, location=(0, -1.5, 1.0))
    create_cylinder("BarrelBands", 0.42, 0.8, mat_iron, location=(0, -1.5, 1.0))
    create_cube("AmmoCrate", 0.6, mat_wood, location=(0.5, 1.0, 0.8), scale=(1, 1, 0.8))
    create_cylinder("Flagpole", 0.05, 2.0, mat_wood, location=(0, -2.5, 1.5))
    create_cube("Flag", 0.5, mat_cloth, location=(0, -2.5, 2.3), scale=(0.1, 1.5, 1.0))
    
    oar_l = create_empty("OarLeft", location=(1.2, 0, 1.0))
    create_cylinder("OarShaftL", 0.05, 3.0, mat_wood, oar_l, oar_l.location + Vector((1.0, 0, 0)), (0, 1.57, 0))
    create_cube("OarBladeL", 0.3, mat_wood, oar_l, oar_l.location + Vector((2.2, 0, 0)), (1, 0.1, 0.5))

    oar_r = create_empty("OarRight", location=(-1.2, 0, 1.0))
    create_cylinder("OarShaftR", 0.05, 3.0, mat_wood, oar_r, oar_r.location + Vector((-1.0, 0, 0)), (0, 1.57, 0))
    create_cube("OarBladeR", 0.3, mat_wood, oar_r, oar_r.location + Vector((-2.2, 0, 0)), (1, 0.1, 0.5))
    
    for oar, sign in [(oar_l, 1.0), (oar_r, -1.0)]:
        if not oar.animation_data:
            oar.animation_data_create()
        action = bpy.data.actions.new(name=f"Row_{oar.name}")
        action.use_fake_user = True
        oar.animation_data.action = action
        for frame, rot in [
            (0,  (0.0, -0.22, -0.38 * sign)),
            (12, (0.28, -0.18, 0.15 * sign)),
            (22, (0.0,  0.22,  0.38 * sign)),
            (32, (-0.22, 0.10, -0.10 * sign)),
            (40, (0.0, -0.22, -0.38 * sign)),
        ]:
            oar.rotation_euler = rot
            oar.keyframe_insert(data_path="rotation_euler", frame=frame)
        oar.animation_data.action = None
        track = oar.animation_data.nla_tracks.new()
        track.name = "Row"
        track.strips.new("Row", 0, action)

    export_glb("pirate_boat.glb")

def build_bow():
    reset_scene()
    mat_wood = create_material("Wood", (0.3, 0.15, 0.05, 1.0), roughness=0.8)
    mat_leather = create_material("Leather", (0.1, 0.05, 0.02, 1.0), roughness=0.9)
    
    bow_root = create_empty("BowRoot")
    create_cylinder("BowGrip", 0.03, 0.3, mat_leather, bow_root)
    create_cylinder("BowLimbTop", 0.025, 0.6, mat_wood, bow_root, (0,0,0.4))
    create_cylinder("BowLimbBot", 0.025, 0.6, mat_wood, bow_root, (0,0,-0.4))
    
    create_empty("TopTip", bow_root, (0,0,0.7))
    create_empty("BottomTip", bow_root, (0,0,-0.7))
    create_empty("NockRest", bow_root, (0,0,0))
    
    export_glb("bow.glb")

def build_arrow_bomb():
    reset_scene()
    mat_wood = create_material("Wood", (0.4, 0.3, 0.2, 1.0), roughness=0.8)
    mat_iron = create_material("Iron", (0.2, 0.2, 0.2, 1.0), metallic=0.9, roughness=0.6)
    mat_spark = create_material("Spark", (1.0, 0.5, 0.0, 1.0), emission_color=(1,0.5,0,1), emission_strength=5.0)
    mat_feather = create_material("Feather", (0.8, 0.8, 0.8, 1.0))
    
    create_cylinder("Shaft", 0.01, 0.8, mat_wood, rot=(0, 1.57, 0))
    create_cylinder("Bomb", 0.08, 0.16, mat_iron, location=(0.3, 0, 0))
    create_cube("Spark", 0.02, mat_spark, location=(0.4, 0, 0))
    create_cube("Fletching", 0.05, mat_feather, location=(-0.35, 0, 0), scale=(1, 0.1, 1))
    
    export_glb("arrow_bomb.glb")

def build_mine_arrow():
    reset_scene()
    mat_wood = create_material("Wood", (0.4, 0.3, 0.2, 1.0), roughness=0.8)
    mat_iron = create_material("Iron", (0.2, 0.2, 0.2, 1.0), metallic=0.9, roughness=0.6)
    mat_beacon = create_material("Beacon", (1.0, 0.0, 0.0, 1.0), emission_color=(1,0,0,1), emission_strength=5.0)
    
    create_cylinder("Shaft", 0.015, 0.8, mat_wood, rot=(0, 1.57, 0))
    create_cylinder("MineHead", 0.12, 0.24, mat_iron, location=(0.3, 0, 0))
    create_cylinder("BeaconRing", 0.13, 0.02, mat_beacon, location=(0.3, 0, 0), rot=(0, 1.57, 0))
    
    for i in range(10):
        angle = (i / 10.0) * math.pi * 2
        x = 0.3
        y = 0.12 * math.cos(angle)
        z = 0.12 * math.sin(angle)
        create_cylinder(f"Spike_{i}", 0.01, 0.05, mat_iron, location=(x, y, z), rot=(0, 0, angle))
        
    export_glb("mine_arrow.glb")

def build_sword():
    reset_scene()
    mat_steel = create_material("Steel", (0.7, 0.7, 0.7, 1.0), metallic=1.0, roughness=0.4)
    mat_brass = create_material("Brass", (0.8, 0.6, 0.2, 1.0), metallic=1.0, roughness=0.3)
    mat_leather = create_material("Leather", (0.1, 0.05, 0.02, 1.0), roughness=0.9)
    
    create_cylinder("Grip", 0.02, 0.15, mat_leather)
    create_cube("Guard", 0.08, mat_brass, location=(0, 0, 0.08), scale=(1, 0.2, 1.2))
    create_cube("Blade", 0.04, mat_steel, location=(0, 0, 0.5), scale=(0.2, 5.0, 1.0))
    create_cylinder("Pommel", 0.03, 0.04, mat_brass, location=(0, 0, -0.08))
    
    export_glb("sword.glb")

def build_shield():
    reset_scene()
    mat_wood = create_material("Wood", (0.3, 0.15, 0.05, 1.0), roughness=0.8)
    mat_iron = create_material("Iron", (0.2, 0.2, 0.2, 1.0), metallic=0.9, roughness=0.6)
    mat_steel = create_material("Steel", (0.7, 0.7, 0.7, 1.0), metallic=1.0, roughness=0.4)
    mat_leather = create_material("Leather", (0.1, 0.05, 0.02, 1.0), roughness=0.9)
    
    create_cylinder("WoodFace", 0.3, 0.04, mat_wood, rot=(1.57, 0, 0))
    create_cylinder("IronRim", 0.31, 0.05, mat_iron, rot=(1.57, 0, 0))
    create_cylinder("SteelBoss", 0.08, 0.06, mat_steel, location=(0, 0.02, 0), rot=(1.57, 0, 0))
    create_cube("Grip", 0.02, mat_leather, location=(0, -0.03, 0), scale=(1, 1, 5))
    
    export_glb("shield.glb")

def build_spyglass():
    reset_scene()
    mat_brass = create_material("Brass", (0.8, 0.6, 0.2, 1.0), metallic=1.0, roughness=0.3)
    mat_leather = create_material("Leather", (0.1, 0.05, 0.02, 1.0), roughness=0.9)
    
    create_cylinder("Tier1", 0.04, 0.15, mat_leather)
    create_cylinder("Tier2", 0.03, 0.15, mat_brass, location=(0, 0, 0.14))
    create_cylinder("Tier3", 0.02, 0.15, mat_brass, location=(0, 0, 0.28))
    create_cylinder("Objective", 0.05, 0.02, mat_brass, location=(0, 0, -0.08))
    create_cylinder("Eyepiece", 0.025, 0.02, mat_brass, location=(0, 0, 0.36))
    
    create_empty("LensFace", location=(0, 0, -0.09))
    
    export_glb("spyglass.glb")

def build_slot_machine():
    reset_scene()
    mat_iron = create_material("Iron", (0.2, 0.2, 0.2, 1.0), metallic=0.9, roughness=0.6)
    mat_wood = create_material("Wood", (0.3, 0.15, 0.05, 1.0), roughness=0.8)
    mat_brass = create_material("Brass", (0.8, 0.6, 0.2, 1.0), metallic=1.0, roughness=0.3)
    mat_button = create_material("Button", (0.8, 0.1, 0.1, 1.0), roughness=0.4)
    
    create_cylinder("HatchRing", 1.0, 0.1, mat_iron, location=(0,0,0))
    create_cube("Cabinet", 0.8, mat_wood, location=(0, 0, 0.6), scale=(1, 0.5, 1.5))
    
    reel1 = create_empty("Reel1", location=(-0.3, 0.2, 0.8))
    create_cylinder("Reel1Mesh", 0.2, 0.2, mat_iron, reel1, reel1.location, rot=(0, 1.57, 0))
    
    reel2 = create_empty("Reel2", location=(0.0, 0.2, 0.8))
    create_cylinder("Reel2Mesh", 0.2, 0.2, mat_iron, reel2, reel2.location, rot=(0, 1.57, 0))
    
    reel3 = create_empty("Reel3", location=(0.3, 0.2, 0.8))
    create_cylinder("Reel3Mesh", 0.2, 0.2, mat_iron, reel3, reel3.location, rot=(0, 1.57, 0))
    
    target_btn = create_empty("TargetButton", location=(0, 0.3, 0.2))
    create_cylinder("ButtonMesh", 0.1, 0.05, mat_button, target_btn, target_btn.location, rot=(1.57, 0, 0))
    
    export_glb("slot_machine.glb")

def main():
    try:
        build_skeleton(is_captain=False)
        build_skeleton(is_captain=True)
        build_boat()
        build_bow()
        build_arrow_bomb()
        build_mine_arrow()
        build_sword()
        build_shield()
        build_spyglass()
        build_slot_machine()
        print("All models generated successfully.")
    except Exception as e:
        print(f"Error building models: {e}")

if __name__ == "__main__":
    main()
