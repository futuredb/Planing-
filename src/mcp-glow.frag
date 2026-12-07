precision mediump float;

uniform vec2 u_buffer;
uniform float u_time;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 blend = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), blend.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), blend.x),
    blend.y
  );
}

float field(vec2 p) {
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += amplitude * noise(p);
    p = turn * p * 2.04 + vec2(5.3, 1.7);
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_buffer;
  float phase = u_time * 0.23;
  vec2 point = uv * vec2(3.2, 1.75);
  vec2 drift = vec2(cos(phase), sin(phase));
  vec2 warp = vec2(field(point + 0.36 * drift), field(point + vec2(3.7, 5.1) - 0.32 * drift)) - 0.5;
  float folds = field(point + 2.0 * warp + 0.17 * drift) - 0.5;

  // Each edge field bends with the same flow, so the colour spreads and curls as it drifts.
  float warmDistance = uv.x + (1.0 - uv.y) * 0.36 + 0.22 * warp.x + 0.12 * folds;
  float coolDistance = (1.0 - uv.x) + (1.0 - uv.y) * 0.28 - 0.24 * warp.y - 0.14 * folds;
  float warm = 1.0 - smoothstep(-0.02, 0.40, warmDistance);
  float cool = 1.0 - smoothstep(0.01, 0.35, coolDistance);
  float tail = smoothstep(0.0, 0.65, uv.y);

  vec3 warmHue = mix(vec3(0.12, 0.46, 0.27), vec3(1.0, 0.90, 0.28), pow(warm, 1.55));
  vec3 coolHue = mix(vec3(0.05, 0.27, 0.33), vec3(0.16, 0.78, 0.75), pow(cool, 1.4));
  float strength = warm + cool;
  vec3 colour = (warmHue * warm + coolHue * cool) / max(strength, 0.001);
  gl_FragColor = vec4(colour, strength * tail * 0.84);
}
