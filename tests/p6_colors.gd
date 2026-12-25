extends SceneTree

func _initialize():
    var cases=JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
    var colors=PackedFloat32Array()
    for sample in cases:
        var c:Color
        match sample[0]:
            "hsv":
                c=Color.from_hsv(sample[1],sample[2],sample[3]) if sample.size()==4 else Color.from_hsv(sample[1],sample[2],sample[3],sample[4])
            "ok_hsl":
                c=Color.from_ok_hsl(sample[1],sample[2],sample[3]) if sample.size()==4 else Color.from_ok_hsl(sample[1],sample[2],sample[3],sample[4])
            "rgbe9995":
                c=Color.from_rgbe9995(int(sample[1]))
            "string":
                c=Color.from_string(sample[1],Color(-0.125,1.25,0.375,0.45))
        colors.append_array(PackedFloat32Array([c.r,c.g,c.b,c.a]))
    var out=FileAccess.open("res://colors.bin",FileAccess.WRITE)
    out.store_buffer(colors.to_byte_array())
    out.close()
    quit()
