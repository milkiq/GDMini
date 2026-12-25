shader_type canvas_item;
uniform sampler2D backdrop : hint_screen_texture, filter_nearest;
uniform float offset = 0.5;
void fragment() {
    vec2 p = SCREEN_UV - vec2(offset, 0.0);
    vec4 base = texture(backdrop, p);
    if (FRAGCOORD.y * SCREEN_PIXEL_SIZE.y < 0.5) {
        COLOR = base.bgra;
    } else {
        COLOR = base;
    }
}
