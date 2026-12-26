extends RefCounted

# The import pass has already resolved includes, resource identity and saved
# overrides. Ask the engine for defaults, including typed color hints. The
# narrow canvas source profile is checked separately by the build backend.
func accepts(v):
    return v is ShaderMaterial or v is Shader

# A parent's overrides of an instanced scene are applied in a separate
# local-resource pass from the child's own serialized properties.
func property(reader,item,key,v,loc):
    if not item.type.is_empty() or not (v is ShaderMaterial and v.resource_local_to_scene):
        return false
    var ref = encode(reader,v,loc+"."+key)
    if ref != null:
        ref.override_scene = loc.trim_suffix("#"+item.path)
        item.props.append([key,ref])
    return true

func param(reader,v,loc):
    if v is Vector4:
        return {"k":"Vector4","v":[v.x,v.y,v.z,v.w]}
    return reader.value(v,loc)

func encode(reader,v,loc):
    var path = v.resource_path
    var kind = v.get_class()
    if v.get_script() != null or not path.begins_with("res://") or (v is Shader and v.resource_local_to_scene):
        reader.problem(loc,"expected a shared, unscripted project shader resource")
        return null
    var ref = {"k":kind,"path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    if v is Shader:
        if v.get_mode() != Shader.MODE_CANVAS_ITEM:
            reader.problem(loc,"expected shader_type canvas_item")
            return null
        var defaults = {}
        for uniform in v.get_shader_uniform_list(false):
            var key = str(uniform.name)
            var d = RenderingServer.shader_get_parameter_default(v.get_rid(),key)
            if d == null and uniform.type == TYPE_OBJECT:
                d = v.get_default_texture_parameter(key)
            defaults[key] = param(reader,d,path + "#" + key)
        var shader_deps = []
        for key in defaults:
            reader.referenced_paths(defaults[key],shader_deps)
        shader_deps.sort()
        reader.catalog[path] = {"kind":kind,"code":v.code,"defaults":defaults,"dependencies":shader_deps}
    else:
        if v.next_pass != null or v.render_priority != 0 or v.shader == null:
            reader.problem(loc,"expected ShaderMaterial with a shader, no next pass or priority")
            return null
        if encode(reader,v.shader,loc) == null:
            return null
        var overrides = {}
        var deps = [v.shader.resource_path]
        for uniform in v.shader.get_shader_uniform_list(false):
            var key = str(uniform.name)
            var raw = v.get_shader_parameter(key)
            if raw != null:
                var p = param(reader,raw,path + "#" + key)
                overrides[key] = p
                reader.referenced_paths(p,deps)
        deps.sort()
        var spec = {"kind":kind,"shader":v.shader.resource_path,"parameters":overrides,"dependencies":deps}
        if v.resource_local_to_scene:
            spec.local = true
        reader.catalog[path] = spec
    return ref
