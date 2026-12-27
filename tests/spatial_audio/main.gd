extends Node3D

@onready var speaker: AudioStreamPlayer3D = $Mount/Source
@onready var ear: AudioListener3D = $Ear
@onready var camera: Camera3D = $Camera
var trace := []
var completions := 0

func _ready():
    speaker.finished.connect(complete)
    var sample := speaker.stream as AudioStreamWAV
    var pending := speaker.get_stream_playback()
    trace.append([speaker.get_class(), speaker is Node3D, speaker.is_playing(), speaker.has_stream_playback(),
        pending is AudioStreamPlayback, pending.is_playing(), pending.get_playback_position(),
        speaker.get_playback_position(), speaker.get_stream_paused(), speaker.is_autoplay_enabled(),
        speaker.get_bus(), speaker.get_volume_linear(), speaker.get_max_distance(), speaker.get_unit_size(),
        speaker.get_panning_strength(), speaker.get_attenuation_model(), speaker.get_max_db(), speaker.area_mask,
        speaker.get_emission_angle(), speaker.get_attenuation_filter_cutoff_hz(), speaker.get_max_polyphony(),
        sample is AudioStream, sample is Resource, sample.get_class(), sample.get_length(), sample.get_mix_rate(),
        sample.get_loop_mode(), sample.get_loop_end(), sample.is_stereo(), sample.can_be_sampled(),
        $Flat.stream.get_length(), $Flat.stream == speaker.stream, ear.is_current(),
        get_viewport().get_audio_listener_3d() == ear, get_viewport().is_audio_listener_3d(),
        ear.get_listener_transform().basis.x.length(), AudioServer.get_bus_index(&"SFX"),
        AudioServer.get_bus_index(&"Unknown"), db_to_linear(linear_to_db(0.25))])
    speaker.play(0.03125)
    speaker.stream_paused = true
    speaker.seek(0.0625)
    trace.append([speaker.is_playing(), speaker.has_stream_playback(), speaker.get_playback_position(),
        speaker.get_stream_playback().get_playback_position(), speaker.stream_paused])

func complete():
    completions += 1

func _input(event):
    if event is InputEventScreenTouch and event.pressed:
        stage(int(event.position.x))

func stage(index: int):
    var bus := AudioServer.get_bus_index(&"SFX")
    match index:
        0:
            pass
        1:
            ear.position = Vector3(20,0,0)
        2:
            ear.rotation_degrees = Vector3(0,180,0)
        3:
            ear.clear_current()
            camera.position = Vector3(10,0,10)
        4:
            camera.position = Vector3(10,0,20)
            speaker.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
        5:
            speaker.set_attenuation_model(AudioStreamPlayer3D.ATTENUATION_INVERSE_SQUARE_DISTANCE)
        6:
            speaker.attenuation_model = AudioStreamPlayer3D.ATTENUATION_LOGARITHMIC
        7:
            speaker.attenuation_model = AudioStreamPlayer3D.ATTENUATION_DISABLED
            speaker.max_distance = 40.0
        8:
            speaker.set_max_distance(15.0)
        9:
            speaker.max_distance = 0.0
            speaker.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
            camera.position = Vector3(10,0,0)
            speaker.max_db = 1.0
        10:
            camera.position = Vector3(0,10,10)
            speaker.volume_linear = 0.75
            AudioServer.set_bus_volume_linear(bus,0.5)
        11:
            AudioServer.set_bus_mute(bus,true)
        12:
            AudioServer.set_bus_mute(bus,false)
            speaker.set_panning_strength(0.0)
        13:
            get_viewport().set_as_audio_listener_3d(false)
        14:
            get_viewport().audio_listener_enable_3d = true
            camera.clear_current(false)
            ear.make_current()
        15:
            camera.make_current()
            speaker.panning_strength = 1.0
            speaker.volume_db = 0.0
            AudioServer.set_bus_volume_db(bus,0.0)
            $Mount.position = Vector3(-10,0,0)
        16:
            speaker.bus = &"Quiet"
        17:
            speaker.bus = &"SFX"
            speaker.attenuation_model = AudioStreamPlayer3D.ATTENUATION_DISABLED
            speaker.volume_linear = 0.0

func capture_state():
    var p := speaker.get_stream_playback()
    return [speaker.playing, speaker.stream_paused, speaker.has_stream_playback(), p.is_playing(),
        ear.is_current(), get_viewport().get_audio_listener_3d() == ear, get_viewport().get_camera_3d() == camera,
        speaker.bus, speaker.global_position.x, speaker.volume_linear, speaker.get_attenuation_model(),
        speaker.max_distance, speaker.panning_strength, completions]
