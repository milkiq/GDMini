extends SceneTree

func _initialize():
    call_deferred("run")

func send(command):
    var event
    if command[0] == "key":
        event = InputEventKey.new()
        event.keycode = int(command[1])
        event.physical_keycode = int(command[1])
        event.pressed = command[2]
    elif command[0] == "button":
        event = InputEventMouseButton.new()
        event.button_index = int(command[1])
        event.pressed = command[2]
        event.position = Vector2(command[3],command[4])
    else:
        event = InputEventMouseMotion.new()
        event.position = Vector2(command[1],command[2])
        event.button_mask = MOUSE_BUTTON_MASK_RIGHT
    # The stock Input path updates global key state and dispatches to the root.
    Input.parse_input_event(event)
    Input.flush_buffered_events()

func run():
    root.size = Vector2i(400,240)
    root.notify_mouse_entered()
    Input.use_accumulated_input = false
    var game = load("res://probe.tscn").instantiate()
    root.add_child(game)
    var slices = []
    var steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    await process_frame
    for step in steps:
        for command in step.native:send(command)
        await physics_frame
        await process_frame
        var position = game.get_node("Beacon").position
        slices.append({"id":step.id,"position":[position.x,position.y],
            "key_events":game.key_events, "right_action":game.right_action,
            "secondary_held":game.secondary_held,"mouse_moves":game.mouse_moves,
            "right_presses":game.right_presses,"right_releases":game.right_releases,
            "raw_touches":game.raw_touches, "raw_moves":game.raw_moves})
    var out = FileAccess.open("res://.godot/touch.json",FileAccess.WRITE)
    out.store_string(JSON.stringify(slices))
    out.close()
    quit()
