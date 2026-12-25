extends SceneTree
# This observer is added only to the disposable native project, after export.
var room
var spec

func _initialize():
    spec = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    room = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(room)
    current_scene = room
    call_deferred("run")

func tap(name):
    if name == "":
        return
    var p = spec.buttons[name]
    for down in [true, false]:
        var input := InputEventScreenTouch.new()
        input.index = 1
        input.position = Vector2(p[0], p[1])
        input.pressed = down
        root.push_input(input, true)

func phase():
    if room.delivered:
        return "done"
    if room.blocked:
        return "wall"
    if room.travel_left > 0:
        return "moving"
    if not room.battery.visible:
        return "charged"
    return "idle"

func vec(p):
    return [p.x, p.y]

func snapshot():
    return {
        "cell": vec(room.cell), "next": vec(room.next), "position": vec(room.bot.position),
        "target": vec(room.target), "pickup": room.battery.visible, "pilot": room.automatic,
        "status": room.status.text, "button": room.pilot.text, "phase": phase()
    }

func run():
    var visual := "--visual" in OS.get_cmdline_user_args()
    var rows := []
    var physics_steps := {}
    var trail := []
    var photos := []
    var cells := []
    for p in room.tiles.get_used_cells():
        cells.append([p.x, p.y, room.tiles.get_cell_atlas_coords(p).x, room.grid.is_point_solid(p)])
    await physics_frame
    for step in spec.steps:
        tap(step[1])
        var ready := false
        for i in 600:
            await physics_frame
            if trail.is_empty() or trail[-1] != vec(room.cell):
                trail.append(vec(room.cell))
            if phase() == step[2] and room.cell == Vector2i(step[3], step[4]):
                rows.append([step[0], snapshot()])
                physics_steps[step[0]] = i + 1
                ready = true
                break
        if not ready:
            push_error("Route timeout at %s in %s" % [step[0], snapshot()])
            quit(1)
            return
        if visual:
            for photo in spec.photos:
                if step[0] == photo[0]:
                    await RenderingServer.frame_post_draw
                    if root.get_texture().get_image().save_png("res://.godot/" + step[0] + ".png") != OK:
                        quit(1)
                        return
                    photos.append(step[0])
                    await physics_frame
    var result = {"rows": rows, "trail": trail, "cells": cells, "photos": photos,
        "physicsSteps": physics_steps}
    if visual:
        result.driver = RenderingServer.get_current_rendering_driver_name()
        result.method = RenderingServer.get_current_rendering_method()
    var file = FileAccess.open("res://.godot/route.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(result, "", true, true))
    file.close()
    quit()
