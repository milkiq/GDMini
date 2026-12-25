extends SceneTree

func _initialize():
    var scene = load("res://view.tscn").instantiate()
    var sizes = {}
    for name in ["Icon", "Wash", "Paint"]:
        var tex = scene.get_node(name).texture
        if tex is CanvasTexture:
            tex = tex.diffuse_texture
        var image = tex.get_image()
        print(name, " ", image)
        if image != null:
            image.save_png("res://.godot/" + name + ".png")
        sizes[name] = [tex.get_width(), tex.get_height()]
    var f = FileAccess.open("res://.godot/images.json",FileAccess.WRITE)
    f.store_string(JSON.stringify(sizes))
    f.close()
    scene.free()
    quit()
