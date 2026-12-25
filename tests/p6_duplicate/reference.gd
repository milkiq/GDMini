extends SceneTree

var rows=[]
func _initialize():
    run.call_deferred()

func snapshot(tag, item, view):
    var b=item.get_child(0)
    rows.append([tag, str(item.name), str(b.name), item.action == b, item.external == view,
        item.is_in_group("authored"),item.is_in_group("later"),b.is_in_group("cta"),
        b.is_in_group("live"),item.owner == view,b.owner == view,b.unique_name_in_owner,
        item.visible,item.offset_left,b.text,b.disabled,item.score,item.fresh,item.get_meta("rank",0),
        item.get_meta("extra",0),item.ready_count,item.count,item.late_count,item.transient,view.accepted])

func run():
    var profiles={}
    for key in JSON.parse_string(FileAccess.get_file_as_string("res://profiles.json")):
        var fields=[]
        for info in ClassDB.class_get_property_list(key,true):
            if info.usage&PROPERTY_USAGE_STORAGE:
                fields.append(str(info.name))
        profiles[key]=fields
    var audit=FileAccess.open("res://.godot/storage.json",FileAccess.WRITE)
    audit.store_string(JSON.stringify(profiles))
    audit.close()
    var screen=load("res://view.tscn").instantiate()
    root.add_child(screen)
    var item=screen.prototype_view
    item.add_to_group("later")
    item.action.add_to_group("live")
    item.action.pressed.connect(item.choose_once,CONNECT_PERSIST | CONNECT_ONE_SHOT)
    item.action.pressed.connect(item.private_choice)
    item.set_meta("extra",12)
    item.score=21
    item.fresh=86
    item.action.text="NOW"
    item.action.disabled=true
    item.offset_left=18.0
    snapshot("source",item,screen)
    var panel=screen.make_panel()
    snapshot("recreated",panel.prototype_view,panel)
    panel.name="Other"
    root.add_child(panel)
    panel.prototype_view.action.pressed.emit()
    snapshot("recreated pressed",panel.prototype_view,panel)
    var copy=screen.make_option()
    snapshot("copy",copy,screen)
    copy.name="Option"
    copy.show()
    screen.add_child(copy)
    snapshot("mounted",copy,screen)
    copy.action.pressed.emit()
    snapshot("copy pressed",copy,screen)
    copy.action.pressed.emit()
    snapshot("copy pressed again",copy,screen)
    snapshot("source untouched",item,screen)
    var next=copy.duplicate()
    snapshot("copy after one shot",next,screen)
    next.name="Next"
    screen.add_child(next)
    next.action.pressed.emit()
    snapshot("next pressed",next,screen)
    item.action.pressed.emit()
    snapshot("source pressed",item,screen)
    copy.action.pressed.disconnect(copy.choose)
    var detached=copy.duplicate(7)
    detached.name="Detached"
    screen.add_child(detached)
    detached.action.pressed.emit()
    snapshot("copy after disconnect",detached,screen)
    var out=FileAccess.open("res://.godot/rows.json",FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    quit()
