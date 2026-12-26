float rings(float t) {
    return smoothstep(0.52, 0.65, sin(8.0 * TAU * t));
}
