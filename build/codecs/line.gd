extends RefCounted

# Preserve the ordinary packed-vector and resource codecs. Reject rendering
# modes that would otherwise silently lose texture or coverage semantics.
func property(reader,item,key,v,loc) -> bool:
    if item.type != "Line2D":
        return false
    if key == "points":
        if not v is PackedVector2Array:
            reader.problem(loc, "Line2D requires PackedVector2Array points")
            return true
        for point in v:
            if not point.is_finite():
                reader.problem(loc, "Line2D requires finite points")
                return true
    elif key in ["texture_mode","joint_mode","begin_cap_mode","end_cap_mode"] and v not in [0,1,2]:
        reader.problem(loc, "Unsupported Line2D " + key)
        return true
    elif key == "texture" and v is AtlasTexture:
        reader.problem(loc, "Line2D requires a full texture")
        return true
    elif key == "gradient" and v is Gradient and v.get_point_count() == 0:
        reader.problem(loc, "Line2D requires a nonempty gradient")
        return true
    elif key == "antialiased" and v == false:
        return true
    return false
