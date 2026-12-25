extends SceneTree

func _initialize():
    run.call_deferred()

func run():
    var steps = JSON.parse_string(FileAccess.get_file_as_string("res://.godot/steps.json"))
    var main = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(main)
    current_scene = main
    for step in steps:
        if step.has("tap"):
            for pressed in [true,false]:
                var event = InputEventScreenTouch.new()
                event.pressed = pressed
                event.position = Vector2(step.tap[0],step.tap[1])
                root.push_input(event,true)
        for _i in 4: await RenderingServer.frame_post_draw
        if root.get_texture().get_image().save_png("res://.godot/"+step.name+".png") != OK:
            quit(2)
            return
    var data={"driver":RenderingServer.get_current_rendering_driver_name(),
        "method":RenderingServer.get_current_rendering_method(),"size":[root.size.x,root.size.y]}
    FileAccess.open("res://.godot/backend.json",FileAccess.WRITE).store_string(JSON.stringify(data))
    quit()
