extends SceneTree
# Stock Godot using the Dummy driver. Compare sequence points in behavior,
# never timestamps or platform-specific audio mixer latency.
var root_node
var voice
var spot
var events = {}
var completions = 0

func _initialize():
    root_node = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(root_node)
    current_scene = root_node
    voice = root_node.get_node("Voice")
    spot = root_node.get_node("Spot")
    voice.finished.connect(func(): completions+=1)
    run.call_deferred()

func state(p):
    return [p.is_playing(),p.stream_paused,p.has_stream_playback()]

func observe(label):
    events[label] = [state(voice),state(spot),completions,voice.active()]

func run():
    events["resource"] = [voice.stream == spot.stream,voice.length_seconds(),
        voice.stream.mix_rate,voice.stream.stereo,voice.stream.format,voice.stream.loop_mode]
    observe("autoplay")
    voice.pause_audio()
    observe("pause")
    voice.resume_audio()
    observe("resume")
    voice.restart_at(0.05)
    voice.seek(0.025)
    observe("restart_seek")
    voice.halt()
    voice.stream_paused = true
    observe("idle_pause")
    voice.autoplay = false
    voice.play()
    root_node.remove_child(voice)
    observe("detach")
    root_node.add_child(voice)
    observe("reattach")
    voice.stream = spot.stream
    observe("replace")
    spot.play()
    observe("queue")
    await physics_frame
    await physics_frame
    observe("spatial")
    spot.stream_paused = true
    observe("spatial_paused")
    spot.stop()
    voice.play()
    observe("last_play")
    await voice.finished
    observe("completed")
    var file = FileAccess.open("res://.godot/audio.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(events))
    file.close()
    quit()
