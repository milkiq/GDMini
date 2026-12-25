extends SceneTree

var board

func _initialize():
    board = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(board)
    current_scene = board
    run.call_deferred()

func capture(label, factor, linear, delta):
    for target in board.get_children():
        target.scale = factor
        target.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR if linear else CanvasItem.TEXTURE_FILTER_NEAREST
    board.position = delta
    await process_frame
    await RenderingServer.frame_post_draw
    var image = root.get_texture().get_image()
    if image.save_png("res://.godot/"+label+".png") != OK:
        push_error("failed to write "+label)

func run():
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    await capture("linear",Vector2(4.25,3.75),true,Vector2.ZERO)
    await capture("reduced",Vector2(3.25,2.5),true,Vector2.ZERO)
    await capture("subpixel",Vector2(4.25,3.75),true,Vector2(0.25,0.25))
    await capture("nearest",Vector2(4.0,4.0),false,Vector2.ZERO)
    quit()
