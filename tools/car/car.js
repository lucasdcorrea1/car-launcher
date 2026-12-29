// Bundled into assets/www/car/car.js by build_car.sh. Draws only when something changes, for weak GPUs.
import {
  ACESFilmicToneMapping, BackSide, Box3, BoxGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.2;
const DISTANCE = 9.7;
const TARGET = new Vector3(0, 0.62, 0);

const FINISHES = {
  car_paint: { metalness: 0.35, roughness: 0.14 },
  car_glass: { color: '#020203', metalness: 0, roughness: 0.12, specularIntensity: 0.12, envMapIntensity: 0.15 },
  car_headlamp: { color: '#dfe9ff', metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false },
  car_taillamp: { color: '#d3081c', metalness: 0.2, roughness: 0.12, emissive: '#5c0008' },
  car_tail: { color: '#e0101f', metalness: 0.1, roughness: 0.3, emissive: '#7a000a' },
  car_amber: { color: '#ff9a1f', metalness: 0.1, roughness: 0.3 },
  car_lens: { color: '#f3f7ff', metalness: 0.2, roughness: 0.1, emissive: '#59626e' },
  car_chrome: { color: '#dfe3ea', metalness: 1, roughness: 0.14 },
  car_rim: { color: '#f4f5f7', metalness: 0.05, roughness: 0.35, side: DoubleSide },
  car_metal: { color: '#6b6f77', metalness: 0.8, roughness: 0.5 },
  car_barrel: { color: '#1b1d22', metalness: 0.3, roughness: 0.6, side: DoubleSide },
  car_caliper: { color: '#8fe600', metalness: 0, roughness: 0.4, emissive: '#3f6600' },
  car_tire: { color: '#111216', metalness: 0, roughness: 0.9 },
  car_silver: { color: '#cdd2da', metalness: 0.5, roughness: 0.35, side: DoubleSide },
  car_decal: { color: '#0b0c10', metalness: 0, roughness: 0.6, side: DoubleSide },
  car_yellow: { color: '#ffc800', metalness: 0, roughness: 0.4, side: DoubleSide },
  car_black: { color: '#0b0c10', metalness: 0.1, roughness: 0.6 },
};

// Light strips reflected by the paint, in the colours of the theme.
function studio([left, right, back]) {
  const scene = new Scene();
  const box = new BoxGeometry();
  const add = (color, power, position, size) => {
    const mesh = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    mesh.position.set(...position);
    mesh.scale.set(...size);
    scene.add(mesh);
  };
  scene.add(new Mesh(new BoxGeometry(30, 16, 30), new MeshBasicMaterial({ color: '#3b4266', side: BackSide })));
  add('#ffffff', 9, [0, 7.5, 0], [12, 0.2, 5]);
  add('#ffffff', 5, [0, 4, 13], [16, 2.5, 0.2]);
  add('#ffffff', 2.5, [-9, 3, 11], [5, 5, 0.2]);
  add(left, 6, [-13, 2.5, 2], [0.2, 4, 12]);
  add(right, 5, [13, 2.5, -2], [0.2, 4, 12]);
  add(back, 4, [0, 3, -13], [16, 3, 0.2]);
  return scene;
}

function shadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const brush = canvas.getContext('2d');
  const gradient = brush.createRadialGradient(64, 64, 20, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0,0,0,.85)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, 128, 128);
  const mesh = new Mesh(new PlaneGeometry(5.6, 2.9),
    new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  return mesh;
}

function decode(base64) {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}

// Middle of each brake caliper: they come joined in one mesh, one per corner of the car.
function findCalipers(root) {
  const corners = {};
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!node.isMesh || node.material.name !== 'car_caliper') return;
    const { position } = node.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const point = new Vector3().fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      const key = (point.x > 0) + '/' + (point.z > 0);
      (corners[key] = corners[key] || new Box3()).expandByPoint(point);
    }
  });
  return Object.values(corners).map((box) => box.getCenter(new Vector3()));
}

// The reflections are drawn into a 16 bit texture. Without that the paint comes out black.
function canReflect(gl) {
  if (window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext) return !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
  const half = gl.getExtension('OES_texture_half_float');
  if (!half) return false;
  gl.getExtension('EXT_color_buffer_half_float');
  const texture = gl.createTexture();
  const target = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, half.HALF_FLOAT_OES, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(target);
  gl.deleteTexture(texture);
  return complete;
}

// onView gets where the calipers are after each draw, as fractions of the canvas.
export function start(canvas, { color, lights, onReady, onError, onView }) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  if (!canReflect(renderer.getContext())) throw new Error('no 16 bit textures');
  renderer.debug.onShaderError = (gl, program) => onError('shader: ' + gl.getProgramInfoLog(program));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.1, 50);
  const reflections = new PMREMGenerator(renderer);
  let environment = null;
  let calipers = [];
  const key = new DirectionalLight('#ffffff', 2.6);
  key.position.set(-3, 5, 5);
  // Lights the edges from behind so a black car stands out from the dark background.
  const edge = new DirectionalLight('#9db4ff', 3);
  edge.position.set(2, 4, -6);
  scene.add(key, edge, shadow());

  const materials = {};
  Object.keys(FINISHES).forEach((name) => {
    // Only the physical material can dim reflections, which keeps the tinted windows dark.
    const Material = 'specularIntensity' in FINISHES[name] ? MeshPhysicalMaterial : MeshStandardMaterial;
    materials[name] = new Material(FINISHES[name]);
  });

  const view = { yaw: -0.85, pitch: 0.2, zoom: 1 };
  const spin = { yaw: 0, pitch: 0 };
  let swing = 0;
  const pointers = new Map();
  let pinch = 0;
  let queued = false;

  function draw() {
    queued = false;
    if (!pointers.size && Math.abs(spin.yaw) + Math.abs(spin.pitch) > 0.0008) {
      turn(spin.yaw, spin.pitch);
      spin.yaw *= 0.93;
      spin.pitch *= 0.93;
      redraw();
    }
    const distance = DISTANCE / view.zoom;
    camera.position.set(
      TARGET.x + distance * Math.cos(view.pitch) * Math.sin(view.yaw + swing),
      TARGET.y + distance * Math.sin(view.pitch),
      TARGET.z + distance * Math.cos(view.pitch) * Math.cos(view.yaw + swing),
    );
    camera.lookAt(TARGET);
    renderer.render(scene, camera);
    onView(calipers.map((center) => {
      const toCamera = camera.position.clone().sub(center);
      const away = toCamera.length();
      const spot = center.clone().project(camera);
      return {
        x: (spot.x + 1) / 2,
        y: (1 - spot.y) / 2,
        scale: DISTANCE / away,
        // Fades out as the wheel turns away and the body starts to hide it.
        strength: Math.min(1, Math.max(0, toCamera.z * Math.sign(center.z) / away * 2 - 0.2)),
      };
    }));
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  function turn(yaw, pitch) {
    view.yaw += yaw;
    view.pitch = Math.min(1.2, Math.max(0.02, view.pitch + pitch));
  }

  function zoomTo(value) {
    view.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
    redraw();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    redraw();
  }

  function spread() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function release(event) {
    pointers.delete(event.pointerId);
    redraw();
  }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    spin.yaw = spin.pitch = 0;
    if (pointers.size === 2) pinch = spread() / view.zoom;
  });
  canvas.addEventListener('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      zoomTo(spread() / pinch);
    } else if (pointers.size === 1) {
      spin.yaw = -dx / canvas.clientWidth * 4;
      spin.pitch = dy / canvas.clientHeight * 2;
      turn(spin.yaw, spin.pitch);
      redraw();
    }
  });
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (event) => zoomTo(view.zoom * Math.exp(-event.deltaY / 800)), { passive: true });
  canvas.addEventListener('webglcontextlost', () => location.reload());
  window.addEventListener('resize', resize);

  function setColor(value) {
    materials.car_paint.color.set(value);
    redraw();
  }

  function setLights(colors) {
    const old = environment;
    environment = reflections.fromScene(studio(colors), 0.03);
    scene.environment = environment.texture;
    if (old) old.dispose();
    redraw();
  }

  setColor(color);
  setLights(lights);
  new GLTFLoader().parse(decode(window.CAR_MODEL), '', (gltf) => {
    delete window.CAR_MODEL;
    calipers = findCalipers(gltf.scene);
    gltf.scene.traverse((node) => {
      if (node.isMesh) node.material = materials[node.material.name] || materials.car_black;
    });
    scene.add(gltf.scene);
    resize();
    onReady();
  }, onError);

  function lookFrom(yaw) {
    view.yaw = yaw;
    draw();
  }

  // Idle movement: the car swings slowly around where it was left.
  function sway(seconds) {
    if (pointers.size) return;
    swing = Math.sin(seconds * 0.45) * 0.3;
    // Drawn in the frame of the caller, not in the next one.
    if (!queued) draw();
  }

  return { setColor, setLights, redraw, lookFrom, sway, zoomBy: (factor) => zoomTo(view.zoom * factor) };
}
