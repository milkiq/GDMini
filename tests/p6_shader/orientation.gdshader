shader_type canvas_item;
render_mode unshaded;

uniform sampler2D grain : filter_nearest;

vec4 read_layer(vec2 uv, sampler2D sampler) {
    return texture(sampler,uv);
}

float read_noise(sampler2D pattern,vec2 p) {
    return texture(pattern,p).r;
}

vec4 overlay(sampler2D base, vec2 uv, sampler2D detail) {
    vec4 mark = read_layer(vec2(uv.x,uv.y),base);
    float level = read_noise(detail,uv);
    return mix(mark,vec4(level,level,level,1.0),0.25);
}

void fragment() {
    COLOR = overlay(TEXTURE, UV, grain);
}
