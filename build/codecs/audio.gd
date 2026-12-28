extends RefCounted

func accepts(v) -> bool:
    return v is AudioStream or v is AudioBusLayout or v is AudioEffect

func _effect(v):
    var info = {"kind":v.get_class() if v != null else "null", "properties":{}}
    if v == null:
        return info
    if v.get_script() != null or v.resource_local_to_scene:
        info.kind = "custom effect"
        return info
    if v.resource_path.begins_with("res://"):
        info.path = v.resource_path
    if v is AudioEffectAmplify:
        info.properties.volume_db = null if v.volume_db == -INF else v.volume_db
    elif v is AudioEffectPanner:
        info.properties.pan = v.pan
    elif v is AudioEffectReverb:
        info.properties = {"predelay_msec":v.predelay_msec, "predelay_feedback":v.predelay_feedback,
            "room_size":v.room_size, "damping":v.damping, "spread":v.spread,
            "hipass":v.hipass, "dry":v.dry, "wet":v.wet}
    elif v is AudioEffectSpectrumAnalyzer:
        info.properties = {"buffer_length":v.buffer_length, "fft_size":v.fft_size}
    elif v is AudioEffectCapture:
        info.properties.buffer_length = v.buffer_length
    elif v is AudioEffectFilter:
        info.properties = {"cutoff_hz":v.cutoff_hz, "resonance":v.resonance, "gain":v.gain, "db":v.db}
    return info

# Read the actual resource, never install it into the exporter's global
# mixer. A project can preload several layouts without changing its default.
func _layout(layout):
    var rows = []
    for prop in layout.get_property_list():
        if not prop.name.begins_with("bus/"):
            continue
        var index = int(prop.name.get_slice("/", 1))
        if prop.name.ends_with("/name"):
            var prefix = "bus/" + str(index) + "/"
            var db = layout.get(prefix+"volume_db")
            rows.append({"name":str(layout.get(prop.name)), "send":str(layout.get(prefix+"send")),
                "db":null if db == -INF else db, "mute":layout.get(prefix+"mute"),
                "solo":layout.get(prefix+"solo"), "bypass":layout.get(prefix+"bypass_fx"), "effects":0})
        elif "/effect/" in prop.name and prop.name.ends_with("/effect"):
            if rows[index].effects is int:
                rows[index].effects = []
            rows[index].effects.append({"effect":_effect(layout.get(prop.name)),
                "enabled":layout.get(prop.name.get_base_dir()+"/enabled")})
    return rows

# AudioServer has already resolved the project's default AudioBusLayout,
# including binary resources and UID paths. Keep the stock layout implicit.
func read_buses():
    var rows = []
    for i in range(AudioServer.get_bus_count()):
        var db = AudioServer.get_bus_volume_db(i)
        var effects = []
        for j in range(AudioServer.get_bus_effect_count(i)):
            effects.append({"effect":_effect(AudioServer.get_bus_effect(i,j)),
                "enabled":AudioServer.is_bus_effect_enabled(i,j)})
        rows.append({"name":AudioServer.get_bus_name(i), "send":str(AudioServer.get_bus_send(i)),
            "db":null if db == -INF else db, "mute":AudioServer.is_bus_mute(i),
            "solo":AudioServer.is_bus_solo(i), "bypass":AudioServer.is_bus_bypassing_effects(i),
            "effects":0 if effects.is_empty() else effects})
    if rows.size() == 1:
        var m = rows[0]
        if m.name == "Master" and m.send.is_empty() and m.db == 0 and not m.mute and not m.solo and not m.bypass and m.effects == 0:
            return []
    return rows

func _sample_data(reader, stream, path):
    # Only the disposable importer sees these bytes. The linker emits a
    # regular external file. Preserve compressed packets when available.
    if stream is AudioStreamOggVorbis:
        var sequence = stream.packet_sequence
        var pages = []
        for group in sequence.get_packet_data():
            var page = []
            for packet in group:
                page.append(Marshalls.raw_to_base64(packet))
            pages.append(page)
        return {"pages":pages,"granules":Array(sequence.get_packet_granule_positions())}
    if stream is AudioStreamMP3:
        return {"bytes":Marshalls.raw_to_base64(stream.data)}
    if stream.format in [AudioStreamWAV.FORMAT_8_BITS, AudioStreamWAV.FORMAT_16_BITS]:
        return {"bytes":Marshalls.raw_to_base64(stream.data), "width":stream.format+1}
    if stream.format != AudioStreamWAV.FORMAT_QOA:
        reader.problem(path, "unsupported embedded WAV encoding")
        return {}
    # save_to_wav does not accept QOA. Ask Godot's own mixer for source-rate
    # PCM, without re-encoding the game in a separate runtime decoder.
    var frames = roundi(stream.get_length() * stream.mix_rate)
    if frames <= 0:
        reader.problem(path, "empty embedded QOA")
        return {}
    var channels = 2 if stream.stereo else 1
    # At unity the stock cubic resampler returns its y1 tap (two history
    # samples). Its last short refill can report end of stream before that
    # history has drained. Re-seek once for the remaining samples, without
    # introducing a loop point or reading past a compressed frame boundary.
    var copy = stream.duplicate()
    copy.mix_rate = AudioServer.get_mix_rate()
    copy.loop_mode = AudioStreamWAV.LOOP_DISABLED
    var playback = copy.instantiate_playback()
    var bytes = PackedByteArray()
    bytes.resize(frames * channels * 2)
    var written = 0
    var tail = false
    playback.start()
    playback.mix_audio(1.0,2)
    while written < frames:
        var count = mini(4096,frames-written)
        var samples = playback.mix_audio(1.0, count)
        for sample in samples:
            var offset = written * channels * 2
            bytes.encode_s16(offset,clampi(roundi(sample.x*32767.0),-32768,32767))
            if channels == 2:
                bytes.encode_s16(offset+2,clampi(roundi(sample.y*32767.0),-32768,32767))
            written += 1
        if samples.size() < count:
            if tail:
                break
            playback.stop()
            playback = copy.instantiate_playback()
            # WAV seeks truncate to the containing source frame.
            playback.start((written + 0.25) / float(copy.mix_rate))
            playback.mix_audio(1.0,2)
            tail = true
    playback.stop()
    if written != frames:
        reader.problem(path, "truncated embedded QOA")
    return {"bytes":Marshalls.raw_to_base64(bytes), "width":2}

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc, "expected shared project-local audio, got " + v.get_class())
        return null
    var ref = {"k":v.get_class(), "path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    if v is AudioBusLayout:
        reader.catalog[path] = {"kind":ref.k, "dependencies":[], "buses":_layout(v)}
        return ref
    if v is AudioEffect:
        reader.catalog[path] = {"kind":ref.k, "dependencies":[], "effect":_effect(v)}
        return ref
    var pan = ProjectSettings.get_setting("audio/general/2d_panning_strength",0.5)
    if v is AudioStreamGenerator:
        reader.catalog[path] = {"kind":ref.k, "dependencies":[], "panning":pan,
            "mode":v.mix_rate_mode, "rate":v.mix_rate, "seconds":v.buffer_length}
        return ref
    if v is AudioStreamPolyphonic:
        reader.catalog[path] = {"kind":ref.k, "dependencies":[], "panning":pan, "polyphony":v.polyphony}
        return ref
    if v is AudioStreamRandomizer or v is AudioStreamSynchronized or v is AudioStreamPlaylist:
        var group = {"kind":ref.k, "dependencies":[], "panning":pan, "streams":[]}
        reader.catalog[path] = group
        var randomizer = v is AudioStreamRandomizer
        var playlist = v is AudioStreamPlaylist
        if randomizer:
            group.mode = v.playback_mode
            group.pitch = v.random_pitch
            group.volume = v.random_volume_offset_db
        elif playlist:
            group.loop = v.loop
            group.shuffle = v.shuffle
            group.fade = v.fade_time
        var count = v.streams_count if randomizer else v.stream_count
        for i in range(count):
            var child
            if playlist:
                child = v.get_list_stream(i)
            else:
                child = v.get_stream(i) if randomizer else v.get_sync_stream(i)
            var item = {"path":null}
            if child != null:
                var substream = reader.value(child, path + "#stream_" + str(i))
                if substream == null:
                    continue
                item.path = substream.path
                if not group.dependencies.has(item.path):
                    group.dependencies.append(item.path)
            if randomizer:
                item.weight = v.get_stream_probability_weight(i)
            elif not playlist:
                var db = v.get_sync_stream_volume(i)
                item.db = null if db == -INF else db
            group.streams.append(item)
        return ref
    if v is AudioStreamInteractive:
        var info = {"kind":ref.k, "dependencies":[], "panning":pan, "initial":v.initial_clip, "clips":[], "transitions":[]}
        reader.catalog[path] = info
        for i in range(v.clip_count):
            var clip = v.get_clip_stream(i)
            if not (clip is AudioStreamWAV or clip is AudioStreamOggVorbis or clip is AudioStreamMP3):
                reader.problem(path, "clip %d requires a WAV, Ogg Vorbis or MP3 stream" % i)
                continue
            var sub = reader.value(clip, path + "#clip_" + str(i))
            if sub == null:
                continue
            if not info.dependencies.has(sub.path):
                info.dependencies.append(sub.path)
            info.clips.append({"name":str(v.get_clip_name(i)), "path":sub.path,
                "advance":v.get_clip_auto_advance(i), "next":v.get_clip_auto_advance_next_clip(i)})
        var pairs = v.get_transition_list()
        for i in range(0, pairs.size(), 2):
            var a = pairs[i]
            var b = pairs[i+1]
            if v.is_transition_using_filler_clip(a, b):
                reader.problem(path,"unsupported interactive filler clip")
            info.transitions.append({"from":a, "to":b, "when":v.get_transition_from_time(a,b),
                "seek":v.get_transition_to_time(a,b), "fade":v.get_transition_fade_mode(a,b),
                "beats":v.get_transition_fade_beats(a,b), "hold":v.is_transition_holding_previous(a,b)})
        return ref
    var extensions = {"AudioStreamWAV":"wav", "AudioStreamOggVorbis":"ogg", "AudioStreamMP3":"mp3"}
    var embedded = path.contains("::") or path.get_extension().to_lower() in ["tres", "res"]
    if not extensions.has(ref.k) or (not embedded and path.get_extension().to_lower() != extensions[ref.k]):
        reader.problem(loc, "expected WAV, Ogg Vorbis or MP3, got " + v.get_class())
        return null
    if v is AudioStreamOggVorbis or v is AudioStreamMP3:
        reader.catalog[path] = {"kind":ref.k, "dependencies":[], "duration":v.get_length(),
            "loop":v.loop, "offset":v.loop_offset, "bpm":v.bpm, "beats":v.beat_count,
            "bar":v.bar_beats, "panning":pan}
        if embedded:
            reader.catalog[path].embedded = _sample_data(reader,v,path)
        return ref
    # The imported stream is authoritative when the importer has changed
    # samples, channel count or sample rate. Read the result from Godot so
    # the exporter never has to guess its trim threshold or normalization.
    var options = ConfigFile.new()
    if not embedded and options.load(path+".import") != OK:
        reader.problem(path, "missing WAV import parameters")
        return null
    var processed = embedded
    for setting in ["force/8_bit","force/mono","force/max_rate","edit/trim","edit/normalize"]:
        if options.get_value("params",setting,false):
            processed = true
    reader.catalog[path] = {"kind":"AudioStreamWAV","dependencies":[],
        "duration":v.get_length(), "rate":v.mix_rate, "stereo":v.stereo, "format":v.format,
        "loop":v.loop_mode, "begin":v.loop_begin, "end":v.loop_end,
        "panning":pan}
    if processed:
        reader.catalog[path].embedded = _sample_data(reader,v,path)
    return ref
