// Draws the easter egg in WebGL. The game rules live in asteroids.mjs and use screen pixels.
// This file turns that state into meshes, so depth, lighting and glow never affect play.
import {
  AdditiveBlending, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HalfFloatType, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, Object3D, PMREMGenerator,
  PerspectiveCamera, PlaneGeometry, PointLight, RingGeometry, Scene, ShaderMaterial, ShapePath, Sprite,
  SpriteMaterial, TetrahedronGeometry, Vector3, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { beetles, createMonolith, drawImage, hexagon, paint, slab, solid } from "./asteroids-meshes.mjs";
import glyphs from "./glyphs.mjs";

const TAU = Math.PI * 2;
const RED = "#ff2438", BACKGROUND = "#070a10", DARK = "#0e1420";
// The floor tilts by TILT and recedes into the distance while the boss lives.
const FOV = 40, LEAN = .16, TILT = .7, FLOOR = -240, CELL = 38, MAX_SPARKS = 500, MAX_PULSES = 40, MAX_HITS = 8;
// Each step down trades sharpness, then glow, for speed.
const QUALITY = [{ ratio: 2, bloom: true }, { ratio: 1, bloom: true }, { ratio: 1, bloom: false }, { ratio: .6, bloom: false }];
// Tears the picture into shifted rows and splits its colors. It never flashes the whole screen.
const GLITCH = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, time: { value: 0 } },
  vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  fragmentShader: `
    varying vec2 v; uniform sampler2D tDiffuse; uniform float amount, time;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 cell = vec2(floor(v.y * 34.), floor(time * 9.));
      float tear = step(1. - amount * .3, hash(cell)) * (hash(cell + 7.) - .5) * .1 * amount;
      float split = amount * .003 + abs(tear) * .2;
      vec2 p = vec2(v.x + tear, v.y);
      gl_FragColor = vec4(texture2D(tDiffuse, p + vec2(split, 0.)).r, texture2D(tDiffuse, p).g,
        texture2D(tDiffuse, p - vec2(split, 0.)).b, 1.);
    }`,
};
// The portrait's cybernetic eye, relative to the center of the image. One is half its size.
const EYE = { x: .135, y: .16 };

/** @param {string} text One letter of the name. */
function letterGeometry(text) {
  const path = new ShapePath();
  for (const [command, ...points] of glyphs[text]) {
    if (command === "closePath") path.currentPath.closePath();
    else path[command](...points);
  }
  return solid(path.toShapes(), .34, .05);
}

/** @param {!HTMLImageElement} image Transparent portrait. */
function headTexture(image) {
  return paint(512, 512, (ctx) => {
    // The head rises out of the badge, while the shoulders stay inside its lower half.
    ctx.beginPath();
    for (const [x, y] of [[0, 0], [512, 0], [512, 256], [468, 256], [468, 379], [256, 500], [44, 379], [44, 256], [0, 256]]) {
      ctx.lineTo(x, y);
    }
    ctx.clip();
    drawImage(ctx, image, 256, 256, 512);
  });
}

/** Sculpts a flat portrait into a rounded face, so it catches light and has depth when it turns. */
function headGeometry() {
  const geometry = new PlaneGeometry(2, 2, 48, 48), points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i);
    points.setZ(i, headDepth(x, y));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** @return {number} Height of the face above its badge. */
function headDepth(x, y) {
  return .16 + .62 * Math.max(0, 1 - (x / .85) ** 2 - ((y - .2) / 1.05) ** 2) ** .8;
}

/** @param {string} color */
function beamMaterial(color) {
  return new ShaderMaterial({
    uniforms: { color: { value: new Color(color) }, time: { value: 0 }, power: { value: 1 }, length: { value: 1 } },
    vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `
      varying vec2 v; uniform vec3 color; uniform float time, power, length;
      void main() {
        // Antialiased edges sample slightly outside the beam.
        float y = min(1., abs(v.y - .5) * 2.), x = v.x * length;
        float flow = .8 + .2 * sin(x * .09 - time * 60.) * sin(x * .031 - time * 37.);
        float ends = smoothstep(0., 6., x) * smoothstep(0., 6., length - x);
        float glow = pow(1. - y, 2.5) * flow, core = smoothstep(.22, .05, y);
        gl_FragColor = vec4((color * (glow * 1.6 + core * 2.5) + vec3(core * .22)) * power * ends, 1.);
      }`,
    transparent: true, blending: AdditiveBlending, depthTest: false, depthWrite: false, side: DoubleSide,
  });
}

/**
 * Prepares the renderer. Rejects if WebGL is unavailable or its context is lost meanwhile.
 * @param {!Array<!Object>} projects Projects with their loaded "picture".
 * @param {!HTMLImageElement} portrait
 * @param {string} font Display font family.
 * @param {!Object} monolith Layout of the final boss.
 * @param {string} alarm Color of the arena while the boss lives.
 * @param {function()} onLost Called when the context is lost.
 * @return {!Promise<!Object>}
 */
export async function createScene(projects, portrait, font, monolith, alarm, onLost) {
  const renderer = new WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = NeutralToneMapping;
  renderer.domElement.setAttribute("aria-hidden", "true");
  const lost = new Promise((_, reject) => {
    renderer.domElement.addEventListener("webglcontextlost", () => {
      onLost();
      reject(new Error("The WebGL context was lost"));
    }, { once: true });
  });
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .45;
  pmrem.dispose();
  const camera = new PerspectiveCamera(FOV, 1, 10, 8000);

  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
  const bloom = new UnrealBloomPass(undefined, .38, .5, 1);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const glitch = new ShaderPass(GLITCH);
  composer.addPass(glitch);

  const sun = new DirectionalLight("#dfe8ff", 1.9);
  sun.position.set(-.5, .8, 1);
  scene.add(sun);
  // Point lights reach the floor, so shots and explosions sweep over it.
  const lamp = (/** string */ color) => {
    const light = new PointLight(color, 0, 900, 1.2);
    scene.add(light);
    return light;
  };
  const eyeLight = lamp(RED), hitLight = lamp(RED), bossLight = lamp("#7f8dff"), blastLight = lamp("#fff");

  const glowTexture = paint(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "#fff");
    gradient.addColorStop(.25, "#fff8");
    gradient.addColorStop(1, "#fff0");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const glow = (/** string */ color) => {
    const sprite = new Sprite(new SpriteMaterial({
      map: glowTexture, color, blending: AdditiveBlending, depthTest: false, depthWrite: false,
    }));
    scene.add(sprite);
    return sprite;
  };

  // The floor continues the page's lattice as solid tiles with glowing outlines.
  const plateGeometry = new CylinderGeometry(CELL * .93, CELL * .93, 40, 6).rotateX(Math.PI / 2).translate(0, 0, -20);
  const rimGeometry = new RingGeometry(CELL * .87, CELL * .93, 6, 1, Math.PI / 6);
  const plateMaterial = new MeshStandardMaterial({ color: "#0b111c", metalness: .35, roughness: .5, envMapIntensity: .35 });
  const rimMaterial = new MeshBasicMaterial({ blending: AdditiveBlending, transparent: true, depthWrite: false });
  let plates, rims, cells = [];

  const hexGeometry = solid(hexagon(), .3, .06);
  // Map the unit hexagon's coordinates onto its picture.
  hexGeometry.attributes.uv.array.forEach((v, i, uv) => { uv[i] = v / 2 + .5; });
  const letters = new Map();
  const faces = new Map(projects.map((project) => [project, paint(512, 512, (ctx) => {
    ctx.fillStyle = DARK;
    ctx.fillRect(0, 0, 512, 512);
    drawImage(ctx, project.picture, 256, 256, 260);
  })]));
  const titles = new Map(projects.map((project) => [project, paint(768, 256, (ctx) => {
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.font = `110px ${font}`;
    ctx.fillText(project.name.toUpperCase(), 384, 130, 740);
    ctx.fillStyle = project.color;
    ctx.font = `62px ${font}`;
    ctx.fillText(project.powerup.label.toUpperCase(), 384, 222, 740);
  })]));

  const beetle = beetles(glowTexture), slabs = new Map(), errors = new Map();

  /** @param {!Object} look Letter, project, bug, error message or loose module. */
  function rockMesh(look) {
    const color = new Color(look.color);
    if (look.kind === "bug") return heatable(beetle(color));
    let geometry = hexGeometry, face, side;
    if (look.text) {
      if (!letters.has(look.text)) letters.set(look.text, letterGeometry(look.text));
      geometry = letters.get(look.text);
      face = new MeshStandardMaterial({ color: look.outline ? "#0b101a" : color, metalness: .25, roughness: .3 });
      // Outlined letters keep a dark face with bright edges.
      side = look.outline
        ? new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .75, metalness: .2, roughness: .4 })
        : new MeshStandardMaterial({ color: "#8fa3c8", metalness: .8, roughness: .28 });
    } else if (look.kind) {
      if (!slabs.has(look.kind)) slabs.set(look.kind, look.message ? slab(2 * look.wide, 2, .5, .08) : slab(.9, 2, .25, .05));
      geometry = slabs.get(look.kind);
      if (look.message && !errors.has(look)) {
        errors.set(look, paint(512, 192, (ctx) => {
          ctx.fillStyle = "#12021a";
          ctx.fillRect(0, 0, 512, 192);
          ctx.fillStyle = "#fff";
          ctx.textAlign = "center";
          ctx.font = `84px ${font}`;
          ctx.fillText(look.message, 256, 128, 460);
        }));
      }
      const map = errors.get(look) ?? null;
      face = new MeshStandardMaterial({ color: map ? "#fff" : "#030406", map, emissiveMap: map, emissive: map ? "#fff" : color,
        emissiveIntensity: map ? .8 : .05, metalness: .3, roughness: .4 });
      side = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .9, metalness: .4, roughness: .3 });
    } else {
      face = new MeshStandardMaterial({ map: faces.get(look), emissiveMap: faces.get(look), emissive: "#fff",
        emissiveIntensity: .35, metalness: .3, roughness: .35 });
      side = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .8, metalness: .5, roughness: .3 });
    }
    const mesh = new Mesh(geometry, [face, side]);
    mesh.userData = { materials: [face, side],
      axis: new Vector3(Math.random() - .5, Math.random() - .5, look.text ? .6 : 1.6).normalize() };
    return heatable(mesh);
  }

  /** Remembers how a mesh glows when it is cool. */
  function heatable(mesh) {
    mesh.userData.glow = mesh.userData.materials.filter((material) => material.emissive)
      .map((material) => ({ material, color: material.emissive.clone(), strength: material.emissiveIntensity }));
    return mesh;
  }

  /** Heats a mesh toward glowing red. */
  function heat(mesh, amount) {
    for (const { material, color, strength } of mesh.userData.glow) {
      material.emissive.copy(color).lerp(hot, amount);
      material.emissiveIntensity = strength + (1.6 - strength) * amount;
    }
  }
  const hot = new Color(RED);

  const picture = headTexture(portrait), faceGeometry = headGeometry();

  /** Sculpts the portrait over a hexagonal badge. */
  function cyborg() {
    const body = new Group(), head = new Group(), eye = new Object3D();
    const badge = new Mesh(hexGeometry, [
      new MeshStandardMaterial({ color: "#1a2230", metalness: .9, roughness: .3 }),
      new MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 1.3, metalness: .4, roughness: .3 }),
    ]);
    const face = new Mesh(faceGeometry, new MeshStandardMaterial({
      map: picture, emissiveMap: picture, emissive: "#fff", emissiveIntensity: .42,
      alphaTest: .5, roughness: .55, metalness: .1,
    }));
    eye.position.set(EYE.x, EYE.y, headDepth(EYE.x, EYE.y) + .02);
    head.add(badge, face, eye);
    body.add(head);
    scene.add(body);
    return { body, head, eye, glow: glow(RED) };
  }

  const player = cyborg(), boss = createMonolith(monolith, glowTexture);
  const bossEye = glow("#ff1a0a");
  scene.add(boss.body, boss.halo);
  const shield = new Mesh(new IcosahedronGeometry(1.45, 1), new MeshBasicMaterial({
    color: "#6f9cff", wireframe: true, transparent: true, blending: AdditiveBlending, depthWrite: false,
  }));
  player.body.add(shield);

  const beamGeometry = new PlaneGeometry(1, 1).translate(.5, 0, 0);
  const beam = (/** !ShaderMaterial */ material) => {
    const mesh = new Mesh(beamGeometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    return mesh;
  };
  const sight = beam(beamMaterial(RED)), pulseMaterial = beamMaterial(RED);
  const bolts = Array.from({ length: MAX_PULSES }, () => beam(pulseMaterial));
  const impacts = Array.from({ length: MAX_HITS }, () => glow(RED));

  const sparks = new InstancedMesh(new TetrahedronGeometry(1), new MeshBasicMaterial(), MAX_SPARKS);
  sparks.frustumCulled = false;
  sparks.setColorAt(0, hot);
  scene.add(sparks);

  const meshes = new Map();
  const dummy = new Object3D(), tint = new Color(), mix = new Color(), from = new Vector3(), to = new Vector3();
  let W = 1, H = 1, level = 0, slow = 0, shake = 0, tilt = 0, nearCells = 0, bossDepth = 1;

  const place = (/** !Vector3 */ v, /** number */ x, /** number */ y, z = 0) => v.set(x - W / 2, H / 2 - y, z);

  /** @return {number} How far to recede from a height on the screen to the floor. */
  function floorDepth(y) {
    const { z } = camera.position, slope = Math.tan(TILT * tilt);
    return (z - FLOOR + H * (1 - FLOOR / z) / 2 * slope) / (z - (H / 2 - y) * slope);
  }

  /** Moves something away from the camera without changing where or how large it appears. */
  function recede(object, depth) {
    object.position.sub(camera.position).multiplyScalar(depth).add(camera.position);
    object.scale.multiplyScalar(depth);
  }

  function layFloor() {
    for (const mesh of [plates, rims]) {
      if (mesh) { scene.remove(mesh); mesh.dispose(); }
    }
    cells = [];
    const { x, y, z } = camera.position, bottom = -H * (1 - FLOOR / z) / 2, laid = new Map();
    const stepX = Math.sqrt(3) * CELL, stepY = 1.5 * CELL;
    // Lay the flat floor first, then the rest that comes into view when it tilts around the bottom of the screen.
    for (const angle of [0, TILT]) {
      const sin = Math.sin(angle), cos = Math.cos(angle), edges = [];
      let first = 0, last = 0;
      /** Follows a corner of the view to the floor. */
      const corner = (/** number */ side, /** number */ end) => {
        const ray = from.set(side, end, .5).unproject(camera).sub(camera.position);
        const { y: height, z: depth } = camera.position;
        ray.multiplyScalar(((bottom - height) * sin + (FLOOR - depth) * cos) / (ray.y * sin + ray.z * cos));
        const along = bottom + (ray.y + height - bottom) / cos;
        first = Math.min(first, along);
        last = Math.max(last, along);
        return [Math.abs(ray.x + camera.position.x), along];
      };
      // The camera leans with the ship, so cover all it sees from its farthest corners. The left mirrors the right.
      for (const up of [-1, 1]) {
        camera.position.set(W / 2 * LEAN, H / 2 * LEAN * up, z);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        corner(1, -1);
        corner(1, 1);
        edges.push([...corner(-1, -1), ...corner(-1, 1)]);
      }
      for (let row = Math.floor(first / stepY) - 1; row <= Math.ceil(last / stepY) + 1; row++) {
        const reach = edges.map(([x1, y1, x2, y2]) => x1 + (x2 - x1) * (row * stepY - y1) / (y2 - y1));
        const cols = Math.ceil(Math.max(...reach) / stepX) + 1, done = laid.get(row) ?? -1;
        for (let col = -cols; col <= cols; col++) {
          if (Math.abs(col) > done) cells.push([(col + (row & 1) / 2) * stepX, row * stepY]);
        }
        laid.set(row, cols);
      }
      if (!angle) nearCells = cells.length;
    }
    camera.position.set(x, y, z);
    plates = new InstancedMesh(plateGeometry, plateMaterial, cells.length);
    rims = new InstancedMesh(rimGeometry, rimMaterial, cells.length);
    rims.setColorAt(0, tint);
    for (const mesh of [plates, rims]) {
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }

  function applyQuality() {
    const { ratio, bloom: glowing } = QUALITY[level];
    composer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    composer.setSize(W, H);
    renderer.setSize(W, H, false);
    bloom.enabled = glowing;
  }

  /** @param {number} width @param {number} height */
  function resize(width, height) {
    W = width;
    H = height;
    camera.aspect = W / H;
    // At this distance one unit at depth zero is exactly one CSS pixel.
    camera.position.z = H / 2 / Math.tan(FOV * Math.PI / 360);
    camera.updateProjectionMatrix();
    applyQuality();
    layFloor();
  }

  const panic = new Color(alarm), caution = new Color("#ffb020");
  const noise = (/** number */ a, /** number */ b) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

  /** Raises and lights the floor where ripples pass. */
  function drawFloor(state) {
    const { z } = camera.position, depth = 1 - FLOOR / z, size = Math.max(W, H), bottom = -H * depth / 2;
    const sin = Math.sin(TILT * tilt), cos = Math.cos(TILT * tilt);
    tint.set(state.tint);
    plates.count = rims.count = tilt > .001 ? cells.length : nearCells;
    for (let i = 0; i < plates.count; i++) {
      const [x, along] = cells[i], y = bottom + (along - bottom) * cos, back = FLOOR - (along - bottom) * sin;
      // Where this tile appears at the depth of the game.
      const near = z / (z - back), sx = x * near + W / 2, sy = H / 2 - y * near;
      let light = .1 + .06 * Math.sin(sx * .006 + sy * .004 + state.time * 1.2), lift = 0;
      mix.copy(tint);
      if (state.ship) light += Math.max(0, 1 - Math.hypot(sx - state.ship.x, sy - state.ship.y) / 220) * .3;
      for (const r of state.ripples) {
        const d = Math.abs(Math.hypot(sx - r.x, sy - r.y) - r.t);
        if (d > 60) continue;
        const wave = (1 - d / 60) * Math.max(0, 1 - r.t / (size * 1.2));
        light += wave * 1.5;
        lift += wave * 70;
        mix.lerp(r.color, wave);
      }
      // Panicking tiles jump at random. Whole lines warn, then slam up to the height of the game.
      if (state.boss && noise(i, Math.floor(state.time * 2.5)) > .94) {
        light += .5;
        lift += 60;
        mix.lerp(panic, .8);
      }
      let up = 0;
      for (const { axis, at, half, rise, warning } of state.hazards) {
        if (Math.abs((axis === "x" ? sx : sy) - at) > half) continue;
        mix.lerp(warning ? caution : panic, .9);
        light = warning ? .5 + .4 * Math.sin(state.time * 14) ** 2 : 1.6;
        up = Math.max(up, rise);
      }
      // Rising tiles come closer, so pull them in to stay over their line.
      const spread = 1 + (near - 1) * up;
      dummy.position.set(x * spread, (y + sin * lift) * spread, (back + cos * lift) * (1 - up));
      dummy.rotation.x = -TILT * tilt * (1 - up);
      dummy.scale.setScalar(1 + (near * depth - 1) * up);
      dummy.updateMatrix();
      plates.setMatrixAt(i, dummy.matrix);
      dummy.position.y += sin;
      dummy.position.z += cos;
      dummy.updateMatrix();
      rims.setMatrixAt(i, dummy.matrix);
      // Distant tiles fade.
      rims.setColorAt(i, mix.multiplyScalar(light * (up ? 1 : Math.sqrt(near * depth))));
    }
    dummy.rotation.x = 0;
    dummy.scale.setScalar(1);
    plates.instanceMatrix.needsUpdate = rims.instanceMatrix.needsUpdate = rims.instanceColor.needsUpdate = true;
  }

  /** Stretches a beam between two points and turns its width toward the camera. */
  function drawBeam(mesh, start, end, width, power, time) {
    mesh.visible = true;
    mesh.position.copy(start);
    const dx = end.x - start.x, dy = end.y - start.y, flat = Math.hypot(dx, dy), length = Math.hypot(flat, end.z - start.z);
    mesh.rotation.set(0, -Math.atan2(end.z - start.z, flat), Math.atan2(dy, dx), "ZYX");
    mesh.scale.set(length, width, 1);
    mesh.material.uniforms.time.value = time;
    mesh.material.uniforms.length.value = length;
    mesh.material.uniforms.power.value = power;
  }

  function drawShip(state, dt) {
    const s = state.ship;
    player.body.visible = player.glow.visible = Boolean(s);
    eyeLight.intensity = 0;
    if (!s) return;
    // The face looks where it aims and banks into its movement.
    const { body, head, eye } = player, turn = 1 - Math.exp(-14 * dt);
    place(body.position, s.x, s.y);
    body.scale.setScalar(s.r);
    head.rotation.y += (Math.cos(s.a) * .55 - head.rotation.y) * turn;
    head.rotation.x += (Math.sin(s.a) * .4 - head.rotation.x) * turn;
    head.rotation.z += (-s.vx * .0007 - head.rotation.z) * turn;
    body.updateMatrixWorld(true);
    eye.getWorldPosition(from);
    player.glow.position.copy(from);
    const guard = Math.max(s.shield, state.powers.shield ?? 0);
    shield.visible = guard > 0;
    shield.rotation.set(state.time * .5, state.time * .8, 0);
    shield.material.opacity = Math.min(.3, guard * .3);
    player.glow.scale.setScalar(s.r * (.4 + .12 * Math.sin(state.time * 6) + s.flash * .7));
    eyeLight.position.copy(from);
    // Behind the badge, where it lights the floor and rocks without washing out the face.
    eyeLight.position.z = -70;
    eyeLight.intensity = 700 + s.flash * 2600;
    // A faint sight shows keyboard players where the eye is looking.
    place(to, s.x + Math.cos(s.a) * 190 * state.unit, s.y + Math.sin(s.a) * 190 * state.unit);
    drawBeam(sight, from, to, 9 * state.unit, .16, state.time);
  }

  /** Draws each laser pulse as a short bolt, and a flash where one lands. */
  function drawPulses(state) {
    state.pulses.slice(-MAX_PULSES).forEach((pulse, i) => {
      const length = 62 * state.unit, cos = Math.cos(pulse.a), sin = Math.sin(pulse.a);
      place(from, pulse.x - cos * length / 2, pulse.y - sin * length / 2, 24);
      place(to, pulse.x + cos * length / 2, pulse.y + sin * length / 2, 24);
      drawBeam(bolts[i], from, to, (pulse.power > 1 ? 52 : 32) * state.unit, 1.3, state.time);
    });
    state.hits.slice(-MAX_HITS).forEach((hit, i) => {
      impacts[i].visible = true;
      place(impacts[i].position, hit.x, hit.y, 30);
      impacts[i].scale.setScalar(130 * state.unit * hit.life);
      hitLight.position.copy(impacts[i].position);
      hitLight.intensity = 2600 * hit.life;
    });
  }

  function drawBoss(state) {
    boss.body.visible = boss.halo.visible = bossEye.visible = Boolean(state.boss);
    bossLight.intensity = 0;
    // The kernel panic breaks up the picture for as long as the boss lives.
    glitch.enabled = state.glitch > 0;
    glitch.uniforms.amount.value = state.glitch;
    glitch.uniforms.time.value = state.time;
    if (!state.boss) return;
    place(boss.body.position, state.boss.x, state.boss.y);
    boss.update(state.boss, state.time, state.ship);
    recede(boss.body, bossDepth);
    place(boss.halo.position, state.boss.x, state.boss.y);
    boss.halo.scale.setScalar(state.boss.r);
    boss.halo.rotation.x = -TILT * tilt;
    recede(boss.halo, .98 * floorDepth(state.boss.y));
    boss.body.updateMatrixWorld(true);
    boss.eye.getWorldPosition(bossEye.position);
    bossEye.scale.setScalar(state.boss.r * bossDepth * (state.boss.exposed ? .85 + .12 * Math.sin(state.time * 7) : .42));
    bossLight.position.copy(boss.body.position);
    bossLight.position.z -= 60;
    bossLight.intensity = 7000;
  }

  /** Keeps one mesh for each rock and title in play. */
  function sync(state) {
    const things = [...state.rocks, ...state.pickups];
    const current = new Set(things);
    for (const [thing, mesh] of meshes) {
      if (current.has(thing)) continue;
      scene.remove(mesh);
      for (const material of mesh.userData.materials ?? [mesh.material]) material.dispose();
      meshes.delete(thing);
    }
    for (const thing of things) {
      let mesh = meshes.get(thing);
      if (!mesh) {
        mesh = thing.powerup
          ? new Mesh(titleGeometry, new MeshBasicMaterial({ map: titles.get(thing.look), transparent: true, depthTest: false, depthWrite: false, side: DoubleSide }))
          : rockMesh(thing.look);
        meshes.set(thing, mesh);
        scene.add(mesh);
      }
      place(mesh.position, thing.x, thing.y, thing.z);
      if (thing.powerup) {
        mesh.scale.setScalar(thing.r * (1 + .05 * Math.sin(state.time * 5)));
        mesh.rotation.set(Math.sin(state.time * 1.7) * .2, Math.sin(state.time * 2.1) * .45, 0);
        mesh.material.opacity = Math.min(1, thing.life * .6);
        mesh.renderOrder = 4;
        continue;
      }
      mesh.scale.set(thing.r * (thing.look.stretch ?? 1), thing.r, thing.r);
      // Bugs start out as far away as the boss.
      if (thing.far) recede(mesh, 1 + (bossDepth - 1) * thing.far);
      if (thing.look.kind === "bug") mesh.userData.crawl(thing, state.time);
      else if (thing.look.message) mesh.rotation.set(Math.sin(state.time * 3) * .12, Math.sin(state.time * 2.3 + thing.va) * .3, 0);
      else mesh.quaternion.setFromAxisAngle(mesh.userData.axis, thing.a);
      heat(mesh, thing.heat);
    }
  }
  const titleGeometry = new PlaneGeometry(3, 1);

  function drawSparks(state) {
    const count = Math.min(MAX_SPARKS, state.sparks.length);
    for (let i = 0; i < count; i++) {
      const s = state.sparks[i];
      place(dummy.position, s.x, s.y, s.z);
      dummy.rotation.set(s.life * 9, s.life * 7, 0);
      dummy.scale.setScalar(s.size * Math.min(1, s.life * 2));
      dummy.updateMatrix();
      sparks.setMatrixAt(i, dummy.matrix);
      sparks.setColorAt(i, mix.set(s.color).multiplyScalar(1.8));
    }
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    sparks.count = count;
    sparks.instanceMatrix.needsUpdate = sparks.instanceColor.needsUpdate = true;
  }

  /**
   * @param {!Object} state Game state.
   * @param {number} dt Seconds since the last frame, unclamped.
   */
  function render(state, dt) {
    // Sustained slow frames lower the quality. One-off hitches do not.
    slow = dt > .025 ? slow + Math.min(dt, .1) : Math.max(0, slow - dt * 2);
    if (slow > 1 && level < QUALITY.length - 1) {
      level++;
      slow = 0;
      applyQuality();
    }
    for (const mesh of [sight, ...bolts]) mesh.visible = false;
    for (const sprite of impacts) sprite.visible = false;
    hitLight.intensity = 0;
    if (state.blast) {
      place(blastLight.position, state.blast.x, state.blast.y, 80);
      blastLight.color.set(state.blast.color);
      blastLight.intensity = 9000 * state.blast.size;
      shake = Math.max(shake, state.blast.size * 10);
      state.blast = null;
    }
    blastLight.intensity *= Math.exp(-6 * dt);
    shake *= Math.exp(-7 * dt);

    // The camera leans with the player, which shows off the depth.
    const lean = 1 - Math.exp(-2.5 * dt), focus = state.ship ?? { x: W / 2, y: H / 2 };
    camera.position.x += ((focus.x - W / 2) * LEAN - camera.position.x) * lean;
    camera.position.y += ((H / 2 - focus.y) * LEAN - camera.position.y) * lean;
    camera.lookAt(0, 0, 0);
    camera.rotation.z += (Math.random() - .5) * shake * .002;

    tilt += ((state.boss ? 1 : 0) - tilt) * (1 - Math.exp(-1.6 * dt));
    if (state.boss) {
      // The boss stands where its foot meets the floor.
      bossDepth = .95 * floorDepth(state.boss.y + state.boss.r * 1.125);
    }
    drawFloor(state);
    sync(state);
    drawShip(state, dt);
    drawPulses(state);
    drawBoss(state);
    drawSparks(state);
    if (QUALITY[level].bloom) composer.render();
    else renderer.render(scene, camera);
  }

  /** Levels the camera so the first frame lines up with the page. */
  function center() {
    camera.position.x = camera.position.y = shake = tilt = 0;
    player.head.rotation.set(0, 0, 0);
  }

  resize(innerWidth, innerHeight);
  // Compile shaders ahead of time, including one of each kind of rock.
  const samples = [rockMesh({ text: Object.keys(glyphs)[0], color: "#fff" }), ...projects.slice(0, 1).map(rockMesh), rockMesh({ kind: "bug", color: "#fff" })];
  scene.add(...samples);
  // Compiling never finishes on a lost context.
  await Promise.race([renderer.compileAsync(scene, camera), lost]);
  scene.remove(...samples);
  return { canvas: renderer.domElement, resize, render, center };
}
