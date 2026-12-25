extends Node2D

@onready var music: AudioStreamPlayer = $Music
@onready var speaker: AudioStreamPlayer2D = $Speaker

func _ready() -> void:
    music.play()
    speaker.play()

func cue() -> void:
    var playback = music.get_stream_playback() as AudioStreamPlaybackInteractive
    playback.switch_to_clip_by_name(&"Cue")

func interrupt() -> void:
    var playback = speaker.get_stream_playback() as AudioStreamPlaybackInteractive
    playback.switch_to_clip(1)

func index() -> int:
    var playback = music.get_stream_playback() as AudioStreamPlaybackInteractive
    return playback.get_current_clip_index()
