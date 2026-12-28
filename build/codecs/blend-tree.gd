extends RefCounted
# SceneState stores per-instance values on the tree; graph Resources are shared.
func accepts(v):
    return v is AnimationRootNode or v is AnimationNodeStateMachineTransition

func property(reader,item,key,v,loc):
    if not key.begins_with("parameters/") or reader.effective_node_type(item,loc)!="AnimationTree":
        return false
    var slot=key.get_file()
    # Condition names are user-defined, including e.g. "active".
    if key.get_base_dir().get_file()=="conditions" and typeof(v)==TYPE_BOOL:
        pass
    elif slot in ["active","internal_active","current_state"] or (slot=="current_index" and v==-1):
        return true
    elif slot=="observer" and v==null:
        return true
    elif slot=="blend_position" and v is Vector2:
        v=[v.x,v.y]
    elif slot=="transition_request" and typeof(v) in [TYPE_STRING,TYPE_STRING_NAME]:
        v=str(v)
    elif typeof(v)==TYPE_BOOL and slot in ["blend_amount","add_amount","sub_amount","scale"]:
        v=float(v)
    elif typeof(v) not in [TYPE_FLOAT,TYPE_INT]:
        reader.problem(loc,"unsupported AnimationTree input "+key)
        return true
    for pair in item.props:
        if pair[0]=="gdmini_parameters":
            pair[1].v[key]=v
            return true
    item.props.append(["gdmini_parameters",{"k":"Data","v":{key:v}}])
    return true

func child(reader,spec,v,loc):
    var ref=encode(reader,v,loc)
    if ref==null:
        return ""
    if not spec.dependencies.has(ref.path):
        spec.dependencies.append(ref.path)
    return ref.path

func curve_path(reader,spec,curve,loc):
    var ref=reader.value(curve,loc)
    if not ref is Dictionary or ref.get("k")!="Curve":
        reader.problem(loc,"expected a shared Curve")
        return ""
    if not spec.dependencies.has(ref.path):
        spec.dependencies.append(ref.path)
    return ref.path

func animation(reader,row,node,where):
    row.clip=str(node.animation)
    if node.play_mode==AnimationNodeAnimation.PLAY_MODE_BACKWARD:
        row.backward=true
    if node.advance_on_start:
        row.advance=true
    if node.use_custom_timeline or node.timeline_length!=1.0 or node.start_offset!=0.0 or not node.stretch_time_scale or node.loop_mode!=0:
        row.timeline=[node.use_custom_timeline,node.timeline_length,node.start_offset,node.stretch_time_scale,node.loop_mode]

func encode(reader,v,loc):
    if v==null or not accepts(v):
        reader.problem(loc,"expected a native animation graph node")
        return null
    var path=v.resource_path
    if v.get_script()!=null or v.resource_local_to_scene or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc,"expected shared native "+v.get_class())
        return null
    var ref={"k":v.get_class(),"path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var spec={"kind":ref.k,"dependencies":[]}
    reader.catalog[path]=spec
    if v is AnimationNodeAnimation:
        animation(reader,spec,v,loc)
    elif v is AnimationNodeBlendTree:
        blend_tree(reader,spec,v,loc)
    elif v is AnimationNodeStateMachine:
        if v.state_machine_type==AnimationNodeStateMachine.STATE_MACHINE_TYPE_GROUPED:
            reader.problem(loc,"grouped AnimationNodeStateMachine")
        spec.nested=v.state_machine_type==AnimationNodeStateMachine.STATE_MACHINE_TYPE_NESTED
        spec.allowSelf=v.allow_transition_to_self
        spec.resetEnds=v.reset_ends
        var graph_offset=v.get_graph_offset()
        if graph_offset!=Vector2.ZERO:
            spec.graphOffset=[graph_offset.x,graph_offset.y]
        spec.states=[]
        spec.transitions=[]
        for name in v.get_node_list():
            var pos=v.get_node_position(name)
            var target=null if name in [&"Start",&"End"] else child(reader,spec,v.get_node(name),loc+"."+str(name))
            spec.states.append([str(name),target,[pos.x,pos.y]])
        for i in v.get_transition_count():
            var src=str(v.get_transition_from(i))
            var dst=str(v.get_transition_to(i))
            spec.transitions.append([src,dst,child(reader,spec,v.get_transition(i),loc+"."+src+"->"+dst)])
    elif v is AnimationNodeStateMachineTransition:
        if not v.advance_expression.strip_edges().is_empty():
            reader.problem(loc,"AnimationNodeStateMachineTransition expression")
        if v.xfade_curve!=null:
            spec.curve=curve_path(reader,spec,v.xfade_curve,loc)
        spec.options={"advance_mode":v.advance_mode,"advance_condition":str(v.advance_condition),
            "switch_mode":v.switch_mode,"reset":v.reset,"priority":v.priority,
            "xfade_time":v.xfade_time,"break_loop_at_end":v.break_loop_at_end}
    elif v is AnimationNodeBlendSpace1D or v is AnimationNodeBlendSpace2D:
        spec.mode=v.blend_mode
        spec.syncMode=v.sync_mode
        spec.cycle=v.cyclic_length
        if v is AnimationNodeBlendSpace2D:
            spec.bounds=[[v.min_space.x,v.min_space.y],[v.max_space.x,v.max_space.y],[v.snap.x,v.snap.y],v.x_label,v.y_label]
        else:
            spec.bounds=[v.min_space,v.max_space,v.snap,v.value_label]
        spec.points=[]
        var coords=PackedVector2Array()
        for i in v.get_blend_point_count():
            var name=str(v.get_blend_point_name(i))
            var pos=v.get_blend_point_position(i)
            if pos is Vector2:
                coords.append(pos)
                pos=[pos.x,pos.y]
            spec.points.append([name,child(reader,spec,v.get_blend_point_node(i),loc+"."+name),pos])
        if v is AnimationNodeBlendSpace2D:
            spec.auto=v.auto_triangles
            spec.triangles=[]
            if v.auto_triangles:
                # Godot queues its own update. The headless reader runs before
                # that deferred call, so use the same native triangulator here.
                var indices=Geometry2D.triangulate_delaunay(coords)
                for i in range(0,indices.size(),3):
                    var tri=[indices[i],indices[i+1],indices[i+2]]
                    tri.sort()
                    spec.triangles.append(tri)
            else:
                for i in v.get_triangle_count():
                    spec.triangles.append([v.get_triangle_point(i,0),v.get_triangle_point(i,1),v.get_triangle_point(i,2)])
    else:
        reader.problem(loc,"unsupported "+ref.k)
    spec.dependencies.sort()
    return ref

func blend_tree(reader,spec,v,loc):
    spec.nodes=[]
    spec.edges=[]
    var output=v.get_node_position(&"output")
    spec.outputPosition=[output.x,output.y]
    if v.graph_offset!=Vector2.ZERO:
        spec.graphOffset=[v.graph_offset.x,v.graph_offset.y]
    for name in v.get_node_list():
        if name==&"output":
            continue
        var node=v.get_node(name)
        var where=loc+"."+str(name)
        var row={"name":str(name),"kind":node.get_class().trim_prefix("AnimationNode")}
        var pos=v.get_node_position(name)
        if pos!=Vector2.ZERO:
            row.position=[pos.x,pos.y]
        if node.get_script()!=null or node.resource_local_to_scene:
            reader.problem(where,"custom AnimationNode is not supported")
        if node is AnimationNodeSync:
            if node.sync:
                row.sync=true
            if node.filter_enabled:
                row.filters=[]
                for filter in node.filters:
                    row.filters.append(str(filter))
        if node is AnimationNodeAnimation:
            animation(reader,row,node,where)
            row.ref=child(reader,spec,node,where)
        elif node is AnimationRootNode:
            row.kind="Root"
            row.ref=child(reader,spec,node,where)
        elif node is AnimationNodeTimeSeek:
            row.explicit=node.explicit_elapse
        elif node is AnimationNodeTransition:
            if node.xfade_curve!=null:
                row.curve=curve_path(reader,spec,node.xfade_curve,where)
            row.xfade=node.xfade_time
            row.allowSelf=node.allow_transition_to_self
            row.ports=[]
            for i in node.get_input_count():
                row.ports.append([node.get_input_name(i),node.is_input_set_as_auto_advance(i),
                    node.is_input_loop_broken_at_end(i),node.is_input_reset(i)])
        elif node is AnimationNodeOneShot:
            row.fadeIn=node.fadein_time
            row.fadeOut=node.fadeout_time
            row.add=node.mix_mode==AnimationNodeOneShot.MIX_MODE_ADD
            row.breakLoop=node.break_loop_at_end
            row.abortOnReset=node.abort_on_reset
            if node.autorestart:
                row.restart=node.autorestart_delay
            elif node.autorestart_delay!=1:
                row.restartDelay=node.autorestart_delay
            if node.autorestart_random_delay!=0:
                row.restartRandom=node.autorestart_random_delay
            if node.fadein_curve!=null:
                row.fadeInCurve=curve_path(reader,spec,node.fadein_curve,where)
            if node.fadeout_curve!=null:
                row.fadeOutCurve=curve_path(reader,spec,node.fadeout_curve,where)
        spec.nodes.append(row)
    var connections=v.get("node_connections")
    for i in range(0,connections.size(),3):
        spec.edges.append([str(connections[i]),int(connections[i+1]),str(connections[i+2])])
