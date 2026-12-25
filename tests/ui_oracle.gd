extends SceneTree
# The same declarative input trace drives native Godot and the JS package.
const PATHS = ["Column","Column/Score","Column/Row","Column/Row/Icon","Column/Row/Action","Column/Row/Muted","Column/Foot"]
var events = []

func _initialize():
    call_deferred("run")

func vec(value):
    return [value.x,value.y]

func run():
    var visual = "--visual" in OS.get_cmdline_user_args()
    var steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    var screen = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(screen)
    current_scene = screen
    var rows = []
    var action = screen.get_node(PATHS[4])
    var score = screen.get_node(PATHS[1])
    var muted = screen.get_node(PATHS[5])
    var row = screen.get_node(PATHS[2])
    for name in ["button_down","toggled","pressed","button_up"]:
        if name == "toggled":
            action.connect(name,func(on):events.append([name,on,action.button_pressed,action.get_draw_mode()]))
        else:
            action.connect(name,func():events.append([name,action.button_pressed,action.get_draw_mode()]))
    for step in steps:
        match step[0]:
            "touch", "cancel":
                var event = InputEventScreenTouch.new()
                event.position = Vector2(step[1],step[2])
                event.index = 1
                event.pressed = step[3]
                event.canceled = step[0] == "cancel"
                root.push_input(event,true)
            "hide":muted.hide()
            "show":muted.show()
            "reverse":row.reverse_sort = true
            "vocabulary":score.text = "Victory!"
            "press":action.press()
            "no_signal":action.set_pressed_no_signal(false)
            "disable":action.disabled = true
            "enable":action.disabled = false
            "mode":
                action.toggle_mode = false
                action.action_mode = 0
            "mount":pass
            _:
                quit(1)
                return
        # Wait for container sorting to complete. Compare after the event,
        # independently of how many display ticks each runtime consumed.
        await process_frame
        await process_frame
        if visual:
            await RenderingServer.frame_post_draw
        if rows.size() in [0,4]:
            var masks = preload("res://masks.gd").new()
            for index in [1,6]:
                var label = screen.get_node(PATHS[index])
                masks.capture(label,"res://.godot/mask-%d-%d.png" % [rows.size()+1,index])
            var source_font = FileAccess.open("res://.godot/project-font.woff2",FileAccess.WRITE)
            source_font.store_buffer(score.get_theme_font("font").data)
            source_font.close()
        var geo = []
        for path in PATHS:
            var node = screen.get_node(path)
            if not node.visible:
                geo.append(null)
            else:
                geo.append([vec(node.get_minimum_size()),vec(node.get_combined_minimum_size()),
                    vec(node.position),vec(node.size),vec(node.global_position)])
        rows.append({"event":step[0],"geometry":geo,"text":score.text,"taps":screen.taps,
            "action":[action.button_pressed,action.get_draw_mode(),action.disabled,action.toggle_mode],
            "signals":events.duplicate(true)})
        if visual:
            var image = root.get_texture().get_image()
            if image.save_png("res://.godot/event-%02d.png" % rows.size()) != OK:
                quit(1)
                return
    var result = {"rows":rows,"size":vec(root.get_visible_rect().size)}
    if visual:
        result.driver = RenderingServer.get_current_rendering_driver_name()
        result.method = RenderingServer.get_current_rendering_method()
    var file = FileAccess.open("res://.godot/probe.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(result))
    file.close()
    quit()
