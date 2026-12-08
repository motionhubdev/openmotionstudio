# The Studio's render step in the person's Blender (ADR 0042), run through MCP for Blender's execute_blender_code:
# one call per step, so Blender answers and stays usable between frames. The Studio puts its arguments in ARGS as a
# JSON string, with the file and scene the project works in (blender.ts settles them). "probe" reads that scene; "frame"
# renders one frame of it to the job's folder and puts back what it changed.
# It prints one line, OMS_RENDER and a JSON value, which the Studio reads from the call's answer.
import json

import bpy

ARGS = json.loads(__OMS_ARGS__)


def say(value):
    print("OMS_RENDER " + json.dumps(value))


def bound_scene():
    """The scene the project works in, as the Studio's binding settled it, in the file it was open in."""
    if bpy.data.filepath != ARGS["file"]:
        raise Exception("Blender has another file open than the one this project works in (" + (ARGS["file"] or "an unsaved file") + "); the render stopped.")
    scene = bpy.data.scenes.get(ARGS["scene"])
    if scene is None:
        raise Exception("The scene " + ARGS["scene"] + " is no longer in the open Blender file; the render stopped.")
    return scene


scene = bound_scene()
render = scene.render

if ARGS["step"] == "probe":
    share = render.resolution_percentage / 100
    say({
        "file": bpy.data.filepath,
        "scene": scene.name,
        "first": scene.frame_start,
        "last": scene.frame_end,
        "fps": render.fps / render.fps_base,
        "width": int(render.resolution_x * share),
        "height": int(render.resolution_y * share),
        "engine": render.engine,
        # What a Cycles frame costs, for the card's estimate: its samples, where it renders and its own time limit (0: none).
        **({"cycles": {
            "samples": scene.cycles.samples,
            "device": scene.cycles.device,
            "timeLimit": getattr(scene.cycles, "time_limit", 0),
        }} if render.engine == "CYCLES" else {}),
    })
else:
    image = render.image_settings
    kept = (render.filepath, image.file_format, image.color_mode, render.use_file_extension, scene.frame_current)
    try:
        scene.frame_set(ARGS["frame"])
        render.filepath = ARGS["path"]
        render.use_file_extension = False
        image.file_format = "PNG"
        image.color_mode = "RGB"
        bpy.ops.render.render(write_still=True, scene=scene.name)
    finally:
        render.filepath, image.file_format, image.color_mode, render.use_file_extension = kept[:4]
        scene.frame_set(kept[4])
    say({"frame": ARGS["frame"]})
