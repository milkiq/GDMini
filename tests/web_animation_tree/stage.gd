extends Node2D

var events := []
var rows := []
var changes := []

func on_graph_change():
    changes.append("tree")

func on_link_update(_id: int):
    changes.append("updated")

func on_changed(name: StringName):
    changes.append("child/" + String(name))

func on_renamed(_id: int, old_name: String, new_name: String):
    changes.append("rename/" + old_name + "/" + new_name)

func on_removed(_id: int, old_name: String):
    changes.append("remove/" + old_name)

func entered_state(state: StringName):
    events.append("+" + String(state))

func left_state(state: StringName):
    events.append("-" + String(state))

func sample(label: String, dt: float):
    $Tree.advance(dt)
    var pb: AnimationNodeStateMachinePlayback = $Tree["parameters/playback"]
    rows.append([label, pb.is_playing(), pb.get_current_node(), pb.get_current_play_position(),
        pb.get_current_length(), pb.get_fading_from_node(), pb.get_fading_from_play_position(),
        pb.get_fading_from_length(), pb.get_fading_position(), pb.get_fading_length(), pb.get_travel_path(),
        $Actor.position.x, $Actor.position.y, events.duplicate()])

func blend(dt: float):
    $Mix.advance(dt)
    var pb: AnimationNodeStateMachinePlayback = $Mix.get("parameters/Machine/playback")
    rows.append(["mix", $Mix.get("parameters/Choice/current_state"), $Mix["parameters/Choice/current_index"],
        $Mix["parameters/Choice/transition_request"], $Mix["parameters/Seek/seek_request"],
        pb.get_current_node(), $Actor.position.x, $Actor.position.y])

func scripted_graph():
    var slow := AnimationNodeAnimation.new()
    slow.set_animation(&"slow")
    var fast := AnimationNodeAnimation.new()
    fast.animation = &"fast"
    var mix := AnimationNodeBlendSpace1D.new()
    mix.add_blend_point(slow, -1.0, -1, "Walk")
    mix.add_blend_point(fast, 1.0, -1, "Run")
    mix.sync_mode = AnimationNodeBlendSpace1D.SYNC_MODE_CYCLIC_MUTABLE
    var sm := AnimationNodeStateMachine.new()
    sm.add_node("A", mix)
    sm.add_node("B", fast)
    var change := AnimationNodeStateMachineTransition.new()
    change.advance_mode = AnimationNodeStateMachineTransition.ADVANCE_MODE_AUTO
    change.advance_condition = &"dash"
    sm.add_transition("A", "B", change)
    var tree := AnimationTree.new()
    tree.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    tree.anim_player = ^"../Player"
    tree.tree_root = sm
    add_child(tree)
    var pb: AnimationNodeStateMachinePlayback = tree.get("parameters/playback")
    pb.start(&"A")
    tree.advance(0.0)
    tree.advance(0.25)
    rows.append(["cycle", pb.get_current_node(), pb.get_current_play_position(), $Actor.position.x, $Actor.position.y])
    tree.set("parameters/conditions/dash", true)
    tree.advance(0.125)
    rows.append(["condition", pb.get_current_node(), $Actor.position.x, $Actor.position.y])
    tree.advance(0.125)
    rows.append(["after", pb.get_current_node(), $Actor.position.x, $Actor.position.y])
    var graph := AnimationNodeBlendTree.new()
    graph.add_node("Slow", slow)
    graph.add_node("Fast", fast)
    graph.add_node("Shift", AnimationNodeBlend2.new())
    graph.add_node("Once", AnimationNodeOneShot.new())
    graph.add_node("Shot", fast)
    graph.connect_node("Shift", 0, "Slow")
    graph.connect_node("Shift", 1, "Fast")
    graph.connect_node("Once", 0, "Shift")
    graph.connect_node("Once", 1, "Shot")
    graph.connect_node("output", 0, "Once")
    tree.tree_root = graph
    tree["parameters/Shift/blend_amount"] = 0.25
    tree.advance(0.0)
    tree.advance(0.25)
    rows.append(["blend", graph.get_node("Fast") == fast, graph.get_node("Shift").get_input_name(1),
        $Actor.position.x, $Actor.position.y])
    tree["parameters/Once/request"] = AnimationNodeOneShot.ONE_SHOT_REQUEST_FIRE
    tree.advance(0.125)
    rows.append(["shot", tree["parameters/Once/request"], tree["parameters/Once/active"], $Actor.position.x])
    remove_child(tree)
    tree.free()

func edit_graph():
    var saved := $Mix.tree_root as AnimationNodeBlendTree
    rows.append(["offset", saved.graph_offset.x, saved.graph_offset.y])
    var graph := AnimationNodeBlendTree.new()
    var run := AnimationNodeAnimation.new()
    run.animation = "slow"
    var fast := AnimationNodeAnimation.new()
    fast.animation = "fast"
    graph.tree_changed.connect(on_graph_change)
    graph.node_updated.connect(on_link_update)
    graph.node_changed.connect(on_changed)
    graph.animation_node_renamed.connect(on_renamed)
    graph.animation_node_removed.connect(on_removed)
    graph.add_node("Run", run)
    graph.add_node("Fast", fast)
    graph.add_node("Speed", AnimationNodeTimeScale.new())
    graph.set_graph_offset(Vector2(11, -15))
    graph.set_node_position("Speed", Vector2(-12, 41))
    graph.connect_node("Speed", 0, "Run")
    graph.connect_node("output", 0, "Speed")
    var tree := AnimationTree.new()
    tree.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    tree.anim_player = ^"../Player"
    tree.tree_root = graph
    add_child(tree)
    tree["parameters/Speed/scale"] = 0.5
    tree.advance(0.0)
    tree.advance(0.25)
    rows.append(["edit_before", $Actor.position.x, $Actor.position.y])
    run.emit_changed()
    graph.rename_node("Run", "Walk")
    run.emit_changed()
    graph.rename_node("Speed", "Tempo")
    var pos := graph.get_node_position("Tempo")
    var offset := graph.get_graph_offset()
    tree.advance(0.25)
    rows.append(["rename", graph.has_node("Run"), graph.get_node("Walk") == run, pos.x, pos.y,
        offset.x, offset.y, tree.get("parameters/Tempo/scale"), $Actor.position.x, $Actor.position.y])
    graph.remove_node("Walk")
    run.emit_changed()
    graph.connect_node("Tempo", 0, "Fast")
    tree.advance(0.25)
    rows.append(["rewire", graph.has_node("Walk"), $Actor.position.x, $Actor.position.y])
    graph.disconnect_node("Tempo", 0)
    graph.remove_node("Fast")
    rows.append(["changes", changes.duplicate()])
    changes.clear()
    var action := AnimationNodeTransition.new()
    graph.add_node("Action", action)
    action.input_count = 2
    action.set_input_name(1, "Swim")
    action.set_input_reset(1, false)
    var added := action.add_input("Dive")
    action.remove_input(0)
    rows.append(["ports", added, action.get_input_count(), action.get_input_name(0),
        action.is_input_reset(0), action.find_input("Dive"), changes.duplicate()])
    action.set_input_count(0)
    rows.append(["trim_ports", action.get_input_count(), changes.duplicate()])
    remove_child(tree)
    tree.free()

func edit_states():
    var saved := $Tree.tree_root as AnimationNodeStateMachine
    var speed := saved.get_node("Move") as AnimationNodeBlendSpace1D
    var turn := saved.get_node("Turn") as AnimationNodeBlendSpace2D
    var offset := saved.get_graph_offset()
    rows.append(["space-1d", offset.x, offset.y, speed.min_space, speed.get_max_space(),
        speed.snap, speed.get_value_label()])
    rows.append(["space-2d", turn.get_min_space().y, turn.max_space.x, turn.get_snap().y,
        turn.x_label, turn.get_y_label()])
    var sm := AnimationNodeStateMachine.new()
    var slow := AnimationNodeAnimation.new()
    slow.animation = "slow"
    var fast := AnimationNodeAnimation.new()
    fast.animation = "fast"
    sm.add_node("A", slow)
    sm.add_node("B", fast)
    var edge := AnimationNodeStateMachineTransition.new()
    changes.clear()
    edge.advance_condition_changed.connect(on_graph_change)
    edge.set_advance_condition(&"go")
    sm.add_transition("Start", "A", edge)
    sm.add_transition("A", "B", edge)
    sm.add_transition("B", "End", AnimationNodeStateMachineTransition.new())
    sm.set_graph_offset(Vector2(-12, 9))
    sm.rename_node("A", "Walk")
    sm.replace_node("B", slow)
    rows.append(["machine", sm.has_node("A"), sm.get_node("B") == slow, sm.has_transition("Start", "Walk"),
        sm.get_transition_from(1), sm.get_graph_offset().x, sm.get_transition_count()])
    sm.remove_transition("B", "End")
    sm.remove_transition_by_index(0)
    edge.advance_condition = &"halt"
    rows.append(["unlink", sm.get_transition_count(), sm.get_transition_to(0), changes.duplicate()])
    sm.remove_node("Walk")
    rows.append(["delete", sm.has_node("Walk"), sm.get_transition_count()])
    var line := AnimationNodeBlendSpace1D.new()
    line.add_blend_point(slow, -1, -1, "L")
    line.add_blend_point(fast, 1, -1, "R")
    line.set_blend_point_name(0, "Walk")
    line.set_blend_point_position(0, -0.75)
    line.reorder_blend_point(0, 1)
    line.set_blend_point_node(0, slow)
    line.set_min_space(4)
    line.set_max_space(-4)
    rows.append(["line", line.get_min_space(), line.get_max_space(), line.get_blend_point_name(1),
        line.get_blend_point_position(1), line.get_blend_point_node(0) == slow])
    line.remove_blend_point(0)
    rows.append(["line-delete", line.get_blend_point_count(), line.find_blend_point_by_name("Walk")])
    var plane := AnimationNodeBlendSpace2D.new()
    plane.auto_triangles = false
    plane.add_blend_point(slow, Vector2.ZERO, -1, "A")
    plane.add_blend_point(fast, Vector2.RIGHT, -1, "B")
    plane.add_blend_point(slow, Vector2.DOWN, -1, "C")
    plane.add_blend_point(fast, Vector2.ONE, -1, "D")
    plane.add_triangle(0, 1, 2)
    plane.add_triangle(1, 2, 3)
    changes.clear()
    plane.triangles_updated.connect(on_graph_change)
    plane.set_blend_point_name(0, "Base")
    plane.set_blend_point_position(0, Vector2(-0.25, 0.75))
    plane.reorder_blend_point(0, 3)
    plane.set_blend_point_node(3, fast)
    rows.append(["plane", plane.get_blend_point_position(3).x, plane.get_blend_point_name(3),
        plane.get_blend_point_node(3) == fast, plane.get_triangle_point(0, 0),
        plane.get_triangle_point(1, 2), changes.duplicate()])
    plane.remove_blend_point(0)
    rows.append(["remap", plane.get_triangle_count(), plane.get_triangle_point(0, 0), plane.get_triangle_point(0, 2)])
    plane.remove_triangle(0)
    rows.append(["empty", plane.get_triangle_count()])
    plane.set_auto_triangles(true)
    rows.append(["auto", plane.get_triangle_count(), plane.get_triangle_point(0, 1),
        plane.get_triangle_count(), changes.duplicate()])

func fade_samples():
    var graph := $OnceTree.tree_root as AnimationNodeBlendTree
    var shot := graph.get_node("Once") as AnimationNodeOneShot
    var curve := shot.get_fadein_curve()
    rows.append(["fade", curve == shot.get_fadeout_curve(), curve.sample(0.5),
        shot.get_autorestart_random_delay()])
    seed(3137)
    $OnceTree["parameters/Once/request"] = AnimationNodeOneShot.ONE_SHOT_REQUEST_FIRE
    for i in 25:
        $OnceTree.advance(0.125)
        rows.append(["once", i, $OnceTree["parameters/Once/active"], $OnceTree["parameters/Once/internal_active"],
            $Actor.position.x, $Actor.position.y])
    rows.append(["random", randi()])

func timeline_samples(tree: AnimationTree):
    var node := tree.tree_root as AnimationNodeAnimation
    rows.append(["timeline", node.is_using_custom_timeline(), node.get_timeline_length(),
        node.get_start_offset(), node.is_stretching_time_scale(), node.get_loop_mode()])
    for delta in [0.0, 0.125, 0.375, 0.125, 0.375, 0.5, 0.625, 0.625]:
        tree.advance(delta)
        rows.append([String(tree.name), tree.get("parameters/current_position"),
            tree.get("parameters/current_length"), tree.get("parameters/current_delta"),
            $Actor.position.x, $Actor.position.y])

func run() -> Array:
    var pb: AnimationNodeStateMachinePlayback = $Tree.get("parameters/playback")
    var other: AnimationNodeStateMachinePlayback = $Other.get("parameters/playback")
    var sm := $Tree.tree_root as AnimationNodeStateMachine
    var direction := sm.get_node("Turn") as AnimationNodeBlendSpace2D
    var graph := $Mix.tree_root as AnimationNodeBlendTree
    var choice := graph.get_node("Choice") as AnimationNodeTransition
    rows.append(["choice", graph.get_node("Machine") == sm, choice.input_count,
        choice.find_input("Alt"), choice.is_input_set_as_auto_advance(1), choice.xfade_time])
    var pos: Vector2 = $Tree["parameters/Turn/blend_position"]
    rows.append(["api", sm.get_node_list(), sm.get_transition_count(), sm.has_transition("Idle", "Move"),
        sm.get_transition_from(1), sm.get_transition_to(1), sm.get_transition(1).xfade_time,
        direction.get_blend_point_count(), direction.get_blend_point_name(1), direction.get_triangle_count(),
        pos.x, pos.y, pb == other, $Tree.tree_root == $Other.tree_root, $Tree["parameters/conditions/finish"],
        pb.get_current_node(), pb.is_playing()])
    pb.state_started.connect(entered_state)
    pb.state_finished.connect(left_state)
    sample("start", 0.125)
    sample("idle", 0.125)
    $Tree["parameters/conditions/turn"] = true
    $Tree.set("parameters/conditions/run", true)
    sample("priority", 0.125)
    sample("crossfade", 0.125)
    sample("finish fade", 0.125)
    $Tree.set("parameters/Move/blend_position", -0.5)
    sample("speed", 0.125)
    pb.travel("Rest")
    sample("sync", 0.125)
    sample("triangle", 0.125)
    $Tree["parameters/Turn/blend_position"] = Vector2(2, 0.5)
    sample("edge", 0.125)
    pb.next()
    sample("next", 0.125)
    sample("rest", 0.125)
    sample("at end", 0.5)
    sample("end", 0.125)
    pb.stop()
    sample("stop", 0.125)
    $Tree["parameters/conditions/run"] = false
    $Tree["parameters/conditions/turn"] = false
    pb.start("Rest")
    sample("restart", 0.125)
    pb.travel("Idle")
    sample("teleport", 0.125)
    sample("teleported", 0.125)
    rows.append(["isolated", other.is_playing(), other.get_current_node(), $Other["parameters/Move/blend_position"]])
    var tween := create_tween()
    tween.pause()
    tween.tween_property($Other, ^"parameters/Turn/blend_position", Vector2(0.5, 1.0), 0.5)
    tween.custom_step(0.25)
    var value: Vector2 = $Other.get("parameters/Turn/blend_position")
    rows.append(["tween", value.x, value.y])
    tween.kill()
    $ControlPlayer.play(&"drive")
    $ControlPlayer.advance(0.0)
    $ControlPlayer.advance(0.625)
    value = $Other.get("parameters/Turn/blend_position")
    rows.append(["tracks", value.x, value.y, $Other["parameters/conditions/run"]])
    blend(0.0)
    blend(0.125)
    $Mix.set("parameters/Choice/transition_request", &"Alt")
    blend(0.125)
    blend(0.125)
    $Mix["parameters/Seek/seek_request"] = 0.625
    blend(0.125)
    blend(0.625)
    blend(0.125)
    blend(0.125)
    blend(0.125)
    $Carry.advance(0.0)
    $Carry.advance(0.25)
    $Carry["parameters/blend_position"] = 1.0
    $Carry.advance(0.125)
    rows.append(["carry", $Actor.position.x, $Actor.position.y, $Carry.get("parameters/current_position")])
    scripted_graph()
    timeline_samples($Cut)
    timeline_samples($Stretch)
    timeline_samples($Bounce)
    edit_graph()
    edit_states()
    fade_samples()
    return rows
