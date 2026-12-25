extends Node

var rule: ScoreRule
var other: ScoreRule
var label: ScoreLabel
var result := 0
var script_name: StringName
var found := false

func _ready() -> void:
    rule = ScoreRule.new()
    rule.amount = 9
    result = rule.apply(3)
    other = rule.copy_rule()
    other.amount += 2
    label = ScoreLabel.new()
    label.score = other.apply(2)
    script_name = label.kind()
    set_meta(&"current", rule)
    found = has_meta(&"current")

func get_rule() -> ScoreRule:
    return get_meta(&"current", null)

func detach() -> void:
    set_meta(&"current", null)
    found = has_meta(&"current")

func same_script() -> bool:
    return rule.get_script() == ScoreRule

func identify(kind: GDScript) -> StringName:
    return kind.get_global_name()

func name_of_rule() -> StringName:
    return identify(ScoreRule)
