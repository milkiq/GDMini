extends RefCounted
# SceneState stores per-instance values on the tree; the graph Resource is shared.
func accepts(v):
    return v is AnimationNodeBlendTree

func property(reader,item,key,v,loc):
    if not key.begins_with("parameters/") or reader.effective_node_type(item,loc)!="AnimationTree":
        return false
    var slot=key.get_file()
    # These are generated outputs or transient internal state, never author input.
    if slot in ["active","internal_active"]:
        return true
    if slot=="observer" and v==null:
        return true
    if typeof(v)==TYPE_BOOL and slot in ["blend_amount","add_amount","scale"]:
        v=float(v)
    if typeof(v) not in [TYPE_FLOAT,TYPE_INT]:
        reader.problem(loc,"numeric AnimationTree input expected for "+key)
        return true
    for pair in item.props:
        if pair[0]=="gdmini_parameters":
            pair[1].v[key]=v
            return true
    item.props.append(["gdmini_parameters",{"k":"Data","v":{key:v}}])
    return true

func encode(reader,v,loc):
    var path=v.resource_path
    if v.get_script()!=null or v.resource_local_to_scene or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc,"expected shared native AnimationNodeBlendTree")
        return null
    var ref={"k":"AnimationNodeBlendTree","path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var spec={"kind":"AnimationNodeBlendTree","dependencies":[],"nodes":[],"edges":[]}
    reader.catalog[path]=spec
    for name in v.get_node_list():
        if name==&"output":
            continue
        var node=v.get_node(name)
        var where=loc+"."+str(name)
        var row={"name":str(name),"kind":node.get_class().trim_prefix("AnimationNode")}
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
            row.clip=str(node.animation)
            if node.play_mode==AnimationNodeAnimation.PLAY_MODE_BACKWARD:
                row.backward=true
            if node.advance_on_start:
                row.advance=true
            if node.use_custom_timeline:
                reader.problem(where,"AnimationNodeAnimation custom timeline")
        if node is AnimationNodeOneShot:
            row.fadeIn=node.fadein_time
            row.fadeOut=node.fadeout_time
            row.add=node.mix_mode==AnimationNodeOneShot.MIX_MODE_ADD
            row.breakLoop=node.break_loop_at_end
            row.abortOnReset=node.abort_on_reset
            if node.autorestart:
                row.restart=node.autorestart_delay
                if node.autorestart_random_delay!=0:
                    reader.problem(where,"randomized AnimationNodeOneShot autorestart")
            if node.fadein_curve!=null or node.fadeout_curve!=null:
                reader.problem(where,"AnimationNodeOneShot custom fade curves")
        spec.nodes.append(row)
    var connections=v.get("node_connections")
    for i in range(0,connections.size(),3):
        spec.edges.append([str(connections[i]),int(connections[i+1]),str(connections[i+2])])
    return ref
