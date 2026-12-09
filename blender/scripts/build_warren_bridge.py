"""Blender 4.2 procedural assembly script for the 48 m Warren truss bridge."""

import math
import os
import bpy
from mathutils import Vector


SPAN_LENGTH = 48.0
NUM_BAYS = 8
BAY_LENGTH = SPAN_LENGTH / NUM_BAYS
BRIDGE_WIDTH = 7.6
HALF_WIDTH = BRIDGE_WIDTH / 2.0
TRUSS_HEIGHT = 5.4


def clear_scene():
    """Remove all default objects, meshes, and materials from the scene."""
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def get_or_create_collection(name):
    """Return an existing collection or create and link a new one."""
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def create_pbr_material(name, base_color, metallic, roughness):
    """Create a Principled BSDF PBR material."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_beam(collection, name, p1, p2, width, height, material):
    """Create a structural beam aligned between two 3D points."""
    v1 = Vector(p1)
    v2 = Vector(p2)
    diff = v2 - v1
    length = diff.length
    if length < 1e-4:
        return None

    mid = (v1 + v2) * 0.5
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (width, length, height)
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = diff.normalized().to_track_quat("Y", "Z")

    bevel = obj.modifiers.new(name="EdgeBevel", type="BEVEL")
    bevel.width = 0.012
    bevel.segments = 2

    obj.data.materials.append(material)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def add_box(collection, name, center, size, material):
    """Create an axis-aligned structural box (deck, abutment, or gusset)."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(material)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def build_warren_bridge():
    """Assemble the complete Warren truss bridge and export it as glTF 2.0."""
    clear_scene()

    truss_col = get_or_create_collection("Warren_Truss_Structure")
    deck_col = get_or_create_collection("Bridge_Deck_And_Supports")

    steel_mat = create_pbr_material("Structural_Steel_A36", (0.28, 0.34, 0.40), 0.85, 0.38)
    deck_mat = create_pbr_material("Asphalt_Deck", (0.16, 0.17, 0.19), 0.05, 0.82)
    concrete_mat = create_pbr_material("Concrete_Abutment", (0.56, 0.55, 0.52), 0.0, 0.90)

    # generate bottom and top chord nodes in blender z-up coordinates
    bottom_nodes = {side: [] for side in (-1, 1)}
    top_nodes = {side: [] for side in (-1, 1)}

    for side in (-1, 1):
        y = side * HALF_WIDTH
        for i in range(NUM_BAYS + 1):
            x = -SPAN_LENGTH / 2.0 + i * BAY_LENGTH
            bottom_nodes[side].append((x, y, 0.0))
        for j in range(NUM_BAYS):
            x = -SPAN_LENGTH / 2.0 + (j + 0.5) * BAY_LENGTH
            top_nodes[side].append((x, y, TRUSS_HEIGHT))

    for side in (-1, 1):
        tag = "L" if side < 0 else "R"
        for i in range(NUM_BAYS):
            add_beam(truss_col, f"BottomChord_{tag}_{i}", bottom_nodes[side][i], bottom_nodes[side][i + 1], 0.36, 0.42, steel_mat)
        for j in range(NUM_BAYS - 1):
            add_beam(truss_col, f"TopChord_{tag}_{j}", top_nodes[side][j], top_nodes[side][j + 1], 0.36, 0.42, steel_mat)
        for j in range(NUM_BAYS):
            add_beam(truss_col, f"DiagA_{tag}_{j}", bottom_nodes[side][j], top_nodes[side][j], 0.28, 0.32, steel_mat)
            add_beam(truss_col, f"DiagB_{tag}_{j}", top_nodes[side][j], bottom_nodes[side][j + 1], 0.28, 0.32, steel_mat)

    for i in range(NUM_BAYS + 1):
        add_beam(truss_col, f"FloorBeam_{i}", bottom_nodes[-1][i], bottom_nodes[1][i], 0.34, 0.48, steel_mat)
    for j in range(NUM_BAYS):
        add_beam(truss_col, f"TopStrut_{j}", top_nodes[-1][j], top_nodes[1][j], 0.26, 0.28, steel_mat)

    # roadway deck and concrete end abutments
    add_box(deck_col, "Roadway_Deck", (0.0, 0.0, 0.18), (SPAN_LENGTH + 1.2, BRIDGE_WIDTH - 0.6, 0.34), deck_mat)
    add_box(deck_col, "Abutment_West", (-SPAN_LENGTH / 2.0 - 2.4, 0.0, -2.5), (4.8, BRIDGE_WIDTH + 2.4, 5.0), concrete_mat)
    add_box(deck_col, "Abutment_East", (SPAN_LENGTH / 2.0 + 2.4, 0.0, -2.5), (4.8, BRIDGE_WIDTH + 2.4, 5.0), concrete_mat)

    export_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "exports"))
    os.makedirs(export_dir, exist_ok=True)
    export_path = os.path.join(export_dir, "warren_bridge.glb")

    bpy.ops.export_scene.gltf(
        filepath=export_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
    )


if __name__ == "__main__":
    build_warren_bridge()
