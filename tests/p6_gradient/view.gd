extends Node2D

func repaint(color: Color):
    var panel: Sprite2D = $A
    (panel.texture as GradientTexture2D).gradient.colors = [color]

func highlight():
    var layer: Sprite2D = $B
    var ramp = (layer.texture as GradientTexture2D).gradient
    ramp.set_color(0, Color(0.125,0.125,1,1))
    ramp.set_color(1, Color(0.75,0.25,0.125,1))
    ramp.set_color(2, Color(1,1,0.625,1))
