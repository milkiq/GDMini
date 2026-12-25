extends Node
const Convert := preload("res://convert.gd")
var points: int = 7
var extra: int = 100
var optional: Variant = null

func offset(by: int) -> int:
    return points + Convert.identity(by)

func probe(key: String) -> Array:
    var x = Expression.new()
    var parsed := x.parse(key)
    var result = x.execute([], self, false)
    return [parsed, result, x.has_execute_failed()]

func invoke_entry(method: String) -> Array:
    var x := Expression.new()
    var fields := PackedStringArray(["actor", "n"])
    var parsed := x.parse("actor.%s(n)" % method, fields)
    var result = x.execute([self, 3], null, false)
    return [parsed, result, x.has_execute_failed()]

func named_class(wanted: String) -> Variant:
    for row in ProjectSettings.get_global_class_list():
        if row.get(&"class") == wanted:
            return load(row.path).new()
    return null

func external(key: String) -> bool:
    return Engine.has_singleton(key) and Engine.get_singleton(key) == self
