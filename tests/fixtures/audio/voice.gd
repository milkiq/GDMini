extends AudioStreamPlayer

func restart_at(seconds: float):
    stop()
    play(seconds)

func pause_audio():
    stream_paused = true

func resume_audio():
    stream_paused = false

func halt():
    stop()

func active() -> bool:
    return is_playing()

func length_seconds() -> float:
    return stream.get_length()
