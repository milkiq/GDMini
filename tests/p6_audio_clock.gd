extends SceneTree

# This reference drives the 4.8 mixer directly. The second half observes a
# real player, whose control-thread cleanup follows the audio callback.
var records := {}
var player: AudioStreamPlayer
var held: AudioStreamPlaybackInteractive
var signal_rows := []

func tone(seconds: float, loop: bool = false) -> AudioStreamWAV:
    var wave := AudioStreamWAV.new()
    wave.format = AudioStreamWAV.FORMAT_16_BITS
    wave.mix_rate = int(AudioServer.get_mix_rate())
    var bytes := PackedByteArray()
    bytes.resize(roundi(seconds * wave.mix_rate) * 2)
    bytes.fill(33)
    wave.data = bytes
    if loop:
        wave.loop_mode = AudioStreamWAV.LOOP_FORWARD
        wave.loop_end = bytes.size() / 2 - 1
    return wave

func clips(tail: bool = false) -> AudioStreamInteractive:
    var stream := AudioStreamInteractive.new()
    stream.clip_count = 2
    stream.set_clip_name(0, &"Intro")
    stream.set_clip_name(1, &"Cue")
    stream.set_clip_stream(0, tone(0.12, tail))
    stream.set_clip_stream(1, tone(0.04 if tail else 0.5))
    stream.set_clip_auto_advance(0, AudioStreamInteractive.AUTO_ADVANCE_ENABLED)
    stream.set_clip_auto_advance_next_clip(0, 0)
    stream.add_transition(0, 1, AudioStreamInteractive.TRANSITION_FROM_TIME_IMMEDIATE,
        AudioStreamInteractive.TRANSITION_TO_TIME_START,
        AudioStreamInteractive.FADE_OUT if tail else AudioStreamInteractive.FADE_DISABLED, 0.2)
    return stream

func row(voice: AudioStreamPlaybackInteractive):
    return [voice.is_playing(), voice.get_current_clip_index(), voice.get_playback_position()]

func advance(voice: AudioStreamPlaybackInteractive, seconds: float, pitch: float) -> void:
    voice.mix_audio(pitch, roundi(AudioServer.get_mix_rate() * seconds))

func _initialize() -> void:
    for rate in [0.5, 1.0, 2.0]:
        var voice = clips().instantiate_playback()
        voice.start()
        var rows = [row(voice)]
        for seconds in [0.08, 0.08]:
            advance(voice, seconds, rate)
            rows.append(row(voice))
        voice.switch_to_clip_by_name(&"Cue")
        advance(voice, 0.05, rate)
        rows.append([voice.is_playing()])
        records[str(rate)] = rows
        voice.stop()
    var transition = clips(true).instantiate_playback()
    transition.start()
    advance(transition, 0.04, 1.0)
    transition.switch_to_clip(1)
    var tail = [row(transition)]
    for seconds in [0.02, 0.06, 0.1, 0.05]:
        advance(transition, seconds, 2.0)
        tail.append(row(transition))
    transition.stop()
    records.tail = tail
    call_deferred(&"exercise")

func state():
    return [player.has_stream_playback(), player.is_playing(), held.get_current_clip_index(), player.get_playback_position()]

func until_end() -> void:
    var end := Time.get_ticks_msec() + 3000
    while player.has_stream_playback() and Time.get_ticks_msec() < end:
        OS.delay_msec(2)
        await process_frame
    if player.has_stream_playback():
        quit(2)

func exercise():
    player = AudioStreamPlayer.new()
    root.add_child(player)
    player.stream = clips()
    player.finished.connect(func(): signal_rows.append(state()))
    player.play()
    held = player.get_stream_playback()
    var observations = [state()]
    await until_end()
    observations.append(state())
    var first = held
    player.play()
    held = player.get_stream_playback()
    observations.append([held != first, state()])
    held.switch_to_clip_by_name(&"Cue")
    observations.append(state())
    await until_end()
    observations.append(state())
    records.player = observations
    records.finished = signal_rows
    var out = FileAccess.open("res://clock.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(records))
    out.close()
    quit()
