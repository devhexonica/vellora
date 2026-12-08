import bpy
import math
import os
import sys
from mathutils import Vector


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FRAME_PREFIX = os.path.join(
    os.environ.get(
        "VELLORA_RENDER_DIR",
        os.path.join(ROOT, "assets", "video", ".vellora-3d-render-work"),
    ),
    "frame_",
)
TEST_OUTPUT = os.path.join(ROOT, "assets", "video", ".blender-test-frame.png")
FPS = 10
WIDTH = 480
HEIGHT = 854
TOTAL_DURATION = float(os.environ.get("VELLORA_AUDIO_DURATION", "36"))
TEST_FRAME = os.environ.get("VELLORA_TEST_FRAME") == "1"
SCENES = [
    {
        "title": "Welcome to Vellora",
        "hindi": "वेलोरा में आपका स्वागत है",
        "detail": "A happy beginning for little learners",
        "hindi_detail": "नन्हे बच्चों के लिए प्यारी शुरुआत",
        "kind": "welcome",
        "narration": "Every little learner deserves a happy place to begin. Welcome to Vellora English Medium Preschool.",
        "programs": False,
    },
    {
        "title": "Learn through joyful play",
        "hindi": "खेल-खेल में खुश होकर सीखें",
        "detail": "Caring teachers · Kreedo hands-on activities",
        "hindi_detail": "स्नेहभरे शिक्षक · करके सीखने की गतिविधियाँ",
        "kind": "classroom",
        "narration": "Children explore through caring guidance, joyful play, and Kreedo-powered hands-on activities.",
        "programs": False,
    },
    {
        "title": "A program for every stage",
        "hindi": "हर उम्र के लिए सीखने का पड़ाव",
        "detail": "Daycare · Playgroup · Nursery · Junior KG · Senior KG",
        "hindi_detail": "डेकेयर · प्लेग्रुप · नर्सरी · जूनियर केजी · सीनियर केजी",
        "kind": "programs",
        "narration": "From daycare and playgroup to nursery, Junior KG and Senior KG, families can explore a program for each stage.",
        "programs": True,
    },
    {
        "title": "Care and peace of mind",
        "hindi": "देखभाल और मन की तसल्ली",
        "detail": "CCTV-secured · Transport in nearby areas",
        "hindi_detail": "सीसीटीवी सुरक्षा · आसपास के क्षेत्रों में परिवहन",
        "kind": "care",
        "narration": "A welcoming environment and CCTV-secured campus support a reassuring school day. Transport is available in selected nearby areas.",
        "programs": False,
    },
    {
        "title": "Come meet us and explore",
        "hindi": "आइए, मिलें और स्कूल देखें",
        "detail": "Handewadi Road · Satavnagar · Pune",
        "hindi_detail": "हांडेवाडी रोड · सतवनगर · पुणे",
        "kind": "visit",
        "narration": "Visit us on Handewadi Road in Satavnagar, Pune. Talk with our team about programs, fees, and current availability.",
        "programs": False,
    },
    {
        "title": "A bright beginning starts here",
        "hindi": "एक नई शुरुआत यहाँ से",
        "detail": "Admissions open for 2027–28",
        "hindi_detail": "2027–28 के प्रवेश शुरू",
        "kind": "admissions",
        "narration": "Admissions are open for 2027–28. Call or WhatsApp Vellora at 97629 53034. We look forward to meeting your family.",
        "programs": False,
    },
]

COLORS = {
    "teal": (0.03, 0.40, 0.35, 1),
    "teal_light": (0.29, 0.71, 0.61, 1),
    "coral": (0.91, 0.38, 0.33, 1),
    "yellow": (0.98, 0.73, 0.20, 1),
    "purple": (0.56, 0.47, 0.78, 1),
    "mint": (0.76, 0.91, 0.81, 1),
    "peach": (1.0, 0.77, 0.64, 1),
    "cream": (1.0, 0.94, 0.78, 1),
    "white": (1.0, 1.0, 1.0, 1),
    "dark": (0.08, 0.16, 0.14, 1),
    "skin": (0.95, 0.66, 0.49, 1),
    "hair": (0.16, 0.12, 0.12, 1),
    "blue": (0.25, 0.56, 0.82, 1),
    "green": (0.25, 0.64, 0.42, 1),
    "floor": (0.90, 0.95, 0.90, 1),
    "sky": (0.76, 0.88, 0.97, 1),
}


def material(name, color):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    return mat


MATS = {name: material(name, color) for name, color in COLORS.items()}


def smooth(obj):
    if obj.type == "MESH":
        for face in obj.data.polygons:
            face.use_smooth = True
    return obj


def parent_to(obj, parent):
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def wrap_text(text, max_chars):
    lines = []
    line = ""
    for word in text.split():
        candidate = f"{line} {word}".strip()
        if line and len(candidate) > max_chars:
            lines.append(line)
            line = word
        else:
            line = candidate
    if line:
        lines.append(line)
    return "\n".join(lines)


def action_fcurves(obj):
    action = obj.animation_data.action
    if hasattr(action, "fcurves"):
        return action.fcurves
    slot = obj.animation_data.action_slot
    for layer in action.layers:
        for strip in layer.strips:
            channelbag = strip.channelbag(slot)
            if channelbag:
                return channelbag.fcurves
    return ()


def sphere(name, location, scale, mat, parent=None, segments=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=12, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    smooth(obj)
    return parent_to(obj, parent)


def cube(name, location, scale, mat, bevel=0.1, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("Soft toy edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
        obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    return parent_to(obj, parent)


def cylinder(name, start, end, radius, mat, parent=None, vertices=12):
    a = Vector(start)
    b = Vector(end)
    direction = b - a
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=direction.length,
        location=(a + b) / 2,
    )
    obj = bpy.context.object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    obj.data.materials.append(mat)
    modifier = obj.modifiers.new("Soft cylinder edges", "BEVEL")
    modifier.width = radius * 0.22
    modifier.segments = 2
    obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    return parent_to(obj, parent)


def cone(name, location, radius, depth, mat, parent=None, vertices=24):
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices, radius1=radius, radius2=0, depth=depth, location=location
    )
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    return parent_to(obj, parent)


def curve(name, points, radius, mat, parent=None):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 1
    data.bevel_depth = radius
    data.bevel_resolution = 3
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for point, co in zip(spline.bezier_points, points):
        point.co = co
        point.handle_left_type = "AUTO"
        point.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return parent_to(obj, parent)


def new_group(name, x):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = (x, 0, 0)
    obj.empty_display_type = "SPHERE"
    obj.empty_display_size = 0.2
    return obj


def animate_bob(root, start, end, height=0.18):
    middle = (start + end) // 2
    for frame, z in ((start, 0), (start + (middle - start) // 2, height), (middle, 0), (middle + (end - middle) // 2, height), (end, 0)):
        root.location.z = z
        root.keyframe_insert(data_path="location", index=2, frame=frame)
    if root.animation_data and root.animation_data.action:
        for fcurve in action_fcurves(root):
            for keyframe in fcurve.keyframe_points:
                keyframe.interpolation = "BEZIER"


def make_elephant(x, y, start, end, scale=1.0):
    root = new_group("Vellora Elephant", x)

    def pos(dx, dy, z):
        return (x + dx * scale, y + dy * scale, z * scale)

    sphere("Elephant body", pos(0, 0, 1.35), (0.74 * scale, 0.58 * scale, 0.88 * scale), MATS["teal_light"], root)
    sphere("Elephant head", pos(0, -0.02, 2.45), (0.93 * scale, 0.69 * scale, 0.86 * scale), MATS["teal_light"], root)
    for side in (-1, 1):
        sphere("Large ear", pos(side * 0.82, 0.0, 2.70), (0.56 * scale, 0.25 * scale, 0.66 * scale), MATS["teal"], root)
        sphere("Pink inner ear", pos(side * 0.84, -0.22, 2.72), (0.38 * scale, 0.08 * scale, 0.46 * scale), MATS["peach"], root)
        sphere("Elephant eye white", pos(side * 0.32, -0.66, 2.58), (0.16 * scale, 0.09 * scale, 0.21 * scale), MATS["white"], root)
        sphere("Elephant pupil", pos(side * 0.32, -0.75, 2.57), (0.085 * scale, 0.05 * scale, 0.13 * scale), MATS["dark"], root)
        sphere("Elephant shine", pos(side * 0.29, -0.80, 2.63), (0.032 * scale, 0.02 * scale, 0.045 * scale), MATS["white"], root, 12)
        sphere("Elephant foot", pos(side * 0.39, -0.04, 0.58), (0.34 * scale, 0.35 * scale, 0.24 * scale), MATS["teal"], root)
    for side in (-1, 1):
        sphere("Back leg", pos(side * 0.48, 0.38, 0.62), (0.27 * scale, 0.28 * scale, 0.48 * scale), MATS["teal"], root)
    curve(
        "Curled elephant trunk",
        [
            pos(0.39, -0.60, 2.33),
            pos(0.67, -0.78, 2.05),
            pos(0.72, -0.83, 1.72),
            pos(0.50, -0.84, 1.62),
            pos(0.38, -0.84, 1.78),
        ],
        0.19 * scale,
        MATS["teal_light"],
        root,
    )
    curve(
        "Elephant smile",
        [pos(-0.02, -0.69, 1.97), pos(0.17, -0.72, 1.88), pos(0.34, -0.68, 1.95)],
        0.035 * scale,
        MATS["dark"],
        root,
    )
    sphere("Rosy cheek", pos(-0.44, -0.62, 2.13), (0.15 * scale, 0.04 * scale, 0.09 * scale), MATS["peach"], root)
    cube("Yellow backpack", pos(-0.58, 0.48, 1.65), (0.67 * scale, 0.31 * scale, 0.72 * scale), MATS["yellow"], 0.14 * scale, root)
    cube("Backpack pocket", pos(-0.58, 0.28, 1.51), (0.43 * scale, 0.13 * scale, 0.27 * scale), MATS["blue"], 0.07 * scale, root)
    sphere("Elephant tail", pos(-0.80, 0.24, 1.45), (0.35 * scale, 0.10 * scale, 0.09 * scale), MATS["teal"], root)
    animate_bob(root, start, end, 0.12 * scale)
    return root


def make_person(x, y, start, end, shirt="coral", teacher=False):
    root = new_group("Preschool teacher" if teacher else "Preschool child", x)
    height = 1.30 if teacher else 1.0
    sphere("Body", (x, y, 1.02), (0.50, 0.33, 0.73 * height), MATS[shirt], root)
    sphere("Neck", (x, y - 0.01, 1.70 * height), (0.18, 0.17, 0.21), MATS["skin"], root)
    sphere("Head", (x, y - 0.03, 2.04 * height), (0.48, 0.42, 0.51), MATS["skin"], root)
    sphere("Hair", (x, y + 0.06, 2.33 * height), (0.50, 0.41, 0.31), MATS["hair"], root)
    for side in (-1, 1):
        sphere("Eye", (x + side * 0.17, y - 0.41, 2.09 * height), (0.045, 0.04, 0.07), MATS["dark"], root, 12)
        sphere("Leg", (x + side * 0.22, y, 0.29), (0.16, 0.18, 0.39), MATS["blue"], root)
        sphere("Shoe", (x + side * 0.22, y - 0.08, 0.10), (0.22, 0.28, 0.13), MATS["dark"], root)
    wave = bpy.data.objects.new("Waving arm", None)
    bpy.context.collection.objects.link(wave)
    wave.location = (x - 0.38, y - 0.02, 1.56 * height)
    parent_to(wave, root)
    cylinder(
        "Waving arm sleeve",
        (x - 0.38, y - 0.05, 1.48 * height),
        (x - 0.67, y - 0.06, 2.00 * height),
        0.14,
        MATS[shirt],
        wave,
    )
    sphere("Waving hand", (x - 0.67, y - 0.06, 2.04 * height), (0.15, 0.13, 0.16), MATS["skin"], wave)
    cylinder(
        "Other arm",
        (x + 0.37, y - 0.03, 1.46 * height),
        (x + 0.58, y - 0.10, 1.12 * height),
        0.13,
        MATS[shirt],
        root,
    )
    for frame, angle in ((start, -0.2), (start + 8, 0.45), (start + 16, -0.1), (start + 24, 0.45), (end, -0.2)):
        wave.rotation_euler[1] = angle
        wave.keyframe_insert(data_path="rotation_euler", index=1, frame=frame)
    animate_bob(root, start, end, 0.04)
    return root


def make_classroom_props(x, start, end):
    table = cube("Activity table", (x + 0.55, -0.6, 1.15), (2.8, 1.0, 0.18), MATS["cream"], 0.08)
    for dx in (-0.95, 0.95):
        for dy in (-0.3, 0.3):
            cylinder("Table leg", (x + 0.55 + dx, -0.6 + dy, 0.18), (x + 0.55 + dx, -0.6 + dy, 1.10), 0.07, MATS["teal"])
    cube("Blue learning block", (x + 0.30, -0.72, 1.47), (0.42, 0.42, 0.42), MATS["blue"], 0.08)
    cube("Yellow learning block", (x + 0.78, -0.72, 1.53), (0.46, 0.42, 0.54), MATS["yellow"], 0.08)
    cylinder("Stacking ring base", (x + 1.35, -0.65, 1.28), (x + 1.35, -0.65, 1.39), 0.28, MATS["coral"])
    cylinder("Stacking ring middle", (x + 1.35, -0.65, 1.40), (x + 1.35, -0.65, 1.52), 0.22, MATS["yellow"])
    cylinder("Stacking ring top", (x + 1.35, -0.65, 1.54), (x + 1.35, -0.65, 1.64), 0.15, MATS["purple"])


def make_program_props(x):
    colors = ["teal", "coral", "yellow", "purple", "green"]
    for index, color in enumerate(colors):
        bx = x - 2.2 + index * 1.1
        cube("Program step", (bx, 0.1, 1.3 + (index % 2) * 0.18), (0.92, 0.60, 2.2), MATS[color], 0.12)
        sphere("Program marker", (bx, -0.28, 2.30 + (index % 2) * 0.18), (0.18, 0.08, 0.18), MATS["white"])
    # Numbered steps are represented by distinct, climbable toy blocks.
    for index, color in enumerate(colors):
        sphere("Milestone", (x - 2.2 + index * 1.1, -0.36, 0.26), (0.22, 0.12, 0.22), MATS["yellow"])


def make_care_props(x):
    # A friendly, non-photorealistic CCTV camera shown as a visible security feature.
    cube("CCTV mount", (x + 1.45, 1.0, 4.4), (0.16, 0.15, 0.76), MATS["dark"], 0.04)
    cube("CCTV camera", (x + 1.55, 0.82, 4.7), (0.65, 0.48, 0.42), MATS["white"], 0.10)
    cylinder("CCTV lens", (x + 1.55, 0.55, 4.7), (x + 1.55, 0.40, 4.7), 0.14, MATS["blue"], vertices=20)
    cube("Toy school bus", (x - 2.4, 0.7, 0.70), (1.8, 0.8, 0.9), MATS["yellow"], 0.18)
    cube("Bus window", (x - 2.42, 0.27, 0.89), (1.24, 0.08, 0.31), MATS["sky"], 0.04)
    for wx in (-3.0, -1.9):
        cylinder("Bus wheel", (x + wx, 0.2, 0.18), (x + wx, 0.42, 0.18), 0.20, MATS["dark"], vertices=20)


def make_school(x):
    cube("Preschool building", (x, 0.9, 2.2), (4.8, 1.15, 3.9), MATS["cream"], 0.16)
    cone("School roof", (x, 0.9, 4.82), 2.9, 1.5, MATS["coral"])
    cube("School door", (x, 0.27, 1.5), (0.85, 0.14, 1.75), MATS["teal"], 0.08)
    for wx in (-1.35, 1.35):
        cube("School window", (x + wx, 0.26, 2.75), (0.88, 0.12, 0.74), MATS["sky"], 0.08)
        cube("Window divider", (x + wx, 0.18, 2.75), (0.08, 0.05, 0.74), MATS["white"], 0.02)
        cube("Window sill", (x + wx, 0.18, 2.75), (0.88, 0.05, 0.07), MATS["white"], 0.02)
    cube("Preschool sign", (x, 0.22, 4.05), (2.5, 0.10, 0.42), MATS["teal"], 0.06)


def make_background(x):
    cube("Rounded story platform", (x, 0.4, -0.18), (7.5, 5.0, 0.35), MATS["mint"], 0.30)
    # Pastel 3D spheres add depth and establish a friendly toy-world.
    for dx, z, radius, color in (
        (-3.0, 1.5, 0.55, "yellow"),
        (3.0, 2.4, 0.70, "purple"),
        (-2.9, 4.4, 0.37, "coral"),
        (2.6, 5.5, 0.30, "teal_light"),
    ):
        sphere("Floating pastel decoration", (x + dx, 1.9, z), (radius, radius * 0.65, radius), MATS[color])
    for index in range(3):
        cube(
            "Floor tile",
            (x - 2.2 + index * 2.2, -1.4, 0.03),
            (1.5, 0.9, 0.08),
            MATS[("yellow", "coral", "purple")[index]],
            0.12,
        )


def add_camera_and_text(scene, font_english, font_hindi, start, end, camera_positions):
    data = bpy.data.cameras.new("Story camera")
    camera = bpy.data.objects.new("Story camera", data)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    data.lens = 35
    data.sensor_fit = "VERTICAL"
    data.dof.use_dof = False

    for frame, position, target in camera_positions:
        camera.location = position
        direction = Vector(target) - camera.location
        camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        camera.keyframe_insert(data_path="location", frame=frame)
        camera.keyframe_insert(data_path="rotation_euler", frame=frame)
    if camera.animation_data and camera.animation_data.action:
        for curve_data in action_fcurves(camera):
            for keyframe in curve_data.keyframe_points:
                keyframe.interpolation = "BEZIER"

    scene.frame_set(1)
    header = bpy.data.curves.new("Vellora title", "FONT")
    header.body = "VELLORA ENGLISH MEDIUM PRESCHOOL"
    header.size = 0.15
    header.align_x = "CENTER"
    header.font = font_english
    header_obj = bpy.data.objects.new("Vellora title", header)
    bpy.context.collection.objects.link(header_obj)
    header_obj.data.materials.append(MATS["teal"])
    header_obj.parent = camera
    header_obj.location = (0, 2.42, -8.5)

    for index, scene_text in enumerate(SCENES):
        # A camera-facing, rounded card keeps small-screen text readable.
        card = cube(
            f"Caption card {index}",
            (0, 0, 0),
            (3.2, 1.9, 0.08),
            MATS["white"],
            0.20,
            camera,
        )
        card.matrix_parent_inverse.identity()
        card.location = (0, -2.16, -8.5)
        title_data = bpy.data.curves.new(f"English heading {index}", "FONT")
        title_data.body = wrap_text(scene_text["title"], 27)
        title_data.size = 0.20
        title_data.align_x = "LEFT"
        title_data.font = font_english
        title = bpy.data.objects.new(f"English heading {index}", title_data)
        bpy.context.collection.objects.link(title)
        title.data.materials.append(MATS["dark"])
        title.parent = camera
        title.location = (-1.40, -1.68, -8.4)

        hindi_data = bpy.data.curves.new(f"Hindi heading {index}", "FONT")
        hindi_data.body = wrap_text(scene_text["hindi"], 25)
        hindi_data.size = 0.16
        hindi_data.align_x = "LEFT"
        hindi_data.font = font_hindi
        hindi = bpy.data.objects.new(f"Hindi heading {index}", hindi_data)
        bpy.context.collection.objects.link(hindi)
        hindi.data.materials.append(MATS["teal"])
        hindi.parent = camera
        hindi.location = (-1.40, -1.94, -8.4)

        detail_data = bpy.data.curves.new(f"Scene detail {index}", "FONT")
        detail_data.body = (
            wrap_text(scene_text["detail"], 46)
            + "\n"
            + wrap_text(scene_text["hindi_detail"], 46)
        )
        detail_data.size = 0.11
        detail_data.space_line = 1.0
        detail_data.align_x = "LEFT"
        detail_data.font = font_hindi
        details = bpy.data.objects.new(f"Scene detail {index}", detail_data)
        bpy.context.collection.objects.link(details)
        details.data.materials.append(MATS["dark"])
        details.parent = camera
        details.location = (-1.40, -2.24, -8.4)

        first_frame, last_frame = scene_text["frame_range"]
        next_frame = last_frame + 1
        for obj in (card, title, hindi, details):
            obj.hide_render = True
            obj.keyframe_insert(data_path="hide_render", frame=1)
            obj.hide_render = False
            obj.keyframe_insert(data_path="hide_render", frame=first_frame)
            obj.hide_render = True
            obj.keyframe_insert(data_path="hide_render", frame=next_frame)
            if obj.animation_data and obj.animation_data.action:
                for fcurve in action_fcurves(obj):
                    for point in fcurve.keyframe_points:
                        point.interpolation = "CONSTANT"

    return camera


def create_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for material_data in list(bpy.data.materials):
        bpy.data.materials.remove(material_data)
    global MATS
    MATS = {name: material(name, color) for name, color in COLORS.items()}

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.studiolight_rotate_z = math.radians(25)
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = False
    scene.display.shading.show_cavity = False
    scene.display.shading.cavity_type = "BOTH"
    scene.display.shading.curvature_ridge_factor = 1.2
    scene.display.shading.curvature_valley_factor = 1.0
    scene.display.shading.background_type = "WORLD"
    scene.display.shading.show_specular_highlight = True

    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = FRAME_PREFIX
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_percentage = 100
    scene.render.use_file_extension = True
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.render.use_overwrite = True
    scene.frame_start = 1
    scene.frame_end = max(1, math.ceil(TOTAL_DURATION * FPS))
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "Medium High Contrast"
    scene.world.color = (0.88, 0.94, 0.96)

    font_dir = "C:/Windows/Fonts"
    english_font = bpy.data.fonts.load(os.path.join(font_dir, "arial.ttf"))
    hindi_path = os.path.join(font_dir, "Nirmala.ttf")
    if not os.path.exists(hindi_path):
        hindi_path = os.path.join(font_dir, "NirmalaB.ttf")
    hindi_font = bpy.data.fonts.load(hindi_path)

    camera_positions = []
    for index, shot in enumerate(SCENES):
        center = index * 30.0
        start, end = shot["frame_range"]
        make_background(center)
        elephant = make_elephant(center - 1.10, -0.05, start, end, scale=0.88)
        teacher = make_person(center + 1.65, 0.55, start, end, "green", teacher=True)

        if shot["kind"] == "welcome":
            make_person(center + 0.55, -0.20, start, end, "coral")
            for bx, color in ((center - 2.3, "purple"), (center - 1.9, "yellow"), (center - 1.5, "blue")):
                cube("Welcome toy block", (bx, -0.8, 0.52), (0.55, 0.65, 0.75), MATS[color], 0.09)
        elif shot["kind"] == "classroom":
            make_classroom_props(center, start, end)
            make_person(center - 2.25, -0.05, start, end, "coral")
            make_person(center + 2.35, 0.35, start, end, "blue")
        elif shot["kind"] == "programs":
            make_program_props(center)
            make_person(center + 2.5, 0.55, start, end, "coral")
        elif shot["kind"] == "care":
            make_care_props(center)
            make_person(center + 0.2, -0.35, start, end, "coral")
        elif shot["kind"] == "visit":
            make_school(center)
            make_person(center - 2.4, -0.15, start, end, "blue")
        elif shot["kind"] == "admissions":
            make_school(center)
            make_person(center - 2.35, -0.1, start, end, "coral")
            for px, color in ((center - 3.2, "yellow"), (center + 3.0, "purple")):
                sphere("Celebration balloon", (px, 0.8, 4.8), (0.36, 0.28, 0.46), MATS[color])
                curve("Balloon string", [(px, 0.8, 4.4), (px + 0.1, 0.8, 3.9)], 0.018, MATS["dark"])

        # Smaller scene names are printed on 3D building signs and objects.
        sign = cube("Scene sign", (center, -0.15, 4.5), (3.8, 0.14, 0.52), MATS["teal"], 0.08)
        sign_text = bpy.data.curves.new(f"Sign lettering {index}", "FONT")
        sign_text.body = shot["title"].upper()
        sign_text.size = 0.24
        sign_text.align_x = "CENTER"
        sign_text.font = english_font
        sign_obj = bpy.data.objects.new(f"Sign lettering {index}", sign_text)
        bpy.context.collection.objects.link(sign_obj)
        sign_obj.data.materials.append(MATS["white"])
        sign_obj.location = (center, -0.24, 4.43)
        sign_text_obj = sign_obj

        # Each vignette occupies its own area; the camera cuts between them.
        middle = (start + end) // 2
        camera_positions.extend([
            (start, (center, -13.5, 6.1), (center, 0.1, 2.9)),
            (middle, (center + 0.34, -13.0, 6.3), (center + 0.1, 0.2, 3.0)),
            (end, (center + 0.52, -12.7, 6.35), (center + 0.2, 0.2, 3.0)),
        ])

    camera = add_camera_and_text(scene, english_font, hindi_font, 1, scene.frame_end, camera_positions)
    # Camera movement within a vignette is smooth; each new vignette begins with a cut.
    if camera.animation_data and camera.animation_data.action:
        for fcurve in action_fcurves(camera):
            for point in fcurve.keyframe_points:
                point.interpolation = "BEZIER"
        for index in range(len(SCENES) - 1):
            cut_frame = SCENES[index]["frame_range"][1]
            for fcurve in action_fcurves(camera):
                for point in fcurve.keyframe_points:
                    if abs(point.co.x - cut_frame) < 0.01:
                        point.interpolation = "CONSTANT"

    # Add a thin plane behind the classroom sets to give the studio render a horizon.
    floor = cube("Studio floor", (len(SCENES) * 15, 4, -0.42), (220, 32, 0.25), MATS["floor"], 0.02)
    floor.hide_viewport = True
    floor.hide_render = False


def main():
    os.makedirs(os.path.dirname(FRAME_PREFIX), exist_ok=True)
    counts = [len(item["narration"].split()) for item in SCENES]
    total = sum(counts)
    frame_count = max(1, math.ceil(TOTAL_DURATION * FPS))
    consumed = 0
    cumulative = 0
    for item, count in zip(SCENES, counts):
        cumulative += count
        end = min(frame_count, max(consumed + 1, round(frame_count * cumulative / total)))
        item["frame_range"] = (consumed + 1, end)
        consumed = end
    SCENES[-1]["frame_range"] = (SCENES[-1]["frame_range"][0], frame_count)
    create_scene()
    bpy.context.scene.frame_set(1)
    if TEST_FRAME:
        bpy.context.scene.frame_end = 1
        bpy.context.scene.render.image_settings.file_format = "PNG"
        bpy.context.scene.render.filepath = TEST_OUTPUT
        print(f"Rendering one 3D preview frame to {TEST_OUTPUT}", flush=True)
        bpy.ops.render.render(write_still=True)
        return
    print(f"Rendering true 3D camera animation frames to {FRAME_PREFIX}", flush=True)
    bpy.ops.render.render(animation=True)
    print("3D animation render complete", flush=True)


if __name__ == "__main__":
    main()
