extends SceneTree

# Observe an ordinary shipping project, without loading a custom bootstrap
# in its game or adding test hooks to any shipped script.
func _initialize():
    call_deferred("run")

func run():
    var steps = JSON.parse_string(FileAccess.get_file_as_string("res://.godot/steps.json"))
    var visual = "--visual" in OS.get_cmdline_user_args()
    var rows = []
    var voyage = root.get_node("Voyage")
    var main = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(main)
    current_scene = main
    for step in steps.events:
        if step.has("tap"):
            for down in [true, false]:
                var ev = InputEventScreenTouch.new()
                ev.position = Vector2(step.tap[0], step.tap[1])
                ev.index = 1
                ev.pressed = down
                root.push_input(ev, true)
        var timeout = Time.get_ticks_msec() + 18000
        while not current_scene or current_scene.name != step.scene or not current_scene.is_node_ready():
            if Time.get_ticks_msec() > timeout:
                push_error("Event deadline missed " + step.name)
                quit(1)
                return
            await process_frame
        await process_frame
        if visual:
            await RenderingServer.frame_post_draw
        var screen = current_scene
        var skiff = screen.get_node("Skiff")
        rows.append({"name":step.name, "scene":str(screen.name), "hops":screen.hops,
            "stars":voyage.stars, "crossings":voyage.crossings, "beacon":screen.get_node("Beacon").visible,
            "skiff":[skiff.position.x,skiff.position.y], "tip":screen.get_node("Tip").text,
            "tiles":screen.get_node("Water").get_used_cells().size()})
        if visual:
            var image = root.get_texture().get_image()
            if image.save_png("res://.godot/" + step.name + ".png") != OK:
                quit(1)
                return
        # The dummy audio driver mixes on its own clock. Wait for the actual
        # end of the sample before the return gesture frees its owner.
        if step.name == "reef-beacon":
            var chime = screen.get_node("Chime")
            if not chime.playing:
                push_error("Missing reef cue")
                quit(1)
                return
            await chime.finished
    var result = {"events":rows,"viewport":[root.size.x,root.size.y]}
    if visual:
        result.driver = RenderingServer.get_current_rendering_driver_name()
        result.method = RenderingServer.get_current_rendering_method()
    FileAccess.open("res://.godot/islands.json", FileAccess.WRITE).store_string(JSON.stringify(result))
    quit()
