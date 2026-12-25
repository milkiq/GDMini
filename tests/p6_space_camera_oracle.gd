extends SceneTree

var rows = []
var old_mount
var old_actor
var manager
var observer
var fixed = 0
var steps = []

func _initialize():
    var stage = load("res://entry.tscn").instantiate()
    root.add_child(stage)
    current_scene = stage
    manager = root.get_node("PhantomCameraManager")
    observer = root.get_node("Observer")
    physics_frame.connect(func():fixed+=1)
    observer.phase.connect(_cadence)
    old_mount = stage.get_node("Rig/Mount")
    old_actor = stage.get_node("Follower")
    stage.ready.connect(func():snapshot("attached"))
    advance()

func snapshot(label):
    var scene = current_scene
    var cam = scene.get_node("Rig")
    var host = cam.get_node("Mount")
    var actor = scene.get_node("Follower")
    var target = scene.get_node("Anchor")
    var center = cam.get_screen_center_position()
    rows.append([label, scene.name, manager.phantom_camera_hosts.size(), manager.phantom_camera_2ds.size(),
        host._is_2d, host._active_pcam_2d == actor, actor._is_active,
        target.position.x, target.position.y, actor.global_position.x, actor.global_position.y,
        cam.global_position.x, cam.global_position.y, cam.zoom.x, cam.zoom.y,
        center.x, center.y, is_instance_valid(old_mount), is_instance_valid(old_actor),
        manager == root.get_node("PhantomCameraManager"),cam.limit_left,cam.limit_top,cam.limit_right,cam.limit_bottom])

func _cadence():
    steps.append([fixed,root.get_process_delta_time(),Engine.get_physics_interpolation_fraction()])
    fixed = 0

func advance():
    await observer.phase
    snapshot("first-frame")
    await observer.phase
    snapshot("ready")
    current_scene.get_node("Anchor").position = Vector2(136.5, 90.25)
    await observer.phase
    snapshot("follow")
    await observer.phase
    snapshot("camera")
    current_scene.use_tiles()
    snapshot("tiles")
    await observer.phase
    snapshot("tile-center")
    current_scene.use_shape()
    snapshot("shape")
    await observer.phase
    snapshot("shape-center")
    current_scene.clear_limit()
    snapshot("reset")
    current_scene.replace_stage()
    await scene_changed
    snapshot("replaced")
    await observer.phase
    await observer.phase
    snapshot("changed")
    current_scene.get_node("Anchor").position = Vector2(-12.5, -41)
    await observer.phase
    snapshot("follow-again")
    await observer.phase
    snapshot("camera-again")
    var out = FileAccess.open("res://.godot/results.json",FileAccess.WRITE)
    out.store_string(JSON.stringify({"steps":steps,"rows":rows},"",true,true))
    out.close()
    quit()
