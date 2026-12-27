extends RigidBody2D

var calls := 0

func _integrate_forces(state: PhysicsDirectBodyState2D):
    calls += 1
    if calls == 2:
        state.linear_velocity = Vector2(12, 60)
    if calls == 6:
        state.apply_central_impulse(Vector2(-12, 0))
