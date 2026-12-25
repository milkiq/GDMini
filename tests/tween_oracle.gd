extends SceneTree
var rows = []
var seen = []
var token
var node
var chip
var visual = false

func _initialize():
    call_deferred("run")

func run():
    node = load("res://stage.tscn").instantiate()
    root.add_child(node)
    token = node.motion
    chip = node.get_node("Chip")
    token.finished.connect(func():seen.append(["done",token.is_running(),token.is_valid()]))
    token.loop_finished.connect(func(i):seen.append(["loop",i]))
    token.step_finished.connect(func(i):seen.append(["step",i]))
    var actions = JSON.parse_string(OS.get_cmdline_user_args()[0])
    visual = OS.get_cmdline_user_args().size()>1
    await record("ready",null)
    for event in actions:
        var value = null
        match event[0]:
            "step":value=token.custom_step(event[1])
            "scale":token.set_speed_scale(event[1])
        await record(event[0],value)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()

func record(label,ret):
    rows.append({
        "label":label,"ok":ret,"time":token.get_total_elapsed_time(),"running":token.is_running(),
        "valid":token.is_valid(),"left":token.get_loops_left(),"events":seen.duplicate(),
        "counts":[node.marks,node.steps,node.loops,node.endings],"position":[chip.position.x,chip.position.y],
        "tint":[chip.modulate.r,chip.modulate.g,chip.modulate.b,chip.modulate.a]
    })
    seen.clear()
    if visual:
        await RenderingServer.frame_post_draw
        var key = "%03d" % (rows.size()-1)
        if root.get_texture().get_image().save_png("res://.godot/event-"+key+".png") != OK:
            quit(1)
