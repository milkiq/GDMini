extends SceneTree

func _initialize():
    var scene=load("res://view.tscn").instantiate()
    scene.highlight()
    capture(scene,"ramp")
    scene.repaint(Color(0.2,0.4,0.8,1))
    capture(scene,"flat")
    scene.repaint(Color(0.9,0.3,0.7,0.5))
    capture(scene,"alpha")
    scene.free()
    quit()

func capture(scene,label):
    for item in scene.get_children():
        var file=FileAccess.open("res://.godot/"+label+"-"+str(item.name)+".rgba",FileAccess.WRITE)
        # The headless dummy backend keeps the old image after texture_replace.
        # A fresh texture asks the native CPU rasterizer for the current ramp.
        var fresh=item.texture.duplicate()
        file.store_buffer(fresh.get_image().get_data())
        file.close()
