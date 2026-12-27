extends RefCounted

func accepts(v):
    return v is Curve or v is Gradient or v is Curve2D

func encode(reader,v,loc):
    var path = v.resource_path
    var kind = v.get_class()
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a shared project-local " + kind)
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"): reader.identity(path)
        var spec = {"kind":kind, "dependencies":[], "points":[]}
        if v is Curve:
            spec.domain=[v.min_domain,v.max_domain,v.min_value,v.max_value,v.bake_resolution]
            for i in v.point_count:
                var p = v.get_point_position(i)
                spec.points.append([p.x,p.y,v.get_point_left_tangent(i),v.get_point_right_tangent(i),
                    v.get_point_left_mode(i),v.get_point_right_mode(i)])
        elif v is Gradient:
            spec.settings=[v.interpolation_mode,v.interpolation_color_space]
            for i in v.get_point_count():
                var color=v.get_color(i)
                spec.points.append([v.get_offset(i),color.r,color.g,color.b,color.a])
        else:
            spec.settings=[v.get_baked_length(),v.bake_interval,v.point_count]
            spec.knots=[]
            for i in v.point_count:
                var p=v.get_point_position(i)
                var a=v.get_point_in(i)
                var b=v.get_point_out(i)
                spec.knots.append([p.x,p.y,a.x,a.y,b.x,b.y])
            for p in v.get_baked_points():
                spec.points.append([p.x,p.y])
        reader.catalog[path] = spec
    return {"k":kind,"path":path}
