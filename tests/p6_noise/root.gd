extends Node
var field: FastNoiseLite = FastNoiseLite.new()
func sample(pos: Vector2, k: int, use_perlin: bool) -> float:
    field.seed = k
    if use_perlin:
        field.noise_type = FastNoiseLite.TYPE_PERLIN
        field.frequency = 0.5
    else:
        field.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
        field.frequency = 0.01
    return field.get_noise_2d(pos.x, pos.y)
