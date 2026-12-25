extends SceneTree
# Observe actual presentation of a disposable copy of the unmodified project.
# Save the two sides of each visual event. The verifier also compares behavior
# independently in sprites_oracle.gd against Godot's exact delivered deltas.
var pending := false
var step := 0
var previous := []
var earlier: Image
var shots := {}
var events := []
var players := []
var finished := false

func _initialize():
    var game = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(game)
    current_scene = game
    for child in ["Major", "Minor", "Idle", "Strip"]:
        players.append(game.get_node(child))
    process_frame.connect(func():
        step += 1
        pending = true)
    RenderingServer.frame_post_draw.connect(_drawn)

func _save(tick: int, image: Image):
    if shots.has(tick):
        return
    var path := "shot-%03d.png" % tick
    if image.save_png("res://.godot/" + path) != OK:
        quit(1)
        return
    shots[tick] = path

func _drawn():
    if finished or not pending:
        return
    pending = false
    var state := []
    for spr in players:
        state.append(spr.frame)
    var image := root.get_texture().get_image()
    if state != previous:
        if earlier:
            _save(step - 1, earlier)
        _save(step, image)
        events.append({"step": step, "frames": state})
        previous = state
    earlier = image
    if step < 120:
        return
    finished = true
    var data := {
        "shots": shots, "events": events, "steps": step,
        "size": [image.get_width(), image.get_height()],
        "method": RenderingServer.get_current_rendering_method(),
        "driver": RenderingServer.get_current_rendering_driver_name()
    }
    var file = FileAccess.open("res://.godot/visual.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(data, "  "))
    file.close()
    quit()
