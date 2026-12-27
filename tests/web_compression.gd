extends Node

func from_hex(value: String) -> PackedByteArray:
    return value.hex_decode()

func encoded(data: PackedByteArray, mode: int) -> PackedByteArray:
    return data.compress(mode)

func decoded(data: PackedByteArray, size: int, mode: int) -> PackedByteArray:
    return data.decompress(size, mode)

func dynamic_bytes(data: PackedByteArray, limit: int, mode: int) -> PackedByteArray:
    return data.decompress_dynamic(limit, mode)

func byte_case() -> Array:
    var raw := "關卡 🎮 / 星星 / xxxxxxxx".to_utf8_buffer()
    raw.append_array(PackedByteArray([0, 128, 254, 255]))
    var fast := raw.compress()
    var zipped := raw.compress(FileAccess.COMPRESSION_DEFLATE)
    var gzip := raw.compress(FileAccess.COMPRESSION_GZIP)
    return [typeof(fast), typeof(zipped), typeof(gzip), fast.decompress(raw.size()).hex_encode(),
        zipped.decompress(raw.size() + 10, FileAccess.COMPRESSION_DEFLATE).hex_encode(),
        zipped.decompress_dynamic(raw.size(), FileAccess.COMPRESSION_DEFLATE).hex_encode(),
        gzip.decompress(raw.size(), FileAccess.COMPRESSION_GZIP).hex_encode(),
        gzip.decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP).hex_encode(),
        PackedByteArray().compress().size(), raw.hex_encode()]

func save_case(data: PackedByteArray, mode: int) -> Array:
    var out := FileAccess.open_compressed("user://slot.gcpf", FileAccess.WRITE, mode)
    out.store_32(0)
    out.store_buffer(data)
    var n := out.get_position()
    out.seek(0)
    out.store_32(data.size())
    out.flush()
    out.close()
    var input := FileAccess.open_compressed("user://slot.gcpf", FileAccess.READ)
    var sample := [FileAccess.get_open_error(), n, input.get_length(), input.get_32(),
        input.get_buffer(6).hex_encode()]
    input.seek_end(-3)
    sample.append_array([input.get_buffer(3).hex_encode(), input.eof_reached()])
    input.close()
    return sample

func saved_bytes() -> PackedByteArray:
    return FileAccess.get_file_as_bytes("user://slot.gcpf")

func save_progress() -> int:
    var file := FileAccess.open_compressed("user://progress.gcpf", FileAccess.WRITE, FileAccess.COMPRESSION_GZIP)
    file.store_var({"checkpoint": "森林", "score": 3210, "items": PackedByteArray([0, 7, 255])})
    file.store_var(1.0)
    var length := file.get_length()
    file.close()
    return length

func load_progress() -> Array:
    var file := FileAccess.open_compressed("user://progress.gcpf", FileAccess.READ)
    var item: Variant = file.get_var()
    var sample: float = file.get_var()
    file.close()
    return [var_to_str(item), sample, typeof(sample)]

func progress_bytes() -> PackedByteArray:
    return FileAccess.get_file_as_bytes("user://progress.gcpf")

func persisted() -> PackedByteArray:
    var input := FileAccess.open_compressed("user://slot.gcpf", FileAccess.READ)
    var size := input.get_32()
    var data := input.get_buffer(size)
    input.close()
    return data

func linked_file() -> PackedByteArray:
    var input := FileAccess.open_compressed("res://stock.gcpf", FileAccess.READ)
    var data := input.get_buffer(input.get_length())
    input.close()
    return data

func declared_file(path: String) -> int:
    var input := FileAccess.open_compressed(path, FileAccess.READ)
    if input == null:
        return -1
    var n := input.get_length()
    input.close()
    return n

func declared_bytes(path: String) -> PackedByteArray:
    var input := FileAccess.open_compressed(path, FileAccess.READ)
    var data := input.get_buffer(input.get_length())
    input.close()
    return data

func user_file(name: String) -> int:
    var input := FileAccess.open_compressed("user://" + name, FileAccess.READ)
    if input == null:
        return -1
    var n := input.get_length()
    input.close()
    return n

func rejected_save(mode: int) -> Array:
    var output := FileAccess.open_compressed("user://slot.gcpf", FileAccess.WRITE, mode)
    return [output == null, FileAccess.get_open_error()]

func linked_bytes() -> PackedByteArray:
    return FileAccess.get_file_as_bytes("res://stock.gz").decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP)

func make_zip(data: PackedByteArray) -> Array:
    var zip := ZIPPacker.new()
    var result := [zip.get_compression_level(), zip.open("user://save.zip")]
    zip.compression_level = ZIPPacker.COMPRESSION_BEST
    result.append(zip.start_file("levels/中文.TXT", 420, 1700000000))
    result.append(zip.write_file("part:".to_utf8_buffer()))
    result.append(zip.write_file(data))
    result.append(zip.close_file())
    zip.set_compression_level(ZIPPacker.COMPRESSION_NONE)
    result.append(zip.add_directory("empty", 493, 1700000000))
    result.append(zip.start_file("empty/a.bin"))
    result.append(zip.close_file())
    result.append(zip.close())
    result.append(zip.open("user://save.zip", ZIPPacker.APPEND_ADDINZIP))
    zip.set_compression_level(ZIPPacker.COMPRESSION_FAST)
    result.append(zip.compression_level)
    result.append(zip.start_file("meta.json"))
    result.append(zip.write_file("{\"v\":1}".to_utf8_buffer()))
    result.append(zip.close())
    return result

func zip_info(zip: ZIPReader) -> Array:
    var data := zip.read_file("LEVELS/中文.txt", false)
    var names := zip.get_files()
    var result := [typeof(names), names, typeof(data), data.size(), data.slice(0, 10).hex_encode(),
        zip.file_exists("levels/中文.txt"), zip.file_exists("LEVELS/中文.txt", false),
        zip.file_exists("empty/"), zip.file_exists("unknown"), zip.read_file("empty/a.bin").size(),
        zip.get_compression_level("levels/中文.TXT"), zip.get_compression_level("EMPTY/a.bin", false),
        zip.get_compression_level("meta.json"), zip.get_compression_level("missing"),
        zip.read_file("meta.json").get_string_from_utf8(), zip.close()]
    return result

func read_zip() -> Array:
    var zip := ZIPReader.new()
    var status := zip.open("user://save.zip")
    return [status, zip_info(zip)]

func zip_bytes() -> PackedByteArray:
    return FileAccess.get_file_as_bytes("user://save.zip")

func linked_zip() -> PackedByteArray:
    var zip := ZIPReader.new()
    zip.open("res://stock.zip")
    var data := zip.read_file("levels/中文.TXT")
    zip.close()
    return data

func probed_zip() -> bool:
    return FileAccess.file_exists("res://other.zip")

func user_zip(name: String) -> int:
    var zip := ZIPReader.new()
    var status := zip.open("user://" + name)
    if status == OK:
        zip.close()
    return status

func declared_zip(path: String) -> Array:
    var zip := ZIPReader.new()
    var status := zip.open(path)
    if status != OK:
        return [status]
    var result := [status, zip.get_files(), zip.read_file("plain.txt").get_string_from_utf8(),
        zip.read_file("data/bytes").hex_encode(), zip.get_compression_level("plain.txt")]
    zip.close()
    return result
