#!/usr/bin/env python3
"""Private procedural EarthWorks worksite renderer. Blender 5.3+, no third-party Python packages."""
import argparse
import hashlib
import json
import math
import os
import random
import sys
import traceback
from pathlib import Path

import bpy
from mathutils import Vector, Euler
import bmesh


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--manifest", required=True)
    p.add_argument("--assets", required=True)
    p.add_argument("--terrain-assets")
    p.add_argument("--out", required=True)
    p.add_argument("--clip", action="store_true")
    return p.parse_args(argv)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def world_to_blender(p):
    # Canonical World Engine is right-handed Y-up. Blender is Z-up.
    return Vector((float(p["x"]), -float(p["z"]), float(p["y"])))


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def material(name, color, roughness=.9, metallic=0.0, texture=False):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if texture:
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 3.8
        noise.inputs["Detail"].default_value = 5.0
        noise.inputs["Roughness"].default_value = .72
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = .22
        ramp.color_ramp.elements[0].color = (color[0]*.45, color[1]*.42, color[2]*.38, 1)
        ramp.color_ramp.elements[1].position = .78
        ramp.color_ramp.elements[1].color = (min(1,color[0]*1.35), min(1,color[1]*1.3), min(1,color[2]*1.25), 1)
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = .18
        bump.inputs["Distance"].default_value = .12
        links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def apply_terrain_textures(mats,manifest,terrain_assets_root):
    records=manifest.get("assets",{}).get("terrainMaps",[])
    if not records:return 0
    by_name={r["file"]:r for r in records}
    def bind(material_name,prefix):
        mat=mats[material_name];nodes=mat.node_tree.nodes;links=mat.node_tree.links;bsdf=nodes.get("Principled BSDF")
        for suffix,socket,color_space in (("diff.jpg","Base Color","sRGB"),("rough.jpg","Roughness","Non-Color")):
            record=by_name.get(prefix+"-"+suffix)
            if not record:continue
            path=Path(terrain_assets_root)/record["file"]
            if not path.is_file() or path.stat().st_size!=record["bytes"] or sha256(path)!=record["sha256"]:
                raise RuntimeError("terrain texture integrity mismatch: "+record["file"])
            image=bpy.data.images.load(str(path),check_existing=True);image.colorspace_settings.name=color_space;image.pack()
            tex=nodes.new("ShaderNodeTexImage");tex.name="Verified "+record["file"];tex.image=image;tex.extension="REPEAT"
            for link in list(links):
                if link.to_socket==bsdf.inputs[socket]:links.remove(link)
            links.new(tex.outputs["Color"],bsdf.inputs[socket])
        record=by_name.get(prefix+"-nor_gl.jpg")
        if record:
            path=Path(assets_root)/"terrain-materials"/record["file"]
            if not path.is_file() or path.stat().st_size!=record["bytes"] or sha256(path)!=record["sha256"]:
                raise RuntimeError("terrain texture integrity mismatch: "+record["file"])
            image=bpy.data.images.load(str(path),check_existing=True);image.colorspace_settings.name="Non-Color";image.pack()
            tex=nodes.new("ShaderNodeTexImage");tex.name="Verified "+record["file"];tex.image=image;tex.extension="REPEAT"
            normal=nodes.new("ShaderNodeNormalMap");links.new(tex.outputs["Color"],normal.inputs["Color"])
            for link in list(links):
                if link.to_socket==bsdf.inputs["Normal"]:links.remove(link)
            links.new(normal.outputs["Normal"],bsdf.inputs["Normal"])
    bind("soil","rock_ground")
    bind("rock","rock_ground")
    bind("gravel","rock_ground")
    bind("road","muddy_tracks")
    return len(records)


def terrain_index(recipe, x, z):
    t = recipe["terrain"]
    fx = (x + t["width"]/2) / t["width"] * (t["nx"] - 1)
    fz = (z + t["depth"]/2) / t["depth"] * (t["nz"] - 1)
    fx = max(0, min(t["nx"]-1, fx))
    fz = max(0, min(t["nz"]-1, fz))
    x0, z0 = int(fx), int(fz)
    x1, z1 = min(t["nx"]-1, x0+1), min(t["nz"]-1, z0+1)
    u, v = fx-x0, fz-z0
    values = t["baseHeights"]
    a = values[z0*t["nx"]+x0]*(1-u) + values[z0*t["nx"]+x1]*u
    b = values[z1*t["nx"]+x0]*(1-u) + values[z1*t["nx"]+x1]*u
    return a*(1-v)+b*v


def recalc_normals(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def make_terrain(recipe, mats):
    t = recipe["terrain"]
    verts, faces = [], []
    for iz in range(t["nz"]):
        z = -t["depth"]/2 + t["depth"]*iz/(t["nz"]-1)
        for ix in range(t["nx"]):
            x = -t["width"]/2 + t["width"]*ix/(t["nx"]-1)
            i = iz*t["nx"]+ix
            verts.append((x, -z, t["baseHeights"][i]))
    for iz in range(t["nz"]-1):
        for ix in range(t["nx"]-1):
            a=iz*t["nx"]+ix; b=a+1; d=(iz+1)*t["nx"]+ix; c=d+1
            faces.append((a,d,c,b))
    mesh = bpy.data.meshes.new("QuarryTerrainMesh")
    mesh.from_pydata(verts, [], faces)
    uv=mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi=mesh.loops[li].vertex_index;ix=vi%t["nx"];iz=vi//t["nx"]
            uv.data[li].uv=(ix/(t["nx"]-1)*8,iz/(t["nz"]-1)*8)
    mesh.materials.append(mats["soil"])
    recalc_normals(mesh)
    obj = bpy.data.objects.new("SITE-TERRAIN | procedural heightfield", mesh)
    bpy.context.collection.objects.link(obj)
    basis = obj.shape_key_add(name="Basis")
    cut = obj.shape_key_add(name="Excavation | visual only")
    for i, delta in enumerate(t["excavationDelta"]):
        cut.data[i].co.z += delta
    obj["physical_surveyed"] = False
    obj["physical_volume_calibrated"] = False
    return obj, cut


def make_stockpile(recipe, mat):
    zone = recipe["workZones"]["stockpile"]
    cx, cz = zone["center"]["x"], zone["center"]["z"]
    radius, peak = 8.5, 1.65
    rings, segments = 12, 48
    verts, faces, heights = [], [], []
    verts.append((cx,-cz,terrain_index(recipe,cx,cz)));heights.append(peak)
    for r in range(1,rings+1):
        q = r/rings
        for s in range(segments):
            a = 2*math.pi*s/segments
            x, z = cx+radius*q*math.cos(a), cz+radius*q*math.sin(a)
            h = peak*(1-q*q)**2
            verts.append((x, -z, terrain_index(recipe,x,z)))
            heights.append(h)
    for s in range(segments):
        faces.append((0,1+s,1+(s+1)%segments))
    for r in range(1,rings):
        inner=1+(r-1)*segments;outer=1+r*segments
        for s in range(segments):
            a=inner+s;b=inner+(s+1)%segments;c=outer+(s+1)%segments;d=outer+s
            faces.append((a,d,c,b))
    mesh=bpy.data.meshes.new("StockpileMesh")
    mesh.from_pydata(verts,[],faces)
    uv=mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            co=mesh.vertices[mesh.loops[li].vertex_index].co
            uv.data[li].uv=(.5+(co.x-cx)/(2*radius),.5+(-co.y-cz)/(2*radius))
    mesh.materials.append(mat);recalc_normals(mesh)
    obj=bpy.data.objects.new("STOCKPILE | deposited material",mesh);bpy.context.collection.objects.link(obj)
    obj.shape_key_add(name="Basis")
    deposit=obj.shape_key_add(name="Deposited material | visual only")
    for i,h in enumerate(heights):deposit.data[i].co.z+=h
    obj["volume_calibrated"]=False
    return obj,deposit


def curve_line(name, points, bevel, mat, cyclic=False):
    data=bpy.data.curves.new(name,"CURVE");data.dimensions="3D";data.resolution_u=12
    data.bevel_depth=bevel;data.bevel_resolution=3
    spline=data.splines.new("POLY");spline.points.add(len(points)-1)
    for p,co in zip(spline.points,points):p.co=(co[0],co[1],co[2],1)
    spline.use_cyclic_u=cyclic
    obj=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(obj);obj.data.materials.append(mat)
    return obj


def add_cube(name, location, dimensions, mat, bevel=.08):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    o=bpy.context.object;o.name=name;o.dimensions=dimensions
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        mod=o.modifiers.new("Soft manufactured edges","BEVEL");mod.width=bevel;mod.segments=3
        o.modifiers.new("Weighted corner normals","WEIGHTED_NORMAL")
    if mat:o.data.materials.append(mat)
    return o


def add_cylinder(name, location, radius, depth, mat, vertices=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=depth,location=location)
    o=bpy.context.object;o.name=name
    if mat:o.data.materials.append(mat)
    return o


def build_site_props(recipe,mats):
    # Site office, maintenance shed, bunded fuel tank and settling pond.
    for f in recipe["features"]:
        x,z=f["position"]["x"],f["position"]["z"];ground=terrain_index(recipe,x,z)
        if f["kind"]=="container":
            add_cube("SITE OFFICE | container",(x,-z,ground+1.35),(7.2,2.5,2.7),mats["container"],.12)
            add_cube("Office window",(x+1.9,-z-1.27,ground+1.75),(1.5,.05,.8),mats["glass"],.025)
            add_cube("Office door",(x-2.5,-z-1.28,ground+.95),(.9,.06,1.9),mats["metal"],.03)
            add_cube("Office roof trim",(x,-z,ground+2.74),(7.35,2.62,.12),mats["metal"],.03)
        elif f["kind"]=="shed":
            add_cube("MAINTENANCE SHED",(x,-z,ground+2),(9,5,4),mats["container"],.12)
            add_cube("Shed roller door",(x,-z-2.53,ground+1.5),(3.4,.06,2.8),mats["metal"],.04)
        elif f["kind"]=="fuel-tank":
            add_cylinder("FUEL TANK",(x,-z,ground+.9),.82,4.5,mats["metal"],32).rotation_euler[1]=math.pi/2
            add_cube("Fuel tank bund",(x,-z,ground+.22),(5.4,2.6,.35),mats["concrete"],.08)
        elif f["kind"]=="pond":
            bpy.ops.mesh.primitive_plane_add(size=1,location=(x,-z,ground+.12))
            o=bpy.context.object;o.name="SETTLING POND";o.scale=(7.5,4.5,1);o.data.materials.append(mats["water"])
            o["water_depth_calibrated"]=False
        elif f["kind"]=="retaining-wall":
            add_cube("RETAINING WALL",(x,-z,ground+2.3),(2,27,4.6),mats["rock"],.12)

    # Compact perimeter fencing around the service compound.
    fx,fz=24,9
    for side in range(4):
        for i in range(9):
            u=i/8
            if side==0:x,z=fx-1+u*17,fz-1
            elif side==1:x,z=fx+16,fz-1+u*14
            elif side==2:x,z=fx+16-u*17,fz+13
            else:x,z=fx-1,fz+13-u*14
            y=terrain_index(recipe,x,z)
            add_cylinder("Fence post",(x,-z,y+1),.055,2,mats["metal"],8)
        # top and middle rails
        if side in (0,2):
            a=(fx-1,-(fz-1 if side==0 else fz+13));b=(fx+16,-(fz-1 if side==0 else fz+13))
        else:
            a=(fx+16,-(fz-1));b=(fx+16,-(fz+13))
        ground_a=terrain_index(recipe,a[0],-a[1]);ground_b=terrain_index(recipe,b[0],-b[1])
        for height in (.65,1.55):
            curve_line("Perimeter fence rail",[(a[0],a[1],ground_a+height),(b[0],b[1],ground_b+height)],.035,mats["metal"])

    # High-visibility barriers and cones mark, rather than obstruct, work zones.
    for i in range(12):
        a=2*math.pi*i/12
        x=recipe["workZones"]["loadPad"]["center"]["x"]+math.cos(a)*7.2
        z=recipe["workZones"]["loadPad"]["center"]["z"]+math.sin(a)*7.2
        g=terrain_index(recipe,x,z)
        add_cylinder("Safety cone base",(x,-z,g+.08),.22,.16,mats["metal"],12)
        bpy.ops.mesh.primitive_cone_add(vertices=12,radius1=.19,radius2=.035,depth=.72,location=(x,-z,g+.48))
        bpy.context.object.name="High visibility traffic cone";bpy.context.object.data.materials.append(mats["safety"])


def build_vegetation(recipe,mats):
    for t in recipe["vegetation"]:
        x,z=t["x"],t["z"];g=terrain_index(recipe,x,z);h=t["height"];c=t["crown"]
        add_cylinder("Tree trunk",(x,-z,g+h*.23),.16,h*.46,mats["bark"],8)
        if t["species"]=="conifer":
            for layer in range(3):
                bpy.ops.mesh.primitive_cone_add(vertices=9,radius1=c*(1-layer*.22),radius2=.06,depth=c*1.15,location=(x,-z,g+h*.52+layer*c*.32))
                bpy.context.object.name="Conifer canopy";bpy.context.object.data.materials.append(mats["foliage"])
        else:
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=c,location=(x,-z,g+h*.68))
            bpy.context.object.name="Broadleaf canopy";bpy.context.object.data.materials.append(mats["foliage"])


def make_road_strip(name,points,width,recipe,mat):
    verts=[];faces=[]
    for i,p in enumerate(points):
        prev=points[max(0,i-1)];nxt=points[min(len(points)-1,i+1)]
        dx=nxt["x"]-prev["x"];dz=nxt["z"]-prev["z"];length=max(.0001,math.hypot(dx,dz))
        nx,nz=-dz/length,dx/length
        for side in (-1,1):
            x=p["x"]+nx*width*.5*side;z=p["z"]+nz*width*.5*side
            verts.append((x,-z,terrain_index(recipe,x,z)+.10))
    for i in range(len(points)-1):
        a=i*2;b=a+1;c=a+3;d=a+2;faces.append((a,b,c,d))
    mesh=bpy.data.meshes.new(name+" mesh");mesh.from_pydata(verts,[],faces)
    uv=mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi=mesh.loops[li].vertex_index;point=vi//2;side=vi%2
            uv.data[li].uv=(point/max(1,len(points)-1)*8,side)
    mesh.materials.append(mat);recalc_normals(mesh)
    obj=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(obj);return obj


def build_terrain_details(recipe,mats):
    # Flat ribbon roads follow the controller's deterministic route graph.
    for name,path in recipe["routes"].items():
        if len(path)<2:continue
        make_road_strip("ROAD SHOULDER | "+name,path,recipe["roadWidth"]+2*recipe["roadShoulderWidth"],recipe,mats["rock"])
        make_road_strip("COMPACTED HAUL ROAD | "+name,path,recipe["roadWidth"],recipe,mats["road"])
        for side in (-1,1):
            rut=[]
            for i,p in enumerate(path):
                prev=path[max(0,i-1)];nxt=path[min(len(path)-1,i+1)]
                dx=nxt["x"]-prev["x"];dz=nxt["z"]-prev["z"];length=max(.0001,math.hypot(dx,dz))
                nx,nz=-dz/length,dx/length
                x=p["x"]+nx*side*1.45;z=p["z"]+nz*side*1.45
                rut.append((x,-z,terrain_index(recipe,x,z)+.18))
            curve_line("Tire wear | "+name,rut,.075,mats["track"])
    # Exposed quarry bench lines emphasize cut depth without pretending to be surveyed strata.
    cut=recipe["workZones"]["digFace"]["center"]
    for radius,drop in ((12.4,.28),(10.2,.78),(8.0,1.28)):
        pts=[]
        for i in range(65):
            a=2*math.pi*i/64;x=cut["x"]+radius*math.cos(a);z=cut["z"]+radius*math.sin(a)
            pts.append((x,-z,terrain_index(recipe,x,z)-drop))
        curve_line("Quarry bench | visual strata",pts,.13,mats["rock"],True)
    # Sparse boulders at the undisturbed margins.
    rng=random.Random(recipe["seed"])
    for i in range(22):
        x=rng.choice((-1,1))*rng.uniform(28,53);z=rng.uniform(-38,38)
        g=terrain_index(recipe,x,z)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1,location=(x,-z,g+.5))
        o=bpy.context.object;o.name="Quarry boulder";o.scale=(rng.uniform(.5,1.7),rng.uniform(.4,1.3),rng.uniform(.35,1.1));o.data.materials.append(mats["rock"])


def imported_model(asset,assets_root,entity,target_span,ground,expected_nodes):
    path=Path(assets_root)/asset["file"]
    if not path.is_file() or path.stat().st_size!=asset["bytes"] or sha256(path)!=asset["sha256"]:
        raise RuntimeError("asset integrity mismatch: "+asset["id"])
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported=[o for o in bpy.data.objects if o not in before]
    if not imported:raise RuntimeError("glTF import produced no objects: "+asset["id"])
    names={o.name for o in imported}
    missing=sorted(set(expected_nodes)-names)
    if missing:raise RuntimeError("rig inventory missing "+asset["id"]+": "+",".join(missing))
    root=bpy.data.objects.new(entity["id"]+" | MODEL ROOT",None);bpy.context.collection.objects.link(root)
    matrices={o:o.matrix_world.copy() for o in imported}
    for o in imported:
        o.parent=root;o.matrix_world=matrices[o]
        if o.type=="MESH":
            o.visible_shadow=True
    # Fit only for cinematic composition. This is not a survey scale or OEM dimension.
    def bounds():
        pts=[o.matrix_world@Vector(c) for o in imported if o.type=="MESH" for c in o.bound_box]
        if not pts:raise RuntimeError("asset has no mesh bounds")
        return Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts))),Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    lo,hi=bounds();size=hi-lo;horizontal=max(size.x,size.y)
    if not math.isfinite(horizontal) or horizontal<.001:raise RuntimeError("asset bounds invalid")
    scale=target_span/horizontal;root.scale=(scale,scale,scale)
    lo,hi=bounds();root["groundOffsetZ"]=-lo.z;root.location.z=ground+root["groundOffsetZ"]
    triangles=sum((len(o.data.polygons) and sum(len(p.vertices)-2 for p in o.data.polygons) or 0) for o in imported if o.type=="MESH")
    report=[]
    for name in sorted(expected_nodes):
        o=next((x for x in imported if x.name==name),None)
        if o:
            report.append({"name":o.name,"parent":o.parent.name if o.parent else None,"localLocation":list(o.location),"localRotationEuler":list(o.rotation_euler),"worldLocation":list(o.matrix_world.translation),"dimensions":list(o.dimensions)})
    return root,{"assetId":asset["id"],"sha256":asset["sha256"],"importedObjectCount":len(imported),"meshObjectCount":sum(o.type=="MESH" for o in imported),"triangleCount":triangles,"boundsMeters":list(size),"visualScaleFactor":scale,"requiredNodeReport":report,"rigKinematicsVerified":False}


def add_lighting_and_camera(recipe,visual_frame):
    lights=visual_frame.get("lights",[])
    directional=next((x for x in lights if x["component"]["type"]=="directional"),None)
    ambient=next((x for x in lights if x["component"]["type"]=="ambient"),None)
    world=bpy.data.worlds.new("EarthWorks cinematic sky");world.use_nodes=True
    bg=world.node_tree.nodes["Background"]
    if ambient:
        c=ambient["component"]["color"];bg.inputs["Color"].default_value=(c["r"],c["g"],c["b"],1)
        bg.inputs["Strength"].default_value=max(.05,float(ambient["component"]["intensity"]))
    else:
        bg.inputs["Color"].default_value=(.31,.39,.48,1);bg.inputs["Strength"].default_value=.42
    bpy.context.scene.world=world
    sun_data=bpy.data.lights.new("World Engine directional key","SUN");sun_data.energy=max(.1,float(directional["component"]["intensity"])*1.35) if directional else 3.0;sun_data.angle=math.radians(1.8)
    sun=bpy.data.objects.new("World Engine sun key",sun_data);bpy.context.collection.objects.link(sun)
    if directional:
        sun.location=world_to_blender(directional["transform"]["position"])
        r=directional["transform"].get("rotationDeg",{})
        rot=Euler((math.radians(float(r.get("x",0))),math.radians(float(r.get("y",0))),math.radians(float(r.get("z",0)))),"XYZ")
        direction_yup=rot.to_matrix()@Vector((0,0,-1))
        direction_blender=Vector((direction_yup.x,-direction_yup.z,direction_yup.y))
        sun.rotation_euler=direction_blender.to_track_quat("-Z","Y").to_euler()
        col=directional["component"]["color"];sun_data.color=(col["r"],col["g"],col["b"])
    else:
        sun.location=(-35,-25,55);sun.rotation_euler=(math.radians(28),math.radians(-18),math.radians(-28))
    fill_data=bpy.data.lights.new("Renderer sky bounce","AREA");fill_data.energy=1900;fill_data.shape="DISK";fill_data.size=32
    fill=bpy.data.objects.new("Renderer sky bounce",fill_data);bpy.context.collection.objects.link(fill);fill.location=(15,-5,34)
    camera_data=bpy.data.cameras.new("EarthWorks drone camera");camera=bpy.data.objects.new("EarthWorks drone camera",camera_data);bpy.context.collection.objects.link(camera)
    camera_data.clip_start=.1;camera_data.clip_end=700
    bpy.context.scene.camera=camera
    return camera


def keyframe_world(manifest,recipe,truck_root,camera,terrain_cut,stockpile_key):
    timeline=manifest["timeline"];frame_count=recipe["render"]["frameCount"]
    scene=bpy.context.scene
    truck_entities=[]
    for item in timeline:
        snap=item["worldSnapshot"]
        truck=next(e for e in snap["entities"] if e["id"]=="HT-01")
        truck_entities.append(truck)
    for i,item in enumerate(timeline):
        frame=1+round(i*(frame_count-1)/max(1,len(timeline)-1))
        truck=truck_entities[i];pos=world_to_blender(truck["transform"]["position"])
        rot=truck["transform"].get("rotationDeg",{});yaw=math.radians(float(rot.get("y",0)))
        truck_root.location.x=pos.x;truck_root.location.y=pos.y;truck_root.location.z=pos.z+float(truck_root.get('groundOffsetZ',0));truck_root.rotation_euler.z=yaw
        truck_root.keyframe_insert(data_path="location",frame=frame)
        truck_root.keyframe_insert(data_path="rotation_euler",frame=frame)
        props=truck.get("properties") or {}
        terrain_cut.value=max(0,min(1,float(props.get("excavatedTons",0))/18))
        stockpile_key.value=max(0,min(1,float(props.get("stockpileTons",0))/18))
        terrain_cut.keyframe_insert(data_path="value",frame=frame)
        stockpile_key.keyframe_insert(data_path="value",frame=frame)
        vf=item["visualFrame"];cam=vf["camera"];cp=world_to_blender(cam["transform"]["position"])
        camera.location=cp
        projection=cam.get('projection',{})
        if projection.get('type')=='perspective':
            fov=max(2.0,min(175.0,float(projection['fovYDeg'])))
            camera.data.lens=camera.data.sensor_height/(2*math.tan(math.radians(fov)/2))
            camera.data.keyframe_insert(data_path='lens',frame=frame)
        if cam["cameraId"]=="camera-follow":
            target=pos+Vector((0,0,2.5))
        else:
            target=Vector((0,0,0))
        direction=target-camera.location
        if direction.length>.001:camera.rotation_euler=direction.to_track_quat("-Z","Y").to_euler()
        camera.keyframe_insert(data_path="location",frame=frame)
        camera.keyframe_insert(data_path="rotation_euler",frame=frame)
    for obj in (truck_root,camera):
        action=obj.animation_data.action if obj.animation_data else None
        for fc in getattr(action,"fcurves",[]):
            for key in fc.keyframe_points:key.interpolation="LINEAR"
    scene.frame_start=1;scene.frame_end=frame_count;scene.render.fps=recipe["render"]["fps"]


def main():
    opt=arguments();manifest_path=Path(opt.manifest).resolve();assets_root=Path(opt.assets).resolve();terrain_assets_root=Path(opt.terrain_assets).resolve() if opt.terrain_assets else assets_root;out=Path(opt.out).resolve()
    out.mkdir(parents=True,exist_ok=True)
    for reserved in ('earthworks-private-review.blend','earthworks-hero.png','earthworks-preview.mp4','render-receipt.json','rig-inspection.json'):
        if (out/reserved).exists():raise RuntimeError('output collision: '+reserved)
    manifest_bytes=manifest_path.read_bytes();manifest=json.loads(manifest_bytes)
    if manifest.get("schema")!="evercraft.earthworks.blender-bridge-manifest.v1":raise RuntimeError("manifest schema invalid")
    recipe=manifest["recipe"]
    if manifest["authority"].get("customerDeliveryAuthorized") or manifest["authority"].get("publicationAuthorized"):raise RuntimeError("authority boundary invalid")
    clear_scene()
    mats={
      "soil":material("Earth | layered mineral soil",(.34,.23,.14),.98,texture=True),
      "road":material("Compacted haul road",(.25,.20,.14),.96,texture=True),
      "track":material("Tire wear",(.12,.105,.085),1),
      "rock":material("Exposed quarry rock",(.31,.29,.25),.94,texture=True),
      "gravel":material("Crushed aggregate",(.38,.32,.23),.95,texture=True),
      "water":material("Settling pond",(.035,.095,.12),.18,.22),
      "container":material("Site container paint",(.27,.34,.36),.68,.28),
      "metal":material("Galvanized steel",(.34,.39,.42),.35,.72),
      "concrete":material("Concrete",(.38,.39,.37),.86),
      "glass":material("Office glazing",(.045,.12,.17),.16,.12),
      "safety":material("Safety orange",(.98,.19,.025),.58),
      "bark":material("Tree bark",(.16,.085,.045),.98,texture=True),
      "foliage":material("Forest foliage",(.075,.18,.075),.92,texture=True)
    }
    terrain_texture_map_count=apply_terrain_textures(mats,manifest,terrain_assets_root)
    terrain,cut_key=make_terrain(recipe,mats)
    stockpile,stock_key=make_stockpile(recipe,mats["gravel"])
    build_terrain_details(recipe,mats);build_site_props(recipe,mats);build_vegetation(recipe,mats)
    snapshot=manifest["timeline"][0]["worldSnapshot"]
    entities={e["id"]:e for e in snapshot["entities"]}
    exc_asset=manifest["assets"]["excavator"];truck_asset=manifest["assets"]["truck"]
    exc_ground=entities["EX-01"]["transform"]["position"]["y"]
    truck_ground=entities["HT-01"]["transform"]["position"]["y"]
    excavator,exc_report=imported_model(exc_asset,assets_root,entities["EX-01"],recipe["placements"]["excavator"]["targetHorizontalSpan"],exc_ground,["upper_body","boom","stick","bucket","track_L","track_R"])
    truck,truck_report=imported_model(truck_asset,assets_root,entities["HT-01"],recipe["placements"]["truck"]["targetHorizontalSpan"],truck_ground,["bed","wheel_FL","wheel_FR"])
    for root,entity in ((excavator,entities["EX-01"]),(truck,entities["HT-01"])):
        pos=world_to_blender(entity["transform"]["position"]);rot=entity["transform"].get("rotationDeg",{})
        root.location.x=pos.x;root.location.y=pos.y;root.rotation_euler.z=math.radians(float(rot.get("y",0)))
    camera=add_lighting_and_camera(recipe,manifest['timeline'][0]['visualFrame'])
    keyframe_world(manifest,recipe,truck,camera,cut_key,stock_key)
    scene=bpy.context.scene
    available_engines={item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items}
    if "BLENDER_EEVEE_NEXT" in available_engines:
        eevee_engine="BLENDER_EEVEE_NEXT"
    elif "BLENDER_EEVEE" in available_engines:
        eevee_engine="BLENDER_EEVEE"
    else:
        raise RuntimeError("no supported Eevee engine; available="+",".join(sorted(available_engines)))
    scene.render.engine=eevee_engine
    eevee_settings=getattr(scene,"eevee",None)
    if eevee_settings is not None and hasattr(eevee_settings,"taa_render_samples"):
        eevee_settings.taa_render_samples=32
    scene.render.resolution_x=recipe["render"]["width"];scene.render.resolution_y=recipe["render"]["height"];scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG";scene.render.film_transparent=False
    scene.view_settings.view_transform="AgX";scene.view_settings.look="AgX - Medium High Contrast";scene.view_settings.exposure=0;scene.view_settings.gamma=1
    scene.render.filepath=str(out/"earthworks-hero.png")
    hero_frame=max(1,int(scene.frame_end*.42));scene.frame_set(hero_frame)
    blend_path=out/"earthworks-private-review.blend";bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    render_engine=scene.render.engine;render_error=None;clip_error=None;rendered_still=False;rendered_clip=False
    try:
        scene.render.image_settings.media_type="IMAGE";scene.render.image_settings.file_format="PNG"
        scene.render.filepath=str(out/"earthworks-hero.png")
        bpy.ops.render.render(write_still=True);rendered_still=(out/"earthworks-hero.png").is_file()
        if not rendered_still:raise RuntimeError("Eevee render returned without creating the hero still")
    except Exception as e:
        render_error=str(e);render_engine=eevee_engine+"_FAILED"
        # A bounded CPU fallback is attempted only for a still. Video failures are isolated below.
        try:
            scene.render.engine="CYCLES";scene.cycles.device="CPU";scene.cycles.samples=8;scene.cycles.use_denoising=True
            scene.render.resolution_percentage=50;scene.render.image_settings.media_type="IMAGE";scene.render.image_settings.file_format="PNG"
            scene.render.filepath=str(out/"earthworks-hero-cpu-fallback.png")
            scene.frame_set(hero_frame);bpy.ops.render.render(write_still=True)
            rendered_still=(out/"earthworks-hero-cpu-fallback.png").is_file()
            if not rendered_still:raise RuntimeError("Cycles CPU fallback returned without creating a still")
            render_engine="CYCLES_CPU_FALLBACK"
        except Exception as fallback:
            render_error += " | CPU fallback: "+str(fallback)
    if opt.clip and rendered_still:
        try:
            image_settings=scene.render.image_settings
            image_settings.media_type="VIDEO"
            video_formats={item.identifier for item in image_settings.bl_rna.properties["file_format"].enum_items}
            if "FFMPEG" not in video_formats:raise RuntimeError("Blender video output does not expose FFMPEG; available="+",".join(sorted(video_formats)))
            if scene.render.ffmpeg is None:raise RuntimeError("Blender was built without FFmpeg video support")
            image_settings.file_format="FFMPEG"
            image_settings.color_mode="RGB"
            scene.render.ffmpeg.format="MPEG4";scene.render.ffmpeg.codec="H264";scene.render.ffmpeg.constant_rate_factor="MEDIUM";scene.render.ffmpeg.ffmpeg_preset="GOOD"
            scene.render.filepath=str(out/"earthworks-preview")
            clip_output=out/("earthworks-preview"+scene.render.file_extension)
            scene.frame_set(1);bpy.ops.render.render(animation=True)
            rendered_clip=clip_output.is_file()
            if not rendered_clip:raise RuntimeError("video render returned without creating "+clip_output.name)
        except Exception as e:
            clip_error=str(e)
    rig_report={"schema":"evercraft.earthworks.blender-rig-inspection.v1","excavator":exc_report,"truck":truck_report,"hydraulicRigCalibrated":False,"truckBedHingeCalibrated":False,"motionAuthorized":False}
    (out/"rig-inspection.json").write_text(json.dumps(rig_report,indent=2)+"\n")
    outputs={}
    output_names=["earthworks-private-review.blend","earthworks-hero.png","earthworks-hero-cpu-fallback.png","rig-inspection.json"]
    if opt.clip:output_names.append("earthworks-preview.mp4")
    for name in output_names:
        p=out/name
        if p.is_file():outputs[name]={"bytes":p.stat().st_size,"sha256":sha256(p)}
    receipt={"schema":"evercraft.earthworks.blender-render-review.v1","blenderVersion":bpy.app.version_string,"renderEngine":render_engine,"renderError":render_error,"clipError":clip_error,"renderedStill":rendered_still,"renderedClip":rendered_clip,"frameCount":scene.frame_end,"fps":scene.render.fps,"sourceManifestSha256":hashlib.sha256(manifest_bytes).hexdigest(),"worldDefinitionDigest":manifest["worldDefinitionDigest"],"worldReplayDeterministic":manifest["replayReceipt"]["deterministic"],"terrainTextureMapCount":terrain_texture_map_count,"assetRightsApproved":False,"hydraulicRigCalibrated":False,"physicalVolumeCalibrated":False,"actualFootage":False,"visualReviewPassed":False,"customerDeliveryAuthorized":False,"publicationAuthorized":False,"outputs":outputs}
    (out/"render-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print(json.dumps(receipt,indent=2))
    if not rendered_still:raise RuntimeError("render did not produce a still; inspect render receipt and .blend")
    if opt.clip and not rendered_clip:raise RuntimeError("clip requested but not rendered; inspect render receipt")


if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("EARTHWORKS_BLENDER_HOLD:",str(exc),file=sys.stderr)
        traceback.print_exc()
        sys.exit(1)
