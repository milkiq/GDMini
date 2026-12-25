extends SceneTree

func _initialize() -> void:
    var root_node = load("res://demo.tscn").instantiate()
    var music: AudioStreamPlayer = root_node.get_node("Music")
    var stream: AudioStreamInteractive = music.stream
    var playback: AudioStreamPlaybackInteractive = stream.instantiate_playback()
    var results = {}
    results["meta"] = [stream.get_clip_count(), str(stream.get_clip_name(0)), str(stream.get_clip_name(1)), stream.get_initial_clip(), stream.get_clip_auto_advance_next_clip(1), stream.get_length(), stream.is_monophonic()]
    results["formats"] = [stream.get_clip_stream(0).get_class(), stream.get_clip_stream(1).get_class()]
    results["duration"] = [stream.get_clip_stream(0).get_length(), stream.get_clip_stream(1).get_length()]
    playback.start()
    playback.mix_audio(1.0, 256)
    results["start"] = playback.get_current_clip_index()
    playback.switch_to_clip_by_name(&"Cue")
    results["requested"] = playback.get_current_clip_index()
    playback.mix_audio(1.0, 256)
    results["mixed"] = playback.get_current_clip_index()
    playback.mix_audio(1.0, int(AudioServer.get_mix_rate() * (stream.get_clip_stream(1).get_length() + 0.05)))
    results["advance"] = playback.get_current_clip_index()
    playback.stop()
    results["stopped"] = playback.is_playing()
    var f = FileAccess.open("res://native.json", FileAccess.WRITE)
    f.store_string(JSON.stringify(results))
    f.close()
    # Bundle imported samples into a second, independent source document.
    var other = AudioStreamInteractive.new()
    other.clip_count = 3
    other.set_clip_stream(0, stream.get_clip_stream(0))
    other.set_clip_stream(1, stream.get_clip_stream(1))
    var embedded = AudioStreamWAV.load_from_buffer(FileAccess.get_file_as_bytes("res://tone.wav"), {"compress/mode":2})
    if embedded.format != AudioStreamWAV.FORMAT_QOA:
        quit(2)
        return
    other.set_clip_stream(2, embedded)
    ResourceSaver.save(other, "res://bundled.tres", ResourceSaver.FLAG_BUNDLE_RESOURCES)
    root_node.free()
    quit()
