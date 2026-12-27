extends Node

const ROOT := "user://games/存档"
const SLOT := "user://games/存档/a.bin"

@export var custom := PackedByteArray()
@export var normals := PackedVector3Array()
@export var channels := PackedFloat64Array()

func scene_case() -> Array:
    return [typeof(custom), custom.hex_encode(), typeof(normals), normals[0].z,
        typeof(channels), channels[1], var_to_bytes(custom).hex_encode()]

func binary_case() -> Array:
    var status := DirAccess.make_dir_recursive_absolute(ROOT)
    var f := FileAccess.open(SLOT, FileAccess.WRITE_READ)
    f.store_8(241)
    f.big_endian = true
    f.store_16(513)
    f.store_32(123456)
    f.store_64(1099511627777)
    f.store_half(-1.25)
    f.big_endian = false
    f.store_double(-7.5)
    f.store_float(12.25)
    f.store_pascal_string("存档🌿")
    f.store_buffer(PackedByteArray([0, 2, 255]))
    var size := f.get_position()
    f.flush()
    f.seek(0)
    f.big_endian = true
    var sample := [status, f.is_open(), f.get_length(), size, f.get_8(), f.get_16(), f.get_32(), f.get_64(), f.get_half()]
    f.big_endian = false
    sample.append_array([f.get_double(), f.get_float(), f.get_pascal_string(), f.get_buffer(3).hex_encode(), f.eof_reached()])
    f.get_buffer(1)
    sample.append(f.eof_reached())
    f.seek_end(-2)
    sample.append(f.get_16())
    f.close()
    var edit := FileAccess.open(SLOT, FileAccess.READ_WRITE)
    edit.seek(1)
    edit.store_16(255)
    edit.close()
    sample.append_array([FileAccess.get_size(SLOT), FileAccess.get_file_as_bytes(SLOT).hex_encode()])
    return sample

func text_case(suffix: String) -> Array:
    var f := FileAccess.open("user://games/存档/" + suffix, FileAccess.WRITE)
    f.store_line("你好🌱")
    f.store_csv_line(PackedStringArray(["a,b", "inner\"quote", "row\n2", "🍀", ""]))
    f.store_string("tail")
    f.close()
    var g := FileAccess.open("user://games/存档/b.csv", FileAccess.READ)
    var first := g.get_line()
    var pos := g.get_position()
    var data := g.get_as_text()
    var again := g.get_position()
    var fields := g.get_csv_line()
    var last := g.get_line()
    var eof := g.eof_reached()
    g.close()
    return [first, pos, again, fields, last, eof, data]

func dir_case() -> Array:
    var dir := DirAccess.open(ROOT)
    var a := dir.copy(SLOT, "user://games/存档/temp.bin")
    var b := dir.rename("temp.bin", "t.bin")
    var items := dir.get_files()
    var c := dir.remove("t.bin")
    var d := DirAccess.copy_absolute("res://input.bin", "user://games/copy.bin")
    var data := FileAccess.get_file_as_bytes("res://input.bin")
    var read := FileAccess.open("res://input.bin", FileAccess.READ)
    var test := read.get_buffer(4)
    read.close()
    return [a, b, c, d, items, dir.file_exists("a.bin"), dir.file_exists("temp.bin"), dir.get_files(),
        DirAccess.get_directories_at("user://games"), DirAccess.dir_exists_absolute(ROOT),
        data.hex_encode(), test.hex_encode(), FileAccess.get_file_as_bytes("user://games/copy.bin").hex_encode()]

func persisted() -> Array:
    return [FileAccess.file_exists(SLOT), FileAccess.get_file_as_bytes(SLOT).hex_encode(), DirAccess.get_files_at(ROOT)]

func variant_case() -> Array:
    var value := {"v": Vector2(1, 2), "n": 12345678901, "a": ["中文", true, -7, 0.1],
        "c": Color(0.75, 0.5, 0.25, 1), "p": PackedByteArray([255, 0, 7]), "s": PackedStringArray(["汉字", "z"])}
    var encoded := var_to_bytes(value)
    var raw := PackedByteArray()
    raw.resize(encoded.size() + 7)
    var written := raw.encode_var(3, value)
    var decoded: Variant = raw.decode_var(3)
    var base := Marshalls.variant_to_base64(value)
    var file := FileAccess.open("user://variants.bin", FileAccess.WRITE_READ)
    file.store_var(value)
    file.store_var(1.0)
    var length := file.get_length()
    file.seek(0)
    var item: Variant = file.get_var()
    var sample: Variant = file.get_var()
    file.close()
    var typed: Array[int] = [1, 2, 3]
    return [encoded.hex_encode(), written, raw.decode_var_size(3), raw.has_encoded_var(3),
        var_to_str(decoded), var_to_str(bytes_to_var(encoded)), base, var_to_str(Marshalls.base64_to_variant(base)),
        length, var_to_str(item), sample, var_to_bytes(1.0).hex_encode(), var_to_bytes(typed).hex_encode(),
        FileAccess.get_file_as_bytes("user://variants.bin").hex_encode()]

func packed_case() -> Array:
    var longs := PackedInt64Array([12345678901, -10737418240, 88])
    longs.append(42)
    longs.sort()
    var middle := longs.slice(1, 3)
    var values := PackedFloat64Array([1.25, 2.125, -0.1])
    var verts := PackedVector3Array([Vector3(2, 3, 0), Vector3(1, 5, 4)])
    verts.append(Vector3(1, 1, 1))
    verts.sort()
    var tangents := PackedVector4Array([Vector4(1, 2, 3, 4)])
    tangents.resize(2)
    tangents[1] = Vector4(-1, -2, -3, -4)
    var colors := PackedColorArray([Color(1, 0, 0), Color(0, 0, 1)])
    colors.reverse()
    var labels := PackedStringArray(["hello", "你好", ""])
    var copies := middle + middle
    return [typeof(longs), typeof(middle), middle[0], longs.bsearch(88), longs.to_byte_array().hex_encode(),
        longs.to_byte_array().to_int64_array()[0], values.to_byte_array().to_float64_array()[1],
        typeof(verts), verts.to_byte_array().to_vector3_array()[1].y,
        typeof(tangents), tangents.to_byte_array().to_vector4_array()[1].w,
        colors.to_byte_array().to_color_array()[0].b, labels.to_byte_array().hex_encode(),
        typeof(copies), copies.size(), copies.count(42), copies == copies.duplicate()]

func config_case() -> Array:
    var cfg := ConfigFile.new()
    var status := cfg.load("res://defaults.cfg")
    cfg.set_value("", "first", true)
    cfg.set_value("玩家", "name", "abc🍎")
    cfg.set_value("玩家", "a b", 12)
    cfg.set_value("玩家", "mix", [1, false, Vector2(1, 0.25), Color(1, 0, 0, 1)])
    cfg.set_value("玩家", "layout", {"z": 3, "a": 1})
    cfg.set_value("玩家", "bytes", PackedByteArray([0, 23, 254]))
    cfg.set_value("玩家", "tags", PackedStringArray(["abc", "xyz"]))
    cfg.set_value("temp", "n", 3)
    cfg.set_value("temp", "n", null)
    var text := cfg.encode_to_text()
    var saved := cfg.save("user://settings.cfg")
    cfg.clear()
    var loaded := cfg.load("user://settings.cfg")
    var typed := var_to_str([42, "你好", Vector2(1, 2), {"b": true, "a": false}])
    return [status, saved, loaded, text, cfg.encode_to_text(), cfg.get_sections(), cfg.get_section_keys("玩家"),
        cfg.get_value("玩家", "name"), cfg.get_value("base", "music"), cfg.get_value("absent", "a", 5),
        cfg.has_section("temp"), cfg.has_section_key("玩家", "mix"), var_to_str(str_to_var(typed)), var_to_str(1.0)]
