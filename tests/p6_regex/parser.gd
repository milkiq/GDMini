extends Node

var token: RegEx = RegEx.create_from_string("(?<word>[a-zA-Z_\\p{Han}\\p{Katakana}]+)(?:\\:(?<count>\\d+))?")
var blank := RegEx.create_from_string("(?=.)")
var line := RegEx.create_from_string("^(?<one>.*)$")
var bracket := RegEx.create_from_string("{{(.*?)}}")
var gap := RegEx.new()
var compiled := -1

func _ready():
    compiled = gap.compile("\\s+", true)

func parse(text: String, offset: int, end: int):
    return token.search_all(text, offset, end)

func pick(text: String) -> String:
    var patterns: Dictionary = {1: token}
    var matcher = patterns.get(1)
    var hit = matcher.search(text)
    if hit:
        return hit.strings[0]
    return ""
