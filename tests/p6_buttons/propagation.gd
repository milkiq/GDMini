extends SceneTree

# A child can receive GUI events outside its parent when clipping is disabled.
# Test the actual viewport chain, not a direct call to Button._gui_input().
var actions=[]
var report=[]

func _initialize():
    run.call_deferred()

func event(row):
    var position=Vector2(row[1],row[2])
    var e
    match row[0]:
        "move":
            e=InputEventMouseMotion.new()
            e.button_mask=row[3]
        "mouse":
            e=InputEventMouseButton.new()
            e.button_index=MOUSE_BUTTON_LEFT
            e.pressed=bool(row[3])
        "touch":
            e=InputEventScreenTouch.new()
            e.index=1
            e.pressed=bool(row[3])
        "drag":
            e=InputEventScreenDrag.new()
            e.index=1
            e.relative=Vector2(12,3)
    e.position=position
    if e is InputEventMouse:e.global_position=position
    root.push_input(e,true)

func run():
    root.size=Vector2i(256,144)
    await process_frame
    var cases=JSON.parse_string(FileAccess.get_file_as_string("res://actions.json"))
    for trial in cases:
        var screen=Control.new()
        screen.size=Vector2(256,144)
        var button=Button.new()
        button.name="Owner"
        button.position=Vector2(8,8)
        button.size=Vector2(8,8)
        var image=TextureRect.new()
        image.position=Vector2(30,0)
        image.size=Vector2(82,30)
        image.mouse_filter=trial[1]
        button.add_child(image)
        screen.add_child(button)
        root.add_child(screen)
        button.button_down.connect(func():actions.append("down"))
        button.button_up.connect(func():actions.append("up"))
        button.pressed.connect(func():actions.append("pressed"))
        var slices=[]
        for row in trial[2]:
            event(row)
            slices.append([row[0],button.button_pressed,actions.duplicate()])
            actions.clear()
        report.append([trial[0],slices])
        screen.free()
        actions.clear()
    var file=FileAccess.open("res://.godot/propagation.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(report))
    file.close()
    quit()
