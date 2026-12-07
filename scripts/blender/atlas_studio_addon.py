bl_info = {
    "name": "Atlas Vivo Studio",
    "author": "Covenant Devkit",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > Atlas Studio",
    "description": "Camera Atlas ortografica 35.264 deg, rig de luz, paleta ATLAS-82, contorno e export .glb/sprites.",
    "category": "Object",
}

import json
import math
import os
from typing import ClassVar

import bmesh
import bpy
from bpy.props import BoolProperty, EnumProperty, StringProperty

SIZE_CLASS_SPECS = {
    "XS": (32, 0.75),
    "S": (48, 1.25),
    "M": (64, 1.75),
    "L": (96, 2.75),
    "XL": (128, 3.75),
    "XXL": (192, 5.75),
    "Colossal": (256, 7.75),
}

YAW_DIRECTIONS = [
    ("s", 0.0),
    ("se", 45.0),
    ("e", 90.0),
    ("ne", 135.0),
    ("n", 180.0),
    ("nw", 225.0),
    ("w", 270.0),
    ("sw", 315.0),
]

EMBEDDED_PALETTE_ROWS = [
    ("ardosia", 0, ["#0e1116", "#151922", "#1c1f26", "#2a354d"]),
    ("pedra", 1, ["#5b524a", "#8a8478", "#aea99d", "#cac9c3"]),
    ("madeira", 2, ["#592918", "#8b5a34", "#a78356", "#b6a68f"]),
    ("terra", 3, ["#2d150f", "#5b4130", "#796550", "#8e8479"]),
    ("ferro", 4, ["#191b28", "#3f4756", "#5d6976", "#7f868c"]),
    ("latao", 5, ["#986021", "#c49a45", "#e6c277", "#f2e8c2"]),
    ("linho", 6, ["#9f8a74", "#cfc2a3", "#f6e9cd", "#f9f5e6"]),
    ("musgo", 7, ["#2c5b31", "#6f8a4b", "#a3aa6b", "#c5c6a7"]),
    ("folha", 8, ["#016e58", "#3fa66b", "#8ac780", "#c4ddb7"]),
    ("agua", 9, ["#19637d", "#3e9aa8", "#70c0c0", "#b4d9d5"]),
    ("safira", 10, ["#3a419a", "#3b7dd8", "#46abf2", "#97c9ea"]),
    ("rubi", 11, ["#840136", "#c83e3b", "#e97248", "#e4a98e"]),
    ("ambar", 12, ["#a6501b", "#d98a2b", "#f0ba5c", "#f8e2b5"]),
    ("arcano", 13, ["#4436a2", "#8f5cd6", "#c57ee7", "#d8afe1"]),
    ("pele-1", 14, ["#d5a186", "#f1c9a5", "#fee4c2"]),
    ("pele-2", 15, ["#c67f5c", "#e0a878", "#eec390"]),
    ("pele-3", 16, ["#af6341", "#c98b5b", "#d7a672"]),
    ("pele-4", 17, ["#8a4327", "#a56a3f", "#b38455"]),
    ("pele-5", 18, ["#5f2715", "#7a4a2c", "#89623f"]),
    ("pele-6", 19, ["#330f07", "#4e2e1d", "#5e432e"]),
]

EMBEDDED_SPECIALS = [
    ("tinta", 20, 0, "#16121c"),
    ("marfim", 20, 1, "#f3ede0"),
    ("marfim-mudo", 20, 2, "#a7a091"),
    ("sol", 20, 3, "#ffe5b4"),
    ("rim-frio", 21, 0, "#7fa8e0"),
    ("ouro-sagrado", 21, 1, "#e4be67"),
    ("painel-quente", 21, 2, "#25221e"),
    ("pergaminho-escuro", 21, 3, "#241f1a"),
]

RIG_COLLECTION_NAME = "Atlas_Studio_Rig"
SUBJECT_COLLECTION_NAME = "Atlas_Subject"
PALETTE_IMAGE_NAME = "atlas-paleta.png"
MASTER_MATERIAL_NAME = "ATLAS_Palette_Master"
OUTLINE_MAT_NAME = "ATLAS_Outline_Ink"
GP_MAT_NAME = "ATLAS_GP_Ink"
GP_OUTLINE_NAME = "Atlas_Outline_GP"
RIG_ROOT_NAME = "Atlas_Camera_Rig"
CAM_NAME = "Atlas_Cam"


def hex_to_linear_rgb(hex_str):
    clean = hex_str.lstrip("#")
    channels = [int(clean[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


def _build_entries_from_palette_json(palette_path):
    with open(palette_path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    entries = [
        (f"{fam}-{idx + 1}", idx, info["row"], hx)
        for fam, info in data["familias"].items()
        for idx, hx in enumerate(info["passos"])
    ]
    labels = ("sombra", "base", "luz")
    entries.extend(
        (f"{skin}-{labels[idx]}", idx, info["row"], hx)
        for skin, info in data["peles"].items()
        for idx, hx in enumerate(info["passos"])
    )
    entries.extend(
        (name, info["col"], info["row"], info["hex"])
        for name, info in data["especiais"].items()
    )
    return entries


def _build_entries_from_embedded():
    entries = []
    for name, row, steps in EMBEDDED_PALETTE_ROWS:
        labels = ("sombra", "base", "luz") if name.startswith("pele-") else ("1", "2", "3", "4")
        for col, hx in enumerate(steps):
            entries.append((f"{name}-{labels[col]}", col, row, hx))
    for name, row, col, hx in EMBEDDED_SPECIALS:
        entries.append((name, col, row, hx))
    return entries


def build_swatch_entries(repo_root=""):
    palette_path = os.path.join(repo_root, "scripts", "blender", "atlas-palette.json") if repo_root else ""
    if palette_path and os.path.isfile(palette_path):
        return _build_entries_from_palette_json(palette_path)
    return _build_entries_from_embedded()


SWATCH_LIST = build_swatch_entries()
SWATCH_LOOKUP = {item[0]: item for item in SWATCH_LIST}


def _walk_up_for_repo_root(start):
    current = os.path.abspath(start) if start else ""
    for _ in range(6):
        if not current:
            return ""
        has_pkg = os.path.isfile(os.path.join(current, "package.json"))
        has_web = os.path.isdir(os.path.join(current, "apps", "web"))
        if has_pkg and has_web:
            return current
        parent = os.path.dirname(current)
        if not parent or parent == current:
            return ""
        current = parent
    return ""


def detect_repo_root(explicit_root=""):
    if explicit_root and os.path.isdir(os.path.join(explicit_root, "apps", "web")):
        return os.path.abspath(explicit_root)
    blend_path = getattr(bpy.data, "filepath", "") or ""
    candidates = [
        os.path.dirname(blend_path) if blend_path else "",
        os.getcwd(),
    ]
    for start in candidates:
        found = _walk_up_for_repo_root(start)
        if found:
            return found
    return ""


def get_or_create_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target_parent = parent if parent is not None else bpy.context.scene.collection
        target_parent.children.link(col)
    return col


def link_exclusively_to_collection(obj, target_col):
    for col in tuple(obj.users_collection):
        col.objects.unlink(obj)
    target_col.objects.link(obj)


def get_or_create_palette_image(repo_root=""):
    existing = bpy.data.images.get(PALETTE_IMAGE_NAME)
    if existing is not None:
        return existing
    resolved_root = detect_repo_root(repo_root)
    disk_path = os.path.join(resolved_root, "apps", "web", "public", "assets", "game", "textures", PALETTE_IMAGE_NAME) if resolved_root else ""
    if disk_path and os.path.isfile(disk_path):
        img = bpy.data.images.load(disk_path, check_existing=True)
        img.name = PALETTE_IMAGE_NAME
        img.colorspace_settings.name = "sRGB"
        return img

    img = bpy.data.images.new(PALETTE_IMAGE_NAME, width=64, height=512, alpha=True)
    pixels = [0.0] * (64 * 512 * 4)
    for _, col, row, hx in build_swatch_entries(resolved_root):
        r, g, b = (int(hx[i : i + 2], 16) / 255.0 for i in (1, 3, 5))
        for py in range(row * 16, (row + 1) * 16):
            img_y = 511 - py
            for px in range(col * 16, (col + 1) * 16):
                offset = (img_y * 64 + px) * 4
                pixels[offset : offset + 4] = (r, g, b, 1.0)
    img.pixels.foreach_set(pixels)
    img.pack()
    img.colorspace_settings.name = "sRGB"
    return img


def ensure_atlas_materials(repo_root=""):
    img = get_or_create_palette_image(repo_root)
    master = bpy.data.materials.get(MASTER_MATERIAL_NAME)
    if master is None:
        master = bpy.data.materials.new(MASTER_MATERIAL_NAME)
    master.use_nodes = True
    nt = master.node_tree
    nt.nodes.clear()
    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    tex.extension = "EXTEND"
    bsdf.inputs["Roughness"].default_value = 0.75
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

    outline = bpy.data.materials.get(OUTLINE_MAT_NAME)
    if outline is None:
        outline = bpy.data.materials.new(OUTLINE_MAT_NAME)
    outline.use_nodes = True
    outline.use_backface_culling = True
    ont = outline.node_tree
    ont.nodes.clear()
    o_out = ont.nodes.new("ShaderNodeOutputMaterial")
    o_emit = ont.nodes.new("ShaderNodeEmission")
    o_emit.inputs["Color"].default_value = (*hex_to_linear_rgb("#16121c"), 1.0)
    o_emit.inputs["Strength"].default_value = 1.0
    ont.links.new(o_emit.outputs["Emission"], o_out.inputs["Surface"])

    gp_mat = bpy.data.materials.get(GP_MAT_NAME)
    if gp_mat is None:
        gp_mat = bpy.data.materials.new(GP_MAT_NAME)
    if gp_mat.grease_pencil is None:
        bpy.data.materials.create_gpencil_data(gp_mat)
    gp_mat.grease_pencil.show_stroke = True
    gp_mat.grease_pencil.show_fill = False
    gp_mat.grease_pencil.color = (*hex_to_linear_rgb("#16121c"), 1.0)
    return master, outline, gp_mat


def configure_render_and_world(scene, size_class="M", smooth_mode=False):
    cell_px, _ = SIZE_CLASS_SPECS.get(size_class, (64, 1.75))
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        pass
    try:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
    except TypeError:
        pass

    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.resolution_x = 256 if smooth_mode else cell_px
    scene.render.resolution_y = 256 if smooth_mode else cell_px
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.filter_size = 1.5 if smooth_mode else 0.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"

    if scene.world is None:
        scene.world = bpy.data.worlds.new("Atlas_World")
    scene.world.use_nodes = True
    w_nt = scene.world.node_tree
    w_nt.nodes.clear()
    w_out = w_nt.nodes.new("ShaderNodeOutputWorld")
    w_bg = w_nt.nodes.new("ShaderNodeBackground")
    w_bg.inputs["Color"].default_value = (*hex_to_linear_rgb("#2a354d"), 1.0)
    w_bg.inputs["Strength"].default_value = 0.45
    w_nt.links.new(w_bg.outputs["Background"], w_out.inputs["Surface"])


def ensure_sun_light(name, parent, energy, hex_color, rotation_deg, use_shadow=False):
    obj = bpy.data.objects.get(name)
    if obj is None or obj.type != "LIGHT":
        light_data = bpy.data.lights.new(name, type="SUN")
        obj = bpy.data.objects.new(name, light_data)
    obj.data.type = "SUN"
    obj.data.energy = energy
    obj.data.color = hex_to_linear_rgb(hex_color)
    obj.data.use_shadow = use_shadow
    if use_shadow:
        obj.data.angle = math.radians(12.0)
    obj.parent = parent
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    return obj


def setup_atlas_scene(size_class="M", smooth_mode=False, repo_root="", enable_lineart=True):
    scene = bpy.context.scene
    resolved_root = detect_repo_root(repo_root)
    configure_render_and_world(scene, size_class=size_class, smooth_mode=smooth_mode)
    _, _, gp_mat = ensure_atlas_materials(resolved_root)

    rig_col = get_or_create_collection(RIG_COLLECTION_NAME)
    subject_col = get_or_create_collection(SUBJECT_COLLECTION_NAME)

    rig_root = bpy.data.objects.get(RIG_ROOT_NAME)
    if rig_root is None:
        rig_root = bpy.data.objects.new(RIG_ROOT_NAME, None)
        rig_root.empty_display_type = "ARROWS"
        rig_root.empty_display_size = 0.6
    link_exclusively_to_collection(rig_root, rig_col)
    rig_root.location = (0.0, 0.0, 0.0)
    rig_root.rotation_euler = (0.0, 0.0, 0.0)

    cell_px, max_meters = SIZE_CLASS_SPECS.get(size_class, (64, 1.75))
    ortho_scale = cell_px / 32.0
    pitch_deg = math.degrees(math.atan(1.0 / math.sqrt(2.0)))
    cam_tilt_rad = math.radians(90.0 - pitch_deg)
    target_z = max_meters * 0.45
    cam_dist = 12.0

    cam_obj = bpy.data.objects.get(CAM_NAME)
    if cam_obj is None or cam_obj.type != "CAMERA":
        cam_data = bpy.data.cameras.new(CAM_NAME)
        cam_obj = bpy.data.objects.new(CAM_NAME, cam_data)
    link_exclusively_to_collection(cam_obj, rig_col)
    cam_obj.parent = rig_root
    cam_obj.data.type = "ORTHO"
    cam_obj.data.ortho_scale = ortho_scale
    cam_obj.data.clip_start = 0.1
    cam_obj.data.clip_end = 100.0
    cam_obj.location = (0.0, -cam_dist, target_z + cam_dist * math.tan(math.radians(pitch_deg)))
    cam_obj.rotation_euler = (cam_tilt_rad, 0.0, 0.0)
    scene.camera = cam_obj

    key_light = ensure_sun_light("Atlas_Key_Sun", rig_root, 2.2, "#ffe5b4", (40.0, 0.0, -45.0), use_shadow=True)
    rim_light = ensure_sun_light("Atlas_Rim_Sun", rig_root, 0.75, "#7fa8e0", (70.0, 0.0, 135.0), use_shadow=False)
    fill_light = ensure_sun_light("Atlas_Fill_Sun", rig_root, 0.45, "#5b4130", (135.0, 0.0, 35.0), use_shadow=False)
    for light_obj in (key_light, rim_light, fill_light):
        link_exclusively_to_collection(light_obj, rig_col)

    gp_obj = bpy.data.objects.get(GP_OUTLINE_NAME)
    if gp_obj is None or gp_obj.type != "GREASEPENCIL":
        gp_data = bpy.data.grease_pencils.new(GP_OUTLINE_NAME)
        layer = gp_data.layers.new("Outline")
        layer.frames.new(1)
        gp_data.materials.append(gp_mat)
        gp_obj = bpy.data.objects.new(GP_OUTLINE_NAME, gp_data)
    elif gp_mat.name not in [m.name for m in gp_obj.data.materials if m]:
        gp_obj.data.materials.append(gp_mat)
    link_exclusively_to_collection(gp_obj, rig_col)
    mod = gp_obj.modifiers.get("LineArt") or gp_obj.modifiers.new("LineArt", "LINEART")
    mod.source_type = "COLLECTION"
    mod.source_collection = subject_col
    mod.use_custom_camera = True
    mod.source_camera = cam_obj
    mod.use_contour = True
    mod.use_crease = True
    mod.crease_threshold = math.radians(140.0)
    mod.radius = round(max(0.012, ortho_scale * 0.01), 4)
    mod.target_layer = gp_obj.data.layers[0].name
    mod.target_material = gp_mat
    gp_obj.hide_viewport = not enable_lineart
    gp_obj.hide_render = not enable_lineart

    return {
        "repoRoot": resolved_root,
        "sizeClass": size_class,
        "cellPx": cell_px,
        "orthoScale": ortho_scale,
        "pitchDeg": round(pitch_deg, 3),
        "camera": cam_obj.name,
        "subjectCollection": subject_col.name,
    }


def _ensure_master_material_slot(obj, repo_root):
    master_mat, _, _ = ensure_atlas_materials(detect_repo_root(repo_root))
    if master_mat.name not in [m.name for m in obj.data.materials if m]:
        obj.data.materials.append(master_mat)
    return [m.name if m else "" for m in obj.data.materials].index(master_mat.name)


def _apply_uv_to_mesh_faces(bm, uv_layer, mat_idx, uv, selected_only):
    updated = 0
    for face in bm.faces:
        if selected_only and not face.select:
            continue
        face.material_index = mat_idx
        for loop in face.loops:
            loop[uv_layer].uv = uv
        updated += 1
    return updated


def assign_swatch_uv_to_mesh(obj, swatch_name, selected_faces_only=True, repo_root=""):
    if obj is None or obj.type != "MESH":
        raise ValueError("Selecione um objeto do tipo Mesh.")
    if swatch_name not in SWATCH_LOOKUP:
        raise ValueError(f"Cor ATLAS desconhecida: {swatch_name}")

    mat_idx = _ensure_master_material_slot(obj, repo_root)
    _, col, row, _ = SWATCH_LOOKUP[swatch_name]
    uv = ((col + 0.5) / 4.0, 1.0 - (row + 0.5) / 32.0)

    is_edit = obj.mode == "EDIT"
    bm = bmesh.from_edit_mesh(obj.data) if is_edit else bmesh.new()
    if not is_edit:
        bm.from_mesh(obj.data)
    uv_layer = bm.loops.layers.uv.verify()

    use_selected = selected_faces_only and is_edit and any(f.select for f in bm.faces)
    updated = _apply_uv_to_mesh_faces(bm, uv_layer, mat_idx, uv, use_selected)

    if is_edit:
        bmesh.update_edit_mesh(obj.data)
    else:
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    return updated


def collect_subject_objects():
    subject_col = bpy.data.collections.get(SUBJECT_COLLECTION_NAME)
    if subject_col and len(subject_col.all_objects) > 0:
        return [o for o in subject_col.all_objects if o.type in {"MESH", "ARMATURE", "EMPTY"}]
    rig_col = bpy.data.collections.get(RIG_COLLECTION_NAME)
    rig_names = {o.name for o in rig_col.all_objects} if rig_col else set()
    return [o for o in bpy.context.selected_objects if o.name not in rig_names and o.type in {"MESH", "ARMATURE", "EMPTY"}]


def export_subject_glb(asset_name, repo_root="", use_draco=True):
    resolved_root = detect_repo_root(repo_root)
    if not resolved_root:
        raise ValueError("Defina a raiz do repositorio nas propriedades do Atlas Studio.")
    targets = collect_subject_objects()
    if not targets:
        raise ValueError("Nenhum objeto em Atlas_Subject ou selecionado para exportar.")

    clean_name = asset_name.strip().replace(".glb", "")
    if not clean_name:
        raise ValueError("Informe um nome valido para o .glb.")

    out_dir = os.path.join(resolved_root, "apps", "web", "public", "assets", "game", "models")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"{clean_name}.glb")

    prev_mode = bpy.context.mode
    if prev_mode != "OBJECT" and bpy.context.active_object:
        bpy.ops.object.mode_set(mode="OBJECT")
    prev_selected = list(bpy.context.selected_objects)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in targets:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = targets[0]

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_image_format="WEBP",
        export_draco_mesh_compression_enable=use_draco,
        export_draco_mesh_compression_level=6,
    )

    bpy.ops.object.select_all(action="DESELECT")
    for obj in prev_selected:
        if obj.name in bpy.data.objects:
            obj.select_set(True)

    size_kb = round(os.path.getsize(out_path) / 1024.0, 2)
    return {"path": out_path, "sizeKb": size_kb, "objectCount": len(targets)}


def render_turntable_8dir(asset_name, size_class="M", repo_root="", smooth_mode=False):
    resolved_root = detect_repo_root(repo_root)
    if not resolved_root:
        raise ValueError("Defina a raiz do repositorio nas propriedades do Atlas Studio.")
    scene = bpy.context.scene
    rig_root = bpy.data.objects.get(RIG_ROOT_NAME)
    if rig_root is None:
        setup_atlas_scene(size_class=size_class, smooth_mode=smooth_mode, repo_root=resolved_root)
        rig_root = bpy.data.objects.get(RIG_ROOT_NAME)
    else:
        configure_render_and_world(scene, size_class=size_class, smooth_mode=smooth_mode)

    clean_name = asset_name.strip() or "atlas_asset"
    out_dir = os.path.join(resolved_root, "art-source", "renders-raw", clean_name)
    os.makedirs(out_dir, exist_ok=True)

    prev_rot = tuple(rig_root.rotation_euler)
    prev_filepath = scene.render.filepath
    rendered = []
    try:
        for direction, yaw_deg in YAW_DIRECTIONS:
            rig_root.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))
            target_file = os.path.join(out_dir, f"{clean_name}_{direction}.png")
            scene.render.filepath = target_file
            bpy.ops.render.render(write_still=True)
            rendered.append(target_file)
    finally:
        rig_root.rotation_euler = prev_rot
        scene.render.filepath = prev_filepath
    return rendered


class AtlasStudioSettings(bpy.types.PropertyGroup):
    repo_root: StringProperty(
        name="Repositorio",
        description="Caminho raiz do projeto covenant",
        default=detect_repo_root(),
        subtype="DIR_PATH",
    )
    asset_name: StringProperty(
        name="Nome do Asset",
        description="Nome padronizado (ex.: chr_humano_espadachim_base)",
        default="itm_arma_espada-reta_ferro",
    )
    size_class: EnumProperty(
        name="Classe",
        items=[(k, f"{k} ({v[0]}px / {v[1]}m)", "") for k, v in SIZE_CLASS_SPECS.items()],
        default="M",
    )
    smooth_mode: BoolProperty(
        name="Modo Retrato/Icone (256px suave)",
        description="Desativa pixel-snap (filter_size=1.5 e 256x256)",
        default=False,
    )
    enable_lineart: BoolProperty(
        name="Contorno Tinta (#16121c)",
        description="Ativa contorno LineArt sobre a colecao Atlas_Subject",
        default=True,
    )
    use_draco: BoolProperty(
        name="Compressao Draco (.glb)",
        description="Ativa Draco para carregamento rapido em Babylon.js",
        default=True,
    )
    swatch_name: EnumProperty(
        name="Cor ATLAS-82",
        items=[(item[0], f"{item[0]} ({item[3]})", "") for item in SWATCH_LIST],
    )


class AtlasSetupSceneOperator(bpy.types.Operator):
    bl_idname = "atlas_studio.setup_scene"
    bl_label = "Montar Cena Atlas (Cam + Luz + Paleta)"
    bl_options: ClassVar[set[str]] = {"REGISTER", "UNDO"}

    def execute(self, context):
        props = context.scene.atlas_studio
        info = setup_atlas_scene(
            size_class=props.size_class,
            smooth_mode=props.smooth_mode,
            repo_root=props.repo_root,
            enable_lineart=props.enable_lineart,
        )
        self.report({"INFO"}, f"Cena Atlas configurada ({info['sizeClass']}, {info['cellPx']}px, pitch {info['pitchDeg']} deg)")
        return {"FINISHED"}


class AtlasApplySwatchOperator(bpy.types.Operator):
    bl_idname = "atlas_studio.apply_swatch"
    bl_label = "Aplicar Cor ATLAS (UV)"
    bl_options: ClassVar[set[str]] = {"REGISTER", "UNDO"}

    def execute(self, context):
        props = context.scene.atlas_studio
        try:
            count = assign_swatch_uv_to_mesh(context.active_object, props.swatch_name, True, props.repo_root)
            self.report({"INFO"}, f"{count} faces mapeadas para {props.swatch_name}")
            return {"FINISHED"}
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class AtlasExportGlbOperator(bpy.types.Operator):
    bl_idname = "atlas_studio.export_glb"
    bl_label = "Exportar .GLB para game/models"

    def execute(self, context):
        props = context.scene.atlas_studio
        try:
            res = export_subject_glb(props.asset_name, props.repo_root, props.use_draco)
            self.report({"INFO"}, f"Exportado: {os.path.basename(res['path'])} ({res['sizeKb']} KB)")
            return {"FINISHED"}
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class AtlasRender8DirOperator(bpy.types.Operator):
    bl_idname = "atlas_studio.render_8dir"
    bl_label = "Renderizar 8 Direcoes (renders-raw)"

    def execute(self, context):
        props = context.scene.atlas_studio
        try:
            files = render_turntable_8dir(props.asset_name, props.size_class, props.repo_root, props.smooth_mode)
            self.report({"INFO"}, f"{len(files)} direcoes salvas em art-source/renders-raw/")
            return {"FINISHED"}
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class AtlasMainPanel(bpy.types.Panel):
    bl_label = "Atlas Vivo Studio"
    bl_idname = "ATLAS_PT_main_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Atlas Studio"

    def draw(self, context):
        layout = self.layout
        props = context.scene.atlas_studio
        layout.prop(props, "repo_root")
        layout.prop(props, "asset_name")
        layout.prop(props, "size_class")
        layout.prop(props, "smooth_mode")
        layout.prop(props, "enable_lineart")
        layout.operator("atlas_studio.setup_scene", icon="CAMERA_DATA")
        layout.separator()
        layout.label(text="Paleta ATLAS-82 (1 Material)")
        layout.prop(props, "swatch_name", text="")
        layout.operator("atlas_studio.apply_swatch", icon="COLOR")
        layout.separator()
        layout.prop(props, "use_draco")
        layout.operator("atlas_studio.export_glb", icon="EXPORT")
        layout.operator("atlas_studio.render_8dir", icon="RENDER_ANIMATION")


CLASSES = (
    AtlasStudioSettings,
    AtlasSetupSceneOperator,
    AtlasApplySwatchOperator,
    AtlasExportGlbOperator,
    AtlasRender8DirOperator,
    AtlasMainPanel,
)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.atlas_studio = bpy.props.PointerProperty(type=AtlasStudioSettings)


def unregister():
    del bpy.types.Scene.atlas_studio
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
