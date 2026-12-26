extends Node2D

signal launch(value: int)
var observed = 0
var token: int = 81
var active_holder: Callable = func(): return self
var empty_callback := Callable()

func more_arrays():
    var numbers: Array = [2,3,4]
    var threshold: int = 2
    var filtered = numbers.filter(func(x): return x > threshold)
    var doubled = numbers.map(func(x): return x * 2)
    var any_large = numbers.any(func(x): return x >= 4)
    var sum_value = numbers.reduce(func(total,x): return total + x,10)
    var table = {}
    table[{"a":[2,3]}] = "first"
    table[{"a":[2,3]}] = "next"
    var copied = table.duplicate(true)
    var key = {"a":[2,3]}
    var packed = PackedInt32Array([1, 2])
    packed.append(4)
    packed[-1] -= 1
    var kept = [packed.has(3),packed[0],packed[-1]]
    packed.clear()
    return [filtered,doubled,any_large,sum_value,table.size(),copied.has(key),copied.get(key),
        table.erase(key),table.size(),kept,packed.size()]

func conversions(raw,source,kind:int):
    var packed = convert(raw,kind)
    var converted = convert(packed,TYPE_ARRAY)
    var text = RequiredArgument.new(source)
    var vector = Vector3i(raw[0],raw[1],raw[2])
    vector.z += 1
    var callback = Callable(active_holder)
    return [typeof(packed),typeof(converted),converted,text.word,vector.x,vector.y,vector.z,typeof(vector),
        callback.is_valid(),callback.call()==self,source.to_int(),"arg%d" % raw.size()]

func arithmetic(left,right):
    return [left/right,left%right]

func integer_cases():
    return [arithmetic(10,2),arithmetic(-18,3),arithmetic(3,2),arithmetic(-3,2)]

func half(v: Variant):
    return v / 2

func divide_by(a: Variant, b: Variant):
    return a / b

func divide_into(v: Variant = 2):
    return 5 / v

func forwarded(v: Variant):
    var local = v + 2
    return half(local)

func branch_kind(use_float: bool):
    var v: Variant = 5
    if use_float:
        v = 5.0
    return [half(-v),typeof(v),typeof(half(v)),v / 2.0]

func as_real(v: int) -> float:
    return v

func untyped_input(items: Array, divide: bool):
    if divide:
        return items[0] / 2
    return items[0] % 2

func number_cases():
    return [[half(5),half(-5),half(5.0)],
        divide_by(5,2),divide_by(5,2.0),divide_by(5.0,2),forwarded(5),forwarded(5.0),
        half(half(11)),half(half(10.0)),divide_into(),divide_into(2.0),
        branch_kind(false),branch_kind(true),half(as_real(5))]

func json_cases():
    var data: Dictionary = {2:[true,false,null],7:{"kind":"v",3:"three"}}
    var text = JSON.stringify(data)
    var parsed = JSON.parse_string(text)
    var order = {"z":1,"a":2}
    return [[parsed.has("2"),parsed.has("7")],text,JSON.stringify({true:"T",false:"F"}),
        JSON.stringify(order),JSON.stringify(order,"",false),JSON.stringify(data,"  "),
        JSON.stringify({2:"int","2":"str","10":1,10:"ten",false:"b"})]

func grow_alias(a: Variant):
    a.resize(5)
    a.assign(a)
    return a

func resize_cases():
    var ints: Array[int] = [2,3]
    ints.resize(4)
    var flags: Array[bool] = []
    flags.resize(2)
    var names: Array[String] = []
    names.resize(2)
    var dicts: Array[Dictionary] = []
    dicts.resize(2)
    dicts[0]["a"] = 3
    var arrays: Array[Array] = []
    arrays.resize(2)
    arrays[0].append(9)
    var b: Array = [5,7]
    b.assign(b)
    var alias: Array = b
    b.assign(alias)
    return [ints,flags,names,JSON.stringify(dicts),b,alias,arrays,grow_alias(ints.duplicate())]

func random_cases():
    var a = [1,2,3,4,5,6,7,8,9]
    seed(123)
    a.shuffle()
    return [a,a.pick_random(),randf()]

func random_variant(a: Variant):
    a.shuffle()
    return [a,a.pick_random(),randf()]

func text_cases(body: Variant, value: int):
    return [body.find("b"),body.find("b",2),body.find("🐦b",-1),body[1],
        "%04d" % value,"%+d" % value,"%8s" % str(value),"%8s" % body,
        "%-5d / %+08.2f %%" % [value,value + 0.5]]

func iteration(data):
    var keys: Array = []
    for key in data:
        keys.append(key)
    var ordered: Dictionary = {"b":2,"x":1}
    for key in ordered:
        keys.append(key)
    var typed: Dictionary[int,String] = {8:"ok",4:"ok"}
    for key in typed:
        keys.append(key)
    var glyphs: String = "A🚀"
    for glyph in glyphs:
        keys.append(glyph)
    return keys

func rng_values():
    seed(14)
    var results = []
    for i in range(7):
        results.append(randi_range(1,7))
        results.append(randi_range(7,1))
        results.append(randi_range(4,4))
    return results

func receive(value: int):
    observed = value

func _ready():
    launch.connect(receive)

func schedule():
    launch.emit.call_deferred(19)
    var child: Node2D = Node2D.new()
    child.name = &"Piece"
    active_holder.call().add_child(child)
    child.call("hide")
    self.call("hide")
    self.set("physics_interpolation_mode",1)
    return [child.visible, path_of(child),empty_callback.is_valid()]

func path_of(child):
    return child.get_path()

func read_field(obj):
    return obj.token

func dynamic_values(data, items, body):
    return [read_field(data),read_field(self),items[1],data["mark"],items.has(5),
        data.has("token"),items.is_empty(),data.size(),body.length()]

func collection_values():
    var rows: Array[Dictionary] = [{"n":1},{"n":2}]
    var other = rows.duplicate(true)
    other[0].n = 8
    var result: Array = [1,2,3,4]
    var code = result.insert(-1, 12)
    var dict = {"to":3,"at":6}
    var extra = dict.merged({"to":0,"from":1})
    var nodes: Array[Node2D] = [self]
    var supplied: Node = self
    var matched = nodes.has(supplied)
    nodes.erase(supplied)
    return [rows[0].n,other[0].n,result.front(),result.slice(4,-6,-2),result.slice(1,4),
        code,dict.to,extra.to,extra.find_key(1),matched,nodes.size()]

func sentinels(weight: float):
    var positive: float = INF * weight
    var negative: float = -INF * weight
    var nan_value: float = NAN
    var origin = Vector2.INF
    var xyz = Vector3.INF
    var xyzw = Vector4.INF
    var three = Vector3(2,3,4)
    three.z += 1
    return [positive > 0.0,negative < 0.0,nan_value == positive,origin.x == positive,
        xyz.z == positive,xyzw.w == positive,three.z,typeof(three),min(weight,7.0,3.0),max(weight,3.0),pow(weight,2)]
