import bpy
import numpy

AO_ATTRIBUTE = 'AO'
AO_DISTANCE_M = 0.12
AO_SAMPLES = 48
AO_STRENGTH = 0.85
AO_FLOOR = 0.35


def ensure_world():
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new('character_kit_ao')
    scene.world.light_settings.distance = AO_DISTANCE_M


def configure_vertex_bake():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = AO_SAMPLES
    scene.cycles.device = 'CPU'
    bake = scene.render.bake
    bake.use_selected_to_active = False
    bake.target = 'VERTEX_COLORS'


def fresh_ao_attribute(mesh):
    for attribute in tuple(mesh.color_attributes):
        mesh.color_attributes.remove(attribute)
    attribute = mesh.color_attributes.new(AO_ATTRIBUTE, 'FLOAT_COLOR', 'POINT')
    mesh.color_attributes.active_color = attribute
    mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
    return attribute


def shape_occlusion(attribute):
    colors = numpy.empty(len(attribute.data) * 4, dtype=numpy.float32)
    attribute.data.foreach_get('color', colors)
    colors = colors.reshape(-1, 4)
    occlusion = 1.0 - AO_STRENGTH * (1.0 - numpy.clip(colors[:, 0], 0.0, 1.0))
    occlusion = numpy.maximum(occlusion, AO_FLOOR)
    colors[:, 0] = occlusion
    colors[:, 1] = occlusion
    colors[:, 2] = occlusion
    colors[:, 3] = 1.0
    attribute.data.foreach_set('color', colors.reshape(-1))


def bake_vertex_ao(objects):
    meshes = [obj for obj in objects if obj.type == 'MESH']
    if not meshes:
        return
    ensure_world()
    configure_vertex_bake()
    for obj in meshes:
        attribute = fresh_ao_attribute(obj.data)
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.bake(type='AO')
        shape_occlusion(attribute)
    bpy.context.scene.render.bake.target = 'IMAGE_TEXTURES'


def export_options():
    return {
        'export_vertex_color': 'NAME',
        'export_vertex_color_name': AO_ATTRIBUTE,
        'export_all_vertex_colors': False,
    }
