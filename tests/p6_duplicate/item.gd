extends Control

@export var action: Button
@export var external: Control
@export var score := 5
var count := 0
var fresh := 2
var ready_count := 0
var late_count := 0
var transient := 0

func _ready():
    ready_count += 1

func choose():
    count += 1

func choose_once():
    late_count += 1

func private_choice():
    transient += 1
