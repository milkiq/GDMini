extends Node2D

var board := AStarGrid2D.new()
var calls := 0

func _ready():
    board.region = Rect2i(0, 0, 7, 1)
    board.update()

func scan(length: int) -> int:
    var sum := 0
    for cell in board.get_id_path(Vector2i.ZERO, Vector2i(length, 0)):
        if cell.x == 2:
            continue
        if cell.x > 4:
            break
        sum += cell.x
    return sum

func bound(n: int) -> int:
    calls += 1
    return n

func series(a: int, b: int, step: int) -> int:
    calls = 0
    var result := 0
    for i in range(bound(a), bound(b), bound(step)):
        for j in range(3):
            if j == 1:
                continue
            result += i + j
    return result

func count(n: int) -> int:
    var i := 0
    var sum := 0
    while i < n:
        i += 1
        if i == 2:
            continue
        if i == 6:
            break
        sum += i
    return sum

func integer_sequence(n: int) -> int:
    var sum := 0
    for i in n:
        sum += i
    return sum

func observed_test(n: int) -> int:
    calls = 0
    var i := 0
    while bound(i) < n:
        i += 1
    return calls

func rebound(n: int) -> int:
    var sum := 0
    for i in range(n):
        n = 1
        i = 7
        sum += i
    return sum
