extends SceneTree

# Obtain the pinned engine's built-in font for a disposable project-local test.
func _initialize():
    var label = Label.new()
    var font = label.get_theme_font("font")
    var output = FileAccess.open("res://sample.ttf", FileAccess.WRITE)
    output.store_buffer(font.data)
    output.close()
    label.free()
    var bitmap = BitMap.new()
    bitmap.create(Vector2i(12, 12))
    bitmap.set_bit_rect(Rect2i(0, 0, 6, 12), true)
    ResourceSaver.save(bitmap, "res://mask.tres")
    for i in range(2):
        var image = Image.create(12, 12, false, Image.FORMAT_RGBA8)
        image.fill(Color(0.25,0.125,0.75) if i else Color(0.75,0.25,0.125))
        image.fill_rect(Rect2i(2, 3, 6, 4), Color.CYAN)
        image.save_png("res://sheet%d.png" % i)
    quit()
