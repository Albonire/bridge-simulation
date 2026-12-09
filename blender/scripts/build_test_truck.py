"""Blender 4.2 modeling script for the 3-axle heavy test truck."""

import math
import os
import bpy


def clear_scene():
    """Remove all default objects and unused datablocks."""
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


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


def add_part(name, location, scale, material):
    """Create a beveled box component for the truck assembly."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bevel = obj.modifiers.new(name="Bevel", type="BEVEL")
    bevel.width = 0.03
    bevel.segments = 2
    obj.data.materials.append(material)
    return obj


def add_wheel(name, location, radius, width, material):
    """Create a cylindrical wheel aligned along the lateral Y axis."""
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=24,
        radius=radius,
        depth=width,
        location=location,
        rotation=(math.pi / 2.0, 0.0, 0.0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(material)
    return obj


def build_test_truck():
    """Build the 3-axle test truck and export it as glTF 2.0."""
    clear_scene()

    cab_mat = create_pbr_material("Truck_Cab_Paint", (0.78, 0.24, 0.12), 0.35, 0.32)
    bed_mat = create_pbr_material("Dump_Bed_Steel", (0.24, 0.27, 0.30), 0.70, 0.45)
    chassis_mat = create_pbr_material("Chassis_Frame", (0.10, 0.11, 0.12), 0.80, 0.50)
    tire_mat = create_pbr_material("Rubber_Tire", (0.06, 0.06, 0.06), 0.0, 0.88)

    add_part("Chassis_Frame", (0.0, 0.0, 0.78), (7.2, 1.9, 0.32), chassis_mat)
    add_part("Truck_Cab", (2.35, 0.0, 1.85), (2.1, 2.25, 1.85), cab_mat)
    add_part("Dump_Bed", (-1.15, 0.0, 1.95), (4.4, 2.35, 1.55), bed_mat)

    axle_x = (2.4, -0.8, -2.3)
    for idx, x in enumerate(axle_x):
        for side, y in (("L", -1.12), ("R", 1.12)):
            add_wheel(f"Wheel_{idx}_{side}", (x, y, 0.56), 0.56, 0.38, tire_mat)

    export_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "exports"))
    os.makedirs(export_dir, exist_ok=True)
    export_path = os.path.join(export_dir, "test_truck.glb")

    bpy.ops.export_scene.gltf(
        filepath=export_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
    )


if __name__ == "__main__":
    build_test_truck()
