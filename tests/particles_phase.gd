extends SceneTree
# Sample the same opaque test chart at several absolute positions. Sampling
# exactly on a texel boundary depends on the GPU's subpixel/UV precision.
const PHASES = [0.25,0.497,0.499,0.5,0.50001,0.5009,0.5017,0.50196,0.505,0.75]
var tex
var data = {}

func _initialize():
    var image = Image.create(6,4,false,Image.FORMAT_RGBA8)
    for x in 6:
        for y in 4:
            image.set_pixel(x,y,Color8((x+1)*32,(y+1)*48,128))
    tex = ImageTexture.create_from_image(image)
    run.call_deferred()

func pass_once(particles):
    var layer = Node2D.new()
    root.add_child(layer)
    for row in PHASES.size():
        var phase = PHASES[row]
        for col in 10:
            var n
            if particles:
                n = CPUParticles2D.new()
                n.emitting = false
                n.amount = 1
                n.one_shot = true
                n.use_fixed_seed = true
                n.seed = 42
                n.speed_scale = 0
                n.local_coords = true
                n.fixed_fps = 32
                n.gravity = Vector2.ZERO
            else:
                n = Sprite2D.new()
            n.texture = tex
            n.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
            n.position = Vector2(8+col*15+phase,5+row*11+phase)
            layer.add_child(n)
            if particles:
                n.restart(true)
                n.request_particles_process(0.125)
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image = root.get_texture().get_image()
    var result = []
    for row in PHASES.size():
        var items = []
        for col in 10:
            var h = ""
            var v = ""
            for u in range(-4,5):
                h += str(roundi(image.get_pixel(8+col*15+u,5+row*11).r8/32.0))
            for u in range(-3,4):
                v += str(roundi(image.get_pixel(8+col*15,5+row*11+u).g8/48.0))
            items.append([h,v])
        result.append([PHASES[row],items])
    data["particles" if particles else "sprite"] = result
    root.remove_child(layer)
    layer.free()

func run():
    await pass_once(false)
    await pass_once(true)
    var file = FileAccess.open("res://.godot/phase.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(data))
    file.close()
    quit()
