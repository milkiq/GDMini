extends Node
signal pulse
var count := 0

func ring() -> int:
    pulse.emit()
    count += 1
    return count

func active():
    count += 10
