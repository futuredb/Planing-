#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 u_buffer;
uniform vec2 size;
uniform float u_radius;
uniform vec4 u_palette;
uniform float u_dark;
uniform float u_settled;
uniform int u_waveCount;
uniform vec4 u_waves[WAVE_LIMIT];

const float PI = 3.14159265;

vec3 pigment(float lightness, float chroma, float hue) {
  float angle = hue * PI / 180.0;
  float a = chroma * cos(angle);
  float b = chroma * sin(angle);
  vec3 cone = lightness + vec3(.39633778 * a + .21580376 * b,
                               -.10556135 * a - .06385417 * b,
                               -.08948418 * a - 1.29148555 * b);
  cone = cone * cone * cone;
  return max(vec3(0.), vec3(dot(cone, vec3(4.07674166, -3.30771159, .23096993)),
                          dot(cone, vec3(-1.268438, 2.6097574, -.3413194)),
                          dot(cone, vec3(-.00419609, -.70341861, 1.7076147))));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float roundedEdge(vec2 p) {
  vec2 corners = abs((p - .5) * size) - size * .5 + u_radius;
  return max(0., u_radius - length(max(corners, 0.)) - min(max(corners.x, corners.y), 0.));
}

vec3 surface(vec2 p, float depth, float hue, float rimHue) {
  vec2 bowl = (p - u_palette.zw) / vec2(.72, .72);
  float bevel = exp(-depth / 12.);
  float lip = exp(-depth / 3.4);
  float lightWell = smoothstep(.04, .98, length(bowl));
  float reflectedLight = .7 + .25 * cos(p.x * 5. + hue * .017) + .13 * p.y;
  vec3 core = pigment(mix(.81, .16, u_dark), mix(.105, .058, u_dark), hue);
  vec3 shoulder = pigment(mix(.70, .345, u_dark), mix(.15, .125, u_dark), hue);
  vec3 rim = pigment(mix(.72, .59, u_dark), .14, rimHue);
  vec3 glint = pigment(mix(.855, .78, u_dark), .10, rimHue + 9.);
  vec3 surfaceColor = mix(core, shoulder, lightWell * .83);
  surfaceColor = mix(surfaceColor, rim, bevel * (.57 + .21 * reflectedLight));
  return mix(surfaceColor, glint, lip * .56 * reflectedLight);
}

float bell(float x) { return exp(-x * x); }

vec3 displayColor(vec3 linearColor) {
  return mix(linearColor * 12.92, 1.055 * pow(linearColor, vec3(1. / 2.4)) - .055,
             step(vec3(.0031308), linearColor));
}

vec3 material(vec2 paper, float completed, float rimDistance) {
  vec2 hues = completed > .5 ? vec2(161., 150.) : u_palette.xy;
  return displayColor(surface(paper, rimDistance, hues.x, hues.y));
}

vec3 transitionTint(float balance) {
  float lightness = mix(.76, .68, u_dark);
  vec3 weekly = displayColor(pigment(lightness, .145, u_palette.y));
  vec3 green = displayColor(pigment(lightness, .145, 150.));
  return mix(weekly, green, balance);
}

vec3 protectRefractionText(vec3 color, float rimDistance, float strength) {
  float brightness = dot(color * color, vec3(.2126, .7152, .0722));
  float darkExposure = sqrt(.135 / max(.135, brightness));
  float lightExposure = sqrt(.33 / max(.01, min(.33, brightness)));
  float exposure = mix(lightExposure, darkExposure, u_dark);
  return color * mix(1., exposure, smoothstep(7., 18., rimDistance) * strength);
}

// GOAL_REFRACTION

void main() {
  vec2 uv = gl_FragCoord.xy / u_buffer;
  uv.y = 1. - uv.y;
  float rimDistance = roundedEdge(uv);
  vec3 color = material(uv, u_settled, rimDistance);
  for (int i = 0; i < WAVE_LIMIT; i++) {
    if (i >= u_waveCount) break;
    vec4 wave = u_waves[i];
    color = paintGlassWave(uv, color, wave.x, wave.y, wave.zw, rimDistance);
  }
  color += (hash(floor(gl_FragCoord.xy)) - .5) * .022;
  gl_FragColor = vec4(clamp(color, 0., 1.), 1.);
}
