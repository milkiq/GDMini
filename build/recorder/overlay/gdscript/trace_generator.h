#pragma once

#include "core/config/engine.h"
#include "core/io/resource.h"
#include "core/io/file_access.h"
#include "core/io/json.h"
#include "core/os/os.h"
#include "core/os/mutex.h"
#include "core/object/method_bind.h"
#include "core/templates/hash_map.h"

// Research recorder: capture only calls coming from the compiler. Internal calls
// made by the bytecode generator itself must not become duplicate JS operations.
class GDMiniTraceGenerator final : public GDScriptByteCodeGenerator {
    struct DepthGuard {
        int &level;
        explicit DepthGuard(int &p_level) : level(p_level) { ++level; }
        ~DepthGuard() { --level; }
    };
    mutable int depth = 0;
    mutable Array records;
    GDScript *owner_script = nullptr;
    const String outfile = OS::get_singleton()->get_environment("GDMINI_TRACE_FILE");
    const bool enabled = !outfile.is_empty();

    static String script_path(GDScript *s) {
        return s ? s->get_script_path() : String();
    }
    // Refer to the declared field owner. Inherited members are linked through
    // the owning script and inline setters/getters already have reserved names.
    static Dictionary named_accessors(GDScript *s) {
        Dictionary result;
        const auto &members = s->debug_get_member_indices();
        for (const StringName &name : s->get_members()) {
            const auto *field = members.getptr(name);
            if (!field) continue;
            const String getter = field->getter;
            const String setter = field->setter;
            Dictionary access;
            if (!getter.is_empty() && !getter.begins_with("@")) access["get"] = getter;
            if (!setter.is_empty() && !setter.begins_with("@")) access["set"] = setter;
            if (!access.is_empty()) result[String(name)] = access;
        }
        return result;
    }
    // Godot 4.8 JSON.stringify can leave some C0 characters in string
    // literals. Protect both strict JSON decoders and line-oriented readers.
    static String json_line(const Dictionary &info) {
        const String raw = JSON::stringify(info, "", true, true);
        String out;
        int start = 0;
        for (int i = 0; i < raw.length(); ++i) {
            const char32_t c = raw[i];
            if (c < 32 || c == 0x85 || c == 0x2028 || c == 0x2029) {
                out += raw.substr(start, i - start) + "\\u" + String::num_int64(c, 16).lpad(4, "0");
                start = i + 1;
            }
        }
        return start ? out + raw.substr(start) : raw;
    }
    static String dtype(const GDScriptDataType &t) {
        if (t.kind == GDScriptDataType::VARIANT) return "Variant";
        if (t.kind == GDScriptDataType::BUILTIN) {
            String name = Variant::get_type_name(t.builtin_type);
            if (!t.container_element_types.is_empty()) {
                name += "[";
                for (int j = 0; j < t.container_element_types.size(); ++j) {
                    if (j) name += ",";
                    name += dtype(t.container_element_types[j]);
                }
                name += "]";
            }
            return name;
        }
        if (t.kind == GDScriptDataType::NATIVE) return String(t.native_type);
        return t.script_type ? "script:" + t.script_type->get_path() : String("script:unresolved");
    }
    static String op_name(Variant::Operator op) { return Variant::get_operator_name(op); }
    static Dictionary method(const MethodBind *m) {
        Dictionary d;
        if (m) {
            d["class"] = String(m->get_instance_class());
            d["name"] = String(m->get_name());
            d["argc"] = m->get_argument_count();
            d["signature"] = m->get_hash();
        }
        return d;
    }
    // Compiler indices are process-dependent. Record symbols at the source.
    // A session-local serial joins a bytecode function to write_lambda even if two
    // lambdas have the same name. Native object addresses never enter a trace.
    static String global_symbol(int index) {
        GDScriptLanguage *lang = GDScriptLanguage::get_singleton();
        if (lang) {
            for (const KeyValue<StringName, int> &kv : lang->get_global_map()) {
                if (kv.value == index) return String(kv.key);
            }
        }
        return String();
    }
    static int64_t function_serial(GDScriptFunction *fn, bool define) {
        if (!fn) return 0;
        static Mutex serial_lock;
        MutexLock guard(serial_lock);
        static HashMap<GDScriptFunction *, int64_t> ids;
        static int64_t last_id = 0;
        if (define) ids.insert(fn, ++last_id);
        const int64_t *id = ids.getptr(fn);
        return id ? *id : 0;
    }
    static Dictionary fn_info(GDScriptFunction *f) {
        Dictionary out;
        if (f) {
            out["serial"] = function_serial(f, false);
            out["name"] = String(f->get_name());
            out["script"] = script_path(f->get_script());
        }
        return out;
    }
    Dictionary addr(const Address &a) const {
        Dictionary d;
        switch (a.mode) {
            case Address::SELF: d["m"] = "self"; break;
            case Address::CLASS: d["m"] = "class"; break;
            case Address::MEMBER:
                d["m"] = "member";
                if (owner_script) d["name"] = String(owner_script->debug_get_member_by_index(a.address));
                break;
            case Address::CONSTANT: d["m"] = "const"; break;
            case Address::LOCAL_VARIABLE: d["m"] = "local"; break;
            case Address::FUNCTION_PARAMETER: d["m"] = "arg"; break;
            case Address::TEMPORARY: d["m"] = "temp"; break;
            case Address::NIL: d["m"] = "nil"; break;
            default: d["m"] = "unsupported";
        }
        d["i"] = a.address;
        d["t"] = dtype(a.type);
        return d;
    }
    Array addresses(const Vector<Address> &args) const {
        Array out;
        for (int i = 0; i < args.size(); ++i) out.push_back(addr(args[i]));
        return out;
    }
    // Never stringify Object instances. The experimental backend rejects
    // unsupported literals; int values are kept lossless until range checking.
    // Never serialize a non-finite number through JSON. Older consumers
    // continue to reject these records rather than guessing their sign.
    static Variant component(double p_value) {
        if (Math::is_finite(p_value)) { return p_value; }
        if (Math::is_nan(p_value)) { return String("nan"); }
        return String(p_value < 0 ? "-inf" : "+inf");
    }
    static Dictionary literal(const Variant &v, int p_depth = 0) {
        Dictionary d;
        d["t"] = Variant::get_type_name(v.get_type());
        if (p_depth >= 32) {
            d["unsupported"] = true;
            d["reason"] = "constant-depth";
            return d;
        }
        switch (v.get_type()) {
            case Variant::OBJECT: {
                Object *o = v;
                GDScript *s = Object::cast_to<GDScript>(o);
                if (s) {
                    d["script"] = script_path(s);
                    d["qualified"] = s->get_fully_qualified_name();
                } else if (GDScriptNativeClass *native = Object::cast_to<GDScriptNativeClass>(o)) {
                    // A type reference, not an instance. The linker must still
                    // whitelist the constructor and verify the result type.
                    d["native_type"] = String(native->get_name());
                } else if (Resource *res = Object::cast_to<Resource>(o)) {
                    // A stable key. The editor-side graph supplies the resource
                    // type, UID, dependencies and payload, never a native address.
                    d["resource"] = res->get_path();
                    d["class"] = res->get_class();
                } else {
                    Engine *engine = Engine::get_singleton();
                    // Identity, never a guess based on the called method.
                    // Availability remains a separate, versioned linker check.
                    List<Engine::Singleton> singletons;
                    engine->get_singletons(&singletons);
                    for (const Engine::Singleton &item : singletons) {
                        if (o && !item.editor_only && !item.user_created && item.ptr == o) {
                            d["singleton"] = String(item.name);
                            break;
                        }
                    }
                    if (!d.has("singleton")) d["unsupported"] = true;
                }
                break;
            }
            case Variant::INT: d["v"] = itos(int64_t(v)); break;
            case Variant::NIL:
            case Variant::BOOL:
            case Variant::STRING: d["v"] = v; break;
            case Variant::FLOAT:
                if (Math::is_finite(double(v))) { d["v"] = v; }
                else {
                    Array values; values.push_back(component(double(v)));
                    d["unsupported"] = true; d["reason"] = "non-finite"; d["special"] = values;
                }
                break;
            case Variant::CALLABLE: {
                Callable callable = v;
                if (callable.is_null()) { d["empty"] = true; }
                else { d["unsupported"] = true; }
                break;
            }
            case Variant::SIGNAL: {
                const Signal signal = v;
                if (signal.is_null()) { d["empty"] = true; }
                else { d["unsupported"] = true; }
                break;
            }
            case Variant::STRING_NAME:
            case Variant::NODE_PATH: d["v"] = String(v); break;
            case Variant::TRANSFORM2D: {
                Transform2D x = v;
                if (!x.is_finite()) { d["unsupported"] = true; d["reason"] = "non-finite"; break; }
                Array a;
                for (int i = 0; i < 3; i++) {
                    a.push_back(x[i].x);
                    a.push_back(x[i].y);
                }
                d["v"] = a;
                break;
            }
            case Variant::QUATERNION: {
                Quaternion x = v;
                if (!x.is_finite()) {
                    Array values;
                    for (int i = 0; i < 4; ++i) { values.push_back(component(x[i])); }
                    d["unsupported"] = true; d["reason"] = "non-finite"; d["special"] = values; break;
                }
                Array parts; parts.push_back(x.x); parts.push_back(x.y); parts.push_back(x.z); parts.push_back(x.w);
                d["v"] = parts;
                break;
            }
            case Variant::VECTOR4: {
                Vector4 x = v;
                if (!x.is_finite()) {
                    Array values;
                    for (int i = 0; i < 4; i++) { values.push_back(component(x[i])); }
                    d["unsupported"] = true; d["reason"] = "non-finite"; d["special"] = values; break;
                }
                Array a; a.push_back(x.x); a.push_back(x.y); a.push_back(x.z); a.push_back(x.w);
                d["v"] = a;
                break;
            }
            case Variant::VECTOR4I: {
                Vector4i x = v;
                Array a; a.push_back(x.x); a.push_back(x.y); a.push_back(x.z); a.push_back(x.w);
                d["v"] = a;
                break;
            }
            case Variant::VECTOR2I: {
                Vector2i x = v;
                Array uv; uv.push_back(x.x); uv.push_back(x.y);
                d["v"] = uv;
                break;
            }
            case Variant::RECT2I: {
                Rect2i x = v;
                Array a; a.push_back(x.position.x); a.push_back(x.position.y);
                a.push_back(x.size.x); a.push_back(x.size.y);
                d["v"] = a;
                break;
            }
            case Variant::RECT2: {
                Rect2 x = v;
                if (!x.position.is_finite() || !x.size.is_finite()) { d["unsupported"] = true; d["reason"] = "non-finite"; break; }
                Array a; a.push_back(x.position.x); a.push_back(x.position.y);
                a.push_back(x.size.x); a.push_back(x.size.y);
                d["v"] = a;
                break;
            }
            case Variant::COLOR: {
                Color x = v;
                if (!Math::is_finite(x.r) || !Math::is_finite(x.g) || !Math::is_finite(x.b) || !Math::is_finite(x.a)) {
                    d["unsupported"] = true; d["reason"] = "non-finite"; break;
                }
                Array a; a.push_back(x.r); a.push_back(x.g); a.push_back(x.b); a.push_back(x.a);
                d["v"] = a;
                break;
            }
            case Variant::VECTOR2: {
                Vector2 x = v;
                if (!x.is_finite()) {
                    Array values; values.push_back(component(x.x)); values.push_back(component(x.y));
                    d["unsupported"] = true; d["reason"] = "non-finite"; d["special"] = values; break;
                }
                Array uv; uv.push_back(x.x); uv.push_back(x.y);
                d["v"] = uv;
                break;
            }
            case Variant::VECTOR3: {
                Vector3 x = v;
                if (!x.is_finite()) {
                    Array values;
                    for (int i = 0; i < 3; i++) { values.push_back(component(x[i])); }
                    d["unsupported"] = true; d["reason"] = "non-finite"; d["special"] = values; break;
                }
                Array xyz; xyz.push_back(x.x); xyz.push_back(x.y); xyz.push_back(x.z);
                d["v"] = xyz;
                break;
            }
            case Variant::VECTOR3I: {
                const Vector3i x = v;
                Array a; a.push_back(x.x); a.push_back(x.y); a.push_back(x.z);
                d["v"] = a;
                break;
            }
            case Variant::PLANE: {
                const Plane plane = v;
                Array a;
                a.push_back(component(plane.normal.x));
                a.push_back(component(plane.normal.y));
                a.push_back(component(plane.normal.z));
                a.push_back(component(plane.d));
                d["v"] = a;
                break;
            }
            case Variant::PROJECTION: {
                const Projection projection = v;
                Array a;
                for (int col = 0; col < 4; ++col) {
                    for (int row = 0; row < 4; ++row) {
                        a.push_back(component(projection[col][row]));
                    }
                }
                d["v"] = a;
                break;
            }
            case Variant::BASIS:
            case Variant::TRANSFORM3D:
            case Variant::AABB: {
                Array a;
                auto push_vector = [&a](const Vector3 &x) {
                    a.push_back(component(x.x));
                    a.push_back(component(x.y));
                    a.push_back(component(x.z));
                };
                if (v.get_type() == Variant::AABB) {
                    const AABB box = v;
                    push_vector(box.position);
                    push_vector(box.size);
                } else {
                    // Match Transform2D and Basis.x/y/z: basis columns, then origin.
                    if (v.get_type() == Variant::BASIS) {
                        const Basis basis = v;
                        for (int i = 0; i < 3; ++i) push_vector(basis.get_column(i));
                    } else {
                        const Transform3D x = v;
                        for (int i = 0; i < 3; ++i) push_vector(x.basis.get_column(i));
                        push_vector(x.origin);
                    }
                }
                d["v"] = a;
                break;
            }
            case Variant::DICTIONARY: {
                const Dictionary dict = v;
                Array items;
                for (const KeyValue<Variant, Variant> &pair : dict) {
                    Array entry;
                    entry.push_back(literal(pair.key, p_depth + 1));
                    entry.push_back(literal(pair.value, p_depth + 1));
                    items.push_back(entry);
                }
                d["v"] = items;
                break;
            }
            case Variant::ARRAY:
            case Variant::PACKED_STRING_ARRAY:
            case Variant::PACKED_BYTE_ARRAY:
            case Variant::PACKED_INT32_ARRAY:
            case Variant::PACKED_INT64_ARRAY:
            case Variant::PACKED_FLOAT32_ARRAY:
            case Variant::PACKED_FLOAT64_ARRAY:
            case Variant::PACKED_COLOR_ARRAY:
            case Variant::PACKED_VECTOR3_ARRAY:
            case Variant::PACKED_VECTOR4_ARRAY:
            case Variant::PACKED_VECTOR2_ARRAY: {
                const Array values = v;
                Array items;
                for (int i = 0; i < values.size(); ++i) {
                    items.push_back(literal(values[i], p_depth + 1));
                }
                d["v"] = items;
                break;
            }
            default: d["unsupported"] = true;
        }
        return d;
    }
    void save_record() const {
        static Mutex lock;
        MutexLock guard(lock);
        Ref<FileAccess> f = FileAccess::open(outfile, FileAccess::exists(outfile) ? FileAccess::READ_WRITE : FileAccess::WRITE);
        ERR_FAIL_COND_MSG(f.is_null(), "Unable to write compiler trace.");
        f->seek_end();
        Dictionary info;
        info["format"] = 6;
        info["path"] = script_path(owner_script);
        info["owner"] = owner_script ? owner_script->get_fully_qualified_name() : String();
        info["events"] = records;
        f->store_line(json_line(info));
        f->close();
    }
public:
#include "forwarders.gen.h"
};
