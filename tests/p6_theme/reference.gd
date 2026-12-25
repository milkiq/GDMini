extends SceneTree

var screen
var rows=[]
func _initialize():
    run.call_deferred()

func run():
    screen=load("res://view.tscn").instantiate()
    root.add_child(screen)
    await process_frame
    await process_frame
    var label=screen.get_node("Caption")
    record("start")
    label.layout_mode=2
    record("explicit")
    label.visible_characters=0
    record("zero")
    label.visible_characters=2
    record("typed")
    label.visible_ratio=0.8
    record("ratio")
    label.visible_characters=5
    record("all")
    label.visible_ratio=0.2
    label.visible_ratio=1.0
    record("reset")
    screen.get_node("Inset/Choices/Button1").hide()
    await process_frame
    await process_frame
    record("hidden")
    var file=FileAccess.open("res://.godot/theme.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(rows))
    file.close()
    quit()

func record(key):
    var label=screen.get_node("Caption")
    var fields=[key,label.visible_characters,label.visible_ratio,label.get_total_character_count(),label.get_parsed_text(),
        label.get_theme_font_size("normal_font_size"),screen.get_node("Other").get_theme_font_size("normal_font_size"),
        screen.get_node("Inset/Choices/Button2").get_theme_font_size("font"),label.get("layout_mode"),
        screen.get_node("Card/Info").get_theme_font_size("normal_font_size"),screen.get_node("Card/Info").text]
    for name in ["Caption","Inset","Inset/Choices","Inset/Choices/Button2"]:
        var node=screen.get_node(name)
        fields.append_array([node.position.x,node.position.y,node.size.x,node.size.y])
    rows.append(fields)
