extends TileMapLayer

func paint():
    set_cell(Vector2i(1, 0), 7, Vector2i(1, 0), 4096)
    erase_cell(Vector2i(2, 0))
    set_cell(Vector2i(7, 4), 7, Vector2i(0, 1), 0)
    set_cell(Vector2i(8, 5), 11, Vector2i(0, 0), 16384)

func read_id() -> int:
    return get_cell_source_id(Vector2i(1, 0))

func cell_at(p: Vector2) -> Vector2i:
    return local_to_map(p)

func centre(c: Vector2i) -> Vector2:
    return map_to_local(c)

func reset_board():
    clear()
