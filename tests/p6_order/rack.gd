extends Node

var received := 0

func probe():
    move_child($First/Pocket,0)
    received += 1
    move_child($First,-1)
    received += 2
    move_child($Second,3)
    received += 4
    move_child($Third,-4)
    received += 8
    move_child($First,-3)
    received += 16
