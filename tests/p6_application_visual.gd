extends "res://__motion.gd"

# Same real pointer events as the motion oracle, with a graphical viewport.
# Record application transitions, independent of the display refresh rate.
var images = []

func has_notice(node):
    if node is Sprite2D and node.name == &"Label" and node.is_visible_in_tree():
        if node.texture and node.texture.resource_path.ends_with("/警觉感叹号.png"):
            return true
    for child in node.get_children():
        if has_notice(child):
            return true
    return false

func capture_image(label):
    await RenderingServer.frame_post_draw
    var image = root.get_texture().get_image()
    if image.save_png("res://.godot/probe-" + label + ".png") != OK:
        push_error("Image capture failed")
        quit(8)
        return
    images.append({"name":label,"window":[image.get_width(),image.get_height()],
        "scene":entry.scene_file_path,"tick":Engine.get_physics_frames(),"advances":advances})
    var file = FileAccess.open("res://.godot/images.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(images,"",true,true))

func _begin():
    Input.use_accumulated_input = false
    root.notify_mouse_entered()
    change_scene_to_packed(load(ProjectSettings.get_setting("application/run/main_scene")))
    await scene_changed
    entry = current_scene
    var start_button = find_node(entry,cfg.start)
    await create_timer(0.35).timeout
    if not ready_button(start_button):return stop_probe("no-start-button")
    await capture_image("menu")
    send_mouse(start_button)
    var deadline = Time.get_ticks_msec()+50000
    var tutorial = find_node(entry,cfg["continue"])
    while Time.get_ticks_msec()<deadline:
        await process_frame
        if ready_button(tutorial):break
        var balloon = find_node(root,cfg.dialogue)
        if is_instance_valid(balloon) and balloon.is_visible_in_tree() and balloon.can_process():
            if advances==0:
                await create_timer(0.32).timeout
                await capture_image("dialogue")
            if is_instance_valid(balloon):
                send_mouse(balloon)
                advances+=1
            await create_timer(0.30).timeout
    if not ready_button(tutorial):return stop_probe("no-tutorial")
    await create_timer(0.10).timeout
    await capture_image("tutorial")
    send_mouse(tutorial)
    await create_timer(0.65).timeout
    if ready_button(tutorial):return stop_probe("tutorial-still-active")
    await capture_image("playing")
    if has_notice(entry):return stop_probe("notice-before-shot")
    # The game queries the desktop mouse directly. Orient the off-screen
    # reference window along the input ray, leaving the system mouse untouched.
    # A large distance makes ordinary pointer motion negligible for the aim.
    root.position = DisplayServer.mouse_get_position() - Vector2i(25480,-1890)
    await process_frame
    for down in [true,false]:
        if not down:
            await create_timer(0.64).timeout
        var shot = InputEventMouseButton.new()
        shot.button_index = MOUSE_BUTTON_LEFT
        shot.position = Vector2(1460,492)
        shot.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
        shot.pressed = down
        root.push_input(shot,true)
        await process_frame
    await create_timer(0.16).timeout
    await capture_image("shot")
    var until = Time.get_ticks_msec()+6000
    while not has_notice(entry) and Time.get_ticks_msec()<until:
        await process_frame
    if not has_notice(entry):return stop_probe("no-enemy-notice")
    await create_timer(0.09).timeout
    await capture_image("notice")
    # The stock project removes old UI children without freeing them. Preserve
    # the observation, then dispose only detached leaf textures after the last
    # screenshot so the graphical reference process can shut down cleanly.
    var detached := 0
    for id in Node.get_orphan_node_ids():
        var node = instance_from_id(id)
        if node is TextureRect and node.get_parent()==null and node.get_child_count()==0:
            node.queue_free()
            detached+=1
    print("STOCK_DETACHED_TEXTURE_RECTS ",detached)
    await process_frame
    await process_frame
    quit()
