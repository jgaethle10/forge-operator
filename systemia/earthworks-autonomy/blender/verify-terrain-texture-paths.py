#!/usr/bin/env python3
"""Static regression for Blender terrain-map paths.

The launcher passes the terrain-material directory itself as
terrain_assets_root. Both diffuse/roughness and normal-map bindings must
resolve their files directly beneath that directory.
"""
import ast
from pathlib import Path

source = Path(__file__).with_name("build-worksite.py").read_text(encoding="utf-8")
module = ast.parse(source)
function = next(
    node for node in module.body
    if isinstance(node, ast.FunctionDef) and node.name == "apply_terrain_textures"
)

path_assignments = [
    node for node in ast.walk(function)
    if isinstance(node, ast.Assign)
    and any(isinstance(target, ast.Name) and target.id == "path" for target in node.targets)
]

assert len(path_assignments) == 2, f"expected diffuse/roughness and normal-map path assignments, found {len(path_assignments)}"

for assignment in path_assignments:
    names = {node.id for node in ast.walk(assignment.value) if isinstance(node, ast.Name)}
    constants = {node.value for node in ast.walk(assignment.value) if isinstance(node, ast.Constant) and isinstance(node.value, str)}
    assert "terrain_assets_root" in names, "terrain texture path must use the supplied terrain_assets_root"
    assert "assets_root" not in names, "undefined or unrelated assets_root reference in terrain texture path"
    assert "terrain-materials" not in constants, "terrain root is already the terrain-materials directory"

print("TERRAIN_TEXTURE_PATHS=PASS")
