shader_type spatial;
#include "pattern.gdshaderinc"

uniform vec4 ink : source_color = vec4(0.04, 0.2, 0.4, 1.0);

void fragment() {
    float band = rings(UV.y + 0.07 * sin(TAU * UV.x * 2.0 + TIME * 0.7));
    ALBEDO = mix(ink.rgb, vec3(0.18, 0.96, 0.89), band);
    EMISSION = vec3(0.03, 0.2, 0.18) * band;
}
