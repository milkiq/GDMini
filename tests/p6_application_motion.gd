extends SceneTree

# The game receives screen-space button events and physical keys only.
# Observers do not call a game callback, alter its state or write a scene.
var cfg
var rows = []
var ticks = 0
var actor
var key_state = []
var entry
var advances = 0

func _initialize():
    cfg = JSON.parse_string(FileAccess.get_file_as_string("res://__motion_plan.json"))
    call_deferred("_begin")

func _begin():
    Input.use_accumulated_input = false
    # The dummy display starts at 64 x 64, even when --resolution is set.
    root.size = Vector2i(cfg.viewport[0],cfg.viewport[1])
    root.notify_mouse_entered()
    change_scene_to_packed(load(ProjectSettings.get_setting("application/run/main_scene")))
    await scene_changed
    entry = current_scene
    # Dummy audio mixes on a wall-clock thread, independently of --fixed-fps.
    # Let that thread advance normally, without altering the simulation delta.
    var epoch = Time.get_ticks_usec()
    physics_frame.connect(func():
        ticks += 1
        var target = epoch + int(1000000.0 * ticks / cfg.physics_fps)
        var delay = target - Time.get_ticks_usec()
        if delay > 0:OS.delay_usec(delay)
    )
    await _drive()

func find_node(node, query):
    if node.name == query.name and node.is_class(query.type):
        return node
    for child in node.get_children():
        var found = find_node(child,query)
        if found != null:
            return found
    return null

func ready_button(button):
    if not is_instance_valid(button) or not button.is_visible_in_tree() or not button.can_process():return false
    while button!=null and not button is BaseButton:button = button.get_parent()
    return button!=null and not button.disabled

func center(button):
    return button.get_global_transform_with_canvas() * (button.size * 0.5)

func send_mouse(button):
    var pos = center(button)
    var move = InputEventMouseMotion.new()
    move.position = pos
    root.push_input(move,true)
    for down in [true,false]:
        var click = InputEventMouseButton.new()
        click.button_index = MOUSE_BUTTON_LEFT
        click.position = pos
        click.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
        click.pressed = down
        root.push_input(click,true)

func key_event(code,pressed):
    var event = InputEventKey.new()
    event.physical_keycode = int(code)
    event.keycode = int(code)
    event.pressed = pressed
    Input.parse_input_event(event)
    Input.flush_buffered_events()

func set_keys(keys):
    for code in key_state:
        if not keys.has(code):key_event(code,false)
    for code in keys:
        if not key_state.has(code):key_event(code,true)
    key_state = keys

func pair(v):
    return [v.x,v.y]

func camera_limits(cam):
    return [cam.limit_left,cam.limit_top,cam.limit_right,cam.limit_bottom]

func mark(label,button=null):
    var row = {"id":label,"ticks":ticks,"keys":key_state}
    if button!=null:
        row.button = {"path":str(entry.get_path_to(button)),"center":pair(center(button)),"size":pair(button.size)}
    var camera = root.get_camera_2d()
    if camera!=null:
        row.camera = {"path":str(entry.get_path_to(camera)),"center":pair(camera.get_screen_center_position()),
            "position":pair(camera.global_position),"zoom":pair(camera.zoom),"limits":camera_limits(camera)}
    if is_instance_valid(actor):
        row.actor = {"path":str(entry.get_path_to(actor)),"position":pair(actor.global_position),
            "rotation":actor.global_rotation,"velocity":pair(actor.velocity),"slides":actor.get_slide_collision_count(),
            "canvas":pair(actor.get_global_transform_with_canvas().origin)}
        var shapes = []
        for child in actor.get_children():
            if child is CollisionShape2D and child.shape!=null:
                shapes.append([str(child.name),child.disabled,child.global_position.x,child.global_position.y])
        row.actor.shapes = shapes
        row.contacts = []
        for i in range(actor.get_slide_collision_count()):
            var hit = actor.get_slide_collision(i)
            row.contacts.append({"point":pair(hit.get_position()),"normal":pair(hit.get_normal()),"depth":hit.get_depth(),
                "local":str(hit.get_local_shape().name),"shape":hit.get_collider_shape_index(),
                "other":str(entry.get_path_to(hit.get_collider())),
                "travel":pair(hit.get_travel()),"remainder":pair(hit.get_remainder())})
        create_timer(0).timeout.connect(func():
            if is_instance_valid(actor) and root.get_camera_2d() != null:
                row.post_idle = {"canvas":pair(actor.get_global_transform_with_canvas().origin),
                    "camera":pair(root.get_camera_2d().get_screen_center_position()),
                    "view_origin":pair(root.canvas_transform.origin),
                    "fraction":Engine.get_physics_interpolation_fraction()}
        )
    rows.append(row)
    save("running")

func save(status):
    var result = {"status":status, "advances":advances,"events":rows, "physics_fps":Engine.physics_ticks_per_second,
        "scene":entry.scene_file_path, "display":pair(root.get_visible_rect().size)}
    var f = FileAccess.open("res://.godot/motion.json",FileAccess.WRITE)
    f.store_string(JSON.stringify(result,"",true,true))
    f.close()

func stop_probe(status):
    set_keys([])
    save(status)
    quit()

func _drive():
    while ticks<cfg.warmup_ticks:await process_frame
    var start = find_node(entry,cfg.start)
    if not ready_button(start):return stop_probe("start-button-unavailable")
    mark("menu",start)
    send_mouse(start)
    var deadline = ticks + cfg.wait_limit
    while ticks<deadline:
        await process_frame
        actor = find_node(entry,cfg.actor)
        if is_instance_valid(actor):break
    if not is_instance_valid(actor):return stop_probe("actor-timeout")
    mark("mounted")
    var tutorial = find_node(entry,cfg["continue"])
    var limited = false
    var next_advance = 0
    while ticks<deadline:
        await process_frame
        var cam = root.get_camera_2d()
        if cam!=null and not limited and camera_limits(cam)!=[-10000000,-10000000,10000000,10000000]:
            mark("limits")
            limited = true
        if ready_button(tutorial):break
        if ticks>=next_advance:
            var balloon = find_node(root,cfg.dialogue)
            if is_instance_valid(balloon) and balloon.is_visible_in_tree() and balloon.can_process():
                if advances==0:mark("dialogue",balloon)
                send_mouse(balloon)
                advances += 1
            next_advance = ticks + cfg.advance_ticks
    if not ready_button(tutorial):return stop_probe("tutorial-timeout")
    mark("tutorial",tutorial)
    send_mouse(tutorial)
    await process_frame
    if ready_button(tutorial):return stop_probe("tutorial-still-active")
    mark("playing")
    for move in cfg.moves:
        set_keys(move.keys)
        var start_tick = ticks
        var transitions = []
        while ticks - start_tick < move.ticks:
            await process_frame
            var count = actor.get_slide_collision_count()
            if transitions.is_empty() or transitions[-1][1] != count:
                transitions.append([ticks - start_tick,count])
            if move.get("contact") == "first" and count > 0:break
        mark(move.id)
        rows[-1].interval = {"duration":ticks-start_tick,"transitions":transitions}
    await process_frame
    stop_probe("complete")
