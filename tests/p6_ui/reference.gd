extends SceneTree

func _initialize():
    call_deferred("observe")

func observe():
    var scene = load("res://view.tscn").instantiate()
    root.size = Vector2i(320, 180)
    root.add_child(scene)
    current_scene = scene
    await process_frame
    await process_frame
    var results = {}
    for path in ["Card", "Card/Copy", "Tap", "Heading", "Words"]:
        var node = scene.get_node(path)
        var m = node.get_minimum_size()
        results[path] = [node.position.x, node.position.y, node.size.x, node.size.y, m.x, m.y]
    var copy = scene.get_node("Card/Copy")
    results["text"] = [copy.get_parsed_text(), copy.get_total_character_count(), copy.get_line_count(), copy.get_content_height()]
    var clicks = []
    scene.get_node("Tap").pressed.connect(func(): clicks.append(true))
    for x in [16, 56]:
        for press in [true, false]:
            var touch = InputEventScreenTouch.new()
            touch.index = 1
            touch.position = Vector2(x, 85)
            touch.pressed = press
            root.push_input(touch, true)
            await process_frame
    results["clicks"] = clicks.size()
    var mouse = []
    var tap = scene.get_node("Tap")
    tap.mouse_entered.connect(func(): mouse.append("in"))
    tap.mouse_exited.connect(func(): mouse.append("out"))
    tap.button_down.connect(func(): mouse.append("down"))
    tap.button_up.connect(func(): mouse.append("up"))
    tap.pressed.connect(func(): mouse.append("press"))
    for x in [16,17,56]:
        var move = InputEventMouseMotion.new()
        move.position = Vector2(x,85)
        move.global_position = move.position
        root.push_input(move,true)
        await process_frame
        if x == 17:
            for down in [true,false]:
                var event = InputEventMouseButton.new()
                event.button_index = MOUSE_BUTTON_LEFT
                event.pressed = down
                event.position = move.position
                event.global_position = move.position
                root.push_input(event,true)
                await process_frame
    results["mouse"] = mouse
    var f = FileAccess.open("res://native.json", FileAccess.WRITE)
    f.store_string(JSON.stringify(results))
    f.close()
    quit()
