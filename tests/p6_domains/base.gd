class_name BaseRoute
extends Node
@export var target: CharacterBody2D

func update_route():
    advance()

func advance():
    target.velocity = Vector2(120.0, -60.0)
    target.move_and_slide()
