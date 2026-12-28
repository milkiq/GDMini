extends Node3D

@onready var actor: AnimatedSprite3D = $Actor
@onready var clock: AnimatedSprite3D = $Clock
var trace = []
var deltas = []
var ticks = 0

func _clip():
    trace.append("clip")

func _finish():
    trace.append("finish")

func _loop():
    trace.append("loop")

func _step():
    trace.append("step")

func _frames():
    trace.append("frames")

func _rect(rect: Rect2):
    trace.append_array([rect.position.x, rect.position.y, rect.size.x, rect.size.y])

func _ready():
    var tile: Sprite3D = $Tile
    var hud: AnimatedSprite2D = $HUD
    var book: SpriteFrames = actor.sprite_frames
    var stamp: AtlasTexture = book.get_frame_texture("walk", 1)
    trace.append_array([actor.is_playing(), actor.animation, actor.get_autoplay(), actor.is_flipped_h(),
        actor.get_billboard_mode(), actor.get_draw_flag(SpriteBase3D.FLAG_DOUBLE_SIDED),
        hud.sprite_frames == book, stamp.atlas == tile.texture, stamp.has_filter_clip(),
        stamp.get_width(), stamp.get_height(), book.get_animation_names()[0],
        book.get_frame_duration("walk", 1), book.get_animation_loop_mode("ping")])
    actor.pause()
    actor.set_frame_and_progress(1, 0.375)
    _rect(actor.get_item_rect())
    _rect(tile.get_item_rect())
    _rect(stamp.get_region())
    _rect(stamp.get_margin())
    trace.append_array([actor.frame, actor.frame_progress, tile.frame_coords.x, tile.frame_coords.y])
    tile.hframes = 3
    trace.append(tile.frame)
    tile.set_hframes(2)
    tile.set_frame_coords(Vector2i(1, 1))
    trace.append(tile.get_frame())
    var extra = SpriteFrames.new()
    extra.add_frame("default", stamp, 1.25)
    extra.add_frame("default", null, 0.5)
    extra.duplicate_animation("default", "echo")
    extra.remove_frame("default", 1)
    var live = AnimatedSprite3D.new()
    live.sprite_frames = extra
    live.play_backwards("echo")
    trace.append_array([live.get_playing_speed(), live.frame, live.frame_progress,
        extra.get_frame_count("default"), extra.get_frame_count("echo")])
    live.free()

func _process(delta):
    if ticks >= 38:
        return
    ticks += 1
    deltas.append(delta)
    trace.append_array([clock.frame, clock.frame_progress, clock.get_playing_speed(), clock.is_playing()])
    if ticks == 9:
        clock.sprite_frames = actor.sprite_frames
        clock.play_backwards("appear")
    elif ticks == 16:
        clock.play("ping")
    elif ticks == 25:
        clock.play("walk", 0.5)
    elif ticks == 28:
        clock.pause()
    elif ticks == 30:
        clock.play()
    elif ticks == 34:
        clock.speed_scale = -1.0
    elif ticks == 37:
        clock.stop()
