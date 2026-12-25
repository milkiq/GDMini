extends Node2D

# Navigation, collision and rendering read the same native TileMapLayer.
const WALL := Vector2i(1, 0)
const STEP_SECONDS := 0.2
var grid := AStarGrid2D.new()
var start := Vector2i.ZERO
var cell := Vector2i.ZERO
var target := Vector2i.ZERO
var pending := Vector2i.ZERO
var next := Vector2i.ZERO
var travel_left := 0.0
var automatic := false
var delivered := false
var blocked := false

@onready var tiles: TileMapLayer = $Board/Tiles
@onready var bot: CharacterBody2D = $Board/Bot
@onready var battery: Sprite2D = $Board/Battery
@onready var dock: Sprite2D = $Board/Dock
@onready var status: Label = $Status
@onready var pilot: Button = $Console/Auto

func _ready():
    grid.region = tiles.get_used_rect()
    grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_NEVER
    grid.update()
    for wall in tiles.get_used_cells_by_id(0, WALL):
        grid.set_point_solid(wall)
    start = tiles.local_to_map(bot.position)
    reset()

func reset():
    cell = start
    next = start
    pending = Vector2i.ZERO
    travel_left = 0.0
    bot.position = tiles.map_to_local(start)
    bot.velocity = Vector2.ZERO
    battery.show()
    target = tiles.local_to_map(battery.position)
    automatic = false
    delivered = false
    blocked = false
    _refresh()

func _refresh():
    if automatic:
        pilot.text = "Pause route"
    else:
        pilot.text = "Auto route"
    if delivered:
        status.text = "Delivered!  Reset to play again."
    elif blocked:
        status.text = "Wall!  Try another direction."
    elif battery.visible:
        status.text = "1 / 2    Pick up the gold cell"
    else:
        status.text = "2 / 2    Reach the purple dock"

func toggle_route():
    if delivered:
        return
    pending = Vector2i.ZERO
    blocked = false
    automatic = not automatic
    _refresh()

func _manual(direction: Vector2i):
    if delivered:
        return
    automatic = false
    pending = direction
    _refresh()

func up():
    _manual(Vector2i.UP)

func left():
    _manual(Vector2i.LEFT)

func right():
    _manual(Vector2i.RIGHT)

func down():
    _manual(Vector2i.DOWN)

func _stop_at_wall():
    blocked = true
    automatic = false
    travel_left = 0.0
    bot.position = tiles.map_to_local(cell)
    bot.velocity = Vector2.ZERO
    _refresh()

func _physics_process(delta: float):
    if delivered:
        return
    if travel_left <= 0.0:
        if automatic:
            var route := grid.get_id_path(cell, target)
            if route.size() < 2:
                _stop_at_wall()
                return
            pending = route[1] - cell
        if pending == Vector2i.ZERO:
            return
        next = cell + pending
        pending = Vector2i.ZERO
        var offset := tiles.map_to_local(next) - bot.position
        if bot.move_and_collide(offset, true) != null:
            _stop_at_wall()
            return
        blocked = false
        travel_left = STEP_SECONDS
        _refresh()

    # Land on the exact tile centre even when the physics step changes.
    var remaining := tiles.map_to_local(next) - bot.position
    if travel_left <= delta + 0.000001:
        bot.velocity = remaining * (1.0 / delta)
    else:
        bot.velocity = remaining * (1.0 / travel_left)
    if bot.move_and_slide():
        _stop_at_wall()
        return
    travel_left -= delta
    if travel_left <= 0.000001:
        travel_left = 0.0
        bot.velocity = Vector2.ZERO
        bot.position = tiles.map_to_local(next)
        cell = next
        if cell == target:
            if battery.visible:
                battery.hide()
                target = tiles.local_to_map(dock.position)
            else:
                delivered = true
                automatic = false
            _refresh()
