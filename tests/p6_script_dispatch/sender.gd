extends Node2D
signal pulse(value: int)

@warning_ignore("native_method_override")
func is_class(kind) -> bool:
    return kind == "CustomIdentity"

func send(value: int):
    pulse.emit(value)
