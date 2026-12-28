extends RefCounted

# Rasterize through the imported Godot texture. Preserve each resource's own
# identity even when its pixels are shared by another texture or package.
func accepts(v):
    if v is PortableCompressedTexture2D:
        return true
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
        if v.texture_repeat not in [0,1,2,3]:
            reader.problem(loc,"invalid CanvasTexture repeat mode")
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
    if surface is PortableCompressedTexture2D:
        if v is PortableCompressedTexture2D:
            meta.portable = {"mode":v.get_compression_mode(),"format":v.get_format(),
                "override":[v.size_override.x,v.size_override.y]}
    elif surface is NoiseTexture2D:
        if not (surface.noise is FastNoiseLite) or surface.noise.get_script() != null or surface.color_ramp != null or surface.as_normal_map:
            reader.problem(loc,"expected shared FastNoiseLite without a ramp or normal mapping")
            return null
        # The imported NoiseTexture2D may still be waiting for a worker on a
        # cold import. Run the same native CPU operation before serialization.
        var n = surface.noise
        if v is NoiseTexture2D:
            meta.noise = {"generate_mipmaps":v.generate_mipmaps,"seamless":v.seamless,
                "seamless_blend_skirt":v.seamless_blend_skirt,"invert":v.invert,"in_3d_space":v.in_3d_space,
                "normalize":v.normalize,"bump_strength":v.bump_strength}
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
    var encoded = PackedByteArray()
    var portable_key = ""
    if image.is_compressed():
        if surface is PortableCompressedTexture2D:
            # The official editor runs first. A stripped recorder may lack
            # its GPU block decoders. Reuse only an exact compressed input
            # from this temporary import and compare the original key too.
            var hash = HashingContext.new()
            hash.start(HashingContext.HASH_SHA256)
            hash.update(image.get_data())
            portable_key = "%d-%d-%d-%d-%s" % [image.get_width(),image.get_height(),image.get_format(),
                image.get_mipmap_count(),hash.finish().hex_encode()]
        var cache = "res://.godot/gdmini-portable-" + portable_key + ".png"
        image = image.duplicate()
        if image.decompress() != OK:
            if portable_key.is_empty() or not FileAccess.file_exists(cache):
                reader.problem(loc,"unsupported imported texture compression")
                return null
            encoded = FileAccess.get_file_as_bytes(cache)
        elif not portable_key.is_empty() and image.get_format() <= Image.FORMAT_RGBA8:
            encoded = image.save_png_to_buffer()
            var out = FileAccess.open(cache,FileAccess.WRITE)
            if out == null:
                reader.problem(loc,"cannot stage decoded portable texture")
                return null
            out.store_buffer(encoded)
            out.close()
    if encoded.is_empty():
        if surface is PortableCompressedTexture2D and image.get_format() > Image.FORMAT_RGBA8:
            reader.problem(loc,"expected a portable texture decodable to an 8-bit image")
            return null
        encoded = image.save_png_to_buffer()
    if encoded.is_empty():
        reader.problem(loc,"failed to rasterize image")
        return null
    # Stock and recorder must produce the same bytes. This intermediate field is
    # consumed by image_files.texture and never enters a JS descriptor.
    var origin = "noise" if surface is NoiseTexture2D else ("gradient" if (surface is GradientTexture2D or surface is GradientTexture1D) else surface.resource_path.get_extension().to_lower())
    if surface is PortableCompressedTexture2D:
        origin = "portable"
    meta.generated = {"kind":origin,"png":Marshalls.raw_to_base64(encoded)}
    if not portable_key.is_empty():
        meta.generated.source = portable_key
    reader.assets[path] = meta
    return ref
