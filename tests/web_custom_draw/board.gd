extends Node2D

@export var ink: Font
@export var tile: Texture2D
var visits := 0
var changed := false

func advance():
    changed = not changed
    queue_redraw()
    queue_redraw()

func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        advance()

func state():
    var size := ink.get_string_size("Blue", HORIZONTAL_ALIGNMENT_LEFT, -1, 16)
    return [visits, changed, size.x, size.y, tile.get_width(), tile.get_height()]

func _draw():
    visits += 1
    var red := Color(1, 0.2, 0.1)
    var blue := Color(0.1, 0.5, 1)
    var green := Color(0.1, 1, 0.4)
    var gradient := PackedColorArray([red, green, blue])
    var clear_uv := PackedVector2Array()
    draw_dashed_line(Vector2(12,12), Vector2(118,12), red, 4, 10)
    draw_dashed_line(Vector2(136,12), Vector2(242,12), blue, 4, 10, false)
    draw_dashed_line(Vector2(12,26), Vector2(122,45), green, 3.5, 8, true, true)
    draw_dashed_line(Vector2(137,35), Vector2(143,35), Color.WHITE, 4, 12)
    draw_dashed_line(Vector2(155,35.5), Vector2(240,35.5), Color.YELLOW)
    var pairs := PackedVector2Array([Vector2(12,58), Vector2(42,58),
        Vector2(52,62), Vector2(85,51), Vector2(95,58), Vector2(119,58)])
    draw_multiline(pairs, blue, 4)
    draw_set_transform(Vector2(122,0))
    draw_multiline_colors(pairs, gradient, 5, true)
    draw_set_transform(Vector2.ZERO)
    draw_polyline_colors(PackedVector2Array([Vector2(12,96),Vector2(48,78),
        Vector2(84,106),Vector2(118,90)]), gradient, 7)
    draw_polyline_colors(PackedVector2Array([Vector2(143,81),Vector2(225,77),
        Vector2(210,109),Vector2(165,114),Vector2(143,81)]), gradient, 5.5, true)
    draw_polyline_colors(PackedVector2Array([Vector2(12,127.5),Vector2(71,127.5),
        Vector2(124,127.5)]), gradient)
    draw_polyline_colors(PackedVector2Array([Vector2(139,129),Vector2(161,129),
        Vector2(161,129),Vector2(239,129)]), PackedColorArray(), 3)

    draw_ellipse(Vector2(298,31), 38, 21, blue)
    draw_ellipse(Vector2(384,31), 37, 20, green, false, 5, true)
    draw_ellipse(Vector2(467,31), 31, 19, red, true, -1, true)
    draw_ellipse_arc(Vector2(296,102), 35, 28, -1.1, 3.7, 18, red, 6)
    draw_ellipse_arc(Vector2(385,101), 36, 24, 1.0, -3.2, 28, blue, 5, true)
    draw_ellipse_arc(Vector2(466,103), 28, 23, 0, 12, 33, Color.YELLOW, 3)

    draw_primitive(PackedVector2Array([Vector2(12,148),Vector2(76,148),Vector2(33,199)]),
        gradient, clear_uv)
    draw_primitive(PackedVector2Array([Vector2(87,148),Vector2(157,149),
        Vector2(160,197),Vector2(83,194)]), PackedColorArray([red,green,blue,Color.YELLOW]), clear_uv)
    draw_primitive(PackedVector2Array([Vector2(174,148),Vector2(238,148),
        Vector2(238,196),Vector2(174,196)]), PackedColorArray(),
        PackedVector2Array([Vector2.ZERO, Vector2(1,0), Vector2.ONE, Vector2(0,1)]), tile)
    draw_primitive(PackedVector2Array([Vector2(249,148),Vector2(317,148),
        Vector2(317,196),Vector2(249,196)]), PackedColorArray([blue,green]), clear_uv)
    draw_primitive(PackedVector2Array([Vector2(335.5,154.5)]), PackedColorArray([red]), clear_uv)
    draw_primitive(PackedVector2Array([Vector2(335.5,167.5),Vector2(408.5,167.5)]), gradient, clear_uv)
    draw_primitive(PackedVector2Array([Vector2(335,181),Vector2(407,181)]), PackedColorArray(), clear_uv)
    draw_set_transform(Vector2(420,150), 0, Vector2(3,4))
    draw_multiline_colors(PackedVector2Array([Vector2(0,2),Vector2(26,2),
        Vector2(0,5.125),Vector2(26,5.125)]), PackedColorArray([green,red]))
    draw_multiline(PackedVector2Array([Vector2(0,9),Vector2(26,9)]), blue, 1)
    draw_set_transform(Vector2(0,208))
    draw_animation_slice(1.0, 0.0, 0.5)
    draw_rect(Rect2(12,0,40,16), red)
    draw_set_transform(Vector2(64,208))
    draw_animation_slice(1.0, 0.5, 1.0)
    draw_rect(Rect2(12,0,40,16), blue)
    draw_end_animation()
    draw_rect(Rect2(76,0,24,16), green)
    draw_animation_slice(100.0, 0.0, 10.0, 50.0)
    draw_rect(Rect2(190,0,30,16), Color.MAGENTA)
    draw_end_animation()
    draw_set_transform(Vector2.ZERO)
    if changed:
        draw_ellipse(Vector2(335,215), 14, 8, Color.YELLOW)
    else:
        draw_ellipse(Vector2(335,215), 14, 8, green)

    draw_char_outline(ink, Vector2(12,266), "A", 25, 2, red)
    draw_char(ink, Vector2(12,266), "A", 25, Color.WHITE)
    draw_char(ink, Vector2(41,266), "B")
    draw_char_outline(ink, Vector2(12,302), "C")
    draw_char_outline(ink, Vector2(41,302), "D", 16, 0)
    draw_multiline_string(ink, Vector2(69,256), "Blue\nGreen\nRed", HORIZONTAL_ALIGNMENT_LEFT,
        70, 16, -1, blue)
    draw_multiline_string_outline(ink, Vector2(145,256), "Gold\nMint",
        HORIZONTAL_ALIGNMENT_CENTER, 86, 18, -1, 2, green)
    draw_multiline_string(ink, Vector2(145,256), "Gold\nMint",
        HORIZONTAL_ALIGNMENT_CENTER, 86, 18, -1, Color.WHITE)
    draw_multiline_string(ink, Vector2(237,256), "One two three four five",
        HORIZONTAL_ALIGNMENT_RIGHT, 96, 16, 2, Color.YELLOW)
    draw_multiline_string(ink, Vector2(144,323), "First\nHidden",
        HORIZONTAL_ALIGNMENT_LEFT, 74, 16, 1, red)
    draw_multiline_string(ink, Vector2(237,323), "Superlongword",
        HORIZONTAL_ALIGNMENT_LEFT, 70, 16, -1, green)
