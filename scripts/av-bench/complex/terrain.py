"""Blender --background --factory-startup --python terrain.py -- /absolute/output/folder"""
import bpy, math, sys
from pathlib import Path
from mathutils import Vector
from mathutils.noise import fractal

root = Path(sys.argv[-1])
root.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 2
scene.cycles.use_denoising = False
scene.render.resolution_x, scene.render.resolution_y = 256, 144
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = str(root/'ridge-')
scene.frame_end = 96
scene.render.fps = 12
scene.world = bpy.data.worlds.new('Sky')
scene.world.color = (.38,.62,.91)
n = 146
vertices, faces = [], []
for j in range(n):
    for i in range(n):
        x,y = (i-73)/5,(j-60)/5
        z = fractal(Vector((x*.38,y*.35,1.1)),1.0,2.0,5)
        vertices.append((x,y,abs(x)*.28 + z + .4*math.sin(y)))
        k = j*n+i
        if i and j:
            faces.append((k-n-1,k-n,k,k-1))
mesh = bpy.data.meshes.new('Ridge')
mesh.from_pydata(vertices,[],faces)
obj = bpy.data.objects.new('Ridge',mesh)
scene.collection.objects.link(obj)
for name,rgb in [('Spruce',(.045,.18,.125)),('Rock',(.26,.34,.38)),('Snow',(.95,.97,1))]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb,1)
    mesh.materials.append(mat)
for face in mesh.polygons:
    face.material_index = sum(face.center.z > h for h in (1.1,2.1))
bpy.ops.object.light_add(type='SUN',rotation=(.55,-.7,.2))
bpy.context.object.data.energy = 4
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.lens = 26
for f in [1,96]:
    cam.location = (-1.5+f/32,-10+f/18,2.9-f/110)
    cam.rotation_euler = (Vector((0,6,1.0))-cam.location).to_track_quat('-Z','Y').to_euler()
    for attr in ['location','rotation_euler']:
        cam.keyframe_insert(data_path=attr,frame=f)
bpy.ops.render.render(animation=True)
