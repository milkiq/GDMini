extends SceneTree

func _initialize():
    run.call_deferred()

func run():
    var capture := AudioEffectCapture.new()
    capture.buffer_length = 0.8
    AudioServer.add_bus_effect(0,capture)
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    var rows := []
    for index in 18:
        scene.stage(index)
        # Drain device latency and the server's one-block gain ramp.
        await physics_frame
        await physics_frame
        capture.clear_buffer()
        while capture.get_frames_available() < 12288:
            await process_frame
        capture.get_buffer(capture.get_frames_available()-2048)
        var peak := Vector2.ZERO
        for frame in capture.get_buffer(2048):
            peak = peak.max(frame.abs())
        rows.append([scene.capture_state(), peak.x, peak.y])
    var player: AudioStreamPlayer3D = scene.speaker
    player.stream_paused = true
    scene.trace.append(scene.capture_state())
    player.stream_paused = false
    scene.trace.append(scene.capture_state())
    player.stop()
    scene.trace.append([player.playing, player.has_stream_playback(), player.get_playback_position(), scene.completions])
    print("AUDIO_LAB=",JSON.stringify([scene.trace,rows],"",true,true))
    AudioServer.remove_bus_effect(0,0)
    scene.queue_free()
    await create_timer(0.5).timeout
    quit()
