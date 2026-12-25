extends Panel

var taps: int = 0

func _on_pressed() -> void:
    taps += 1
    var score: Label = $Column/Score
    score.text = "Score: 8"
