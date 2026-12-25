extends RefCounted

func property(reader,item,key,v,loc) -> bool:
    if not v is ViewportTexture: return false
    if key != "texture" or str(v.viewport_path).is_empty() or v.viewport_path.is_absolute():
        reader.problem(loc, "expected scene-relative ViewportTexture on a texture property")
    else:
        item.props.append([key,{"k":"ViewportTexture","viewport":str(v.viewport_path)}])
    return true
