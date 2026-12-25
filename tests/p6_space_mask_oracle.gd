extends SceneTree

func _initialize():
    run.call_deferred()

func run():
    var capture = "visual" in OS.get_cmdline_user_args()
    var game = load("res://masks.tscn").instantiate()
    root.add_child(game)
    var rows = []
    for step in 5:
        if step:
            game.advance()
        var items = []
        for node in [game.silhouette,game.both,game.flat]:
            items.append([node.get_clip_children_mode(),node.visible])
        rows.append(items)
        if capture:
            await process_frame
            await RenderingServer.frame_post_draw
            root.get_texture().get_image().save_png("res://.godot/event-%d.png" % step)
    var output = FileAccess.open("res://.godot/masks.json",FileAccess.WRITE)
    output.store_string(JSON.stringify(rows))
    output.close()
    quit()
