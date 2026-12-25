extends SceneTree

var screen
var records=[]
var events=[]
var keys=[]
func _initialize():
    run.call_deferred()

func who():
    var v=screen.get_viewport().gui_get_focus_owner()
    return str(v.name) if v!=null else "-"

func record(key):
    var a=screen.get_node("Left")
    var b=screen.get_node("Right")
    records.append([key,who(),a.focus_mode,a.has_focus(),a.has_focus(true),
        b.focus_mode,b.has_focus(),b.has_focus(true),screen.visible_count,screen.hidden_count,
        screen.is_left_focused(),events.duplicate()])
    events.clear()

func inject(tag, code, down=true, echo=false, shift=false):
    var e=InputEventKey.new()
    e.keycode=code
    e.physical_keycode=code
    e.pressed=down
    e.echo=echo
    e.shift_pressed=shift
    root.push_input(e)
    keys.append([tag,code,down,echo,shift])
    events.append(["key",root.is_input_handled(),screen.get_node("Right").button_pressed])
    record(tag)

func run():
    screen=load("res://view.tscn").instantiate()
    root.add_child(screen)
    await process_frame
    var a=screen.get_node("Left")
    var b=screen.get_node("Right")
    a.focus_entered.connect(func():events.append("A+"+who()))
    a.focus_exited.connect(func():events.append("A-"+who()))
    b.focus_entered.connect(func():events.append("B+"+who()))
    b.focus_exited.connect(func():events.append("B-"+who()))
    b.visibility_changed.connect(func():events.append("visible B "+who()))
    b.hidden.connect(func():events.append("hidden B "+who()))
    b.get_node("Child").visibility_changed.connect(func():events.append("visible child "+who()))
    b.get_node("Opaque/Separate").visibility_changed.connect(func():events.append("visible separate "+who()))
    root.gui_focus_changed.connect(func(c):events.append("V"+str(c.name)+who()))
    events.append(screen.color_probe())
    record("start")
    screen.focus_left()
    record("grab")
    a.grab_focus(true)
    record("same")
    b.grab_focus(true)
    record("hidden-focus")
    b.grab_focus()
    record("show-focus")
    a.release_focus()
    record("unrelated-release")
    b.release_focus()
    record("released")
    a.grab_focus()
    a.focus_mode=Control.FOCUS_NONE
    record("disabled")
    b.grab_focus()
    b.hide()
    record("hidden")
    b.show()
    record("shown")
    a.focus_mode=Control.FOCUS_CLICK
    a.grab_focus()
    record("click")
    root.gui_release_focus()
    record("viewport-release")
    b.grab_focus()
    screen.hide()
    record("hidden-parent")
    b.hide()
    record("hidden-property")
    screen.show()
    record("hidden-descendant")
    b.show()
    record("shown-descendant")
    b.grab_focus()
    screen.remove_child(b)
    screen.add_child(b)
    record("reattach")
    a.focus_mode=Control.FOCUS_ALL
    a.gui_input.connect(func(e):
        if e is InputEventKey:
            events.append("A key")
            if e.keycode==KEY_ESCAPE: a.accept_event())
    b.gui_input.connect(func(e):
        if e is InputEventKey: events.append("B key"))
    b.button_down.connect(func():events.append("down"))
    b.pressed.connect(func():events.append("pressed"))
    b.button_up.connect(func():events.append("up"))
    screen.gui_input.connect(func(e):
        if e is InputEventKey: events.append("parent key"))
    inject("tab into tree",KEY_TAB)
    inject("unhandled",KEY_Q)
    inject("consume",KEY_ESCAPE)
    inject("right",KEY_RIGHT)
    inject("accept",KEY_ENTER)
    inject("echo",KEY_ENTER,true,true)
    inject("release",KEY_ENTER,false)
    inject("wrong-modifier",KEY_ENTER,true,false,true)
    inject("space",KEY_SPACE)
    inject("cancel-on-exit",KEY_LEFT)
    inject("release-after-cancel",KEY_SPACE,false)
    inject("shift-tab",KEY_TAB,true,false,true)
    inject("wrap",KEY_TAB)
    inject("left-tab",KEY_TAB)
    inject("end-release",KEY_TAB,false)
    var file=FileAccess.open("res://.godot/focus.json",FileAccess.WRITE)
    file.store_string(JSON.stringify([records,keys]))
    file.close()
    quit()
