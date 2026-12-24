// Draws the easter egg in WebGL. The game rules live in asteroids-rules.mjs and use screen pixels.
// This file turns that state into meshes, so depth, lighting and glow never affect play.
import {
  AdditiveBlending, Color, DirectionalLight, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, Object3D, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, PointLight, Scene, ShaderMaterial, ShapePath, Sprite, SpriteMaterial, TetrahedronGeometry, Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createFloor } from "./asteroids-floor.mjs";
import { beetles, createMonolith, drawImage, hexagon, paint, slab, solid } from "./asteroids-meshes.mjs";
import { createPicture } from "./asteroids-picture.mjs";
import { EYE, RED } from "./asteroids-world.mjs";
import glyphs from "./glyphs.mjs";

/** @import {CanvasTexture, ExtrudeGeometry} from "three" */
/** @import {Game, Look} from "./asteroids-world.mjs" */

const BACKGROUND = "#070a10", DARK = "#0e1420";
// The camera leans by LEAN toward the ship.
const FOV = 40, LEAN = .16, MAX_SPARKS = 500, MAX_PULSES = 40, MAX_HITS = 8;
// Each step down trades sharpness, then glow, for speed.
const QUALITY = [
  { ratio: 2, glow: true, samples: 4 }, { ratio: 1, glow: true, samples: 4 },
  { ratio: 1, glow: false, samples: 0 }, { ratio: .6, glow: false, samples: 0 },
];

/**
 * @param {string} text One letter of the name.
 * @return {!ExtrudeGeometry}
 */
function letterGeometry(text) {
  const path = new ShapePath();
  for (const [command, ...points] of glyphs[text]) {
    if (command === "closePath") path.currentPath.closePath();
    else path[command](...points);
  }
  return solid(path.toShapes(), .34, .05);
}

/**
 * @param {!HTMLImageElement} image Transparent portrait.
 * @return {!CanvasTexture}
 */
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

/**
 * Sculpts a flat portrait into a rounded face, so it catches light and has depth when it turns.
 * @return {!PlaneGeometry}
 */
function headGeometry() {
  const geometry = new PlaneGeometry(2, 2, 48, 48), points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i);
    points.setZ(i, headDepth(x, y));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * @param {number} x From the center of the image, whose half size is one.
 * @param {number} y
 * @return {number} Height of the face above its badge.
 */
function headDepth(x, y) {
  return .16 + .62 * Math.max(0, 1 - (x / .85) ** 2 - ((y - .2) / 1.05) ** 2) ** .8;
}

/**
 * @param {string} color
 * @return {!ShaderMaterial}
 */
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
        float glow = pow(1. - y, 2.5) * flow, core = 1. - smoothstep(.05, .22, y);
        gl_FragColor = vec4((color * (glow * 1.6 + core * 2.5) + vec3(core * .22)) * power * ends, 1.);
      }`,
    transparent: true, blending: AdditiveBlending, depthTest: false, depthWrite: false, side: DoubleSide,
  });
}

/**
 * What the page needs from the game's picture. "render" takes the game's state and the seconds since the last frame. "center"
 * levels the camera, and "locate" finds the place in the game that appears at a point of the window.
 * @typedef {{canvas: !HTMLCanvasElement, resize: function(number, number), render: function(!Game, number),
 *     center: function(), locate: function(number, number): {x: number, y: number}}} GameView
 */

/**
 * Prepares the renderer. Rejects if WebGL is unavailable or its context is lost meanwhile.
 * @param {!Array<!Look>} projects Projects with their loaded "picture".
 * @param {!HTMLImageElement} portrait
 * @param {string} font Display font family.
 * @param {{modules: !Array<!Object>, width: number, height: number, eye: number}} monolith Layout of the final boss.
 * @param {string} alarm Color of the arena while the boss lives.
 * @param {function()} onLost Called when the context is lost.
 * @return {!Promise<!GameView>}
 */
export async function createScene(projects, portrait, font, monolith, alarm, onLost) {
  const renderer = new WebGLRenderer({ antialias: false, depth: false, powerPreference: "high-performance" });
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

  const picture = createPicture(renderer), floor = createFloor(scene, camera, LEAN, alarm);
  scene.add(floor.mesh);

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

  /**
   * @param {!Look} look Letter, project, bug, error message or loose module.
   * @return {!Object3D}
   */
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
      const shape = look.kind + look.wide;
      if (!slabs.has(shape)) slabs.set(shape, look.message ? slab(2 * look.wide, 2, .5, .08) : slab(.9, 2, .25, .05));
      geometry = slabs.get(shape);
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

  const titleGeometry = new PlaneGeometry(3, 1);

  /**
   * @param {!Look} project Its name and power-up.
   * @return {!Mesh}
   */
  function titleMesh(project) {
    return new Mesh(titleGeometry, new MeshBasicMaterial({ map: titles.get(project), transparent: true, depthTest: false,
      depthWrite: false, side: DoubleSide }));
  }

  /**
   * Remembers how a mesh glows when it is cool.
   * @param {!Object3D} mesh
   * @return {!Object3D} The same mesh.
   */
  function heatable(mesh) {
    mesh.userData.glow = mesh.userData.materials.filter((material) => material.emissive)
      .map((material) => ({ material, color: material.emissive.clone(), strength: material.emissiveIntensity }));
    return mesh;
  }

  /**
   * Heats a mesh toward glowing red.
   * @param {!Object3D} mesh
   * @param {number} amount From zero to one.
   */
  function heat(mesh, amount) {
    for (const { material, color, strength } of mesh.userData.glow) {
      material.emissive.copy(color).lerp(hot, amount);
      material.emissiveIntensity = strength + (1.6 - strength) * amount;
    }
  }
  const hot = new Color(RED);

  const likeness = headTexture(portrait), faceGeometry = headGeometry();

  /**
   * Sculpts the portrait over a hexagonal badge.
   * @return {{body: !Group, head: !Group, eye: !Object3D, glow: !Sprite}} The head turns on its own, and the laser leaves the eye.
   */
  function cyborg() {
    const body = new Group(), head = new Group(), eye = new Object3D();
    const badge = new Mesh(hexGeometry, [
      new MeshStandardMaterial({ color: "#1a2230", metalness: .9, roughness: .3 }),
      new MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 1.3, metalness: .4, roughness: .3 }),
    ]);
    const face = new Mesh(faceGeometry, new MeshStandardMaterial({
      map: likeness, emissiveMap: likeness, emissive: "#fff", emissiveIntensity: .42,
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
  const dummy = new Object3D(), from = new Vector3(), to = new Vector3();
  let W = 1, H = 1, level = 0, slow = 0, shake = 0, tilt = 0, bossDepth = 1;

  const place = (/** !Vector3 */ v, /** number */ x, /** number */ y, z = 0) => v.set(x - W / 2, H / 2 - y, z);

  /**
   * The camera leans, so what appears at a point of the window can be somewhere else in the game.
   * @param {number} x Pixels from the left edge of the window.
   * @param {number} y Pixels from the top edge of the window.
   * @return {{x: number, y: number}} Place in the game that appears there.
   */
  function locate(x, y) {
    const { x: right, y: up } = to.set(x / W * 2 - 1, 1 - y / H * 2, 1).unproject(camera).sub(camera.position)
      .multiplyScalar(-camera.position.z / to.z).add(camera.position);
    return { x: right + W / 2, y: H / 2 - up };
  }

  /**
   * Moves something away from the camera without changing where or how large it appears.
   * @param {!Object3D} object
   * @param {number} depth Multiple of its distance.
   */
  function recede(object, depth) {
    object.position.sub(camera.position).multiplyScalar(depth).add(camera.position);
    object.scale.multiplyScalar(depth);
  }

  /**
   * @param {number} width In CSS pixels.
   * @param {number} height In CSS pixels.
   */
  function resize(width, height) {
    W = width;
    H = height;
    camera.aspect = W / H;
    // At this distance one unit at depth zero is exactly one CSS pixel.
    camera.position.z = H / 2 / Math.tan(FOV * Math.PI / 360);
    camera.updateProjectionMatrix();
    picture.resize(W, H, QUALITY[level]);
    floor.lay(W, H);
  }

  /**
   * Stretches a beam between two points and turns its width toward the camera.
   * @param {!Mesh} mesh
   * @param {!Vector3} start
   * @param {!Vector3} end
   * @param {number} width
   * @param {number} power Brightness.
   * @param {number} time
   */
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

  /**
   * @param {!Game} state
   * @param {number} dt Seconds since the last frame.
   */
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
    const guard = Math.max(s.shield, state.powers.shield?.left ?? 0);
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

  /**
   * Draws each laser pulse as a short bolt, and a flash where one lands.
   * @param {!Game} state
   */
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

  /** @param {!Game} state */
  function drawBoss(state) {
    boss.body.visible = boss.halo.visible = bossEye.visible = Boolean(state.boss);
    bossLight.intensity = 0;
    if (!state.boss) return;
    place(boss.body.position, state.boss.x, state.boss.y);
    boss.update(state.boss, state.time, state.ship);
    recede(boss.body, bossDepth);
    place(boss.halo.position, state.boss.x, state.boss.y);
    boss.halo.scale.setScalar(state.boss.r);
    boss.halo.rotation.x = -floor.slope(tilt);
    recede(boss.halo, .98 * floor.depth(state.boss.y, tilt));
    boss.body.updateMatrixWorld(true);
    boss.eye.getWorldPosition(bossEye.position);
    bossEye.scale.setScalar(state.boss.r * bossDepth * (state.boss.exposed ? .85 + .12 * Math.sin(state.time * 7) : .42));
    bossLight.position.copy(boss.body.position);
    bossLight.position.z -= 60;
    bossLight.intensity = 7000;
  }

  /**
   * Keeps one mesh for each rock and title in play.
   * @param {!Game} state
   */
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
          ? titleMesh(thing.look)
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

  /**
   * @param {string} color
   * @return {!Color} Brighter than the screen, so that it glows.
   */
  function sparkColor(color) {
    if (!sparkColors.has(color)) sparkColors.set(color, new Color(color).multiplyScalar(1.8));
    return sparkColors.get(color);
  }
  const sparkColors = new Map();

  /** @param {!Game} state */
  function drawSparks(state) {
    const count = Math.min(MAX_SPARKS, state.sparks.length);
    for (let i = 0; i < count; i++) {
      const s = state.sparks[i];
      place(dummy.position, s.x, s.y, s.z);
      dummy.rotation.set(s.life * 9, s.life * 7, 0);
      dummy.scale.setScalar(s.size * Math.min(1, s.life * 2));
      dummy.updateMatrix();
      sparks.setMatrixAt(i, dummy.matrix);
      sparks.setColorAt(i, sparkColor(s.color));
    }
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    sparks.count = count;
    sparks.instanceMatrix.needsUpdate = sparks.instanceColor.needsUpdate = true;
  }

  /**
   * @param {!Game} state
   * @param {number} dt Seconds since the last frame, unclamped.
   */
  function render(state, dt) {
    // Sustained slow frames lower the quality. One-off hitches do not.
    slow = dt > .025 ? slow + Math.min(dt, .1) : Math.max(0, slow - dt * 2);
    if (slow > 1 && level < QUALITY.length - 1) {
      level++;
      slow = 0;
      picture.resize(W, H, QUALITY[level]);
    }
    for (const mesh of [sight, ...bolts]) mesh.visible = false;
    for (const sprite of impacts) sprite.visible = false;
    hitLight.intensity = 0;
    if (state.blast) {
      place(blastLight.position, state.blast.x, state.blast.y, 80);
      blastLight.color.set(state.blast.color);
      blastLight.intensity = 9000 * state.blast.size;
      shake = Math.max(shake, state.blast.size * 10);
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
      bossDepth = .95 * floor.depth(state.boss.y + state.boss.r * 1.125, tilt);
    }
    floor.update(state, tilt);
    sync(state);
    drawShip(state, dt);
    drawPulses(state);
    drawBoss(state);
    drawSparks(state);
    // The kernel panic breaks up the picture for as long as the boss lives.
    picture.render(scene, camera, state.glitch, state.time);
  }

  /** Levels the camera so the first frame lines up with the page. */
  function center() {
    camera.position.x = camera.position.y = shake = tilt = 0;
    player.head.rotation.set(0, 0, 0);
  }

  resize(Math.max(1, innerWidth), Math.max(1, innerHeight));
  // Compile shaders ahead of time with one of each kind of thing. These are never disposed of, since a
  // shader is dropped along with its last user, and compiling it again would stall the game.
  const color = "#fff", first = projects.slice(0, 1);
  const looks = [{ text: Object.keys(glyphs)[0], color }, { kind: "bug", color }, { kind: "service", color, wide: 1 },
    { kind: "error", color, wide: 1, message: " " }, ...first];
  const samples = [...looks.map(rockMesh), ...first.map(titleMesh)];
  scene.add(...samples);
  // Compiling never finishes on a lost context.
  await Promise.race([picture.compile(scene, camera), lost]);
  scene.remove(...samples);
  return { canvas: renderer.domElement, resize, render, center, locate };
}
