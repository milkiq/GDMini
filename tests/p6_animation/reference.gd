extends SceneTree

var stage: Node2D
var player: AnimationPlayer
var results = []

func _initialize():
    run.call_deferred()

func add_track(clip, type, path):
    var i = clip.add_track(type)
    clip.track_set_path(i,NodePath(path))
    return i

func run():
    var a = load("res://a.png")
    var b = load("res://b.png")
    var clip = Animation.new()
    var i = add_track(clip,Animation.TYPE_BEZIER,"%Card:position:x")
    clip.bezier_track_insert_key(i,0,10,Vector2(-0.1,0),Vector2(0.2,80))
    clip.bezier_track_insert_key(i,0.5,32,Vector2(-0.3,25),Vector2(0.15,-58))
    # A final key beyond playback length still shapes the final curve segment.
    clip.bezier_track_insert_key(i,1.125,96,Vector2(-0.02,30),Vector2(0.1,0))
    i = add_track(clip,Animation.TYPE_VALUE,"Card:texture")
    clip.value_track_set_update_mode(i,Animation.UPDATE_DISCRETE)
    clip.track_insert_key(i,0,a)
    clip.track_insert_key(i,0.375,b)
    clip.track_insert_key(i,0.875,null)
    i = add_track(clip,Animation.TYPE_METHOD,".")
    for n in range(4):
        clip.track_insert_key(i,n*0.25,{"method":&"hit","args":[n+1]})
    i = add_track(clip,Animation.TYPE_AUDIO,"Music")
    clip.audio_track_insert_key(i,0.25,load("res://cue.mp3"),0.1,0.02)
    var library = AnimationLibrary.new()
    library.add_animation("demo",clip)
    var repeat_clip = clip.duplicate(true)
    repeat_clip.loop_mode = Animation.LOOP_LINEAR
    library.add_animation("repeat",repeat_clip)
    stage = Node2D.new()
    stage.name = "Stage"
    stage.set_script(load("res://stage.gd"))
    var card = Sprite2D.new()
    card.name = "Card"
    card.unique_name_in_owner = true
    stage.add_child(card)
    card.owner = stage
    var music = AudioStreamPlayer.new()
    music.name = "Music"
    stage.add_child(music)
    music.owner = stage
    player = AnimationPlayer.new()
    player.name = "Clock"
    player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    player.callback_mode_method = AnimationMixer.ANIMATION_CALLBACK_MODE_METHOD_IMMEDIATE
    player.add_animation_library("",library)
    stage.add_child(player)
    player.owner = stage
    var packed = PackedScene.new()
    packed.pack(stage)
    ResourceSaver.save(packed,"res://stage.tscn")
    root.add_child(stage)
    player.play("demo")
    step("init",0)
    step("start",0.15)
    step("one",0.1)
    step("texture",0.125)
    player.pause()
    capture("paused")
    player.play()
    step("two",0.125)
    player.seek(0.75,true,true)
    capture("pose_only")
    player.seek(0.25,true)
    capture("seek")
    step("multi",0.625)
    step("finish",0.125)
    player.play_backwards("demo")
    step("reverse",0.58)
    player.stop()
    capture("stop")
    player.play("repeat")
    step("repeat",0.95)
    step("wrap",0.16)
    stage.count = 0
    player.seek(0.55,true)
    capture("seek_forward")
    player.seek(0.34,true)
    capture("seek_backward")
    player.seek(0.05,true,true)
    capture("seek_pose")
    var f = FileAccess.open("res://native.json", FileAccess.WRITE)
    f.store_string(JSON.stringify(results))
    f.close()
    player.stop()
    stage.free()
    # Give the headless audio driver time to release queued polyphonic voices.
    # All event observations above use manual advance and are already saved.
    await create_timer(0.16).timeout
    quit()

func step(label,delta):
    player.advance(delta)
    capture(label)

func capture(label):
    var card = stage.get_node("Card")
    results.append([label,card.position.x,card.texture.resource_path if card.texture else null,stage.count,player.is_playing()])
