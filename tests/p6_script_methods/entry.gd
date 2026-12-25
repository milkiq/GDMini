extends Node

func query(key: String):
    return [$Counter.has_method(key),$Plain.has_method(key)]

func invoke(key: String, args: Array):
    return $Counter.callv(key,args)

func wrapped(key: String, args: Array):
    var callback := Callable($Counter,key)
    return await callback.callv(args)

func send_later(key: String):
    $Counter.call_deferred(key,1,5)

func inline(key: String):
    return $Counter.call(key,2)
