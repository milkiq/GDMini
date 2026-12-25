extends RefCounted

# Independent of the exporter. Build an alpha reference at the exact positions
# of Godot's live Label clusters, including ligatures, kerning and paragraph gaps.
func capture(label: Label, path: String):
    var ts = TextServerManager.get_primary_interface()
    var font: FontFile = label.get_theme_font("font")
    var size = label.get_rendered_font_size()
    var dest = Image.create_empty(int(label.size.x),int(label.size.y),false,Image.FORMAT_RGBA8)
    dest.fill(Color.TRANSPARENT)
    var start = 0
    for line in label.text.split("\n"):
        var text = ts.create_shaped_text()
        ts.shaped_text_add_string(text,line,font.get_rids(),size)
        ts.shaped_text_shape(text)
        for glyph in ts.shaped_text_get_glyphs(text):
            var cluster = label.get_character_bounds(start + glyph.start)
            if not cluster.has_area():
                push_error("Missing native character rectangle")
                return
            var phases = 4 if size == 16 else 2
            var at = cluster.position + Vector2(0,font.get_ascent(size)) + glyph.offset
            var pixel = roundi(at.x*phases)
            var variant = glyph.index | ((pixel % phases) << 27)
            var rid = glyph.font_rid
            var sz = Vector2i(size,0)
            ts.font_render_glyph(rid,sz,variant)
            var page = ts.font_get_glyph_texture_idx(rid,sz,variant)
            if page < 0:
                continue
            var uv = Rect2i(ts.font_get_glyph_uv_rect(rid,sz,variant))
            var offset = ts.font_get_glyph_offset(rid,sz,variant)
            var bitmap = ts.font_get_texture_image(rid,sz,page).get_region(uv)
            bitmap.convert(Image.FORMAT_RGBA8)
            dest.blend_rect(bitmap,Rect2i(Vector2i.ZERO,uv.size),Vector2i(pixel / phases,floori(at.y)) + Vector2i(offset))
        ts.free_rid(text)
        start += line.length() + 1
    if dest.save_png(path) != OK:
        push_error("Cannot write native alpha reference")
