extends Node

var response := []
var awaited := []
@onready var api: HTTPRequest = $API

func _ready():
    api.request_completed.connect(_received)

func _received(result: int, code: int, headers: PackedStringArray, body: PackedByteArray):
    response = [result, code, headers[0], body.get_string_from_utf8(), body.size(), typeof(body)]

func start(url: String):
    var headers := PackedStringArray(["Content-Type: text/plain", "X-Test: 42"])
    return api.request_raw(url, headers, HTTPClient.METHOD_POST, "你好🙂".to_utf8_buffer())

func wait_for_result():
    var parts: Array = await api.request_completed
    var data: PackedByteArray = parts[3]
    awaited = [parts[0], parts[1], data.hex_encode()]

func make_client():
    var client := HTTPClient.new()
    return client.query_string_from_dict({"a+b": ["甲", "hi there"], "empty": null, "id": 42})

func byte_case():
    var bytes := PackedByteArray([256, -1, 0])
    bytes.resize(26)
    bytes[2] = 511
    bytes.encode_s16(3, -241)
    bytes.encode_u32(5, 4000000000)
    bytes.encode_half(9, 1.1)
    bytes.encode_float(11, -6.75)
    bytes.encode_double(15, 2.125)
    bytes.append(257)
    var copy := bytes.slice(0, 9)
    copy.bswap16(3, 3)
    var text := " 试/🙂+!"
    var data := text.to_utf8_buffer()
    var raw := Marshalls.raw_to_base64(data)
    return [bytes.hex_encode(), bytes.decode_s16(3), bytes.decode_u32(5), bytes.decode_half(9),
        bytes.decode_float(11), bytes.decode_double(15), copy.hex_encode(), text.uri_encode(),
        text.uri_encode().uri_decode(), raw, Marshalls.base64_to_utf8(raw),
        Marshalls.base64_to_raw(raw).get_string_from_utf8(), text.to_utf16_buffer().get_string_from_utf16(),
        text.to_utf32_buffer().get_string_from_utf32(), "fF002A".hex_decode().hex_encode(),
        "ABC".to_ascii_buffer().get_string_from_ascii(), typeof(data), data.size(),
        PackedInt32Array([-1, 2, -300]).to_byte_array().to_int32_array()[2]]
