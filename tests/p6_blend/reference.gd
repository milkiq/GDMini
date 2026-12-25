extends SceneTree

var stage
var tree
var ledger = []
var rows = []

func _initialize():
    run.call_deferred()

func value(clip, path, start, end, discrete=false):
    var id = clip.add_track(Animation.TYPE_VALUE)
    clip.track_set_path(id,NodePath("Card:"+path))
    if discrete:
        clip.value_track_set_update_mode(id, Animation.UPDATE_DISCRETE)
    clip.track_insert_key(id,0,start)
    if start!=end:
        clip.track_insert_key(id,clip.length if not discrete else clip.length*0.5,end)

func motion(library, key, length, start, end, loop=false):
    var clip = Animation.new()
    clip.length = length
    if loop:
        clip.loop_mode = Animation.LOOP_LINEAR
    value(clip,"position",start,end)
    library.add_animation(key,clip)
    return clip

func leaf(graph,key,name):
    var node=AnimationNodeAnimation.new()
    node.animation=name
    graph.add_node(key,node)

func step(label,delta):
    tree.advance(delta)
    var card=stage.get_node("Card")
    var row=[label, card.position.x, card.position.y, card.rotation,card.modulate.r,card.visible,stage.total,
        tree["parameters/Shot/request"],stage.active_shot(),tree.get("parameters/Shot/internal_active"),
        tree["parameters/Mix/blend_amount"],tree.get("parameters/Layer/add_amount"),
        tree.get("parameters/Speed/scale"),tree.active]
    rows.append(row)

func run():
    stage=Node2D.new()
    stage.name="Stage"
    stage.set_script(load("res://stage.gd"))
    var card=Sprite2D.new()
    card.name="Card"
    stage.add_child(card)
    card.owner=stage
    card.position=Vector2(-100,-100)
    card.rotation=0.5
    var library=AnimationLibrary.new()
    var reset=motion(library,"RESET",0.001,Vector2(10,20),Vector2(10,20))
    value(reset,"rotation",0.25,0.25)
    value(reset,"modulate",Color(0.25,1,1,1),Color(0.25,1,1,1))
    value(reset,"visible",true,true,true)
    var run_clip=motion(library,"walk",1.0,Vector2(20,30),Vector2(60,50),true)
    value(run_clip,"rotation",0.25,1.25)
    var rise=motion(library,"rise",0.5,Vector2(40,10),Vector2(80,70))
    value(rise,"modulate",Color(0.5,1,1,1),Color(1,1,1,1))
    value(rise,"visible",false,true,true)
    motion(library,"shift",1.0,Vector2(18,16),Vector2(26,12),true)
    var flash=motion(library,"flash",0.75,Vector2(200,100),Vector2(110,10))
    var id=flash.add_track(Animation.TYPE_METHOD)
    flash.track_set_path(id,NodePath("."))
    for i in 3:
        flash.track_insert_key(id,i*0.25,{"method":&"hit","args":[10+i]})

    var player=AnimationPlayer.new()
    player.name="Clock"
    player.callback_mode_process=AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    player.add_animation_library("",library)
    stage.add_child(player)
    player.owner=stage
    tree=AnimationTree.new()
    tree.name="Tree"
    tree.anim_player=NodePath("../Clock")
    tree.callback_mode_process=AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    tree.callback_mode_method=AnimationMixer.ANIMATION_CALLBACK_MODE_METHOD_IMMEDIATE
    stage.add_child(tree)
    tree.owner=stage
    var graph=AnimationNodeBlendTree.new()
    leaf(graph,"Walk","walk")
    leaf(graph,"Rise","rise")
    leaf(graph,"Shift","shift")
    leaf(graph,"Flash","flash")
    graph.add_node("Mix",AnimationNodeBlend2.new())
    graph.connect_node("Mix",0,"Walk")
    graph.connect_node("Mix",1,"Rise")
    var layer=AnimationNodeAdd2.new()
    layer.sync=true
    graph.add_node("Layer",layer)
    graph.connect_node("Layer",0,"Mix")
    graph.connect_node("Layer",1,"Shift")
    graph.add_node("Speed",AnimationNodeTimeScale.new())
    graph.connect_node("Speed",0,"Layer")
    var shot=AnimationNodeOneShot.new()
    shot.fadein_time=0.25
    shot.fadeout_time=0.25
    graph.add_node("Shot",shot)
    graph.connect_node("Shot",0,"Speed")
    graph.connect_node("Shot",1,"Flash")
    graph.connect_node("output",0,"Shot")
    tree.tree_root=graph
    tree["parameters/Mix/blend_amount"]=0.25
    tree["parameters/Layer/add_amount"]=0.5
    tree.active=true
    var packed=PackedScene.new()
    packed.pack(stage)
    ResourceSaver.save(packed,"res://stage.tscn")
    root.add_child(stage)
    step("initial",0.125)
    step("move",0.125)
    tree.set("parameters/Mix/blend_amount",0.0)
    stage.set_gain(0)
    step("freeze",0.25)
    tree.set("parameters/Mix/blend_amount",1.0)
    stage.set_gain(-0.5)
    step("signed",0.0625)
    tree.set("parameters/Mix/blend_amount",0.5)
    step("half",0.0625)
    tree.set("parameters/Speed/scale",2.0)
    stage.set_gain(1.5)
    step("speed",0.125)
    tree.set("parameters/Mix/blend_amount",0.0)
    stage.set_gain(0.0)
    step("wrap",0.25)
    stage.shoot()
    for i in 9:
        step("fire"+str(i),0.125)
    stage.shoot()
    step("repeat",0.125)
    step("repeat1",0.125)
    tree.set("parameters/Shot/request",AnimationNodeOneShot.ONE_SHOT_REQUEST_ABORT)
    step("abort",0.125)
    stage.shoot()
    step("again",0.125)
    step("again1",0.125)
    tree.set("parameters/Shot/request",AnimationNodeOneShot.ONE_SHOT_REQUEST_FADE_OUT)
    for i in 4:
        step("fade"+str(i),0.125)
    tree.active=false
    step("paused",0.125)
    tree.active=true
    tree.set("parameters/Speed/scale",-1.0)
    step("restart",0.125)
    step("reverse",0.125)
    var file=FileAccess.open("res://native.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(rows))
    file.close()
    quit()
