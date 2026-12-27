extends SceneTree
# Negative controls against the same SDK reader used by the exporter.
var codec
var catalog = {}
var errors = []
var controls = []
var tiles

func identity(_path):
    pass

func problem(_loc, reason):
    errors.append(reason)

func value(t, _loc):
    return {"k":"Texture2D", "path":t.resource_path}

func check_case(expected):
    catalog.clear()
    errors.clear()
    codec.encode(self,tiles,"probe")
    for message in errors:
        if expected in message:
            controls.append(expected)
            return
    push_error("Missing export rejection for " + expected + ": " + str(errors))

func _initialize():
    codec = load("res://tile_codec.gd").new()
    tiles = load("res://tiles.tres")
    tiles.tile_shape = TileSet.TILE_SHAPE_ISOMETRIC
    check_case("orthogonal")
    tiles.tile_shape = TileSet.TILE_SHAPE_SQUARE
    var source = tiles.get_source(11)
    source.set_tile_animation_frames_count(Vector2i.ZERO,2)
    source.set_tile_animation_mode(Vector2i.ZERO,TileSetAtlasSource.TILE_ANIMATION_MODE_RANDOM_START_TIMES)
    check_case("random-start animated tile")
    source.set_tile_animation_mode(Vector2i.ZERO,TileSetAtlasSource.TILE_ANIMATION_MODE_DEFAULT)
    source.set_tile_animation_frames_count(Vector2i.ZERO,1)
    var data = tiles.get_source(7).get_tile_data(Vector2i(1,1),0)
    tiles.set_physics_layer_physics_material(0,PhysicsMaterial.new())
    check_case("tile physics material")
    tiles.set_physics_layer_physics_material(0,null)
    data.set_collision_polygon_points(0,0,PackedVector2Array([Vector2(-2,0),Vector2(0,0),Vector2(2,0)]))
    check_case("degenerate tile contour")
    errors.clear()
    codec.property(self,{"type":"TileMapLayer"},"tile_map_data",PackedByteArray([1,0]),"probe")
    if errors.size()==1 and "unsupported or truncated" in errors[0]:
        controls.append("malformed")
    FileAccess.open("res://.godot/rejections.json",FileAccess.WRITE).store_string(JSON.stringify(controls))
    quit()
