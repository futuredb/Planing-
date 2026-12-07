vec3 paintGlassWave(vec2 uv, vec3 under, float age, float pigment, vec2 waveOrigin, float rimDistance) {
  if (age <= 0.) return under;
  float travel = clamp((age - .079) / .96, 0., 1.);
  float advancing = 1. - pow(1. - travel, 1.42);
  float bloom = smoothstep(.035, .36, age);
  float arrival = smoothstep(0., .053, age);
  float settled = smoothstep(.86, 1.08, age);
  float activity = arrival * (1. - settled);

  // Measure from the click in pixels so the first ring is round on a wide banner.
  vec2 offset = (uv - waveOrigin) * size;
  float distanceToImpact = length(offset);
  vec2 ray = offset / max(1., distanceToImpact);
  float furthestCorner = length(max(waveOrigin, 1. - waveOrigin) * size);
  float waveScale = clamp(size.x * .167, 58., 176.);
  float seamWidth = mix(min(waveScale * .25, 19.), waveScale * .46, bloom);
  float launch = 29. * (1. - pow(1. - clamp(age / .134, 0., 1.), 1.56));
  float radius = launch + advancing * (furthestCorner + waveScale * 1.68 - 29.);
  float front = (radius - distanceToImpact) / seamWidth;
  float current = noise(ray * 1.55 + vec2(age * .85, -age * .48)) - .5;
  front += (.16 * ray.y + .17 * current) * bloom;

  // Keep the front gently curved and give the raised edges their own color pass.
  float vertical = 2. * uv.y - 1.;
  float shoulders = vertical * vertical;
  float volume = smoothstep(.09, .31, age);
  float softness = mix(1., mix(1.16, .97, shoulders), volume);
  front = (front + .68 * shoulders * volume) / softness;
  if (front < -2.55) return under;
  if (front >= .78 && age >= .15) return material(uv, pigment, rimDistance);

  // Fade the material effects on the painted side while keeping the leading edge soft.
  float wake = 1. - smoothstep(.11, .78, front);
  float seamActivity = activity * wake;

  // Keep the rim in place. Only the gradient inside the surface refracts.
  float refraction = bell(front / .67) * seamActivity;
  vec2 interior = uv + ray * 2.6 / size * refraction;
  float change = mix(smoothstep(-.88, .58, front) * arrival, 1., settled);
  vec3 displacement = material(interior, 1. - pigment, rimDistance) - material(uv, 1. - pigment, rimDistance);
  vec3 color = mix(under + displacement, material(interior, pigment, rimDistance), change);

  // Keep the palette order across the ring. Angular offsets separate the color layers.
  float spectrum = front * (pigment * 2. - 1.);
  float y = ray.y * .5 * bloom;
  float drift = smoothstep(.09, .43, age) * (1. - smoothstep(.66, .99, age));
  float baseBand = bell((spectrum + .57 + .27 * drift + .29 * y + current * .24) / (.39 + .15 * y));
  float middleBand = bell((spectrum + .18 - .13 * drift - .61 * y + current * .33) / (.46 - .12 * y));
  float innerBand = bell((spectrum - .08 - .23 * drift + .60 * y - current * .39) / (.31 + .11 * y));
  float greenBand = bell((spectrum - .64 - .38 * drift - .54 * y + current * .35) / (.51 + .18 * y));
  float diffusion = smoothstep(.53, .98, age);
  vec3 chroma = transitionTint(.08) * baseBand * (.33 - .12 * diffusion);
  chroma += transitionTint(.5) * middleBand * (.5 - .24 * diffusion);
  chroma += transitionTint(.73) * innerBand * (.38 - .16 * diffusion);
  chroma += transitionTint(.94) * greenBand * (.38 - .11 * diffusion);
  float bands = baseBand + middleBand + innerBand + greenBand;
  float centerDepth = .28 * bell(front / .94) * (1. - shoulders) * volume;
  float shoulderLight = mix(1., .62 + .44 * shoulders, volume);
  color = color * (1. - (bands * .14 + centerDepth) * seamActivity) + chroma * shoulderLight * seamActivity;

  float aperture = bell((spectrum - .06 + .83 * y - current * .48) / .16);
  float reflection = smoothstep(.24, .93, noise(ray * 2.4 + age * 1.3));
  vec3 glint = mix(transitionTint(.33 + .34 * smoothstep(-.42, .42, y)), vec3(.91), .17);
  float glaze = aperture * seamActivity * shoulderLight * (.04 + .14 * reflection);
  color = mix(color, glint, glaze);
  float strike = bell(distanceToImpact / 28.) * arrival * (1. - smoothstep(.035, .15, age));
  color = mix(color, glint, strike * .22);

  // Blend the endpoint colors along the top and bottom bevels as the front passes.
  float edgeMask = exp(-rimDistance / 4.6) * smoothstep(.58, .95, abs(vertical));
  float edgePass = bell((front + .02) / .58) * (1. - smoothstep(.25, .76, front));
  float edgeProgress = smoothstep(-.72, .74, front);
  vec3 edgeTint = transitionTint(mix(1. - pigment, pigment, edgeProgress));
  vec3 edgeLight = mix(edgeTint, vec3(.94), .13 + .12 * bell(front / .30));
  color = mix(color, edgeLight, .54 * edgeMask * edgePass * activity);

  // Compress highlights in the interior, where they pass behind the copy.
  float highlight = clamp(bands + aperture + strike, 0., 1.);
  float highlightActivity = max(seamActivity, activity * strike);
  return protectRefractionText(color, rimDistance, highlightActivity * highlight);
}
