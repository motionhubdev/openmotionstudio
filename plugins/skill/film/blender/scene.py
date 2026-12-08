# The film skill's Blender example (docs/tech/blender-and-live-3d.md, "Reusable agent workflow"): a starting point for a
# project's scene, run in the person's Blender through MCP for Blender's execute_blender_code, never by starting Blender.
# The Studio copies it into a project as blender/scripts/scene.py (blender_example); change it there to make the
# project's own scene, keeping what makes it safe to run again.
#
# Run it with the call's code set to two lines and then this file:
#
#     OMS_ROOT = r"<the project's folder>"
#     OMS_STEP = "build"        # or "style", or "export"
#
# - build   makes (or makes again) the project's objects in the project's own scene and keys them on the beat grid, then
#           saves that scene into blender/scene.blend. Run it as often as you change it: it replaces only what it made.
# - style   renders one still of that scene at its busiest beat into previews/style.png: show it to the person and have
#           them confirm the look before a long render (render_start).
# - export  exports the scene's objects, camera and animation to parts/scene.glb, which parts/blender-model.tsx loads.
#           The Studio pairs parts/scene.glb with blender/scene.blend by name and marks the model outdated once the
#           scene is newer: export again after a build that changes it.
#
# Every path below is relative to the project; OMS_ROOT is the only folder it is given. Each step prints one line,
# OMS_EXAMPLE and a JSON value, which says what it did.

import json
import math
import os
import random

import bpy

# What the scene is made of, relative to the project. The beat grid is the film's too: parts/beat.json, which
# parts/blender-model.tsx imports, so the clip and the film keep one tempo.
PATHS = {
    "beat": "parts/beat.json",
    "blend": "blender/scene.blend",
    "style": "previews/style.png",
    "glb": "parts/scene.glb",
}
# The collection the script owns: building again empties it and nothing else.
OWNED = "OMS example"
# The same seed draws the same scene every run.
SEED = 7
SATELLITES = 12


def say(value):
    print("OMS_EXAMPLE " + json.dumps(value))


def project_path(key):
    """A project path as Blender writes it, refusing one that leaves the project."""
    root = os.path.realpath(OMS_ROOT)  # noqa: F821 (the caller's first line)
    path = os.path.realpath(os.path.join(root, PATHS[key]))
    if os.path.commonpath([root, path]) != root:
        raise Exception(PATHS[key] + " is outside the project.")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def beat_grid():
    """BPM, bars, beats a bar, the burst on each beat and whether keys snap to whole frames, as the film reads them."""
    with open(project_path("beat"), encoding="utf-8") as file:
        grid = json.load(file)
    for key in ("bpm", "bars", "beatsPerBar", "fps", "burst", "snap"):
        if key not in grid:
            raise Exception(PATHS["beat"] + " has no " + key + ".")
    grid["beats"] = grid["bars"] * grid["beatsPerBar"]
    grid["seconds"] = grid["beats"] * 60.0 / grid["bpm"]
    grid["frames"] = round(grid["seconds"] * grid["fps"])
    return grid


def beat_frame(grid, beat):
    """The frame a beat falls on, from frame 0 as the film counts; whole when the grid snaps."""
    frame = beat * 60.0 / grid["bpm"] * grid["fps"]
    return round(frame) if grid["snap"] else frame


def engines():
    """The render engines this Blender offers, by id: EEVEE's id is BLENDER_EEVEE_NEXT in 4.2 to 4.4 and BLENDER_EEVEE again in 5."""
    return [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]


def project_scene():
    """The scene the Studio settled for this project (it is active, and marked oms_project); never another."""
    scene = bpy.context.scene
    if "oms_project" not in scene.keys():
        raise Exception("The active scene " + scene.name + " is not this project's: call get_scene_info, and work in the scene the Studio named.")
    return scene


def owned_collection(scene):
    """The script's own collection in the project's scene, emptied: what the last run made goes, and nothing else."""
    collection = bpy.data.collections.get(OWNED)
    if collection is None:
        collection = bpy.data.collections.new(OWNED)
    if collection.name not in scene.collection.children:
        scene.collection.children.link(collection)
    for obj in list(collection.objects):
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Camera):
                bpy.data.cameras.remove(data)
            elif isinstance(data, bpy.types.Light):
                bpy.data.lights.remove(data)
    return collection


def material(name, colour, metallic, roughness):
    made = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*colour, 1.0)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return made


def fcurves(obj):
    """An object's animation curves, from a slotted action (Blender 4.4 and later) or a legacy one."""
    action = obj.animation_data.action if obj.animation_data else None
    if action is None:
        return []
    if getattr(action, "layers", None) and len(action.layers):
        slot = obj.animation_data.action_slot
        curves = []
        for layer in action.layers:
            for strip in layer.strips:
                bag = strip.channelbag(slot) if slot else None
                if bag:
                    curves.extend(bag.fcurves)
        return curves
    return list(action.fcurves)


def require_channels(obj, wanted, frames):
    """Fails unless every (data path, index) in `wanted` was keyed on `obj` and changes over the loop."""
    found = {(curve.data_path, curve.array_index): curve for curve in fcurves(obj)}
    for path, index in wanted:
        curve = found.get((path, index))
        if curve is None:
            raise Exception(obj.name + " has no " + path + "[" + str(index) + "] keys: the animation did not take.")
        values = {round(curve.evaluate(frame), 5) for frame in range(frames)}
        if len(values) < 2:
            raise Exception(obj.name + "'s " + path + "[" + str(index) + "] never changes: the animation did not take.")


def build():
    scene = project_scene()
    grid = beat_grid()
    available = engines()
    engine = next((e for e in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES") if e in available), scene.render.engine)
    scene.render.engine = engine
    scene.render.fps = grid["fps"]
    scene.render.fps_base = 1
    # Frames 0 to n-1, as an export of the film draws them; frame n is frame 0 again.
    scene.frame_start = 0
    scene.frame_end = grid["frames"] - 1
    collection = owned_collection(scene)
    chrome = material("OMS chrome", (0.8, 0.82, 0.86), 1.0, 0.15)
    accent = material("OMS accent", (0.95, 0.35, 0.1), 0.0, 0.4)

    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.35, major_segments=64, minor_segments=24)
    hero = bpy.context.active_object
    hero.name = "hero"
    hero.data.materials.append(chrome)
    hero.rotation_mode = "XYZ"
    seeded = random.Random(SEED)
    satellites = []
    for n in range(SATELLITES):
        angle = n / SATELLITES * math.tau
        radius = 2.2 + seeded.uniform(-0.3, 0.3)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.12 + seeded.uniform(0, 0.08), location=(math.cos(angle) * radius, math.sin(angle) * radius, seeded.uniform(-0.4, 0.4)))
        satellite = bpy.context.active_object
        satellite.name = "satellite-" + str(n + 1)
        satellite.data.materials.append(accent)
        satellites.append(satellite)
    bpy.ops.object.camera_add(location=(0.0, -7.5, 2.4), rotation=(math.radians(73), 0.0, 0.0))
    camera = bpy.context.active_object
    camera.name = "camera"
    scene.camera = camera
    bpy.ops.object.light_add(type="AREA", location=(3.0, -3.0, 5.0))
    bpy.context.active_object.name = "key"
    # The operators put what they made in the active collection: move it into the script's own.
    for obj in [hero, *satellites, camera, bpy.data.objects["key"]]:
        for other in list(obj.users_collection):
            other.objects.unlink(obj)
        collection.objects.link(obj)

    # One turn over the loop, and a burst of scale on every beat that settles by the next: the last frame leads back
    # into the first, so the film's loop has no seam.
    end = grid["frames"]
    hero.rotation_euler = (math.radians(20), 0.0, 0.0)
    hero.keyframe_insert("rotation_euler", index=2, frame=0)
    hero.rotation_euler[2] = math.tau
    hero.keyframe_insert("rotation_euler", index=2, frame=end)
    for beat in range(grid["beats"] + 1):
        at = beat_frame(grid, beat)
        hero.scale = (1.0, 1.0, 1.0)
        hero.keyframe_insert("scale", frame=at)
        if beat < grid["beats"]:
            hero.scale = (1.0 + grid["burst"],) * 3
            hero.keyframe_insert("scale", frame=at + max(1, round(grid["fps"] * 0.06)))
    for curve in fcurves(hero):
        if curve.data_path == "rotation_euler":
            for key in curve.keyframe_points:
                key.interpolation = "LINEAR"
    require_channels(hero, [("rotation_euler", 2), ("scale", 0), ("scale", 1), ("scale", 2)], grid["frames"])

    # The project's scene alone, and what it uses, into the project's .blend: the person's open file and their other
    # scenes stay as they are. When the open file is the project's own, it is saved.
    blend = project_path("blend")
    if os.path.realpath(bpy.data.filepath or "") == blend:
        bpy.ops.wm.save_mainfile()
    else:
        bpy.data.libraries.write(blend, {scene}, fake_user=True)
    say({
        "step": "build",
        "blender": bpy.app.version_string,
        "engines": available,
        "engine": engine,
        "scene": scene.name,
        "frames": grid["frames"],
        "seconds": grid["seconds"],
        "objects": len(collection.objects),
        "blend": PATHS["blend"],
    })


def style():
    """One still at the first beat's burst: the look to confirm before a long render."""
    scene = project_scene()
    grid = beat_grid()
    path = project_path("style")
    render = scene.render
    image = render.image_settings
    kept = (render.filepath, image.file_format, render.use_file_extension, scene.frame_current)
    try:
        scene.frame_set(int(beat_frame(grid, 0)) + max(1, round(grid["fps"] * 0.06)))
        render.filepath = path
        render.use_file_extension = False
        image.file_format = "PNG"
        bpy.ops.render.render(write_still=True, scene=scene.name)
    finally:
        render.filepath, image.file_format, render.use_file_extension = kept[:3]
        scene.frame_set(kept[3])
    if not os.path.getsize(path):
        raise Exception("Blender wrote an empty " + PATHS["style"] + ".")
    say({"step": "style", "frame": scene.frame_current, "engine": render.engine, "still": PATHS["style"]})


def check_glb(path):
    """Reads back what was exported: a binary glTF 2.0, whole, with a mesh, a camera and an animation."""
    with open(path, "rb") as file:
        data = file.read()
    if data[:4] != b"glTF" or int.from_bytes(data[4:8], "little") != 2 or int.from_bytes(data[8:12], "little") != len(data):
        raise Exception(PATHS["glb"] + " is not a whole binary glTF 2.0 file.")
    length = int.from_bytes(data[12:16], "little")
    gltf = json.loads(data[20 : 20 + length])
    for key in ("meshes", "cameras", "animations"):
        if not gltf.get(key):
            raise Exception(PATHS["glb"] + " has no " + key + ": the export left them out.")
    return {"meshes": len(gltf["meshes"]), "animations": len(gltf["animations"]), "bytes": len(data)}


def export():
    scene = project_scene()
    glb = project_path("glb")
    # Written beside it, then moved over it: the film never imports half a model.
    partial = glb[: -len(".glb")] + ".export.glb"
    collection = bpy.data.collections.get(OWNED)
    if collection is None or not len(collection.objects):
        raise Exception("Nothing to export: run the build step first.")
    bpy.ops.export_scene.gltf(filepath=partial, export_format="GLB", use_active_scene=True, export_cameras=True, export_lights=False, export_animations=True, export_apply=True)
    found = check_glb(partial)
    os.replace(partial, glb)
    say({"step": "export", "scene": scene.name, "glb": PATHS["glb"], **found})


{"build": build, "style": style, "export": export}[OMS_STEP]()  # noqa: F821 (the caller's second line)
