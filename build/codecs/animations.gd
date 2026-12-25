extends RefCounted
# SceneState hands us both the legacy dictionary form and 4.8 libraries/<name>.
# Keep explicit embedded resource IDs. Names need not be file names.
func accepts(v):
    return v is AnimationLibrary or v is Animation

func property(reader, item, key, v, loc):
    if (key != "libraries" and not key.begins_with("libraries/")) or reader.effective_node_type(item,loc) not in ["AnimationPlayer","AnimationTree"]:
        return false
    var table = v if key == "libraries" else {key.trim_prefix("libraries/"):v}
    if not table is Dictionary:
        reader.problem(loc, "AnimationPlayer libraries")
        return true
    var refs = []
    for prefix in table:
        if not table[prefix] is AnimationLibrary:
            reader.problem(loc, "AnimationLibrary expected")
            continue
        var ref = encode(reader, table[prefix],loc)
        if ref != null:
            refs.append([str(prefix),ref.path])
    item.props.append(["gdmini_animations",{"k":"Libraries","v":refs}])
    return true

func encode(reader, v, loc):
    var path = v.resource_path
    var ty = v.get_class()
    if v.get_script() != null or v.resource_local_to_scene or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a shared native .tres or embedded " + ty)
        return null
    var ref = {"k":ty,"path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var spec = {"kind":ty,"dependencies":[]}
    reader.catalog[path] = spec
    if v is AnimationLibrary:
        spec.clips = []
        for clip_name in v.get_animation_list():
            var clip = encode(reader,v.get_animation(clip_name),loc)
            if clip != null:
                spec.clips.append([str(clip_name),clip.path])
                if not spec.dependencies.has(clip.path):
                    spec.dependencies.append(clip.path)
        spec.dependencies.sort()
        return ref
    spec.length = v.length
    spec.loop = v.loop_mode
    spec.tracks = []
    for i in v.get_track_count():
        if not v.track_is_enabled(i) or v.track_get_key_count(i)==0:
            continue
        var track = {"path":str(v.track_get_path(i)),"update":0,
            "interpolation":v.track_get_interpolation_type(i),"wrap":v.track_get_interpolation_loop_wrap(i),
            "times":[],"transitions":[],"values":[],"kinds":[]}
        var type = v.track_get_type(i)
        match type:
            Animation.TYPE_VALUE:
                track.update = v.value_track_get_update_mode(i)
            Animation.TYPE_BEZIER:
                track.kind = "bezier"
                track.handles = []
            Animation.TYPE_METHOD:
                track.kind = "method"
                track.args = []
            Animation.TYPE_AUDIO:
                track.kind = "audio"
                track.offsets = []
            Animation.TYPE_ANIMATION:
                track.kind = "animation"
            _:
                reader.problem(loc,"unsupported Animation track " + str(type) + " at " + track.path)
                continue
        var where = loc + "." + track.path
        for index in v.track_get_key_count(i):
            var pt
            match type:
                Animation.TYPE_VALUE:
                    pt = v.track_get_key_value(i,index)
                Animation.TYPE_BEZIER:
                    pt = v.bezier_track_get_key_value(i,index)
                    var a = v.bezier_track_get_key_in_handle(i,index)
                    var b = v.bezier_track_get_key_out_handle(i,index)
                    track.handles.append([a.x,a.y,b.x,b.y])
                Animation.TYPE_METHOD:
                    pt = str(v.method_track_get_name(i,index))
                    var args = []
                    for arg in v.method_track_get_params(i,index):
                        args.append(key_value(reader,spec,arg,where))
                    track.args.append(args)
                Animation.TYPE_AUDIO:
                    pt = v.audio_track_get_key_stream(i,index)
                    track.offsets.append([v.audio_track_get_key_start_offset(i,index),v.audio_track_get_key_end_offset(i,index)])
                Animation.TYPE_ANIMATION:
                    pt = str(v.animation_track_get_key_animation(i,index))
            var encoded = key_value(reader,spec,pt,where)
            track.times.append(v.track_get_key_time(i,index))
            track.transitions.append(v.track_get_key_transition(i,index))
            track.values.append(encoded)
            track.kinds.append(encoded.k if encoded is Dictionary else type_string(typeof(pt)))
        spec.tracks.append(track)
    spec.dependencies.sort()
    return ref

func key_value(reader,spec,pt,where):
    if typeof(pt) not in [TYPE_INT,TYPE_FLOAT,TYPE_BOOL,TYPE_VECTOR2,TYPE_COLOR,TYPE_STRING,TYPE_STRING_NAME,TYPE_NIL] and not (pt is Texture2D or pt is AudioStream):
        reader.problem(where,"unsupported animation key " + type_string(typeof(pt)))
        return null
    var encoded = reader.value(pt,where)
    reader.referenced_paths(encoded,spec.dependencies)
    return encoded
