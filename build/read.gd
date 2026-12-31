extends SceneTree
# Build-only. The engine loads autoloads for --script. Never mount the game's main scene.
var scenes = {}
var scene_layouts = {}
var scripts = {}
var problems = []
var warnings = []
var assets = {}
var resources = {}
var aliases = {}
var request = {}
var autoloads = []
var actions = {}
var additional = []
var shapes = {}
var rectangles = {}
var catalog = {}
var ui_default_font = {}
var codecs = []

func resource_codec(v):
    for codec in codecs:
        if codec.has_method("accepts") and codec.accepts(v):
            return codec
    return null

func custom_property(item,key,v,loc):
    for codec in codecs:
        if codec.has_method("property") and codec.property(self,item,key,v,loc):
            return true
    return false

# Sparse SceneState overrides keep an empty type. Resolve the nearest scene
# instance and walk back to its authored class without instantiating a script
# or changing the sparse representation consumed by the linker.
func effective_node_type(item,loc):
    if not item.type.is_empty():
        return item.type
    var scene=item.get("instance",loc.trim_suffix("#"+item.path))
    var relative="." if item.has("instance") else item.path
    var visited={}
    while scenes.has(scene) and not visited.has(scene):
        visited[scene]=true
        var source=null
        for candidate in scenes[scene].nodes:
            if relative==candidate.path and not candidate.type.is_empty():
                return candidate.type
            if not candidate.has("instance"):
                continue
            if relative==candidate.path or relative.begins_with(candidate.path+"/"):
                if source==null or source.path.length()<candidate.path.length():
                    source=candidate
        if source==null:
            break
        relative="."+relative.substr(source.path.length())
        scene=source.instance
    return ""

func resolve_key(path):
    if path.begins_with("uid://"):
        var id = ResourceUID.text_to_id(path)
        if not ResourceUID.has_id(id):
            problem(path, "unresolved UID")
            return ""
        var dest = ResourceUID.get_id_path(id)
        aliases[path] = dest
        return dest
    if not path.is_empty() and path.is_relative_path() and not path.contains("://"):
        path = "res://" + path
    if not path.begins_with("res://") or path.contains("::") or ".." in path.split("/") or path.contains("\\"):
        problem(path, "resource must be project local")
        return ""
    return path.simplify_path()

func identity(path):
    # UIDs assigned only in a disposable import are intentionally not exported.
    if path.ends_with(".tscn") or request.persistent.has(path):
        var id = ResourceLoader.get_resource_uid(path)
        if id != ResourceUID.INVALID_ID:
            var key = ResourceUID.id_to_text(id)
            if aliases.has(key) and aliases[key] != path:
                problem(path, "duplicate UID " + key)
            aliases[key] = path

func read_ref(key, where):
    var path = resolve_key(key)
    if path.is_empty():return ""
    if not ResourceLoader.exists(path):
        problem(where, "missing resource " + key)
        return ""
    var obj = load(path)
    if obj is PackedScene:
        read_scene(obj)
    elif obj is GDScript and path.ends_with(".gd"):
        read_script(obj, where)
    elif obj is Texture2D or obj is RectangleShape2D or obj is SpriteFrames or obj is FontFile or resource_codec(obj)!=null or (obj is Resource and obj.get_script() is GDScript):
        value(obj, where)
    else:
        problem(where, "unsupported resource " + key)
    return path
func problem(location, feature):
    problems.append({"where":str(location),"feature":str(feature)})

# Load the original resources through Godot, retaining identity of embedded
# subresources. Do not infer texture regions or frame timing from filenames.
func sprite_resource(v, loc):
    var path = v.resource_path
    var kind = v.get_class()
    if v.resource_local_to_scene or v.get_script() != null:
        problem(loc, "scripted or local " + kind)
        return null
    if not path.begins_with("res://") or (not path.contains("::") and path.get_extension().to_lower() not in ["tres","res"]):
        problem(loc, "expected a project-local .tres, .res or embedded " + kind)
        return null
    var ref = {"k":kind,"path":path}
    if catalog.has(path):
        return ref
    if not path.contains("::"):
        identity(path)
    var item = {"kind":kind,"dependencies":[]}
    catalog[path] = item
    if v is PlaceholderTexture2D:
        item.size = [v.get_width(),v.get_height()]
    elif v is AnimatedTexture:
        item.frames = []
        item.settings = {"pause":v.pause,"one_shot":v.one_shot,"speed_scale":v.speed_scale}
        for i in v.frames:
            var frame = value(v.get_frame_texture(i),loc + ".frame_" + str(i))
            if frame != null and not item.dependencies.has(frame.path):
                item.dependencies.append(frame.path)
            item.frames.append([frame.path if frame != null else null,v.get_frame_duration(i)])
        item.dependencies.sort()
    elif v is AtlasTexture:
        var texture = value(v.atlas, loc + ".atlas")
        if texture == null:
            problem(loc, "AtlasTexture requires an atlas")
            return null
        item.atlas = texture.path
        item.dependencies.append(texture.path)
        item.region = value(v.region, loc).v
        item.margin = value(v.margin, loc).v
        item.filterClip = v.filter_clip
    elif v is SpriteFrames:
        item.animations = []
        # Godot sorts get_animation_names(). Its implicit initial clip instead
        # follows insertion order, which may differ in hand-authored .tres files.
        var probe = AnimatedSprite2D.new()
        probe.sprite_frames = v
        item.initial = str(probe.animation)
        probe.free()
        for clip in v.get_animation_names():
            var animation = {"name":str(clip),"speed":v.get_animation_speed(clip),"loop":v.get_animation_loop_mode(clip),"frames":[]}
            for i in v.get_frame_count(clip):
                var texture = value(v.get_frame_texture(clip,i), loc + "." + clip + "[" + str(i) + "]")
                if texture != null and not item.dependencies.has(texture.path):
                    item.dependencies.append(texture.path)
                animation.frames.append([texture.path if texture != null else null,v.get_frame_duration(clip,i)])
            item.animations.append(animation)
        item.dependencies.sort()
    return ref

func referenced_paths(v, paths):
    if not v is Dictionary:return
    if v.has("path"):
        if not paths.has(v.path):paths.append(v.path)
    elif v.get("k","") == "Array":
        for child in v.v:referenced_paths(child,paths)
    elif v.get("k","") == "Dictionary":
        for pair in v.v:referenced_paths(pair[1],paths)

func scripted_resource(v,loc):
    var path = v.resource_path
    var imported = request.get("runtime_tools",false) and FileAccess.file_exists(path+".import")
    if v.resource_local_to_scene or not path.begins_with("res://") or not (imported or path.ends_with(".tres") or path.ends_with(".res") or path.contains("::")):
        problem(loc,"expected a shared scripted .tres or embedded resource")
        return null
    var ref = {"k":"Resource","path":path}
    if catalog.has(path):return ref
    var script = read_script(v.get_script(),loc)
    if script.is_empty():return null
    if scripts[script].base != "Resource" and not ClassDB.is_parent_class(scripts[script].base, "Resource"):
        problem(loc,"scripted resource requires a direct or inherited Resource base")
        return null
    if not path.contains("::"):identity(path)
    resources[path]=v
    var spec={"kind":"Resource","script":script,"props":[],"dependencies":[script]}
    if v is RichTextEffect:
        var tag = v.get("bbcode")
        if typeof(tag) == TYPE_STRING and not tag.is_empty():
            spec["bbcode"] = tag
    catalog[path]=spec
    for key in scripts[script].exports:
        var encoded=value(v.get(key),path+"."+str(key))
        referenced_paths(encoded,spec.dependencies)
        spec.props.append([str(key),encoded])
    spec.dependencies.sort()
    return ref

func value(v, loc, depth=0):
    if depth>32:
        problem(loc,"collection nesting exceeds 32 levels or includes a cycle")
        return null
    match typeof(v):
        TYPE_BOOL, TYPE_STRING, TYPE_NIL:
            return v
        TYPE_STRING_NAME:
            return str(v)
        TYPE_VECTOR2I:
            return {"k":"Vector2i","v":[v.x,v.y]}
        TYPE_RECT2:
            return {"k":"Rect2","v":[v.position.x,v.position.y,v.size.x,v.size.y]}
        TYPE_RECT2I:
            return {"k":"Rect2i","v":[v.position.x,v.position.y,v.size.x,v.size.y]}
        TYPE_NODE_PATH:
            return str(v)
        TYPE_INT:
            if abs(v)>9007199254740991:
                problem(loc,"int64 range")
                return null
            return v
        TYPE_FLOAT:
            if not is_finite(v): problem(loc,"nonfinite")
            return v
        TYPE_VECTOR2:
            return {"k":"Vector2","v":[v.x,v.y]}
        TYPE_TRANSFORM2D:
            if not v.is_finite():problem(loc,"nonfinite Transform2D")
            return {"k":"Transform2D","v":[v.x.x,v.x.y,v.y.x,v.y.y,v.origin.x,v.origin.y]}
        TYPE_VECTOR3I:
            return {"k":"Vector3i","v":[v.x,v.y,v.z]}
        TYPE_VECTOR4, TYPE_VECTOR4I, TYPE_QUATERNION:
            if typeof(v)!=TYPE_VECTOR4I and not v.is_finite():problem(loc,"nonfinite vector")
            return {"k":type_string(typeof(v)),"v":[v.x,v.y,v.z,v.w]}
        TYPE_VECTOR3:
            if not v.is_finite():problem(loc,"nonfinite Vector3")
            return {"k":"Vector3","v":[v.x,v.y,v.z]}
        TYPE_PLANE:
            if not v.is_finite():problem(loc,"nonfinite Plane")
            return {"k":"Plane","v":[v.x,v.y,v.z,v.d]}
        TYPE_AABB:
            if not v.is_finite():problem(loc,"nonfinite AABB")
            return {"k":"AABB","v":[v.position.x,v.position.y,v.position.z,v.size.x,v.size.y,v.size.z]}
        TYPE_BASIS:
            if not v.is_finite():problem(loc,"nonfinite Basis")
            return {"k":"Basis","v":[v.x.x,v.x.y,v.x.z,v.y.x,v.y.y,v.y.z,v.z.x,v.z.y,v.z.z]}
        TYPE_TRANSFORM3D:
            if not v.is_finite():problem(loc,"nonfinite Transform3D")
            return {"k":"Transform3D","v":value(v.basis,loc).v + [v.origin.x,v.origin.y,v.origin.z]}
        TYPE_PROJECTION:
            return {"k":"Projection","v":value(v.x,loc).v + value(v.y,loc).v + value(v.z,loc).v + value(v.w,loc).v}
        TYPE_COLOR:
            return {"k":"Color","v":[v.r,v.g,v.b,v.a]}
        TYPE_ARRAY, TYPE_PACKED_BYTE_ARRAY, TYPE_PACKED_STRING_ARRAY, TYPE_PACKED_INT32_ARRAY, TYPE_PACKED_INT64_ARRAY, TYPE_PACKED_FLOAT32_ARRAY, TYPE_PACKED_FLOAT64_ARRAY, TYPE_PACKED_VECTOR3_ARRAY, TYPE_PACKED_VECTOR4_ARRAY, TYPE_PACKED_COLOR_ARRAY:
            var values=[]
            for i in v.size():values.append(value(v[i],loc+"["+str(i)+"]",depth+1))
            var encoded={"k":"Array","v":values}
            if typeof(v)!=TYPE_ARRAY:encoded.packed=type_string(typeof(v))
            return encoded
        TYPE_DICTIONARY:
            var pairs=[]
            for key in v:
                if typeof(key) not in [TYPE_STRING,TYPE_STRING_NAME,TYPE_BOOL,TYPE_INT]:
                    problem(loc,"Dictionary key must be a string, bool or safe integer")
                    continue
                pairs.append([value(key,loc,depth+1),value(v[key],loc+"["+str(key)+"]",depth+1)])
            return {"k":"Dictionary","v":pairs}
        TYPE_PACKED_VECTOR2_ARRAY:
            var a = []
            for x in v: a.append(value(x,loc))
            return {"k":"Vector2[]","v":a,"packed":"PackedVector2Array"}
        TYPE_OBJECT:
            if v == null:
                return null
            if v is Resource and v.get_script() is GDScript:
                return scripted_resource(v,loc)
            var codec=resource_codec(v)
            if codec!=null:
                return codec.encode(self,v,loc)
            if v is AtlasTexture or v is SpriteFrames or v is AnimatedTexture or v is PlaceholderTexture2D:
                return sprite_resource(v,loc)
            if v is FontFile:
                # Share the exact same FontFile restrictions as a theme override.
                # Custom draw calls need a resource identity as well as glyphs.
                for font_codec in codecs:
                    if font_codec.has_method("_font"):
                        var spec = font_codec._font(self,v,loc)
                        if spec.is_empty():return null
                        identity(spec.path)
                        catalog[spec.path]={"kind":"FontFile","settings":spec.settings}
                        return {"k":"FontFile","path":spec.path}
                problem(loc,"missing FontFile codec")
                return null
            if v is RectangleShape2D:
                if v.resource_local_to_scene or v.get_script() != null:
                    problem(loc,"scripted or local Shape2D")
                    return null
                # Stable first-use IDs preserve Resource identity even for built-ins.
                if not shapes.has(v):shapes[v]=shapes.size()
                var rectangle = {"k":"RectangleShape2D","id":shapes[v],"v":value(v.size,loc),"resourcePath":v.resource_path}
                if not v.resource_path.is_empty() and not v.resource_path.contains("::"):
                    var path = v.resource_path
                    if not path.begins_with("res://") or not path.ends_with(".tres"):
                        problem(loc,"only project-local RectangleShape2D .tres")
                        return null
                    identity(path)
                    rectangle.path = path
                    rectangles[path] = rectangle
                return rectangle
            if v is Texture2D and v.resource_path.get_extension().to_lower() in ["png","jpg","jpeg"] and v.resource_path.begins_with("res://"):
                var path = v.resource_path
                identity(path)
                assets[path] = {"width":v.get_width(),"height":v.get_height()}
                return {"k":"Texture2D","path":path}
            if v is PackedScene:
                read_scene(v)
                return {"k":"PackedScene","path":v.resource_path}
            problem(loc,"resource "+str(v.get_class() if v else "null"))
        _:
            problem(loc,"Variant "+type_string(typeof(v)))
    return null

# Resource literals can live inside const arrays and dictionaries. The
# recorder may refer only to the container, never to its individual elements.
func _constant_refs(c, path, item, depth=0):
    if depth>32:
        problem(path,"constant nesting exceeds 32 levels or includes a cycle")
        return
    if c is Array or c is Dictionary:
        for key in c:
            _constant_refs(key,path,item,depth+1)
            if c is Dictionary:_constant_refs(c[key],path,item,depth+1)
        return
    var target = ""
    if c is GDScript:
        if c.resource_path.is_empty() or c.resource_path==path:return
        target=read_script(c,path,true)
    elif c is PackedScene or c is Texture2D or c is RectangleShape2D or c is SpriteFrames or c is FontFile or (c is Resource and (resource_codec(c)!=null or c.get_script() is GDScript)):
        var ref=value(c,path)
        if ref!=null:target=ref.get("path","")
    if not target.is_empty() and not item.preloads.has(target):item.preloads.append(target)

func _read_script_record(s, path, outer_path, inner_name):
    var item = {"base":s.get_instance_base_type(),"exports":[], "fields":[], "methods":[], "signals":[], "signal_arity":{}, "field_types":{}}
    if s.is_tool():item.tool=true
    if s.is_abstract():item.abstract=true
    if not outer_path.is_empty():
        item.outer = outer_path
        item.inner_name = inner_name
        var outer_name = scripts[outer_path].get("global_name", outer_path)
        item.global_name = outer_name + "::" + inner_name
    elif not str(s.get_global_name()).is_empty():
        item.global_name = str(s.get_global_name())
    scripts[path]=item
    resources[path]=s
    if s.get_base_script()!=null:
        item.parent=read_script(s.get_base_script(),path,true)
    item.preloads = []
    var cmap = s.get_script_constant_map()
    var inner_classes = {}
    var constants = {}
    for cname in cmap:
        var c = cmap[cname]
        if c is GDScript and (c.resource_path.is_empty() or c.resource_path == path):
            var inner_key = path + "::" + str(cname)
            inner_classes[str(cname)] = inner_key
            if not scripts.has(inner_key):
                _read_script_record(c, inner_key, path, str(cname))
        elif c is Array or c is Dictionary or c is Resource:
            _constant_refs(c,path,item)
        elif typeof(c) in [TYPE_BOOL, TYPE_INT, TYPE_FLOAT, TYPE_STRING, TYPE_STRING_NAME, TYPE_VECTOR2, TYPE_VECTOR2I, TYPE_VECTOR3, TYPE_RECT2, TYPE_RECT2I, TYPE_COLOR]:
            constants[str(cname)] = value(c, path + "." + str(cname))
    if not inner_classes.is_empty():item.inner_classes = inner_classes
    if not constants.is_empty():item.constants = constants
    item.preloads.sort()
    var static_vars = []
    for prop in s.get_property_list():
        if prop.usage & PROPERTY_USAGE_SCRIPT_VARIABLE:
            var sv_type = str(prop.class_name) if prop.type==TYPE_OBJECT else ("Variant" if prop.type==TYPE_NIL else type_string(prop.type))
            static_vars.append([str(prop.name), sv_type])
    if not static_vars.is_empty():item.static_vars = static_vars
    var reflected_fields = request.get("metadata_fields", [])
    if reflected_fields is Dictionary:reflected_fields=reflected_fields.get(path,[])
    for prop in s.get_script_property_list():
        if prop.usage & PROPERTY_USAGE_SCRIPT_VARIABLE:
            item.fields.append(prop.name)
            if prop.name in reflected_fields:
                if not item.has("property_metadata"):item.property_metadata=[]
                item.property_metadata.append(prop)
            item.field_types[prop.name] = str(prop.class_name) if prop.type==TYPE_OBJECT else ("Variant" if (prop.type==TYPE_NIL and (prop.usage & PROPERTY_USAGE_NIL_IS_VARIANT)) else type_string(prop.type))
            # Exported Array[Node] uses TYPE_STRING metadata on the
            # container and a node hint on its elements. Array[NodePath]
            # and ordinary string arrays must remain values.
            if prop.type == TYPE_ARRAY and prop.hint == PROPERTY_HINT_TYPE_STRING:
                var prefix = "%d/%d:" % [TYPE_OBJECT, PROPERTY_HINT_NODE_TYPE]
                if prop.hint_string.begins_with(prefix):
                    if not item.has("node_arrays"):item.node_arrays={}
                    item.node_arrays[prop.name]=prop.hint_string.trim_prefix(prefix)
            # @export_tool_button is a presentation hint in the editor;
            # templates preserve the untyped field and its initializer.
            if prop.hint == PROPERTY_HINT_TOOL_BUTTON and not (prop.usage & PROPERTY_USAGE_STORAGE):
                item.field_types[prop.name] = "Variant"
            if prop.usage & PROPERTY_USAGE_STORAGE:
                item.exports.append(prop.name)
    for method in s.get_script_method_list():
        item.methods.append(method.name)
        if not item.has("argument_counts"):item.argument_counts={}
        item.argument_counts[method.name]=method.args.size()
        if method.name in request.get("metadata_methods", []):
            if not item.has("method_metadata"):item.method_metadata=[]
            # Object defaults or containers can expose editor identities.
            # Only scalar defaults have a lossless JSON representation.
            for arg in method.default_args:
                if typeof(arg) not in [TYPE_NIL,TYPE_BOOL,TYPE_INT,TYPE_FLOAT,TYPE_STRING,TYPE_STRING_NAME]:
                    problem(path,"unsupported reflected default in "+str(method.name))
            item.method_metadata.append(method)
        if method.flags & METHOD_FLAG_STATIC:
            if not item.has("statics"):item.statics=[]
            item.statics.append(method.name)
        if not method.default_args.is_empty():
            if not item.has("optional"):item.optional={}
            item.optional[method.name]=method.default_args.size()
            # The Recorder cannot encode RID constants. Both readers can
            # independently identify empty handles in the declared defaults.
            var empty_handles=[]
            for i in method.default_args.size():
                var arg_value=method.default_args[i]
                if typeof(arg_value)==TYPE_RID and not arg_value.is_valid():
                    empty_handles.append(i)
            if not empty_handles.is_empty():
                if not item.has("empty_rid_defaults"):item.empty_rid_defaults={}
                item.empty_rid_defaults[method.name]=empty_handles
    if item.has("statics"):item.statics.sort()
    for signal_data in s.get_script_signal_list():
        item.signals.append(signal_data.name)
        item.signal_arity[signal_data.name] = signal_data.args.size()
        if not signal_data.args.is_empty():
            if not item.has("signal_details"):item.signal_details={}
            item.signal_details[signal_data.name]=signal_data.args

func read_script(s, loc, as_parent=false):
    # An abstract base supplies concrete fields and methods to its children.
    # It still cannot be used as a scene script or an autoload on its own.
    if not (s is GDScript) or (not s.can_instantiate() and not (as_parent and s.is_abstract())) or s.resource_path.contains("::") or not s.resource_path.begins_with("res://"):
        problem(loc,"embedded, tool or non-GDScript")
        return ""
    var path = s.resource_path
    if not scripts.has(path):
        _read_script_record(s, path, "", "")
    return path

func scene_path_supported(path):
    return path.ends_with(".tscn")

func read_scene(packed):
    var path = packed.resource_path
    if scenes.has(path):return
    if not path.begins_with("res://") or path.contains("::") or not scene_path_supported(path):
        problem(path, "only external tscn scenes are supported")
        return
    identity(path)
    var state = packed.get_state()
    var nodes = []
    var connections = []
    scenes[path]={"nodes":nodes,"connections":connections}
    # Keep the original property order and parent paths. Specialized codecs may
    # merge or reorder keys in the runtime scene, so name lookup alone is lossy.
    var layout = {"rows":[]}
    scene_layouts[path] = layout
    var base = state.get_base_scene_state()
    if base != null:layout.base = base.get_path()
    resources[path]=packed
    for i in state.get_node_count():
        var item = {"name":str(state.get_node_name(i)), "type":str(state.get_node_type(i)), "path":str(state.get_node_path(i)), "props":[]}
        var loc=path+"#"+item.path
        var property_names = []
        for j in state.get_node_property_count(i):
            property_names.append(str(state.get_node_property_name(i,j)))
        layout.rows.append([state.get_node_index(i),str(state.get_node_path(i,true)),property_names])
        var groups = state.get_node_groups(i)
        if not groups.is_empty():item.groups = Array(groups)
        var owner_path = str(state.get_node_owner_path(i))
        if not owner_path.is_empty() and i != 0:item.owner=owner_path
        if state.is_node_instance_placeholder(i):
            problem(loc,"placeholder")
        else:
            var instance=state.get_node_instance(i)
            if instance:
                item.instance=instance.resource_path
                read_scene(instance)
        # The collision polygon codec must know the build mode before it
        # sees the points, even for hand-written scenes with reversed keys.
        var mode_index = -1
        if item.type == "CollisionPolygon2D":
            for j in state.get_node_property_count(i):
                if str(state.get_node_property_name(i,j)) == "build_mode":
                    item.props.append(["build_mode",state.get_node_property_value(i,j)])
                    mode_index = j
                    break
        for j in state.get_node_property_count(i):
            if j == mode_index: continue
            var key = str(state.get_node_property_name(i,j))
            var v = state.get_node_property_value(i,j)
            if key == "script" and v != null:
                item.script=read_script(v,loc)
            elif key == "unique_name_in_owner":
                item.unique_name_in_owner = v
            elif not custom_property(item,key,v,loc):
                item.props.append([key,value(v,loc+"."+key)])
        nodes.append(item)
    for i in state.get_connection_count():
        var c={"from":str(state.get_connection_source(i)),"to":str(state.get_connection_target(i)),"signal":str(state.get_connection_signal(i)),"method":str(state.get_connection_method(i))}
        var flags = state.get_connection_flags(i)
        if flags != CONNECT_PERSIST:
            c.flags = flags
        if (flags & ~(CONNECT_DEFERRED | CONNECT_PERSIST | CONNECT_ONE_SHOT)) or state.get_connection_unbinds(i) or not state.get_connection_binds(i).is_empty():
            problem(path+"#"+c.from,"connection flags or binds")
        connections.append(c)
func encode_input_event(e):
    var event = {}
    var mods = {}
    if e is InputEventWithModifiers:
        mods = {"ctrl":e.ctrl_pressed,"meta":e.meta_pressed,"shift":e.shift_pressed,"alt":e.alt_pressed}
        if e.command_or_control_autoremap:
            mods.ctrl=true
    if e is InputEventKey:
        event = {"kind":"key","logical":int(e.keycode),"physical":int(e.physical_keycode),"modifiers":mods}
        if e.key_label:event.label=int(e.key_label)
        if e.location:event.location=int(e.location)
        # InputMap normalizes legacy device 0 to the keyboard or
        # mouse. Preserve explicit device filters including ALL (-1).
        if e.device not in [0,16]:
            event.device=e.device
    elif e is InputEventJoypadButton:
        event = {"kind":"pad","device":e.device,"button":int(e.button_index)}
    elif e is InputEventJoypadMotion:
        event = {"kind":"axis","device":e.device,"axis":int(e.axis),"direction":signf(e.axis_value)}
    elif e is InputEventMouseButton:
        event = {"kind":"mouse","button":int(e.button_index),"modifiers":mods}
        if e.double_click:event.double_click=true
        if e.device not in [0,32]:
            event.device=e.device
    else:
        event = {"unsupported":e.get_class() if e else "null"}
    if e is InputEventWithModifiers and e.command_or_control_autoremap:
        event.auto=true
    return event

func read_inputs():
    var project_file = ConfigFile.new()
    if project_file.load("res://project.godot") != OK:
        problem("project.godot","unable to read actions")
        return
    var names = project_file.get_section_keys("input") if project_file.has_section("input") else PackedStringArray()
    if request.get("input_all",false):
        for action in InputMap.get_actions():
            if not names.has(action) and ProjectSettings.has_setting("input/"+action):
                names.append(action)
    for action in request.get("input_defaults",[]):
        if not names.has(action) and ProjectSettings.has_setting("input/"+action):
            names.append(action)
    for name in names:
        var data = ProjectSettings.get_setting("input/"+name)
        var events = []
        for e in data.events:
            events.append(encode_input_event(e))
        actions[name] = {"deadzone":float(data.deadzone),"events":events}

# Settings come from a fixed list of engine-defined game properties.
# Keep the values in a portable form and preserve the override order.
func setting_data(v):
    if v is Vector2 or v is Vector2i:return [v.x,v.y]
    if v is Vector3:return [v.x,v.y,v.z]
    if v is Color:return [v.r,v.g,v.b,v.a]
    return v

func read_public_settings():
    var types = request.get("public_settings", {})
    if types.is_empty():return []
    var entries = {}
    for key in types:
        if not ProjectSettings.has_setting(key):continue
        var v = ProjectSettings.get_setting(key)
        var kind = type_string(typeof(v))
        if kind != types[key] and not (kind in ["String","StringName"] and types[key] in ["String","StringName"]):
            continue
        entries[key] = [key,types[key],setting_data(v),[]]
    for prop in ProjectSettings.get_property_list():
        var sections = prop.name.split(".")
        if sections.size() < 2 or not entries.has(sections[0]):continue
        var key = sections[0]
        var v = ProjectSettings.get_setting(prop.name)
        if type_string(typeof(v)) != types[key]:continue
        for i in range(1,sections.size()):
            # Tool-only defaults are absent in export templates.
            if sections[i] in ["editor","editor_hint","editor_runtime"]:continue
            entries[key][3].append([sections[i].to_lower(),setting_data(v)])
    return entries.values()

func _initialize():
    request = JSON.parse_string(FileAccess.get_file_as_string("res://.godot/gdmini-request.json"))
    for codec_path in request.get("codecs",[]):
        var code=load(codec_path)
        if code==null or not code.can_instantiate():
            problem(codec_path,"invalid SDK resource reader")
        else:
            codecs.append(code.new())
    for cfg in ProjectSettings.get_property_list():
        var setting = str(cfg.name)
        if not setting.begins_with("autoload/"):continue
        var raw = str(ProjectSettings.get_setting(setting))
        var name = setting.trim_prefix("autoload/")
        var key = resolve_key(raw.trim_prefix("*"))
        if key.is_empty():continue
        var obj = load(key)
        var item = {"name":name,"path":key,"singleton":raw.begins_with("*")}
        if obj is GDScript:
            item.script = read_script(obj,setting)
        elif obj is PackedScene:
            read_scene(obj)
        else:
            problem(setting,"autoload must be a Node script or PackedScene")
        autoloads.append(item)

    var path = read_ref(ProjectSettings.get_setting("application/run/main_scene",""),"project.godot")
    if not scenes.has(path):problem("project.godot","main_scene must resolve to a PackedScene")
    for extra in request.extra:read_ref(extra,extra)
    for key in request.get("resource_scope",[]):
        var scope_path = resolve_key(key)
        if scope_path.is_empty():continue
        if not scope_path.begins_with("res://") or scope_path.get_extension().to_lower() not in ["tscn","scn","tres","res","png","webp","jpg","jpeg","svg","wav","ogg","mp3","po"]:
            problem(key,"declared path must resolve to a project data resource")
            continue
        read_ref(key,"gdmini.resources.json")
    var optional = ProjectSettings.get_setting("gdmini/lazy_resources",[])
    if typeof(optional) not in [TYPE_ARRAY,TYPE_PACKED_STRING_ARRAY]:
        problem("project.godot","gdmini/lazy_resources must be a list of paths")
    else:
        for entry in optional:
            if typeof(entry)!=TYPE_STRING:problem("project.godot","invalid lazy path")
            else:additional.append(read_ref(entry,"gdmini/lazy_resources"))
    for codec in codecs:
        if codec.has_method("finish_read"):
            codec.finish_read(self)
    read_inputs()
    var cfg = {"entry":path,"fps":Engine.physics_ticks_per_second,
        "width":ProjectSettings.get_setting("display/window/size/viewport_width"),
        "height":ProjectSettings.get_setting("display/window/size/viewport_height"),
        "background":value(ProjectSettings.get_setting("rendering/environment/defaults/default_clear_color"),"clear_color")}
    cfg.aspect=ProjectSettings.get_setting("display/window/stretch/aspect","keep")
    cfg.stretch=ProjectSettings.get_setting("display/window/stretch/mode","disabled")
    cfg.texture_filter=ProjectSettings.get_setting("rendering/textures/canvas_textures/default_texture_filter",1)
    var default_repeat=ProjectSettings.get_setting("rendering/textures/canvas_textures/default_texture_repeat",0)
    if default_repeat!=0:
        cfg.texture_repeat=default_repeat
    var user_dir = ProjectSettings.get_setting("application/config/custom_user_dir_name","") if ProjectSettings.get_setting("application/config/use_custom_user_dir",false) else ""
    cfg.storage_namespace = user_dir if not user_dir.is_empty() else ProjectSettings.get_setting("application/config/name","")
    if ProjectSettings.get_setting("gdmini/rendering/defer_texture_uploads",false):
        cfg.defer_texture_uploads = true
    if ProjectSettings.get_setting("gdmini/audio/sync_looping_audio",false):
        cfg.sync_looping_audio = true
    cfg.snap_transforms=ProjectSettings.get_setting("rendering/2d/snap/snap_2d_transforms_to_pixel",false)
    cfg.snap_vertices=ProjectSettings.get_setting("rendering/2d/snap/snap_2d_vertices_to_pixel",false)
    cfg.snap=cfg.snap_transforms or cfg.snap_vertices
    cfg.stretch_scale=ProjectSettings.get_setting("display/window/stretch/scale",1.0)
    cfg.stretch_rounding=ProjectSettings.get_setting("display/window/stretch/scale_mode","fractional")
    cfg.jitter = ProjectSettings.get_setting("physics/common/physics_jitter_fix", 0.5)
    cfg.max_steps = ProjectSettings.get_setting("physics/common/max_physics_steps_per_frame", 8)
    var gravity2d = ProjectSettings.get_setting("physics/2d/default_gravity_vector",Vector2.DOWN) * ProjectSettings.get_setting("physics/2d/default_gravity",980.0)
    if gravity2d != Vector2(0,980):
        cfg.gravity2d = [gravity2d.x,gravity2d.y]
    var damping2d = [ProjectSettings.get_setting("physics/2d/default_linear_damp",0.1),
        ProjectSettings.get_setting("physics/2d/default_angular_damp",1.0)]
    if not is_equal_approx(damping2d[0],0.1) or not is_equal_approx(damping2d[1],1.0):
        cfg.damping2d = damping2d
    var joint_bias = ProjectSettings.get_setting("physics/2d/solver/default_constraint_bias",0.2)
    var iterations = ProjectSettings.get_setting("physics/2d/solver/solver_iterations",16)
    if not is_equal_approx(joint_bias,0.2) or iterations != 16:
        cfg.joint_solver2d = [joint_bias, iterations]
    if request.get("physics3d",false):
        if ProjectSettings.get_setting("gdmini/wechat/avoid_menu_button",false) == true:
            cfg.avoid_wechat_menu = true
        var pan3d = ProjectSettings.get_setting("audio/general/3d_panning_strength",0.5)
        if pan3d != 0.5:cfg.panning_strength_3d = pan3d
        var direction = ProjectSettings.get_setting("physics/3d/default_gravity_vector",Vector3.DOWN)
        cfg.physics3d = {"gravity":ProjectSettings.get_setting("physics/3d/default_gravity",9.8),
            "engine":ProjectSettings.get_setting("physics/3d/physics_engine","DEFAULT"),
            "direction":[direction.x,direction.y,direction.z],
            "linear_damp":ProjectSettings.get_setting("physics/3d/default_linear_damp",0.1),
            "angular_damp":ProjectSettings.get_setting("physics/3d/default_angular_damp",0.1)}
    if ProjectSettings.get_setting("physics/common/physics_interpolation", false):
        cfg.physics_interpolation = true
    var fallback = ProjectSettings.get_setting("internationalization/locale/fallback", "en")
    if fallback != "en":
        cfg.locale_fallback = fallback
    var test_locale = str(ProjectSettings.get_setting("internationalization/locale/test","")).strip_edges()
    if not test_locale.is_empty():
        cfg.locale_test = test_locale
    var preview = {}
    var pseudo_defaults = {"use_pseudolocalization":false,"replace_with_accents":true,
        "double_vowels":false,"fake_bidi":false,"override":false,"skip_placeholders":true,
        "expansion_ratio":0.0,"prefix":"[","suffix":"]"}
    for key in pseudo_defaults:
        var setting = ProjectSettings.get_setting("internationalization/pseudolocalization/"+key,pseudo_defaults[key])
        if setting != pseudo_defaults[key]:preview[key] = setting
    if not preview.is_empty():cfg.pseudolocalization = preview
    # gettext POT inputs alone do not install runtime translations.
    var translations = ProjectSettings.get_setting("internationalization/locale/translations", PackedStringArray())
    if not translations.is_empty():
        cfg.translation_catalog = true
        for codec in codecs:
            if codec.has_method("read_catalog"):
                cfg.translation_catalog = codec.read_catalog(translations)
                break
    if not ProjectSettings.get_setting("internationalization/locale/translation_remaps", {}).is_empty():
        cfg.translation_remaps = true
    if not ProjectSettings.get_setting("input_devices/pointing/emulate_mouse_from_touch", true):
        cfg.emulate_mouse_from_touch = false
    if ProjectSettings.get_setting("input_devices/pointing/emulate_touch_from_mouse", false):
        cfg.emulate_touch_from_mouse = true
    if ProjectSettings.get_setting("input_devices/joypads/ignore_joypad_on_unfocused_application", false):
        cfg.ignore_joypad_on_unfocused_application = true
    var result={"schema":2,"project":cfg,"scenes":scenes,"scripts":scripts,"issues":problems,"textures":assets,"rectangles":rectangles,
        "aliases":aliases,"autoloads":autoloads,"actions":actions,"optional":additional,"sceneLayouts":scene_layouts}
    if request.get("input_all",false):result.actionOrder = InputMap.get_actions()
    var link_radius = ProjectSettings.get_setting("navigation/2d/default_link_connection_radius", 4.0)
    if link_radius != 4.0:result.navigationLinkRadius = link_radius
    var game_settings = read_public_settings()
    if not game_settings.is_empty():result.publicSettings=game_settings
    for codec in codecs:
        if codec.has_method("read_buses"):
            var buses = codec.read_buses()
            if not buses.is_empty():result.audioBuses = buses
    # Only linked literal queries can expose a resource setting. Never
    # serialize arbitrary project values, non-resource strings or filenames.
    var linked_paths = {}
    var missing_paths = []
    for property_name in request.get("resource_settings",[]):
        if not ProjectSettings.has_setting(property_name):
            missing_paths.append(property_name)
            continue
        var setting_value = ProjectSettings.get_setting(property_name)
        if not setting_value is String:continue
        if not (setting_value.begins_with("res://") or setting_value.begins_with("uid://")):continue
        var asset_path = setting_value
        if setting_value.begins_with("uid://"):
            var asset_id = ResourceUID.text_to_id(setting_value)
            if not ResourceUID.has_id(asset_id):continue
            asset_path = ResourceUID.get_id_path(asset_id)
        if not asset_path.begins_with("res://") or asset_path.get_extension().to_lower() not in ["tscn","scn","tres","res","png","webp","jpg","jpeg","svg","wav","ogg","mp3"]:continue
        if ResourceLoader.exists(setting_value):
            linked_paths[property_name]=setting_value
    if not linked_paths.is_empty():result.resourceSettings=linked_paths
    for property_name in request.get("setting_probes",[]):
        if not ProjectSettings.has_setting(property_name) and not property_name in missing_paths:
            missing_paths.append(property_name)
    if not missing_paths.is_empty():result.missingResourceSettings=missing_paths
    var native_properties = {}
    for native_class in request.get("property_types", []):
        var node: Node
        match native_class:
            "Node2D":node = Node2D.new()
            "Timer":node = Timer.new()
            "TextureRect":node = TextureRect.new()
            _:
                problems.append({"where":"native_properties","feature":str(native_class)})
                continue
        native_properties[native_class] = node.get_property_list()
        node.free()
    if not native_properties.is_empty():result.nativeProperties=native_properties
    if request.get("discover_classes", false):
        result.scanClasses = ProjectSettings.get_global_class_list()
    if not request.get("class_paths", []).is_empty():
        var classes = []
        for entry in ProjectSettings.get_global_class_list():
            if entry.path in request.class_paths:
                read_ref(entry.path, "gdmini.resources.json")
                classes.append(entry)
        result.projectClasses = classes
    if not ui_default_font.is_empty():result.defaultFont=ui_default_font
    if not catalog.is_empty():
        result.catalog = catalog
    if not warnings.is_empty():result.warnings=warnings
    # Preserve Godot's dependency strings, including any persisted UID. The
    # linker drops this index for scripts that never query resource metadata.
    var listing = {}
    var uid_index = {}
    for key in resources.keys() + scripts.keys() + scenes.keys() + assets.keys() + catalog.keys():
        if listing.has(key) or not key.begins_with("res://") or key.contains("::") or not ResourceLoader.exists(key):
            continue
        var resource_kind = ResourceLoader.get_resource_type(key)
        if not resource_kind.is_empty():
            listing[key] = [resource_kind, ResourceLoader.get_dependencies(key)]
        # Keep metadata-only IDs separate from aliases accepted by load().
        # A generated .gd.uid in the disposable import must not leak into a build.
        if request.persistent.has(key) or key.ends_with(".tres") or key.ends_with(".res"):
            var persistent_id = ResourceLoader.get_resource_uid(key)
            if persistent_id != ResourceUID.INVALID_ID:
                var text_id = ResourceUID.id_to_text(persistent_id)
                if aliases.get(text_id,key) != key or uid_index.get(text_id,key) != key:
                    problem(key,"duplicate UID " + text_id)
                elif not aliases.has(text_id):
                    uid_index[text_id] = key
    if not uid_index.is_empty():result.resourceUIDs=uid_index
    if not listing.is_empty():result.resourceIndex=listing
    var output=FileAccess.open("res://.godot/gdmini-state.json",FileAccess.WRITE)
    output.store_string(JSON.stringify(result,"",true,true))
    output.close()
    # MainLoop._initialize precedes SceneTree's root enter_tree. The packed
    # autoload scenes have already been recorded with their original flags.
    # Prevent only the disposable reader's copies from starting the mixer.
    for player_type in ["AudioStreamPlayer", "AudioStreamPlayer2D", "AudioStreamPlayer3D"]:
        for player in root.find_children("*", player_type, true, false):
            player.autoplay = false
    quit()
