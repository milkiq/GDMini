extends RefCounted

# Rasterize through the imported Godot texture. Preserve each resource's own
# identity even when its pixels are shared by another texture or package.
func accepts(v):
    return v is NoiseTexture2D or v is GradientTexture2D or v is GradientTexture1D or v is CanvasTexture or (v is CompressedTexture2D and v.resource_path.get_extension().to_lower() in ["svg","webp"])

func encode(reader,v,loc):
    var path = v.resource_path
    if not path.begins_with("res://") or v.resource_local_to_scene or v.get_script() != null:
        reader.problem(loc,"expected a shared native texture resource")
        return null
    var ref = {"k":"Texture2D", "path":path}
    if reader.assets.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var surface = v
    var meta = {"width":v.get_width(), "height":v.get_height()}
    if v is CanvasTexture:
        if v.texture_repeat not in [0,1,2]:
            reader.problem(loc,"CanvasTexture requires non-mirrored repeat")
            return null
        surface = v.diffuse_texture
        if v.texture_repeat != 0:
            meta.repeat = v.texture_repeat
        var spec = v.specular_color
        meta.canvas = {"filter":v.texture_filter,"shine":v.specular_shininess,"color":[spec.r,spec.g,spec.b,spec.a]}
        for channel in ["diffuse","normal","specular"]:
            var tex = v.get(channel+"_texture")
            if tex == null:
                continue
            if tex is CanvasTexture or tex is AtlasTexture or tex.get_script() != null or tex.resource_local_to_scene:
                reader.problem(loc,"expected whole shared native CanvasTexture maps")
                return null
            meta.canvas[channel] = tex.resource_path
            # Static wrappers retain their old, single-image package layout.
            # If referenced independently, a diffuse resource is linked below.
            if channel == "diffuse" and tex is CompressedTexture2D:
                continue
            var map = reader.value(tex,loc+"."+channel+"_texture")
            if map == null or map.k != "Texture2D":
                reader.problem(loc,"unsupported CanvasTexture "+channel+" map")
                return null
        if surface == null:
            var white = Image.create(1,1,false,Image.FORMAT_RGB8)
            white.fill(Color.WHITE)
            meta.generated = {"kind":"canvas","png":Marshalls.raw_to_base64(white.save_png_to_buffer())}
            reader.assets[path] = meta
            return ref
        if surface is CompressedTexture2D and surface.resource_path.get_extension().to_lower() in ["png","jpg","jpeg"]:
            # Regular imported images retain their original encoded bytes.
            meta.generated = {"kind":"diffuse","path":surface.resource_path}
            reader.assets[path] = meta
            return ref
    var image
    if surface is NoiseTexture2D:
        if not (surface.noise is FastNoiseLite) or surface.noise.get_script() != null or surface.color_ramp != null or surface.as_normal_map:
            reader.problem(loc,"expected shared FastNoiseLite without a ramp or normal mapping")
            return null
        # The imported NoiseTexture2D may still be waiting for a worker on a
        # cold import. Run the same native CPU operation before serialization.
        var n = surface.noise
        if surface.seamless:
            image = n.get_seamless_image(meta.width,meta.height,surface.invert,surface.in_3d_space,surface.seamless_blend_skirt,surface.normalize)
        else:
            image = n.get_image(meta.width,meta.height,surface.invert,surface.in_3d_space,surface.normalize)
    elif surface is GradientTexture2D:
        if surface.gradient == null or surface.use_hdr or surface.gradient.get_script() != null or surface.gradient.resource_local_to_scene:
            reader.problem(loc,"GradientTexture2D requires a shared LDR gradient")
            return null
        if surface is GradientTexture2D and v is GradientTexture2D:
            var ramp = reader.value(surface.gradient,loc+".gradient")
            if ramp == null:
                return null
            meta.gradient = {"path":ramp.path,"shape":[surface.fill,surface.repeat,
                surface.fill_from.x,surface.fill_from.y,surface.fill_to.x,surface.fill_to.y]}
    elif surface is GradientTexture1D:
        if surface.gradient == null or surface.use_hdr or surface.gradient.get_script() != null or surface.gradient.resource_local_to_scene:
            reader.problem(loc,"GradientTexture1D requires a shared LDR gradient")
            return null
        if surface is GradientTexture1D and v is GradientTexture1D:
            var ramp = reader.value(surface.gradient,loc+".gradient")
            if ramp == null:
                return null
            meta.gradient1d = {"path":ramp.path,"width":meta.width}
    elif not (surface is CompressedTexture2D and surface.resource_path.get_extension().to_lower() in ["svg","webp"]):
        reader.problem(loc,"expected a rasterizable texture")
        return null
    if not (surface is NoiseTexture2D):
        image = surface.get_image()
    if surface is GradientTexture1D and (image == null or image.is_empty()):
        image = Image.create(meta.width, 1, false, Image.FORMAT_RGBA8)
        for x in range(meta.width):
            var t = 0.0 if meta.width <= 1 else float(x) / float(meta.width - 1)
            image.set_pixel(x, 0, surface.gradient.sample(t))
    if image == null or image.is_empty() or image.get_width() != meta.width or image.get_height() != meta.height:
        reader.problem(loc,"missing or inconsistent raster result")
        return null
    if image.is_compressed():
        image = image.duplicate()
        if image.decompress() != OK:
            reader.problem(loc,"unsupported imported texture compression")
            return null
    var encoded = image.save_png_to_buffer()
    if encoded.is_empty():
        reader.problem(loc,"failed to rasterize image")
        return null
    # Stock and recorder must produce the same bytes. This intermediate field is
    # consumed by image_files.texture and never enters a JS descriptor.
    var origin = "noise" if surface is NoiseTexture2D else ("gradient" if (surface is GradientTexture2D or surface is GradientTexture1D) else surface.resource_path.get_extension().to_lower())
    meta.generated = {"kind":origin,"png":Marshalls.raw_to_base64(encoded)}
    reader.assets[path] = meta
    return ref
