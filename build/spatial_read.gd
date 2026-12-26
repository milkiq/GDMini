extends "res://__gdmini.gd"
# The spatial profile reads the imported mesh, including the topology and UVs
# of binary .res meshes. Guessing a primitive from its path loses this data.

func resource_codec(v):
    if v is Mesh or v is Material or v is Shader or v is Environment or v is Font or v is AudioStream:
        return self
    return super.resource_codec(v)

func value(v, loc, depth=0):
    match typeof(v):
        TYPE_VECTOR3, TYPE_VECTOR3I:
            return {"k": type_string(typeof(v)), "v": [v.x, v.y, v.z]}
        TYPE_VECTOR4, TYPE_VECTOR4I, TYPE_QUATERNION:
            return {"k": type_string(typeof(v)), "v": [v.x, v.y, v.z, v.w]}
        TYPE_BASIS:
            return {"k":"Basis", "v":[v.x.x,v.x.y,v.x.z,v.y.x,v.y.y,v.y.z,v.z.x,v.z.y,v.z.z]}
        TYPE_TRANSFORM3D:
            return {"k":"Transform3D", "v":value(v.basis,loc).v + [v.origin.x,v.origin.y,v.origin.z]}
        TYPE_TRANSFORM2D:
            return {"k":"Transform2D", "v":[v.x.x,v.x.y,v.y.x,v.y.y,v.origin.x,v.origin.y]}
        TYPE_AABB:
            return {"k":"AABB","v":[v.position.x,v.position.y,v.position.z,v.size.x,v.size.y,v.size.z]}
        TYPE_PACKED_BYTE_ARRAY, TYPE_PACKED_INT64_ARRAY, TYPE_PACKED_FLOAT64_ARRAY, TYPE_PACKED_VECTOR3_ARRAY, TYPE_PACKED_VECTOR4_ARRAY, TYPE_PACKED_COLOR_ARRAY:
            return value(Array(v),loc,depth)
        TYPE_OBJECT:
            if v is Texture2D and not v is AtlasTexture and v.resource_path.begins_with("res://"):
                var path = v.resource_path
                identity(path)
                assets[path] = {"width":v.get_width(),"height":v.get_height()}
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

func encode(_reader, v, loc):
    var path = v.resource_path
    var kind = v.get_class()
    if not path.begins_with("res://") or v.resource_local_to_scene:
        problem(loc, "expected a shared project resource: " + kind)
        return null
    var ref = {"k":kind, "path":path}
    if catalog.has(path):return ref
    resources[path]=v
    if not path.contains("::"):identity(path)
    var spec = {"kind":kind, "dependencies":[], "props":[]}
    catalog[path]=spec
    if v is Mesh:
        spec.surfaces=[]
        if v is PrimitiveMesh:
            for prop in v.get_property_list():
                if prop.name in ["size","radius","height","radial_segments","rings","center_offset","material"]:
                    spec.props.append([prop.name,value(v.get(prop.name),path)])
        for i in v.get_surface_count():
            var arrays=v.surface_get_arrays(i)
            if arrays.is_empty() or (v is ArrayMesh and v.surface_get_primitive_type(i)!=Mesh.PRIMITIVE_TRIANGLES):
                problem(path,"only triangle meshes are supported")
                continue
            var surface={}
            for channel in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL, Mesh.ARRAY_TEX_UV, Mesh.ARRAY_TEX_UV2, Mesh.ARRAY_COLOR, Mesh.ARRAY_INDEX]:
                var data = arrays[channel]
                if data == null:continue
                var flat = []
                if channel == Mesh.ARRAY_INDEX:
                    flat=Array(data)
                else:
                    for entry in data:
                        flat.append_array(value(entry,path).v)
                surface[str(channel)]=flat
            var mat=v.surface_get_material(i)
            if mat:surface.material=value(mat,path)
            spec.surfaces.append(surface)
    elif v is Shader:
        spec.code=v.code
    elif v is ShaderMaterial:
        spec.props.append(["shader",value(v.shader,path)])
        spec.props.append(["render_priority",v.render_priority])
        if v.shader:
            for prop in v.shader.get_shader_uniform_list():
                if prop.usage & PROPERTY_USAGE_GROUP:continue
                var param=v.get_shader_parameter(prop.name)
                if param!=null:spec.props.append(["shader_parameter/"+prop.name,value(param,path)])
    elif v is StandardMaterial3D:
        for key in ["albedo_color","albedo_texture","transparency","cull_mode","shading_mode","render_priority","no_depth_test","vertex_color_use_as_albedo","metallic","roughness"]:
            spec.props.append([key,value(v.get(key),path)])
    elif v is Environment:
        for key in ["background_mode","background_color","ambient_light_source","ambient_light_color","ambient_light_energy"]:
            spec.props.append([key,value(v.get(key),path)])
    elif v is AudioStream:
        spec.length=v.get_length()
        spec.loop=v.get("loop")==true
    elif not v is Font:
        problem(loc,"unsupported spatial resource " + kind)
    return ref
