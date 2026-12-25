extends Node2D

@onready var chip: Polygon2D = $Chip
var motion: Tween
var marks := 0
var steps := 0
var loops := 0
var endings := 0

func _ready():
    motion = create_tween()
    motion.pause()
    motion.set_loops(2)
    motion.tween_property(chip, ^"position", Vector2(76, 48), 0.25).from(Vector2(12, 16)).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
    motion.parallel().tween_property(chip, ^"modulate", Color(0.5, 1, 0.5, 1), 0.125).from(Color.WHITE).set_delay(0.0625)
    motion.tween_interval(0.0625)
    motion.tween_callback(mark)
    motion.tween_property(chip, ^"position:x", 16.0, 0.125).as_relative()
    motion.step_finished.connect(step_done)
    motion.loop_finished.connect(loop_done)
    motion.finished.connect(done)

func mark():
    marks += 1

func step_done(_step: int):
    steps += 1

func loop_done(_loop: int):
    loops += 1

func done():
    endings += 1
