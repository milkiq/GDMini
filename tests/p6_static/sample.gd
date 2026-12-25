extends Node

func sample_color() -> Color:
    return Color(0.5,0.25,0.0,0.5)

func rgba(c: Color) -> Array:
    return [c.r, c.g, c.b, c.a]

func evaluate(a: Variant, name_in: Variant, number: Variant) -> Array:
    var v := Vector2.from_angle(a)
    var e := Vector3(a, -0.25, 0.75)
    var q := Quaternion.from_euler(e)
    var identity := Quaternion()
    var other := Quaternion(a, 1.5, -4, 0.4)
    var copy := Quaternion(other)
    copy.w = 0.75
    var tint := Color.from_string(name_in, Color(0.2, 0.3, 0.4))
    return [[v.x, v.y], [q.x, q.y, q.z, q.w], [identity.x, identity.w], [other.x, other.w, copy.w, copy == other],
        rgba(Color.from_hsv(0.5, 0.8, 0.25)), rgba(Color.from_hsv(0.25, 0.3, 0.8, 0.125)),
        rgba(Color.from_ok_hsl(0.1, 0.5, 0.2, 0.75)), rgba(Color.from_rgbe9995(number)), rgba(tint)]

func color_input(value: Variant, alpha: Variant) -> Array:
    return [rgba(Color(value)), rgba(Color(value, alpha))]
