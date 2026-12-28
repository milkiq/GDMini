extends "res://__gdmini.gd"
# The spatial profile reads the imported mesh, including the topology and UVs
# of binary .res meshes. Guessing a primitive from its path loses this data.

func scene_path_supported(path):
    return path.get_extension().to_lower() in ["tscn","scn","glb","gltf"]

const CSG_TYPES = ["CSGCombiner3D","CSGBox3D","CSGCylinder3D","CSGSphere3D","CSGMesh3D","CSGTorus3D","CSGPolygon3D"]
const CSG_FIELDS = ["operation","autosmooth","smoothing_angle","snap","calculate_tangents","flip_faces",
    "size","material","mesh","radius","height","sides","cone","smooth_faces","radial_segments","rings",
    "inner_radius","outer_radius","ring_sides","polygon","mode","depth","spin_degrees","spin_sides",
    "path_node","path_interval_type","path_interval","path_simplify_angle","path_rotation","path_rotation_accurate",
    "path_local","path_continuous_u","path_u_distance","path_joined"]
const CSG_POSE = ["transform","position","rotation","rotation_order","quaternion","rotation_degrees","basis","scale","top_level"]

# Recreate just the curve and its authored coordinate frame. Do not attach
# the source scene, scripts, or other children of the path to the build tree.
func prepare_csg_path(shape,item,loc,nodes,state):
    var ref=str(shape.path_node)
    var target=item.path.path_join(ref).simplify_path().trim_prefix("./")
    var index={}
    for i in nodes.size():
        var n=nodes[i]
        var relative=n.path.trim_prefix("./")
        index[relative]=i
        if ref=="%"+n.name and n.get("unique_name_in_owner",false):target=relative
    if shape.path_node.is_absolute() or ref.is_empty() or not index.has(target) or nodes[index[target]].type!="Path3D":
        problem(loc,"CSG path_node must refer to a Path3D authored in this scene")
        return shape
    if not is_finite(shape.path_interval) or shape.path_interval<=0.0:
        problem(loc,"CSG path_interval must be positive and finite")
        return shape
    var guide=Path3D.new()
    var pose=Transform3D.IDENTITY
    var current=target
    while index.has(current):
        var i=index[current]
        var kind=nodes[i].type
        if kind.is_empty():
            problem(loc,"CSG path ancestry must be authored in this scene")
            guide.free()
            return shape
        if not ClassDB.is_parent_class(kind,"Node3D"):break
        var carrier=Node3D.new()
        for j in state.get_node_property_count(i):
            var key=str(state.get_node_property_name(i,j))
            if current==target and key=="curve":guide.curve=state.get_node_property_value(i,j)
            if key in CSG_POSE:carrier.set(key,state.get_node_property_value(i,j))
        var stop=shape.path_local or carrier.top_level or current=="."
        pose=carrier.transform*pose
        carrier.free()
        if stop:break
        current=current.get_base_dir()
        if current.is_empty():current="."
    if not guide.curve or guide.curve.point_count<2:
        problem(loc,"CSG path requires at least two authored Curve3D points")
        guide.free()
        return shape
    guide.name="GDMiniCSGPath"
    shape.add_child(guide)
    shape.path_node=NodePath(guide.name)
    if shape.path_local or pose==Transform3D.IDENTITY:return shape
    # The reader runs before SceneTree entry. The native path mode applies
    # the guide's global transform to each cross-section only in a live tree.
    # A private combiner applies it to the brush without mounting any nodes,
    # while later operands retain the polygon's original coordinate frame.
    # Keep the spatial reader usable on Recorders without the CSG module.
    var group=ClassDB.instantiate(&"CSGCombiner3D")
    for key in ["operation","transform","visible","autosmooth","smoothing_angle","calculate_tangents"]:
        group.set(key,shape.get(key))
    shape.operation=0
    shape.visible=true
    shape.transform=pose
    group.add_child(shape)
    return group

func read_scene(packed):
    var path=packed.resource_path
    if scenes.has(path):return
    super.read_scene(packed)
    if not scenes.has(path):return
    var nodes=scenes[path].nodes
    var state=packed.get_state()
    var shapes={}
    var roots=[]
    for i in nodes.size():
        var item=nodes[i]
        var parent=item.path.get_base_dir()
        if parent.is_empty():parent="."
        var loc=path+"#"+item.path
        if item.type not in CSG_TYPES:
            if item.type.is_empty() and effective_node_type(item,loc) in CSG_TYPES:
                if shapes.has(parent):
                    problem(loc,"CSG operands must be authored together in one scene")
                for prop in item.props:
                    if prop[0] in CSG_FIELDS:
                        problem(loc,"instance override of baked CSG property "+prop[0])
            continue
        # Build only known native geometry. Never instantiate the PackedScene
        # or assign its scripts, animation players, or arbitrary metadata.
        var shape=ClassDB.instantiate(item.type)
        if not shape:
            problem(loc,"could not instantiate "+item.type)
            continue
        # Rebuilt brushes never enter the scene tree. Reapply the operation
        # to mark even a primitive with only default fields dirty before baking.
        shape.set_operation(shape.get_operation())
        var authored={}
        for j in state.get_node_property_count(i):
            var key=str(state.get_node_property_name(i,j))
            var prop=state.get_node_property_value(i,j)
            if key in CSG_FIELDS or key in CSG_POSE or key=="visible":
                shape.set(key,prop)
                authored[key]=true
        for key in CSG_FIELDS:
            if not authored.has(key) and key in shape:
                item.props.append([key,value(shape.get(key),loc+"."+key)])
        if item.type=="CSGPolygon3D" and shape.mode==2:
            shape=prepare_csg_path(shape,item,loc,nodes,state)
        if shapes.has(parent):
            shapes[parent].add_child(shape)
            item.props.append(["gdmini_csg",false])
        else:
            roots.append(i)
        shapes[item.path]=shape
    # An invalid path can reach native tessellation during _update_shape or
    # get_aabb. Release the temporary trees before asking Godot for any mesh.
    if not problems.is_empty():
        for i in roots:shapes[nodes[i].path].free()
        return
    for i in roots:
        var item=nodes[i]
        var shape=shapes[item.path]
        shape.call("_update_shape")
        var mesh=shape.bake_static_mesh()
        var ref=null
        if mesh and mesh.get_surface_count()>0:
            ref=encode(self,mesh,path+"#"+item.path,path+"::@gdmini_csg_"+str(i))
        item.props.append(["gdmini_csg",ref])
    for item in nodes:
        if item.type in CSG_TYPES and shapes.has(item.path) and not shapes[item.path].is_root_shape():
            item.props.append(["gdmini_csg_bounds",value(shapes[item.path].get_aabb(),path+"#"+item.path)])
    for i in roots:shapes[nodes[i].path].free()

func resource_codec(v):
    if v is MeshLibrary or v is Curve3D:
        return self
    if v is ParticleProcessMaterial or v is Gradient or v is Curve or v is GradientTexture1D or v is GradientTexture2D or v is CurveTexture or v is CurveXYZTexture:
        return self
    if v is AnimationLibrary or v is Animation or v is Skin or v is Sky:
        return self
    if v is Shape3D or v is PhysicsMaterial:
        return self
    if v is Mesh or v is MultiMesh or v is Material or v is Shader or v is Environment or v is Font:
        return self
    return super.resource_codec(v)

func custom_property(item,key,v,loc):
    if key=="data" and effective_node_type(item,loc)=="GridMap":
        if v is Dictionary and v.has("cells"):
            var cells=PackedInt32Array(v.cells)
            if cells.size()%3:
                problem(loc,"invalid GridMap cell data")
            else:
                # Keep the packed coordinate and tile words. Reconstructing
                # per-cell dictionaries would dwarf the geometry on large maps.
                item.props.append(["gdmini_cells",{"k":"PackedInt32Array","v":Array(cells)}])
        return true
    if key in ["process_material","trail_enabled","sub_emitter","draw_skin"] and effective_node_type(item,loc)=="GPUParticles3D":
        if key=="process_material" and v!=null and not v is ParticleProcessMaterial:
            problem(loc,"GPUParticles3D requires a ParticleProcessMaterial")
        if (key=="trail_enabled" and v) or (key=="sub_emitter" and not str(v).is_empty()) or (key=="draw_skin" and v!=null):
            problem(loc,"unsupported GPUParticles3D property " + key)
    if key.begins_with("bones/") and effective_node_type(item,loc) == "Skeleton3D":
        var bone = key.split("/",true,2)
        item.props.append(["gdmini_bone",value([int(bone[1]),bone[2],v],loc)])
        return true
    if (key == "libraries" or key.begins_with("libraries/") or key.begins_with("next/")) and effective_node_type(item,loc) == "AnimationPlayer":
        if key.begins_with("next/"):
            item.props.append(["gdmini_next",value([key.trim_prefix("next/"),v],loc)])
        else:
            var libs = v if key == "libraries" else {key.trim_prefix("libraries/"):v}
            for name in libs:
                item.props.append(["gdmini_library",value([str(name),libs[name]],loc)])
        return true
    return super.custom_property(item,key,v,loc)

func animation_properties(v,spec,path):
    # Use the public track API for both binary resources and text scenes.
    # Keeping values inside props also records nested assets in the package graph.
    var tracks = []
    for i in v.get_track_count():
        var kind = v.track_get_type(i)
        var interp = v.track_get_interpolation_type(i)
        var at = path + "#track/" + str(i)
        if interp > Animation.INTERPOLATION_CUBIC_ANGLE:
            problem(at,"unsupported spatial interpolation " + str(interp))
            continue
        var keys = []
        for j in v.track_get_key_count(i):
            if kind == Animation.TYPE_AUDIO and (v.audio_track_get_key_start_offset(i,j) or v.audio_track_get_key_end_offset(i,j)):
                problem(at,"spatial audio tracks require zero offsets")
            var val = v.track_get_key_value(i,j)
            var entry = [v.track_get_key_time(i,j),val,v.track_get_key_transition(i,j)]
            if typeof(val) == TYPE_INT:entry.append(true)
            keys.append(entry)
        var mode = v.value_track_get_update_mode(i) if kind == Animation.TYPE_VALUE else 0
        tracks.append([kind,str(v.track_get_path(i)),v.track_is_enabled(i),interp,v.track_get_interpolation_loop_wrap(i),
                       mode,v.track_is_imported(i),keys])
    for key in ["length","step","loop_mode","resource_name"]:
        spec.props.append([key,value(v.get(key),path)])
    spec.props.append(["gdmini_tracks",value(tracks,path)])
    var markers = []
    for name in v.get_marker_names():
        markers.append([name,v.get_marker_time(name),v.get_marker_color(name)])
    if markers:spec.props.append(["gdmini_markers",value(markers,path)])

func value(v, loc, depth=0):
    match typeof(v):
        TYPE_PLANE:
            return {"k":"Plane","v":[v.normal.x,v.normal.y,v.normal.z,v.d]}
        TYPE_VECTOR3, TYPE_VECTOR3I:
            return {"k": type_string(typeof(v)), "v": [v.x, v.y, v.z]}
        TYPE_VECTOR4, TYPE_VECTOR4I, TYPE_QUATERNION:
            return {"k": type_string(typeof(v)), "v": [v.x, v.y, v.z, v.w]}
        TYPE_BASIS:
            return {"k":"Basis", "v":[v.x.x,v.x.y,v.x.z,v.y.x,v.y.y,v.y.z,v.z.x,v.z.y,v.z.z]}
        TYPE_TRANSFORM3D:
            return {"k":"Transform3D", "v":value(v.basis,loc).v + [v.origin.x,v.origin.y,v.origin.z]}
        TYPE_PROJECTION:
            return {"k":"Projection", "v":value(v.x,loc).v + value(v.y,loc).v + value(v.z,loc).v + value(v.w,loc).v}
        TYPE_TRANSFORM2D:
            return {"k":"Transform2D", "v":[v.x.x,v.x.y,v.y.x,v.y.y,v.origin.x,v.origin.y]}
        TYPE_AABB:
            return {"k":"AABB","v":[v.position.x,v.position.y,v.position.z,v.size.x,v.size.y,v.size.z]}
        TYPE_OBJECT:
            if v is CurveTexture or v is CurveXYZTexture or v is GradientTexture1D or v is GradientTexture2D:
                return super.value(v,loc,depth)
            if v is Texture2D and not v is AtlasTexture and v.resource_path.begins_with("res://"):
                var path = v.resource_path
                identity(path)
                if assets.has(path):return {"k":"Texture2D","path":path}
                assets[path] = {"width":v.get_width(),"height":v.get_height()}
                if path.get_extension().to_lower() in ["exr","hdr"]:
                    var image = v.get_image()
                    if not image or image.is_empty() or (image.is_compressed() and image.decompress() != OK):
                        problem(loc,"cannot decode HDR texture " + path)
                    else:
                        # Keep positive HDR radiance, including values above 1.
                        # WebGL 2 can sample RGB9_E5 but cannot portably render
                        # into it, so supply every mip level from the importer.
                        image.convert(Image.FORMAT_RGBE9995)
                        if not image.has_mipmaps() and image.generate_mipmaps()!=OK:
                            problem(loc,"cannot generate HDR mipmaps " + path)
                        assets[path].imported_rgb9e5 = Marshalls.raw_to_base64(image.get_data())
                elif path.contains("::"):
                    var image = v.get_image()
                    if not image or (image.is_compressed() and image.decompress() != OK):
                        problem(loc,"cannot decode embedded texture " + path)
                    else:
                        assets[path].imported_png = Marshalls.raw_to_base64(image.save_png_to_buffer())
                return {"k":"Texture2D","path":path}
    return super.value(v, loc, depth)

func _read_script_record(s, path, outer_path, inner_name):
    super._read_script_record(s, path, outer_path, inner_name)
    var item = scripts[path]
    var declarations=s.get_script_constant_map()
    for key in declarations:
        var val = declarations[key]
        if val is GDScript and not val.resource_path.is_empty() and val.resource_path != path:
            if not item.has("script_refs"):item.script_refs={}
            item.script_refs[key]=val.resource_path
        elif val is Resource and val.get_script() is GDScript:
            # A constant may be accessed by another class without emitting
            # a load instruction in the declaring script's own methods.
            var ref = value(val, path)
            if ref != null and ref.has("path") and not item.preloads.has(ref.path):
                item.preloads.append(ref.path)
    item.preloads.sort()

func encode(_reader, v, loc, generated_path=""):
    var path = generated_path if not generated_path.is_empty() else v.resource_path
    var kind = v.get_class()
    if not path.begins_with("res://") or v.resource_local_to_scene:
        problem(loc, "expected a shared project resource: " + kind)
        return null
    var ref = {"k":kind, "path":path}
    if catalog.has(path):return ref
    resources[path]=v
    if not path.contains("::"):identity(path)
    var spec = {"kind":kind, "dependencies":[], "props":[]}
    if not generated_path.is_empty():
        spec.generated_csg=true
    catalog[path]=spec
    if v is MeshLibrary:
        for id in v.get_item_list():
            var row=[id,v.get_item_name(id),str(v.get_item_category(id)),v.get_item_mesh(id),
                v.get_item_mesh_transform(id),v.get_item_mesh_cast_shadow(id),v.get_item_shapes(id),
                v.get_item_preview(id),v.get_item_navigation_mesh_transform(id),v.get_item_navigation_layers(id)]
            var navigation=v.get_item_navigation_mesh(id)
            if navigation:row.append(navigation)
            spec.props.append(["gdmini_item",value(row,path+"#item/"+str(id))])
        return ref
    if v is Sky or v is ProceduralSkyMaterial or v is PanoramaSkyMaterial:
        var fields=[]
        var defaults
        if v is Sky:
            defaults=Sky.new()
            fields=["sky_material","process_mode","radiance_size"]
            if v.sky_material and not (v.sky_material is ProceduralSkyMaterial or v.sky_material is PanoramaSkyMaterial):
                problem(path,"Sky requires a ProceduralSkyMaterial or PanoramaSkyMaterial")
                return ref
        elif v is ProceduralSkyMaterial:
            defaults=ProceduralSkyMaterial.new()
            fields=["sky_top_color","sky_horizon_color","sky_curve","sky_energy_multiplier","sky_cover",
                "sky_cover_modulate","ground_bottom_color","ground_horizon_color","ground_curve",
                "ground_energy_multiplier","sun_angle_max","sun_curve","use_debanding","energy_multiplier"]
        else:
            defaults=PanoramaSkyMaterial.new()
            fields=["panorama","filter","energy_multiplier"]
        for key in fields:
            var field=v.get(key)
            if field!=defaults.get(key):spec.props.append([key,value(field,path)])
        return ref
    if v is Gradient:
        for key in ["offsets","colors","interpolation_mode","interpolation_color_space"]:
            spec.props.append([key,value(v.get(key),path)])
        return ref
    if v is Curve3D:
        var points=[]
        for i in v.point_count:
            points.append([v.get_point_position(i),v.get_point_in(i),v.get_point_out(i),v.get_point_tilt(i)])
        for key in ["closed","bake_interval","up_vector_enabled"]:
            spec.props.append([key,value(v.get(key),path)])
        spec.props.append(["gdmini_knots",value(points,path)])
        return ref
    if v is Curve:
        var points=[]
        for i in v.point_count:
            points.append([v.get_point_position(i),v.get_point_left_tangent(i),v.get_point_right_tangent(i),
                           v.get_point_left_mode(i),v.get_point_right_mode(i)])
        var fields=["max_value","min_value"] if v.min_value>=1.0 else ["min_value","max_value"]
        fields.append_array(["max_domain","min_domain"] if v.min_domain>=1.0 else ["min_domain","max_domain"])
        fields.append("bake_resolution")
        for key in fields:
            spec.props.append([key,value(v.get(key),path)])
        spec.props.append(["gdmini_points",value(points,path)])
        return ref
    if v is GradientTexture1D or v is GradientTexture2D or v is CurveTexture or v is CurveXYZTexture:
        var fields=["width"]
        if v is GradientTexture2D:fields.append_array(["height","gradient","use_hdr","fill","repeat","fill_from","fill_to"])
        elif v is GradientTexture1D:fields.append_array(["gradient","use_hdr"])
        elif v is CurveTexture:fields.append_array(["curve","texture_mode"])
        else:fields.append_array(["curve_x","curve_y","curve_z"])
        for key in fields:spec.props.append([key,value(v.get(key),path)])
        return ref
    if v is ParticleProcessMaterial:
        var defaults=ParticleProcessMaterial.new()
        var fields=["lifetime_randomness","particle_flag_align_y","particle_flag_rotate_y","particle_flag_disable_z",
            "particle_flag_damping_as_friction","particle_flag_inherit_emitter_scale","particle_flag_preserve_color",
            "emission_shape_offset","emission_shape_scale","emission_shape","emission_sphere_radius","emission_box_extents",
            "emission_ring_axis","emission_ring_height","emission_ring_radius","emission_ring_inner_radius",
            "emission_ring_cone_angle","direction","spread","flatness","gravity","inherit_velocity_ratio","velocity_pivot",
            "color","color_ramp","color_initial_ramp","alpha_curve","emission_curve","velocity_limit_curve",
            "use_scale_3d","scale_3d_min","scale_3d_max"]
        for prefix in ["initial_velocity","angular_velocity","orbit_velocity","linear_accel","radial_accel","tangential_accel",
                       "damping","angle","scale","hue_variation","anim_speed","anim_offset","radial_velocity",
                       "directional_velocity","scale_over_velocity"]:
            fields.append_array([prefix+"_min",prefix+"_max",prefix+"_curve"])
        for key in fields:
            var field=v.get(key)
            if field!=defaults.get(key):spec.props.append([key,value(field,path)])
        if v.emission_shape in [ParticleProcessMaterial.EMISSION_SHAPE_POINTS,ParticleProcessMaterial.EMISSION_SHAPE_DIRECTED_POINTS]:
            problem(path,"GPU particle point textures are unavailable")
        if v.turbulence_enabled or v.collision_mode != 0 or v.sub_emitter_mode != 0:
            problem(path,"particle turbulence, collisions and sub-emitters are unavailable")
        return ref
    if v is Skin:
        var binds = []
        for i in v.get_bind_count():
            binds.append([v.get_bind_name(i),v.get_bind_bone(i),v.get_bind_pose(i)])
        spec.props.append(["gdmini_binds",value(binds,path)])
        return ref
    if v is AnimationLibrary:
        for name in v.get_animation_list():
            spec.props.append(["gdmini_clip",value([str(name),v.get_animation(name)],path)])
        return ref
    if v is Animation:
        animation_properties(v,spec,path)
        return ref
    if v is Shape3D or v is PhysicsMaterial:
        var fields = {
            "PhysicsMaterial":["friction","rough","bounce","absorbent"],
            "BoxShape3D":["size"], "SphereShape3D":["radius"],
            "CapsuleShape3D":["radius","height"], "CylinderShape3D":["radius","height"],
            "WorldBoundaryShape3D":["plane"], "ConvexPolygonShape3D":["points"],
            "ConcavePolygonShape3D":["data","backface_collision"]}
        if not fields.has(kind):
            problem(path,"unsupported spatial collision resource " + kind)
            return ref
        var keys = fields[kind]
        if v is Shape3D:keys.append_array(["margin","custom_solver_bias"])
        for key in keys:
            spec.props.append([key,value(v.get(key),path)])
        return ref
    if v is MultiMesh:
        # Godot freezes the buffer format when the instance count is set.
        for key in ["transform_format","use_colors","use_custom_data","custom_aabb","mesh","instance_count",
                    "visible_instance_count","buffer"]:
            spec.props.append([key,value(v.get(key),path)])
    elif v is Mesh:
        spec.surfaces=[]
        var blend_shapes = []
        if v is ArrayMesh and v.get_blend_shape_count():
            for i in v.get_blend_shape_count():blend_shapes.append(v.get_blend_shape_name(i))
            spec.props.append(["gdmini_shapes",value(blend_shapes,path)])
            spec.props.append(["blend_shape_mode",v.blend_shape_mode])
        if v is PrimitiveMesh:
            for prop in v.get_property_list():
                if prop.name in ["size","radius","height","radial_segments","rings","center_offset","material",
                    "top_radius","bottom_radius","cap_top","cap_bottom","inner_radius","outer_radius","ring_segments",
                    "left_to_right","subdivide_width","subdivide_height","subdivide_depth","orientation","is_hemisphere",
                    "flip_faces","add_uv2","uv2_padding"]:
                    spec.props.append([prop.name,value(v.get(prop.name),path)])
        for i in v.get_surface_count():
            var arrays=v.surface_get_arrays(i)
            if arrays.is_empty() or arrays[Mesh.ARRAY_VERTEX]==null:
                problem(path,"expected a mesh with vertex positions")
                continue
            var surface={}
            if v is ArrayMesh:
                if blend_shapes:
                    var targets = v.surface_get_blend_shape_arrays(i)
                    if targets.size() != blend_shapes.size():
                        problem(path,"missing blend shape channels")
                    for channel in [Mesh.ARRAY_VERTEX,Mesh.ARRAY_NORMAL,Mesh.ARRAY_TANGENT]:
                        var deltas = []
                        for target in targets:
                            var data = target[channel]
                            if data == null:continue
                            if channel == Mesh.ARRAY_TANGENT:deltas.append_array(Array(data))
                            else:
                                for vec in data:deltas.append_array([vec.x,vec.y,vec.z])
                        if deltas:surface["morph"+str(channel)]=deltas
                if v.surface_get_primitive_type(i)!=Mesh.PRIMITIVE_TRIANGLES:
                    surface.primitive=v.surface_get_primitive_type(i)
                if not v.surface_get_name(i).is_empty():
                    surface.name=v.surface_get_name(i)
            for channel in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL, Mesh.ARRAY_TANGENT, Mesh.ARRAY_TEX_UV, Mesh.ARRAY_TEX_UV2, Mesh.ARRAY_COLOR, Mesh.ARRAY_BONES, Mesh.ARRAY_WEIGHTS, Mesh.ARRAY_INDEX]:
                var data = arrays[channel]
                if data == null:continue
                var flat = []
                if channel in [Mesh.ARRAY_INDEX, Mesh.ARRAY_TANGENT, Mesh.ARRAY_BONES, Mesh.ARRAY_WEIGHTS]:
                    flat=Array(data)
                else:
                    for entry in data:
                        flat.append_array(value(entry,path).v)
                surface[str(channel)]=flat
            var mat=v.surface_get_material(i)
            if mat and not v is PrimitiveMesh:surface.material=value(mat,path)
            spec.surfaces.append(surface)
    elif v is Shader:
        spec.code=v.code
    elif v is ShaderMaterial:
        spec.props.append(["shader",value(v.shader,path)])
        spec.props.append(["render_priority",v.render_priority])
        if v.next_pass:spec.props.append(["next_pass",value(v.next_pass,path)])
        if v.shader:
            for prop in v.shader.get_shader_uniform_list():
                if prop.usage & PROPERTY_USAGE_GROUP:continue
                var param=v.get_shader_parameter(prop.name)
                if param!=null:spec.props.append(["shader_parameter/"+prop.name,value(param,path)])
    elif v is StandardMaterial3D or v is ORMMaterial3D:
        # Store only overrides. The JS material uses the pinned editor's
        # defaults, including the values read before a feature is enabled.
        var defaults=ORMMaterial3D.new() if v is ORMMaterial3D else StandardMaterial3D.new()
        for key in ["albedo_color","albedo_texture","transparency","cull_mode","shading_mode","render_priority",
            "next_pass","no_depth_test","vertex_color_use_as_albedo","vertex_color_is_srgb","metallic","roughness",
            "metallic_specular","metallic_texture","roughness_texture","metallic_texture_channel",
            "roughness_texture_channel","orm_texture","ao_enabled","ao_texture","ao_texture_channel","ao_on_uv2",
            "ao_light_affect","emission_enabled","emission","emission_energy_multiplier","emission_operator",
            "emission_on_uv2","emission_texture","normal_enabled","normal_scale","normal_texture","rim_enabled",
            "rim","rim_tint","rim_texture","backlight_enabled","backlight","backlight_texture","clearcoat_enabled",
            "clearcoat","clearcoat_roughness","clearcoat_texture","texture_filter","texture_repeat","uv1_scale",
            "uv1_offset","uv2_scale","uv2_offset","alpha_scissor_threshold","alpha_hash_scale","blend_mode",
            "depth_draw_mode","depth_test","diffuse_mode","specular_mode","disable_receive_shadows",
            "disable_ambient_light","disable_fog","billboard_mode","billboard_keep_scale","fixed_size",
            "use_point_size","point_size","grow","grow_amount","particles_anim_h_frames","particles_anim_v_frames","particles_anim_loop"]:
            var field=v.get(key)
            if field!=defaults.get(key):spec.props.append([key,value(field,path)])
    elif v is Environment:
        var defaults=Environment.new()
        for key in ["background_mode","background_color","background_energy_multiplier","ambient_light_source",
            "sky","sky_custom_fov","sky_rotation","ambient_light_sky_contribution","reflected_light_source",
            "ambient_light_color","ambient_light_energy","tonemap_mode","tonemap_white","tonemap_exposure",
            "tonemap_agx_white","tonemap_agx_contrast","fog_enabled","fog_mode","fog_sky_affect","fog_aerial_perspective",
            "fog_light_color","fog_light_energy","fog_sun_scatter","fog_density","fog_height","fog_height_density",
            "fog_depth_curve","fog_depth_begin","fog_depth_end"]:
            var field=v.get(key)
            if field!=defaults.get(key):spec.props.append([key,value(field,path)])
    elif not v is Font:
        problem(loc,"unsupported spatial resource " + kind)
    return ref
