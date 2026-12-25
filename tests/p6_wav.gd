extends SceneTree

# Compare the importer and delivered raw PCM on the original mixer. Use the
# same unity rate for both inputs, unrelated block sizes and a complete loop.
func _initialize():
    var rows=JSON.parse_string(FileAccess.get_file_as_string("res://.godot/waves.json"))
    var results=[]
    for row in rows:
        var source=load(row.path)
        var raw=FileAccess.get_file_as_bytes(row.pcm)
        var output=AudioStreamWAV.new()
        output.format=AudioStreamWAV.FORMAT_8_BITS if row.width==1 else AudioStreamWAV.FORMAT_16_BITS
        output.stereo=row.channels==2
        output.data=raw
        var count=int(row.frames)
        var same=source.stereo==output.stereo and source.mix_rate==int(row.rate)
        if source.format!=AudioStreamWAV.FORMAT_QOA:
            same=same and source.format==output.format and source.data==raw
        var actual=source.duplicate()
        for clip in [actual,output]:
            clip.mix_rate=AudioServer.get_mix_rate()
            clip.loop_mode=AudioStreamWAV.LOOP_FORWARD
            clip.loop_begin=0
            clip.loop_end=count-1
        var a=actual.instantiate_playback()
        var b=output.instantiate_playback()
        a.start()
        b.start()
        var frames=0
        while frames<count+200:
            var block=mini(count+200-frames,723)
            var x=a.mix_audio(1.0,block)
            var y=b.mix_audio(1.0,block)
            if x.size()!=block or y.size()!=block or x!=y:
                same=false
                break
            frames+=block
        a.stop()
        b.stop()
        # Check the final source sample separately even if the mixer's
        # internal block ends exactly on a loop point.
        for clip in [actual,output]:
            clip.loop_mode=AudioStreamWAV.LOOP_DISABLED
        a=actual.instantiate_playback()
        b=output.instantiate_playback()
        a.start((count-0.5)/float(actual.mix_rate))
        b.start((count-0.5)/float(output.mix_rate))
        var last=a.mix_audio(1.0,3)
        same=same and last.size()==3 and last==b.mix_audio(1.0,3)
        a.stop()
        b.stop()
        results.append([row.path,same,frames,source.format])
    var file=FileAccess.open("res://.godot/wave-results.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(results))
    file.close()
    quit()
