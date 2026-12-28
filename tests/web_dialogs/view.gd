extends Control

var events = []
var extra: Button
var hits = 0

func _ready():
    var launch: Button = $Launch
    var d: ConfirmationDialog = $Confirm
    launch.pressed.connect(open_modal)
    d.confirmed.connect(accepted)
    d.canceled.connect(rejected)
    d.custom_action.connect(action)
    d.about_to_popup.connect(before)
    d.visibility_changed.connect(changed)
    extra = d.add_button("Save", true, "save")
    launch.grab_focus()

func open_modal():
    hits += 1
    var d: ConfirmationDialog = $Confirm
    d.popup_centered(Vector2i(280, 160))

func accepted():
    var d: ConfirmationDialog = $Confirm
    events.append("accepted" if d.visible else "closed")

func rejected():
    var d: ConfirmationDialog = $Confirm
    events.append("rejected" if d.visible else "hidden")

func action(name: StringName):
    events.append(str(name))

func before():
    events.append("about")

func changed():
    var d: ConfirmationDialog = $Confirm
    events.append("show" if d.visible else "hide")

func state() -> Array:
    var d: ConfirmationDialog = $Confirm
    var ok := d.get_ok_button()
    var cancel := d.get_cancel_button()
    var slot: Control = $Confirm/Slot
    var launch: Button = $Launch
    var row = [hits, d.title, d.visible, d.exclusive, d.dialog_hide_on_ok, d.dialog_close_on_escape,
        d.ok_button_text, d.cancel_button_text, d.get_label().text, d.get_child_count(),
        d.get_child_count(true), d.min_size.x, d.min_size.y, d.size.x, d.size.y,
        d.position.x, d.position.y, ok.text, cancel.text, ok.has_focus(), launch.has_focus(),
        d.gui_get_focus_owner() == ok, ok.is_visible_in_tree(), events.duplicate()]
    if d.visible:
        var minsize := d.get_contents_minimum_size()
        row.append([minsize.x, minsize.y, slot.position.x, slot.position.y, slot.size.x, slot.size.y,
            ok.position.x, ok.position.y, ok.size.x, ok.size.y, cancel.position.x, cancel.size.x,
            d.get_label().position.x, d.get_label().size.y])
    return row

func point(which: int) -> Array:
    var d: ConfirmationDialog = $Confirm
    var button := d.get_ok_button()
    if which == 1:
        button = d.get_cancel_button()
    if which == 2:
        button = extra
    return [d.position.x + button.global_position.x + 8, d.position.y + button.global_position.y + 10]

func change(which: int):
    var d: ConfirmationDialog = $Confirm
    if which == 0:
        d.dialog_hide_on_ok = false
        d.set_close_on_escape(false)
    elif which == 1:
        d.set_hide_on_ok(true)
        d.dialog_close_on_escape = true
        d.get_ok_button().disabled = true
        d.set_ok_button_text("Done")
        d.set_cancel_button_text("Back")
        d.dialog_text = "Keep editing?"
        extra.hide()
    elif which == 2:
        d.remove_button(extra)
        extra.queue_free()
        d.get_ok_button().disabled = false
        d.popup(Rect2i(74, 60, 280, 160))
    elif which == 3:
        d.popup_on_parent(Rect2i(44, 70, 280, 160))

func dynamic() -> Array:
    var d := AcceptDialog.new()
    add_child(d)
    d.title = "Details"
    d.dialog_text = "Saved successfully."
    d.dialog_autowrap = true
    d.min_size = Vector2i(250, 110)
    var b := d.add_cancel_button("")
    d.popup_centered()
    var r := [d.get_title(), d.get_text(), d.has_autowrap(), d.ok_button_text, d.get_ok_button().text,
        b.text, d.is_visible(), d.size.x, d.size.y, d.position.x, d.position.y, d.get_ok_button().has_focus()]
    d.hide()
    r.append(d.is_visible())
    d.queue_free()
    return r
