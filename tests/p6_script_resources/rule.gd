class_name ScoreRule
extends Resource

@export var amount := 4
var runs: int = 0

func apply(value: int) -> int:
    runs += 1
    return amount * value

func copy_rule() -> ScoreRule:
    return duplicate(false) as ScoreRule
