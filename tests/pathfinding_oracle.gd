extends SceneTree

var room
func _initialize():
    room = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(room)
    process_frame.connect(_collect, CONNECT_ONE_SHOT)

func _p(v):
    return [v.x, v.y]

func _box(data):
    return Rect2i(data[0], data[1], data[2], data[3])

func _id(data):
    return Vector2i(data[0], data[1])

func _path(path):
    var result := []
    for p in path:
        result.append(_p(p))
    return result

func _record(g, spec):
    g.clear()
    g.region = _box(spec.region)
    g.cell_size = Vector2(spec.cell[0], spec.cell[1])
    g.offset = Vector2(spec.offset[0], spec.offset[1])
    g.cell_shape = int(spec.shape)
    g.diagonal_mode = int(spec.mode)
    g.default_compute_heuristic = int(spec.compute)
    g.default_estimate_heuristic = int(spec.estimate)
    var dirty = [g.is_dirty()]
    g.update()
    dirty.append(g.is_dirty())
    for block in spec.solid:
        g.fill_solid_region(_box(block), block[4])
    for weight in spec.weights:
        g.fill_weight_scale_region(_box(weight), weight[4])
    g.update()
    var result = {"name": spec.name, "dirty": dirty, "paths": [], "cells": []}
    for probe in spec.probes:
        var point = _id(probe)
        var inside = g.is_in_boundsv(point)
        var item = [inside, g.is_in_bounds(point.x, point.y)]
        if inside:
            item.append_array([g.is_point_solid(point), g.get_point_weight_scale(point), _p(g.get_point_position(point))])
        result.cells.append(item)
    for request in spec.queries:
        var start = _id(request)
        var end = Vector2i(request[2], request[3])
        var partial = request[4]
        var route = g.get_id_path(start, end, partial)
        var world = g.get_point_path(start, end, partial)
        result.paths.append([_path(route), _path(world)])
    return result

func _collect():
    var grid = room.grid
    var fixture = [room.length, _p(room.origin), _p(room.first), room.found, room.fresh(), grid.is_point_solid(Vector2i(2,1)),
        grid.get_point_weight_scale(Vector2i(3,1))]
    room.open_gate()
    fixture.append(grid.is_point_solid(Vector2i(2,1)))
    var result = {"fixture": fixture, "cases": []}
    var cases = JSON.parse_string(FileAccess.get_file_as_string("res://queries.json"))
    for spec in cases:
        result.cases.append(_record(grid, spec))
    var file = FileAccess.open("res://.godot/routes.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(result, "", false, true))
    file.close()
    quit()
