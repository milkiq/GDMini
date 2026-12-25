extends Node

var total: int = 23

func change(key: String, amount: int):
    var counter = $Counter
    var previous = counter.get(key)
    counter.set(key,amount)
    return [previous,counter.get(key)]

func query(target: Object, key: String):
    return target.get(key)

func shape(target, name_key: String):
    var rows: Array = []
    for field in target.get_property_list():
        if field.name == "total":
            rows.append([field.name,field.type,field.usage,field.hint])
    for method in target.get_method_list():
        if method.name == "increase":
            rows.append([method.name,method.flags,method.args.size(),method.args[0].name,method.default_args[0]])
    return [rows,target.has_signal(name_key),target.get_instance_id() == target.get_instance_id()]

func read_start(record):
    return record.start
