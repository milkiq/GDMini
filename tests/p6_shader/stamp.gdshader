shader_type canvas_item;
render_mode unshaded;
group_uniforms palette;
uniform vec4 enamel : source_color = vec4(0.1, 0.5, 1.0, 1.0);
uniform float edge : hint_range(0, 1) = 0.3;
uniform bool enabled = true;
uniform vec2 delta = vec2(3, -2);
uniform int bars = 4;
uniform sampler2D stone : repeat_enable, filter_nearest;
float band(vec2 p) {
    return step(0.5,fract(float(bars) * p.x));
}
void vertex(){
    VERTEX += delta;
}
void fragment() {
    if (enabled && UV.y > edge) {
        float level = texture(stone, UV * 2.0).r;
        COLOR = enamel * mix(vec4(level, level, level, 1.0), texture(TEXTURE, UV), band(UV));
    }
}
