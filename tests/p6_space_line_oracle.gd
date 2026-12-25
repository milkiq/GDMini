extends SceneTree

func _initialize():
    run.call_deferred()

func observe(node: Line2D):
    var points = []
    for i in node.get_point_count():
        var p = node.get_point_position(i)
        points.append([p.x,p.y])
    var copy = node.get_points()
    copy.clear()
    return {"name":str(node.name),"points":points,"count":node.get_point_count(),
        "width":node.get_width(),"visible":node.visible,"closed":node.is_closed(),
        "texture_mode":node.get_texture_mode(),"joint":node.get_joint_mode(),
        "caps":[node.get_begin_cap_mode(),node.get_end_cap_mode()],
        "sharp":node.get_sharp_limit(),"precision":node.get_round_precision()}

func run():
    var capture = "visual" in OS.get_cmdline_user_args()
    var game = load("res://lines.tscn").instantiate()
    root.add_child(game)
    var rows = []
    for step in 5:
        if step:
            game.advance()
        var items = []
        for child in game.get_children():
            items.append(observe(child))
        items.append([game.ordered.is_y_sort_enabled(),game.nested.is_y_sort_enabled(),game.group.y_sort_enabled])
        rows.append(items)
        if capture:
            await process_frame
            await RenderingServer.frame_post_draw
            var image = root.get_texture().get_image()
            image.save_png("res://.godot/event-%d.png" % step)
    var output = FileAccess.open("res://.godot/lines.json",FileAccess.WRITE)
    output.store_string(JSON.stringify(rows,"",true,true))
    output.close()
    quit()
