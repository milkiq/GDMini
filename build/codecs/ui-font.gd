extends RefCounted

# Only called from a clean, headless stock editor after the official / recorder
# scene comparison. TextServer performs shaping and FreeType rasterization.
var ts = TextServerManager.get_primary_interface()
var rid
var size
var output
var pages
var extents
var reuse
var outline_size
var clusters=false
var metrics_only=false

func _subpixels(mode):
    if mode == TextServer.SUBPIXEL_POSITIONING_AUTO:
        if size <= TextServer.SUBPIXEL_POSITIONING_ONE_QUARTER_MAX_SIZE:
            return 4
        if size <= TextServer.SUBPIXEL_POSITIONING_ONE_HALF_MAX_SIZE:
            return 2
    if mode == TextServer.SUBPIXEL_POSITIONING_ONE_QUARTER:
        return 4
    if mode == TextServer.SUBPIXEL_POSITIONING_ONE_HALF:
        return 2
    return 1

func _cache(id):
    var key = str(id)
    if output.glyphs.has(key):
        return
    if reuse.has(key):
        output.reused.append(key)
        output.glyphs[key] = []
        return
    output.glyphs[key] = _cells(id,0)
    if outline_size:
        output.outline[key] = _cells(id,outline_size)

func _cells(id,stroke):
    var cells = []
    var sz = Vector2i(size,stroke)
    for variant in range(output.units):
        # The pinned TextServerAdvanced stores the horizontal shift in bits 27–28.
        var glyph = id | (variant << 27)
        ts.font_render_glyph(rid,sz,glyph)
        var idx = ts.font_get_glyph_texture_idx(rid,sz,glyph)
        if idx < 0:
            cells.append([])
            continue
        var rect = Rect2i(ts.font_get_glyph_uv_rect(rid,sz,glyph))
        var offset = ts.font_get_glyph_offset(rid,sz,glyph)
        var page = Vector2i(stroke,idx)
        if not pages.has(page):
            pages[page] = pages.size()
            extents[page] = Vector2i.ZERO
        extents[page] = extents[page].max(rect.end)
        cells.append([pages[page],rect.position.x,rect.position.y,rect.size.x,rect.size.y,offset.x,offset.y])
    return cells

func _line(text):
    var key = "|" + text
    if output.runs.has(key):
        return true
    if text.is_empty():
        output.runs[key] = [0,0,[]]
        return true
    var shaped = ts.create_shaped_text()
    ts.shaped_text_add_string(shaped,text,[rid],size)
    ts.shaped_text_shape(shaped)
    var glyphs = ts.shaped_text_get_glyphs(shaped)
    var width = ts.shaped_text_get_width(shaped)
    var direction = ts.shaped_text_get_inferred_direction(shaped)
    ts.free_rid(shaped)
    if direction == TextServer.DIRECTION_RTL or glyphs.is_empty():
        return false
    for g in glyphs:
        if g.font_rid != rid or g.index == 0 or g.repeat != 1 or g.flags & TextServer.GRAPHEME_IS_RTL:
            return false
    var cursor = 0.0
    var run = []
    for g in glyphs:
        if metrics_only:
            cursor += g.advance
            continue
        _cache(g.index)
        var cell=[g.index,cursor + g.offset.x,g.offset.y]
        if clusters:
            cell.append(g.end)
        run.append(cell)
        cursor += g.advance
    output.runs[key] = [width,cursor,run]
    return true

func bake(job):
    var font
    clusters=job.get("clusters",false)
    metrics_only=job.get("metrics_only",false)
    size = int(job.size)
    if job.has("file"):
        font = FontFile.new()
        if font.load_dynamic_font(job.file) != OK:
            return {"error":"cannot load project font"}
        for field in job.settings:
            font.set(field,int(job.settings[field]) if typeof(job.settings[field]) == TYPE_FLOAT else job.settings[field])
    elif job.has("richRole"):
        var label = RichTextLabel.new()
        font = label.get_theme_font(job.richRole+"_font")
        label.free()
        if not (font is FontVariation) or font.get_font_name() != "Open Sans SemiBold":
            return {"error":"unexpected built-in rich font identity"}
    else:
        var label = Label.new()
        font = label.get_theme_font("font")
        label.free()
        if font.get_font_name() != "Open Sans SemiBold":
            return {"error":"unexpected built-in font identity"}
    # No OS font fallback. System fonts may differ between builders and are
    # not automatically licensed for packaging with a game.
    var base = font.base_font if font is FontVariation else font
    base.allow_system_fallback = false
    rid = font.get_rids()[0]
    pages = {}
    extents = {}
    reuse = job.get("reuse",{})
    outline_size = int(job.get("outline",0))
    output = {"ascent":font.get_ascent(size),"height":font.get_height(size),"size":size,
        "units":_subpixels(base.subpixel_positioning),"glyphs":{},"runs":{},"pages":[]}
    if job.has("richRole"):
        output.richRole=job.richRole
    if job.has("reuse"):
        output.reused = []
    if outline_size:
        output.outline = {}
    for text in job.required:
        if not _line(text):
            return {"error":"missing glyph or unsupported shaping in " + text.left(72)}
    for text in job.optional:
        _line(text)
    for idx in pages:
        var img = ts.font_get_texture_image(rid,Vector2i(size,idx.x),idx.y)
        if img == null or img.get_format() != Image.FORMAT_LA8:
            return {"error":"expected a grayscale font atlas"}
        var path = "page-%s-%s.png" % [int(job.id),pages[idx]]
        var used = (extents[idx]+Vector2i.ONE).min(img.get_size())
        if img.get_region(Rect2i(Vector2i.ZERO,used)).save_png("res://"+path) != OK:
            return {"error":"cannot save font image"}
        output.pages.append(path)
    return output
