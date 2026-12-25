extends SceneTree
# No reimplementation of particle motion here. Move the native system by
# explicit elapsed-time requests, then observe after the next presentation.
var group
var burst
var trail
var events = {}
var done = [0,0]

func _initialize():
    group = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(group)
    current_scene = group
    burst = group.get_node("Burst")
    trail = group.get_node("Trail")
    burst.finished.connect(func(): done[0]+=1)
    trail.finished.connect(func(): done[1]+=1)
    run.call_deferred()

func observe(label):
    await process_frame
    await RenderingServer.frame_post_draw
    if root.get_texture().get_image().save_png("res://.godot/"+label+".png") != OK:
        push_error("cannot capture "+label)
    events[label] = [burst.emitting_now(),trail.emitting,burst.seed,trail.seed,done.duplicate()]

func advance(seconds):
    burst.progress(seconds)
    trail.request_particles_process(seconds)

func run():
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    await observe("idle")
    burst.fire()
    trail.emitting = true
    advance(0.125)
    await observe("start")
    advance(0.125)
    await observe("flight")
    group.position = Vector2(8,-8)
    await observe("move")
    advance(0.25)
    await observe("lifetime")
    advance(0.03125)
    await observe("cycle")
    trail.request_particles_process(0,0.5)
    await observe("drain")
    group.position = Vector2.ZERO
    burst.fire()
    trail.restart(true)
    advance(0.125)
    await observe("repeat")
    burst.choose_seed(912345)
    burst.progress(0.125)
    await observe("new_seed")
    burst.emitting = false
    trail.emitting = false
    burst.drain(0.75)
    trail.request_particles_process(0,0.75)
    await observe("stopped")
    burst.one_shot = false
    burst.fire()
    burst.progress(0.625)
    await observe("loop")
    burst.one_shot = true
    burst.speed_scale = 1.0
    burst.fire()
    await burst.finished
    await observe("natural")
    burst.speed_scale = 0.0
    burst.amount = 1
    burst.position = Vector2(14.5, 15.5)
    # Isolate coverage from ambiguous texture samples exactly on a texel
    # boundary. The independent phase diagnostic keeps the 6x4 color case.
    var original = burst.texture
    burst.texture = group.get_node("Marker").texture
    burst.initial_velocity_max = 0
    burst.gravity = Vector2.ZERO
    burst.fire()
    burst.progress(0.0625)
    await observe("half")
    burst.texture = original
    # Keep the two stochastic golden samples clear of hardware-dependent
    # half-centre ties. The phase chart exercises those ties separately.
    burst.position = Vector2(64.125, 75.125)
    burst.amount = 11
    burst.initial_velocity_min = 42
    burst.initial_velocity_max = 105
    burst.explosiveness = 0.25
    burst.randomness = 0.25
    burst.lifetime_randomness = 0.375
    burst.draw_order = CPUParticles2D.DRAW_ORDER_LIFETIME
    burst.fract_delta = false
    burst.preprocess = 0.125
    burst.fire()
    burst.progress(0.125)
    await observe("warmup")
    burst.progress(0.1875)
    await observe("stagger")
    var file = FileAccess.open("res://.godot/observations.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(events))
    file.close()
    quit()
