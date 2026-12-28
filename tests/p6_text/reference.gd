extends SceneTree

func _initialize():
    run.call_deferred()

func run():
    var book=load("res://book.tscn").instantiate()
    root.add_child(book)
    await process_frame
    var rows=[]
    for op in ["ready","step","step","half","step","skip","restart","skip"]:
        if op=="step": book.step()
        if op=="half": book.visible_ratio=0.5
        if op=="restart": book.visible_ratio=0
        if op=="skip": book.skip()
        rows.append([op,book.get_node("Heading").text,book.get_parsed_text(),book.get_total_character_count(),
            book.visible_characters,book.visible_ratio,book.get_line_count(),book.size.x,book.size.y])
    var file=FileAccess.open("res://.godot/rows.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(rows))
    file.close()
    var choices=[]
    for flag in [true,false]:
        var button=book.choice(flag)
        button.name="Dynamic"
        for step in range(3):
            if step==1:book.add_child(button)
            if step==2:book.remove_child(button)
            var size=button.get_minimum_size()
            choices.append([button.text,button.visible,size.x,size.y])
        button.free()
    file=FileAccess.open("res://.godot/choices.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(choices))
    file.close()
    # clear/append_text edit the item stack independently of the text property.
    book.clear()
    var edits = [[book.text, book.get_parsed_text(), book.get_total_character_count()]]
    book.append_text("[color=#112233]A[/color]")
    book.append_text("𠮷")
    edits.append([book.text, book.get_parsed_text(), book.get_total_character_count()])
    book.bbcode_enabled = false
    edits.append([book.text, book.get_parsed_text(), book.get_total_character_count()])
    file = FileAccess.open("res://.godot/edits.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(edits))
    file.close()
    quit()
