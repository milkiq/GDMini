extends RefCounted

func accepts(v):
    return v is QuadMesh or v is PlaneMesh or v is ArrayMesh or v is MultiMesh

func encode(reader,v,loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc,"expected a shared unscripted mesh resource")
        return null
    var kind = v.get_class()
    var ref = {"k":kind,"path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var spec = {"kind":kind,"dependencies":[]}
    if v is MultiMesh:
        if v.custom_aabb != AABB():
            reader.problem(loc,"2D MultiMesh custom bounds")
            return null
        if v.transform_format != MultiMesh.TRANSFORM_2D:
            reader.problem(loc,"MultiMeshInstance2D requires TRANSFORM_2D")
            return null
        if v.mesh != null:
            var mesh = reader.value(v.mesh,loc+".mesh")
            if mesh == null:return null
            spec.mesh = mesh.path
            spec.dependencies.append(mesh.path)
        spec.count = v.instance_count
        spec.visible = v.visible_instance_count
        spec.colors = v.use_colors
        spec.custom = v.use_custom_data
        # The headless RenderingServer retains serialized buffers but has
        # dummy accessors for individual transforms and colors.
        spec.buffer = Array(v.buffer)
    elif v is PlaneMesh:
        if v.material != null or v.add_uv2 or v.custom_aabb != AABB():
            reader.problem(loc,"2D plane mesh material, UV2 or custom bounds")
            return null
        spec.size = [v.size.x,v.size.y]
        spec.center = [v.center_offset.x,v.center_offset.y,v.center_offset.z]
        spec.divisions = [v.subdivide_width,v.subdivide_depth]
        spec.orientation = v.orientation
        spec.flip = v.flip_faces
    else:
        if v.get_blend_shape_count() or v.custom_aabb != AABB() or v.shadow_mesh != null:
            reader.problem(loc,"ArrayMesh blend shapes, custom bounds or shadow mesh")
            return null
        spec.surfaces = []
        for i in v.get_surface_count():
            if v.surface_get_primitive_type(i) != Mesh.PRIMITIVE_TRIANGLES or v.surface_get_material(i) != null:
                reader.problem(loc,"expected triangle surfaces without per-surface materials")
                return null
            var arrays = v.surface_get_arrays(i)
            for slot in [Mesh.ARRAY_BONES,Mesh.ARRAY_WEIGHTS,Mesh.ARRAY_CUSTOM0,Mesh.ARRAY_CUSTOM1,Mesh.ARRAY_CUSTOM2,Mesh.ARRAY_CUSTOM3]:
                if arrays[slot] != null:
                    reader.problem(loc,"2D ArrayMesh bones, weights or custom attribute channels")
                    return null
            var row = {"vertices":[],"uv":[],"colors":[],"indices":[]}
            for p in arrays[Mesh.ARRAY_VERTEX]:
                row.vertices.append([p.x,p.y,p.z if typeof(p)==TYPE_VECTOR3 else 0.0])
            if arrays[Mesh.ARRAY_TEX_UV] != null:
                for uv in arrays[Mesh.ARRAY_TEX_UV]:row.uv.append([uv.x,uv.y])
            if arrays[Mesh.ARRAY_COLOR] != null:
                for color in arrays[Mesh.ARRAY_COLOR]:row.colors.append([color.r,color.g,color.b,color.a])
            if arrays[Mesh.ARRAY_INDEX] != null:
                row.indices = Array(arrays[Mesh.ARRAY_INDEX])
            spec.surfaces.append(row)
    reader.catalog[path] = spec
    return ref
