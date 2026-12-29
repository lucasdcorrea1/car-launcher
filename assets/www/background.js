// Animated backgrounds, one fragment shader per theme. The caller decides when each frame is drawn.
(function () {
  'use strict';

  const VERTEX = 'attribute vec2 corner; void main() { gl_Position = vec4(corner, 0., 1.); }';

  // p: the screen, one unit tall, with the origin in the middle. t: seconds. The car stands around (0, -.2).
  const COMMON = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 size;
uniform float time;

float hash(float n) { n = fract(n * .1031); n *= n + 33.33; n *= n + n; return fract(n); }
float hash(vec2 v) {
  vec3 q = fract(v.xyx * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// pow() is undefined for negative numbers.
float square(float n) { return n * n; }
float noise(vec2 v) {
  vec2 i = floor(v), f = fract(v);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
             mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
// Drifting dots: one per grid cell, at most.
float dots(vec2 v, float amount, float radius) {
  vec2 cell = floor(v);
  float h = hash(cell);
  vec2 center = .25 + .5 * vec2(hash(cell + 7.3), hash(cell + 3.1));
  return step(1. - amount, h) * smoothstep(radius, 0., length(fract(v) - center));
}
vec3 scene(vec2 p, float t);
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * size) / size.y;
  vec3 c = scene(p, time);
  // Hides the banding dark gradients show on cheap panels.
  c += (hash(gl_FragCoord.xy) - .5) / 160.;
  gl_FragColor = vec4(c, 1.);
}
`;

  const SCENES = {
    // City at night: striped sun, skyline and a neon grid rolling towards the viewer.
    neon: `
vec3 skyline(vec3 c, float x, float y, float t, float columns, float tall, vec3 wall, float seed) {
  float column = floor(x * columns);
  float height = (tall * smoothstep(.1, .65, abs(column + .5) / columns) + .035) * (.25 + .75 * hash(column + seed));
  if (y > height) return c;
  vec2 w = vec2(fract(x * columns) * 4., y * 130.);
  vec2 id = vec2(column * 4. + floor(w.x), floor(w.y));
  float h = hash(id + seed);
  float lit = step(.66, h) * step(.25, fract(w.x)) * step(.4, fract(w.y));
  lit *= .55 + .45 * sin(t * (.4 + 2. * hash(id.yx)) + h * 50.);
  return wall + lit * mix(vec3(.1, .8, 1.), vec3(1., .25, .8), step(.83, h)) * .7;
}
vec3 scene(vec2 p, float t) {
  float horizon = -.06;
  float y = p.y - horizon;
  vec3 c;
  if (y > 0.) {
    c = mix(vec3(.36, .04, .42), vec3(.02, .012, .075), smoothstep(0., .42, y));
    c += dots(p * 26., .3, .09) * (.5 + .5 * sin(t * 2. + p.x * 90.)) * smoothstep(.05, .3, y);
    vec2 q = p - vec2(0., .13);
    float d = length(q);
    c += vec3(.75, .1, .7) * exp(-6. * max(d - .2, 0.)) * .42;
    float slit = smoothstep(.02, .1, fract(q.y * 17. + t * .22) - clamp(.42 - q.y * 2.6, 0., .8));
    vec3 sun = mix(vec3(.42, .1, 1.), vec3(1., .2, .68), smoothstep(-.2, .16, q.y));
    c = mix(c, sun, smoothstep(.232, .228, d) * slit * .92);
    c = skyline(c, p.x + .012 * sin(t * .08), y, t, 17., .17, vec3(.1, .025, .17), 3.);
    c = skyline(c, p.x + .03 * sin(t * .08), y, t, 25., .1, vec3(.03, .014, .075), 41.);
  } else {
    float z = 1. / max(-y, .004);
    vec2 g = vec2(p.x * z * 2.2, z * 1.1 + t * 1.5);
    vec2 d = abs(fract(g + .5) - .5);
    vec2 w = vec2(z * 2.2, z * z * 1.1) / size.y;
    vec2 line = smoothstep(w * 1.6 + .018, w * .3, d) + exp(-d * 9.) * .22;
    float near = exp(-z * .075);
    vec3 neon = mix(vec3(.1, .85, 1.), vec3(1., .14, .8), smoothstep(.1, .8, abs(p.x) + .1 * sin(t * .5)));
    float runner = fract(z * .035 + t * .16 * (.6 + hash(floor(g.x + .5))) + hash(floor(g.x + .5) + 9.));
    c = vec3(.025, .012, .07) + neon * (line.x + line.y) * near * .8;
    c += vec3(.7, 1., 1.) * line.x * pow(runner, 14.) * near * 1.6;
    c += vec3(.8, .12, .6) * exp(-abs(p.x) * 7.) * exp(y * 7.) * .4;
  }
  c += vec3(1., .3, .85) * exp(-abs(y) * 55.) * .75;
  return c;
}`,

    // Black garage: a honeycomb wall lit by the same beat as the brake calipers.
    evo: `
vec4 honeycomb(vec2 v) {
  vec2 s = vec2(1., 1.7320508);
  vec2 a = mod(v, s) - s * .5, b = mod(v - s * .5, s) - s * .5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 e = abs(g);
  // Rounded, or the hash of one cell would differ between its pixels.
  return vec4(floor((v - g) / (s * .5) + .5) * s * .5, max(e.x, dot(e, s * .5)), g.y);
}
vec3 wall(vec2 p, float t) {
  vec3 lime = vec3(.56, 1., .02);
  vec4 h = honeycomb(p * 10.);
  float far = length(h.xy / 10. - vec2(0., -.12));
  float front = fract(t / 2.4) * 1.5;
  float wave = exp(-square((far - front) * 9.)) * (1. - front / 1.7);
  float flicker = pow(.5 + .5 * sin(t * .9 + hash(floor(h.xy * 4. + .5)) * 40.), 8.);
  float edge = smoothstep(.44, .485, h.z);
  float sweep = exp(-square((p.x + p.y * .55 - mod(t * .42, 3.4) + 1.7) * 6.));
  vec3 c = vec3(.017, .021, .017) + vec3(.03, .036, .03) * (h.w + .5) * (1. - edge);
  c += lime * edge * (.05 + wave * .95 + flicker * .22);
  c += lime * (1. - edge) * (wave * .2 + flicker * .035);
  c += vec3(.75, .9, .65) * sweep * (.05 + .2 * edge);
  for (int i = 0; i < 3; i++) {
    float x = abs(p.x + p.y * .42) - .39 - float(i) * .05;
    float run = .3 + .7 * pow(.5 + .5 * sin(p.y * 7. - t * 2.6 - float(i) * .9), 3.);
    c += lime * (smoothstep(.0065, .003, abs(x)) + exp(-abs(x) * 55.) * .3) * run * (1. - float(i) * .28);
  }
  return c;
}
vec3 scene(vec2 p, float t) {
  float floorY = -.2;
  float y = p.y - floorY;
  vec3 lime = vec3(.56, 1., .02);
  float beat = exp(-3.2 * fract(t / 2.4));
  vec3 c;
  if (y > 0.) {
    c = wall(p, t);
  } else {
    float ripple = (noise(vec2(p.x * 7., y * 60.)) - .5) * .035;
    c = wall(vec2(p.x + ripple, floorY - y * 1.25), t) * .42 * exp(y * 3.2);
    c += lime * exp(-length(vec2(p.x * 1.7, (y + .05) * 4.5)) * 3.6) * (.1 + .5 * beat);
  }
  c += lime * exp(-abs(y) * 130.) * (.16 + .3 * beat) * exp(-abs(p.x) * 1.4);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    vec2 v = p * (5. + f * 3.) + vec2(sin(t * .5 + f * 2.) * .35, -t * (.55 + f * .22)) + f * 17.;
    c += lime * dots(v, .34, .075 - f * .008) * (.95 - f * .2);
  }
  return c;
}`,

    // Frozen lake: aurora curtains over the mountains, mirrored by the ice, and falling snow.
    ice: `
vec3 aurora(vec2 p, float t) {
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float x = p.x * (1.2 + f * .25) + f * 1.9;
    float low = .03 + f * .09 + .075 * sin(x * 2.3 + t * .32 + f) + .1 * (noise(vec2(x * 2.6 - t * .12, t * .16 + f * 7.)) - .5);
    float h = p.y - low;
    float rays = .25 + .95 * noise(vec2(x * 17. + t * .5, t * .4 + f * 9.)) * (.5 + .9 * noise(vec2(x * 4. - t * .3, f * 5.)));
    vec3 tint = mix(vec3(.2, 1., .93), vec3(.2, .32, 1.), clamp(h * 3.4, 0., 1.));
    c += tint * smoothstep(-.012, .035, h) * exp(-max(h, 0.) * (5.5 - f)) * rays * (.72 - f * .16);
  }
  return c;
}
float ridge(float x, float seed) {
  vec3 n = vec3(noise(vec2(x * 3.4, seed)), noise(vec2(x * 8., seed + 4.)), noise(vec2(x * 22., seed + 8.)));
  return dot(1. - abs(n * 2. - 1.), vec3(.6, .28, .12));
}
vec3 land(vec2 p, float t) {
  vec3 c = mix(vec3(.035, .16, .3), vec3(.008, .03, .1), smoothstep(-.1, .4, p.y));
  c += dots(p * 24., .25, .08) * .6 * smoothstep(0., .2, p.y);
  c += aurora(p, t);
  float far = ridge(p.x, 2.) * .24 * (.4 + abs(p.x)) - p.y - .1;
  float snow = noise(vec2(p.x * 34. + p.y * 22., p.y * 30.));
  c = mix(c, mix(vec3(.3, .55, .74), vec3(.045, .14, .26), smoothstep(.0, .07, far + snow * .05 - .02)), smoothstep(0., .004, far));
  float close = ridge(p.x + 5., 11.) * .17 * (.15 + abs(p.x) * 1.2) - p.y - .11;
  return mix(c, mix(vec3(.04, .13, .23), vec3(.012, .05, .11), clamp(close * 12., 0., 1.)), smoothstep(0., .004, close));
}
vec3 scene(vec2 p, float t) {
  float shore = -.1;
  float y = p.y - shore;
  vec3 c;
  if (y > 0.) {
    c = land(p, t);
  } else {
    float z = 1. / (.06 - y);
    vec2 v = vec2(p.x * z, z);
    float shimmer = noise(vec2(p.x * 9., y * 70. + t * .5)) - .5;
    c = land(vec2(p.x + shimmer * .03, shore - y * .95 + shimmer * .015), t) * .5 + vec3(.012, .05, .09);
    float crack = abs(noise(v * 1.4) - .5) + abs(noise(v * 3.1 + 5.) - .5) * .35;
    c += vec3(.45, .85, 1.) * smoothstep(.05, .0, crack) * .3 * smoothstep(0., .12, -y);
    c += vec3(.35, .8, 1.) * exp(-length(vec2(p.x * 1.6, (p.y + .25) * 4.)) * 3.2) * .34;
  }
  c += vec3(.4, .8, 1.) * exp(-abs(y) * 30.) * .2;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    vec2 v = p * (4. + f * 3.5) + vec2(t * .16 + .3 * sin(t * .6 + f * 2. + p.y * 4.), t * (.62 + f * .16)) + f * 13.;
    c += vec3(.8, .95, 1.) * dots(v, .55, .085 - f * .01) * (.9 - f * .22);
  }
  return c;
}`,

    // Race track at full speed: light streaks from the vanishing point, kerbs and sparks.
    racing: `
vec3 streaks(vec2 q, float t, float sectors, float speed, float seed) {
  float r = length(q);
  float a = atan(q.y, q.x) / 6.2831853 * sectors;
  float id = mod(floor(a), sectors);
  float h = hash(id + seed);
  float run = fract(.13 / (r + .03) + t * speed * (.6 + h) + h * 9.);
  float body = smoothstep(.45, .05, abs(fract(a) - .5));
  float light = pow(run, 5.) * smoothstep(1., .96, run) * body * step(.45, h) * smoothstep(.06, .5, r);
  vec3 tint = h > .9 ? vec3(1., .92, .85) : mix(vec3(1., .04, .05), vec3(1., .36, .05), hash(id + seed + 5.));
  return tint * light;
}
vec3 scene(vec2 p, float t) {
  float horizon = -.05;
  float y = p.y - horizon;
  vec2 q = p - vec2(0., horizon);
  vec3 c;
  if (y > 0.) {
    c = mix(vec3(.24, .012, .02), vec3(.028, .004, .01), smoothstep(0., .4, y));
    c += vec3(.95, .07, .04) * exp(-length(q * vec2(.8, 1.5)) * 5.) * (.5 + .06 * sin(t * 7.));
    c += streaks(q, t, 120., .85, 3.) * 1.25 + streaks(q, t, 64., .55, 71.) * .7;
  } else {
    float z = 1. / max(-y, .004);
    float x = p.x * z;
    float side = abs(x);
    float track = z * .9 + t * 5.;
    float near = exp(-z * .07);
    float grain = noise(vec2(x * 26., track * 1.2)) * .6 + noise(vec2(x * 7., track * .4)) * .4;
    c = vec3(.05, .042, .046) * (.4 + grain) + vec3(.4, .02, .02) * exp(-z * .02) * .1;
    c += vec3(1., .12, .05) * pow(noise(vec2(x * 11., track * .25)), 6.) * near * .8;
    float kerb = smoothstep(1.02, 1.04, side) * smoothstep(1.42, 1.4, side);
    float stripe = smoothstep(-.12, .12, sin(track * 2.2));
    c = mix(c, mix(vec3(.78, .02, .04), vec3(.85, .82, .82), stripe) * (.25 + near * .8), kerb);
    float outside = smoothstep(1.4, 1.44, side);
    c = mix(c, vec3(.05, .006, .012) + streaks(q, t, 90., .85, 23.) * 1.2, outside);
    float edge = smoothstep(.02, .008, abs(side - .97));
    c += vec3(1., .9, .88) * edge * near * .7;
  }
  c += vec3(1., .22, .1) * exp(-abs(y) * 45.) * .7 * exp(-abs(p.x) * 1.6);
  for (int i = 0; i < 2; i++) {
    float f = float(i);
    vec2 v = vec2(p.x * (1. + .3 * f) + sign(p.x) * -t * (.22 + .1 * f), p.y - t * .12) * (7. + 4. * f) + f * 9.;
    c += vec3(1., .45, .12) * dots(v * vec2(.45, 1.), .3, .07) * .9;
  }
  return c;
}`,
  };

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  function build(gl, scene) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    const fragment = compile(gl, gl.FRAGMENT_SHADER, COMMON + SCENES[scene]);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'corner');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.error('background ' + scene + ': ' + gl.getShaderInfoLog(fragment) + gl.getProgramInfoLog(program));
      return null;
    }
    return { program, size: gl.getUniformLocation(program, 'size'), time: gl.getUniformLocation(program, 'time') };
  }

  // Returns null without WebGL; the theme's CSS gradient stays visible then.
  function start(canvas) {
    const gl = canvas.getContext('webgl', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power',
    });
    if (!gl) return null;
    // The oldest GPUs only have 16 bit numbers here, which turn these scenes into noise.
    const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (!high || !high.precision) return null;
    let programs = {};
    let scale = 1;

    function setup() {
      programs = {};
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }

    function draw(scene, seconds) {
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (gl.isContextLost()) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (!(scene in programs)) programs[scene] = build(gl, scene);
      const entry = programs[scene];
      if (!entry) return;
      gl.viewport(0, 0, width, height);
      gl.useProgram(entry.program);
      gl.uniform2f(entry.size, width, height);
      // Large values would lose precision and make the movement stutter after hours on.
      gl.uniform1f(entry.time, seconds % 3600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', setup);
    setup();
    // Reading a pixel back waits for the GPU, so a driver that breaks does it here.
    function flush() {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }

    // Milliseconds the GPU takes for one scene at full size, guessed from a few at half size.
    function cost(scene) {
      const time = (work) => {
        const start = performance.now();
        work();
        flush();
        return performance.now() - start;
      };
      scale = .5;
      // The first one also compiles the scene.
      time(() => draw(scene, 0));
      let empty = Infinity;
      let full = Infinity;
      for (let i = 0; i < 4; i++) {
        empty = Math.min(empty, time(() => {}));
        full = Math.min(full, time(() => draw(scene, i)));
      }
      return Math.max(0, full - empty) / (scale * scale);
    }

    return { draw, flush, cost, setScale: (value) => { scale = value; } };
  }

  window.Background = { start };
})();
