extends SceneTree

var main
var strip
var events = []
var rows = []
var steps = []
var index = -1

func _initialize():
    steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    main = load("res://panel.tscn").instantiate()
    root.add_child(main)
    strip = main.get_node("Strip")
    _watch(strip)
    _watch(main.get_node("Orb"))
    Input.use_accumulated_input = false
    root.notify_mouse_entered()
    physics_frame.connect(_before)

func _watch(node):
    var label = str(node.name)
    node.mouse_entered.connect(func():events.append([label,"enter"]))
    node.mouse_exited.connect(func():events.append([label,"exit"]))
    node.mouse_shape_entered.connect(func(i):events.append([label,"enter-shape",i]))
    node.mouse_shape_exited.connect(func(i):events.append([label,"exit-shape",i]))
    node.input_event.connect(func(view,event,i):events.append([label,"hit",i,view==root,event.get_class(),event.position.x,event.position.y]))

func _send(s):
    var e
    if s.has("touch"):
        e = InputEventScreenTouch.new()
        e.index = int(s.touch[2])
        e.position = Vector2(s.touch[0],s.touch[1])
        e.pressed = s.touch[3]
    elif s.has("drag"):
        e = InputEventScreenDrag.new()
        e.index = int(s.drag[2])
        e.position = Vector2(s.drag[0],s.drag[1])
        e.relative = Vector2(s.drag[3],s.drag[4])
    elif s.has("move"):
        e = InputEventMouseMotion.new()
        e.position = Vector2(s.move[0],s.move[1])
        e.global_position = e.position
    elif s.has("mouse"):
        e = InputEventMouseButton.new()
        e.position = Vector2(s.mouse[0],s.mouse[1])
        e.global_position = e.position
        e.button_index = MOUSE_BUTTON_LEFT
        e.pressed = s.mouse[2]
        e.button_mask = MOUSE_BUTTON_MASK_LEFT if e.pressed else 0
    elif s.has("key"):
        e = InputEventKey.new()
        e.physical_keycode = int(s.key[0])
        e.keycode = int(s.key[1])
        e.pressed = s.key[2]
        e.echo = s.get("echo",false)
        e.shift_pressed = s.get("shift",false)
    if e:
        Input.parse_input_event(e)
        Input.flush_buffered_events()

func _before():
    index += 1
    if index >= steps.size():
        return
    var s = steps[index]
    if s.has("layer"):
        strip.set_collision_layer(int(s.layer))
    if s.has("pickable"):
        strip.set_pickable(s.pickable)
    if s.has("panel"):
        main.get_node("UI/Block").visible = s.panel
    if s.has("claimed"):
        main.claimed = s.claimed
    if s.has("consume"):
        main.consume = s.consume
    if s.has("listen"):
        main.set_process_unhandled_input(s.listen)
    if s.has("pause"):
        paused = s.pause
    _send(s)
    # A desktop viewport passively polls the OS cursor even when our
    # offscreen window is not under it. Supply that input explicitly.
    if s.has("cursor"):
        _send({"move":s.cursor})
    create_timer(0.0,true,true).timeout.connect(_after)

func _after():
    rows.append({"id":steps[index].id,"events":events,"clicks":main.clicks,"touches":main.touches,
        "unhandled":main.unhandled,"listen":main.is_processing_unhandled_input(),
        "keys":[main.presses,main.repeated,main.exact,main.releases,main.echo_events,main.key_calls],
        "pointer_actions":[main.pointer_actions,main.all_clicks],
        "shape":main.last_shape,"held":main.held(),"logical":main.logical(),"accept":main.accept(),"down":main.mouse_down()})
    events = []
    if index == steps.size()-1:
        var out = FileAccess.open("res://.godot/input.json",FileAccess.WRITE)
        out.store_string(JSON.stringify(rows,"",true,true))
        out.close()
        quit()
