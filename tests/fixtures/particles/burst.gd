extends CPUParticles2D

func fire():
    restart(true)

func progress(seconds: float):
    request_particles_process(seconds)

func drain(seconds: float):
    request_particles_process(0.0, seconds)

func emitting_now() -> bool:
    return is_emitting()

func choose_seed(value: int):
    seed = value
    restart(false)
