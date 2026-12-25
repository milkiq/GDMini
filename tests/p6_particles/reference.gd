extends SceneTree

var scene

func _initialize():
    root.size = Vector2i(160,112)
    scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    run.call_deferred()

func run():
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    for emitter in scene.get_children():
        emitter.restart(true)
    for step in [["born",0.0625],["grow",0.25],["turn",0.25],["wrap",0.3125],["expire",0.25]]:
        for emitter in scene.get_children():
            emitter.request_particles_process(step[1])
        await process_frame
        await RenderingServer.frame_post_draw
        var result=root.get_texture().get_image().save_png("res://.godot/"+step[0]+".png")
        if result != OK:
            push_error("failed to capture "+step[0])
    quit()
