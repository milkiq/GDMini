extends SceneTree
# Loaded into a disposable copy only. Events, physics samples and draws have separate clocks.
var plan: Dictionary
var level: Node
var events := []
var steps := []
var frames := []
var tick := 0
var frame := 1
var phase := "mount"
var waiting_for_draw := false
var previous: Image
var after_event := false
var done := false

func _initialize():
    plan = JSON.parse_string(FileAccess.get_file_as_string("res://.godot/plan.json"))
    seed(int(plan.seed))
    root.content_scale_size = Vector2i(int(plan.size[0]), int(plan.size[1]))
    var native_surface = plan.get("compare",{}).get("reference","logical") == "native"
    root.content_scale_mode = Window.CONTENT_SCALE_MODE_CANVAS_ITEMS if native_surface else Window.CONTENT_SCALE_MODE_VIEWPORT
    root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_IGNORE
    var main = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(main)
    current_scene = main
    level = root if plan.get("scope", "scene") == "project" else main
    for hook in plan.signals:
        var obj = level.get_node(NodePath(hook[0]))
        var sig = obj.get(hook[1])
        var key = hook[0] + ":" + hook[1]
        if int(hook[2]) == 0:
            sig.connect(_zero.bind(key))
        elif int(hook[2]) == 1:
            sig.connect(_one.bind(key))
        else:
            sig.connect(_two.bind(key))
    physics_frame.connect(_physics)
    process_frame.connect(_idle)
    RenderingServer.frame_post_draw.connect(_drawn)
    if root.is_node_ready():
        _inputs()
    else:
        root.ready.connect(_inputs, CONNECT_ONE_SHOT)

func _zero(key):
    _event(key, [])

func _one(value, key):
    _event(key, [value])

func _two(first, second, key):
    _event(key, [first, second])

func _event(key, args):
    if done:
        return
    var values := []
    for a in args:
        values.append("@" + str(a.name) if a is Node else a)
    events.append([frame, tick, phase, key, values])

func _inputs():
    phase = "input"
    for action in plan.get("keys", []):
        if int(action.frame) == frame:
            var key := InputEventKey.new()
            key.keycode = int(action.code)
            key.physical_keycode = int(action.code)
            key.pressed = action.down
            Input.parse_input_event(key)
            Input.flush_buffered_events()
    for binding in plan.get("pads",[]):
        if int(binding[0]) != frame:
            continue
        var joy
        if binding[2] == "axis":
            joy = InputEventJoypadMotion.new()
            joy.axis = int(binding[3])
            joy.axis_value = binding[4]
        else:
            joy = InputEventJoypadButton.new()
            joy.button_index = int(binding[3])
            joy.pressed = bool(binding[4])
        joy.device = int(binding[1])
        Input.parse_input_event(joy)
        Input.flush_buffered_events()
    for i in plan.inputs:
        if int(i.frame) == frame:
            var ev := InputEventScreenTouch.new()
            ev.position = Vector2(i.logical[0], i.logical[1])
            ev.pressed = i.down
            ev.index = 1
            ev.canceled = i.get('cancel',false)
            root.push_input(ev, true)

func _sample():
    var row := {}
    for field in plan.watch:
        var q = plan.watch[field]
        var v = level.get_node_or_null(NodePath(q[0])) if is_instance_valid(level) else null
        if v != null:
            for part in q[1].split("."):
                v = v[part]
        if v == null:
            row[field] = null
        else:
            row[field] = v
    return row

func _finish_step():
    if phase == "physics":
        steps.append([frame, tick, _sample()])

func _physics():
    _finish_step()
    tick += 1
    phase = "physics"

func _idle():
    _finish_step()
    if waiting_for_draw:
        push_error("Missing previous draw")
        quit(1)
        return
    phase = "process"
    waiting_for_draw = true

func _drawn():
    if done or not waiting_for_draw:
        return
    waiting_for_draw = false
    frames.append([frame, tick, _sample()])
    var sparse = plan.get("behavior",{}).get("snapshots","") == "events"
    var milestone = sparse and not events.is_empty() and events.back()[0] == frame
    var selected = milestone or after_event or plan.capture.has(float(frame)) or plan.capture.has(frame)
    if sparse or selected:
        var image := root.get_texture().get_image()
        if image == null or image.is_empty() or (selected and image.save_png("res://.godot/frame-%04d.png" % frame) != OK):
            push_error("Cannot read back frame")
            quit(1)
            return
        if milestone and previous != null and previous.save_png("res://.godot/frame-%04d.png" % (frame-1)) != OK:
            push_error("Cannot save previous event image")
            quit(1)
            return
        if sparse:
            previous = image
            after_event = milestone
    if frame == int(plan.frames):
        done = true
        var out := FileAccess.open("res://.godot/result.json", FileAccess.WRITE)
        var meta = {
            "renderer": RenderingServer.get_current_rendering_method(),
            "driver": RenderingServer.get_current_rendering_driver_name(),
            "gpu": RenderingServer.get_video_adapter_name(),
            "physics_hz": Engine.physics_ticks_per_second,
            "version": Engine.get_version_info().hash,
            "window": [root.size.x, root.size.y]
        }
        out.store_string(JSON.stringify({"meta": meta, "events": events, "physics": steps, "frames": frames}, "", true, true))
        out.close()
        quit()
    else:
        frame += 1
        _inputs()
