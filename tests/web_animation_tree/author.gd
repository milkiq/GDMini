extends SceneTree

# Author shared embedded resources in 4.8, then run the same game script on both sides.
func _initialize():
    run.call_deferred()

func leaf(clip: StringName) -> AnimationNodeAnimation:
    var n := AnimationNodeAnimation.new()
    n.animation = clip
    return n

func edge(sm: AnimationNodeStateMachine, src: String, dst: String, mode: int, fade: float,
        auto := false, condition := "", reset := true, priority := 1):
    var e := AnimationNodeStateMachineTransition.new()
    e.switch_mode = mode
    e.xfade_time = fade
    e.advance_mode = 2 if auto else 1
    e.advance_condition = condition
    e.reset = reset
    e.priority = priority
    sm.add_transition(src, dst, e)
    return e

func fade_curve() -> Curve:
    var curve := Curve.new()
    curve.add_point(Vector2.ZERO)
    curve.add_point(Vector2(0.5, 0.125))
    curve.add_point(Vector2.ONE)
    return curve

func shot_tree() -> AnimationNodeBlendTree:
    var graph := AnimationNodeBlendTree.new()
    var shot := AnimationNodeOneShot.new()
    shot.fadein_time = 0.375
    shot.fadeout_time = 0.375
    shot.fadein_curve = fade_curve()
    shot.fadeout_curve = shot.fadein_curve
    shot.autorestart = true
    shot.autorestart_delay = 0.125
    shot.autorestart_random_delay = 0.3125
    graph.add_node("Base", leaf("idle"))
    graph.add_node("Effect", leaf("slow"))
    graph.add_node("Once", shot)
    graph.connect_node("Once", 0, "Base")
    graph.connect_node("Once", 1, "Effect")
    graph.connect_node("output", 0, "Once")
    return graph

func machine():
    var speed := AnimationNodeBlendSpace1D.new()
    speed.min_space = -5
    speed.max_space = 3
    speed.snap = 0.25
    speed.value_label = "speed"
    speed.sync_mode = AnimationNodeBlendSpace1D.SYNC_MODE_INDEPENDENT
    speed.add_blend_point(leaf("fast"), 1, -1, "Fast")
    speed.add_blend_point(leaf("slow"), -1, -1, "Slow")
    var direction := AnimationNodeBlendSpace2D.new()
    direction.min_space = Vector2(-4, -9)
    direction.max_space = Vector2(7, 6)
    direction.snap = Vector2(0.25, 0.125)
    direction.x_label = "east"
    direction.y_label = "north"
    direction.add_blend_point(leaf("idle"), Vector2.ZERO, -1, "Center")
    direction.add_blend_point(leaf("slow"), Vector2.RIGHT, -1, "East")
    direction.add_blend_point(leaf("fast"), Vector2.DOWN, -1, "South")
    var sm := AnimationNodeStateMachine.new()
    sm.set_graph_offset(Vector2(-49, 28))
    sm.add_node("Idle", leaf("idle"), Vector2(0, 50))
    sm.add_node("Move", speed, Vector2(100, 50))
    sm.add_node("Turn", direction, Vector2(200, 50))
    sm.add_node("Rest", leaf("rest"), Vector2(300, 50))
    edge(sm, "Start", "Idle", 0, 0, true)
    edge(sm, "Idle", "Move", 0, 0.25, true, "run").xfade_curve = fade_curve()
    edge(sm, "Idle", "Turn", 0, 0, true, "turn", true, 3)
    edge(sm, "Move", "Turn", 1, 0, false, "", false)
    edge(sm, "Turn", "Rest", 2, 0.125)
    edge(sm, "Rest", "End", 2, 0, true, "finish")
    edge(sm, "Rest", "Idle", 0, 0).advance_mode = 0
    return sm

func layers(sm):
    var graph := AnimationNodeBlendTree.new()
    var switcher := AnimationNodeTransition.new()
    switcher.input_count = 2
    switcher.set_input_name(0, "Base")
    switcher.set_input_name(1, "Alt")
    switcher.set_input_as_auto_advance(1, true)
    switcher.allow_transition_to_self = true
    switcher.xfade_time = 0.25
    switcher.xfade_curve = fade_curve()
    graph.add_node("Machine", sm)
    graph.add_node("Alt", leaf("fast"))
    graph.add_node("Offset", leaf("slow"))
    graph.add_node("Subtract", AnimationNodeSub2.new())
    graph.add_node("Seek", AnimationNodeTimeSeek.new())
    graph.add_node("Choice", switcher)
    graph.connect_node("Subtract", 0, "Alt")
    graph.connect_node("Subtract", 1, "Offset")
    graph.connect_node("Seek", 0, "Subtract")
    graph.connect_node("Choice", 0, "Machine")
    graph.connect_node("Choice", 1, "Seek")
    graph.connect_node("output", 0, "Choice")
    graph.graph_offset = Vector2(-38, 17)
    return graph

func attach(stage, child, key):
    child.name = key
    stage.add_child(child)
    child.owner = stage

func make_tree(stage, key, graph):
    var tree := AnimationTree.new()
    tree.anim_player = ^"../Player"
    tree.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    tree.tree_root = graph
    tree.active = true
    attach(stage, tree, key)
    return tree

func controller(stage):
    var clip := Animation.new()
    var pos := clip.add_track(Animation.TYPE_VALUE)
    clip.track_set_path(pos, ^"Other:parameters/Turn/blend_position")
    clip.track_insert_key(pos, 0.0, Vector2.ZERO)
    clip.track_insert_key(pos, 1.0, Vector2(1.0, 0.5))
    var condition := clip.add_track(Animation.TYPE_VALUE)
    clip.track_set_path(condition, ^"Other:parameters/conditions/run")
    clip.value_track_set_update_mode(condition, Animation.UPDATE_DISCRETE)
    clip.track_insert_key(condition, 0.0, false)
    clip.track_insert_key(condition, 0.5, true)
    var library := AnimationLibrary.new()
    library.add_animation("drive", clip)
    var player := AnimationPlayer.new()
    player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    player.add_animation_library("", library)
    attach(stage, player, "ControlPlayer")

func run():
    var stage := Node2D.new()
    stage.name = "Stage"
    stage.set_script(load("res://stage.gd"))
    attach(stage, Node2D.new(), "Actor")
    var player := AnimationPlayer.new()
    player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    var library := AnimationLibrary.new()
    for entry in [["RESET", 5.0, 1.0], ["idle", 10.0, 1.0], ["slow", 30.0, 1.0],
            ["fast", 90.0, 1.5], ["rest", 160.0, 0.5]]:
        var clip := Animation.new()
        clip.length = entry[2]
        var i := clip.add_track(Animation.TYPE_VALUE)
        clip.track_set_path(i, ^"Actor:position")
        clip.track_insert_key(i, 0, Vector2(entry[1], 0))
        if entry[0] != "RESET":
            clip.track_insert_key(i, clip.length, Vector2(entry[1] + 8 * clip.length, 20 * clip.length))
        library.add_animation(entry[0], clip)
    player.add_animation_library("", library)
    attach(stage, player, "Player")
    var sm = machine()
    var tree = make_tree(stage, "Tree", sm)
    tree["parameters/Move/blend_position"] = 0.25
    tree["parameters/Turn/blend_position"] = Vector2(0.25, 0.5)
    tree["parameters/conditions/finish"] = true
    make_tree(stage, "Other", sm)
    controller(stage)
    var mix = make_tree(stage, "Mix", layers(sm))
    mix["parameters/Subtract/sub_amount"] = 0.5
    var clip = AnimationNodeBlendSpace1D.new()
    clip.blend_mode = AnimationNodeBlendSpace1D.BLEND_MODE_DISCRETE_CARRY
    clip.add_blend_point(leaf("slow"), -1, -1, "A")
    clip.add_blend_point(leaf("fast"), 1, -1, "B")
    make_tree(stage, "Carry", clip)
    var cut := leaf("slow")
    cut.use_custom_timeline = true
    cut.stretch_time_scale = false
    cut.timeline_length = 0.625
    cut.start_offset = 0.25
    make_tree(stage, "Cut", cut)
    make_tree(stage, "OnceTree", shot_tree())
    var stretch := leaf("fast")
    stretch.use_custom_timeline = true
    stretch.timeline_length = 0.75
    stretch.start_offset = 0.125
    stretch.loop_mode = Animation.LOOP_LINEAR
    stretch.play_mode = AnimationNodeAnimation.PLAY_MODE_BACKWARD
    make_tree(stage, "Stretch", stretch)
    var bounce := leaf("slow")
    bounce.use_custom_timeline = true
    bounce.timeline_length = 1.25
    bounce.loop_mode = Animation.LOOP_PINGPONG
    bounce.stretch_time_scale = false
    bounce.start_offset = -0.125
    make_tree(stage, "Bounce", bounce)
    var packed := PackedScene.new()
    packed.pack(stage)
    ResourceSaver.save(packed, "res://main.tscn")
    await process_frame # Flush the native deferred auto-triangulation.
    root.add_child(stage)
    var file := FileAccess.open("res://native.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(stage.run()))
    file.close()
    quit()
