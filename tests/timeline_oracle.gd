extends SceneTree
var logbook = []
var events = []
var host
var clock
var actions
var visual = false

func snapshot():
    if visual:
        await RenderingServer.frame_post_draw
        var key = "%03d" % (logbook.size()-1)
        if root.get_texture().get_image().save_png("res://.godot/event-"+key+".png") != OK:
            quit(1)

func _initialize():
    call_deferred("run")

func run():
    host = load("res://panel.tscn").instantiate()
    clock = host.get_node("Clock")
    clock.animation_changed.connect(func(a,b):events.append(["changed",str(a),str(b)]))
    clock.animation_finished.connect(func(a):events.append(["finished",str(a),clock.is_playing()]))
    clock.animation_started.connect(func(a):events.append(["started",str(a),clock.is_playing()]))
    clock.current_animation_changed.connect(func(a):events.append(["assigned",str(a)]))
    root.add_child(host)
    actions = JSON.parse_string(OS.get_cmdline_user_args()[0])
    visual = OS.get_cmdline_user_args().size()>1
    capture("ready")
    await snapshot()
    for action in actions:
        match action[0]:
            "reverse":host.reverse()
            "jump":host.jump(action[1])
            "pause":clock.pause()
            "resume":clock.play()
            "play":clock.play(action[1])
            "queue":clock.queue(action[1])
            "stop":clock.stop(action[1])
            "advance":clock.advance(action[1])
            "scale":clock.speed_scale=action[1]
        capture(action[0])
        await snapshot()
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(logbook,"",true,true))
    quit()

func capture(label):
    var card = host.get_node("Card")
    logbook.append({
        "label":label,"events":events.duplicate(),"active":clock.is_playing(),
        "current":str(clock.current_animation),"assigned":str(clock.assigned_animation),
        "speed":clock.get_playing_speed(),"time":null if label=="stop" else clock.current_animation_position,
        "length":null if label=="stop" else clock.current_animation_length,"queue":Array(clock.get_queue()),
        "visible":host.get_node("Badge").visible,"position":[card.position.x,card.position.y],
        "tint":[card.modulate.r,card.modulate.g,card.modulate.b,card.modulate.a],
        "script":[host.starts,host.finishes,host.transitions]
    })
    events.clear()
