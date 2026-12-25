class_name ActionGate
extends Node

signal complete(value: int)
var state := 0
var observed: int = 0
var limit: int = 3:
    set(value):
        limit = value
        balance = limit
    get:
        return limit
var balance: int = limit:
    set(value):
        balance = value
        observed += 1
var adjusted: int:
    get: return balance + 2
var bound: Callable

func delayed(code: int = 5) -> int:
    var given: int = await complete
    return code + given

func notify(code: int) -> void:
    state = code
    complete.emit(code)

func wait_signal() -> Signal:
    return complete

func update_balance(value: int) -> int:
    limit = value
    balance += 2
    return adjusted

func inspect_node(obj: Node) -> int:
    if obj is ActionGate and obj.balance > 0:
        return obj.adjusted
    return -1

func invoke_args() -> void:
    bound = update_balance
    bound.callv([8])

func pending(obj: Node) -> bool:
    return obj and not obj.is_queued_for_deletion()

func truth_test(value: Variant) -> bool:
    return not value

func remainder(value: int) -> int:
    return value % 7
