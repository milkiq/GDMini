shader_type canvas_item;
uniform sampler2D backdrop : hint_screen_texture, filter_nearest;
uniform bool swap_channels = false;
void fragment() {
    vec4 col = texture(backdrop, SCREEN_UV);
    if (swap_channels) {
        vec4 local = texture(backdrop,UV);
        if (length(SCREEN_UV-UV) > .0001 ||
            length(FRAGCOORD.xy*SCREEN_PIXEL_SIZE-UV) > .0001) {
            COLOR=vec4(1.0,0.0,1.0,1.0);
        } else {
            COLOR=local.bgra;
        }
    } else {
        COLOR = col;
    }
}
