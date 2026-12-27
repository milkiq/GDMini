extends Node2D

func _draw():
    draw_ellipse(Vector2(9,7), 55, 32, Color(1,0.5,0))
    draw_dashed_line(Vector2(-20,52), Vector2(167,52), Color.WHITE, 6, 10)
    draw_polyline_colors(PackedVector2Array([Vector2(22,136),Vector2(86,64),Vector2(208,110)]),
        PackedColorArray([Color.BLUE,Color.CYAN,Color.RED]), 12, true)
