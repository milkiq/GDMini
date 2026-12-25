extends SceneTree

# Observe at phase boundaries. The JS driver replays the same input cadence,
# so a 120 Hz presentation can legitimately contain no fixed step.
var main
var branch
var leaf
var rows = []
var events = []
var idle = 0
var fixed = 0

func _initialize():
    var curves = []
    for transition in 12:
        for easing in 4:
            var sample = []
            var tween = create_tween().set_trans(transition).set_ease(easing)
            tween.pause()
            tween.tween_method(func(value):sample.append(value),0.0,1.0,1.0)
            for step in range(1,17):
                tween.custom_step(1.0 / 16.0)
            tween.kill()
            curves.append(sample)
    var output = FileAccess.open("res://.godot/curves.json",FileAccess.WRITE)
    output.store_string(JSON.stringify(curves,"",true,true))
    output.close()
    main = load("res://main.tscn").instantiate()
    _static_checks()
    branch = main.get_node("Group/Nested")
    leaf = branch.get_node("Leaf")
    main.marker.connect(_record)
    for n in [branch, leaf]:
        var label = str(n.name)
        n.touched.connect(func(event):events.append([label,event]))
        n.tree_exiting.connect(func():events.append([label,"tree_exiting"]))
        n.tree_exited.connect(func():events.append([label,"tree_exited"]))
    main.tree_exiting.connect(func():events.append(["runner","tree_exiting"]))
    main.tree_exited.connect(func():events.append(["runner","tree_exited"]))
    scene_changed.connect(func():events.append(["current",str(current_scene.name),is_instance_valid(main)]))
    root.add_child(main)
    current_scene = main
    physics_frame.connect(func():fixed+=1)
    process_frame.connect(_before)

func _static_checks():
    var values = []
    for kind in 12:
        for ease in 4:
            for t in [0.0,0.25,0.5,0.75,1.0]:
                values.append(main.between(t,1.0,kind,ease))
    for t in [-1.25, -0.5, 0.0, 0.5, 1.5]:
        var v = main.offset(t)
        var c = main.tint_at(t)
        var r = main.boundary(t,-0.125,1.75,-5.0)
        values.append_array([main.between(t,0.0,5,0),main.between(t,1.0,0,2),
            main.nearest(0,-3,t),main.nearest(0,3,t),v.x,v.y,c.r,c.g,c.b,c.a,
            r.position.x,r.position.y,r.size.x,r.size.y])
    var output = FileAccess.open("res://.godot/static.json",FileAccess.WRITE)
    output.store_string(JSON.stringify(values,"",true,true))
    output.close()

func _lamps():
    var states = []
    for state in [true,false]:
        var t = main.lit(state)
        for i in 8:
            t.custom_step(0.125)
            states.append(main.get_node("Lamp").visible)
        t.kill()
    var lamps = FileAccess.open("res://.godot/lamps.json",FileAccess.WRITE)
    lamps.store_string(JSON.stringify(states))
    lamps.close()

func _record(label):
    if label == "sampled":
        events.append([label,main.value,main.point.x,main.point.y,main.tint.r,main.tint.g,main.tint.b,main.tint.a])
    else:
        events.append([label])

func _snapshot():
    var row = {"slice":idle,"steps":fixed,"delta":root.get_process_delta_time(),"events":events,
        "main":is_instance_valid(main),"branch":is_instance_valid(branch),"leaf":is_instance_valid(leaf),
        "current":str(current_scene.name) if current_scene else "","paused":is_paused()}
    fixed = 0
    events = []
    if is_instance_valid(main):
        row.calls = main.calls
        row.resumed = main.resumed
        row.tween = [main.value,main.iterations,main.point.x,main.point.y,main.tint.r,main.tint.a]
        row.process = []
        for path in [".","Group","PauseOnly","Active","Never"]:
            row.process.append(main.get_node(path).can_process())
        if is_instance_valid(leaf):
            row.process.append(leaf.can_process())
            row.child_calls = [branch.calls,leaf.calls]
        if main.idle != null:
            row.clocks = [main.idle.time_left,main.physics.time_left,main.exempt.time_left,main.scaled.get_time_left()]
    rows.append(row)

func _before():
    idle += 1
    _snapshot()
    match idle:
        1:
            _lamps()
            main.schedule()
        2:
            main.pause_world(true)
        3:
            branch.process_mode = Node.PROCESS_MODE_ALWAYS
        4:
            main.pause_world(false)
        6:
            main.measure()
        7:
            branch.pending()
            leaf.pending()
            branch.queue_free()
            branch.queue_free()
        11:
            main.transition()
        13:
            unload_current_scene()
        14:
            var output = FileAccess.open("res://.godot/observation.json", FileAccess.WRITE)
            output.store_string(JSON.stringify(rows,"",true,true))
            output.close()
            quit()
