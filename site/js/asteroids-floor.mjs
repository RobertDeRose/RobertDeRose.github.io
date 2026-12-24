// The easter egg's floor: the page's lattice as solid tiles with glowing outlines. The graphics card
// moves and lights every tile, so a frame only sends it a few numbers however large the floor is.
import {
  BufferAttribute, Color, CylinderGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
  UniformsLib, UniformsUtils, Vector3, Vector4,
} from "three";

/** @import {PerspectiveCamera, Scene} from "three" */
/** @import {Game} from "./asteroids-world.mjs" */

// The floor lies DROP below the game, and tilts by TILT into the distance while the boss lives.
const CELL = 38, DROP = 240, TILT = .7, MAX_RIPPLES = 64, MAX_LINES = 8;
// The floor ends here on each side. Windows more than about ten times wider than tall could see farther, but would need
// millions of tiles.
const MAX_REACH = 30000;

const TILE = `
  #include <common>
  #include <lights_pars_begin>
  // Position on the floor and a random number, then the distance from the middle of the top. The sides have none.
  attribute vec3 cell;
  attribute float edge;
  uniform vec3 view, tint, ship, panic, caution;
  uniform float time, slope;
  uniform bool panicking;
  uniform int rippleCount, lineCount;
  uniform vec4 ripples[${MAX_RIPPLES}], lines[${MAX_LINES}];
  uniform vec3 rippleColors[${MAX_RIPPLES}];
  // The reflections of the room, which its smaller copies blur.
  uniform samplerCube room;
  uniform float roomSize, roomLight;
  varying vec3 vLight, vGlow;
  varying float vEdge;
  vec3 tileCenter;
  mat2 tileTurn;
  float tileSize;

  void placeTile() {
    float s = sin(slope), c = cos(slope), depth = 1. + ${DROP}. / view.z, bottom = -view.y * depth / 2.;
    float y = bottom + (cell.y - bottom) * c, back = -${DROP}. - (cell.y - bottom) * s;
    // Where this tile appears at the depth of the game.
    float near = view.z / (view.z - back);
    vec2 at = vec2(cell.x * near + view.x / 2., view.y / 2. - y * near);
    float light = .1 + .06 * sin(at.x * .006 + at.y * .004 + time * 1.2), lift = 0., up = 0.;
    vec3 color = tint;
    light += max(0., 1. - distance(at, ship.xy) / 220.) * .3 * ship.z;
    for (int i = 0; i < rippleCount; i++) {
      float wave = max(0., 1. - abs(distance(at, ripples[i].xy) - ripples[i].z) / 60.) * ripples[i].w;
      light += wave * 1.5;
      lift += wave * 70.;
      color = mix(color, rippleColors[i], wave);
    }
    // Panicking tiles jump at random. Whole lines warn, then slam up to the height of the game.
    if (panicking && fract(cell.z + floor(time * 2.5) * .618034) > .94) {
      light += .5;
      lift += 60.;
      color = mix(color, panic, .8);
    }
    for (int i = 0; i < lineCount; i++) {
      vec4 line = lines[i];
      if (abs((line.x > 0. ? at.x : at.y) - line.y) > line.z) continue;
      bool warning = line.w < 0.;
      color = mix(color, warning ? caution : panic, .9);
      light = warning ? .5 + .4 * pow2(sin(time * 14.)) : 1.6;
      up = max(up, line.w);
    }
    // Rising tiles come closer, so pull them in to stay over their line.
    float spread = 1. + (near - 1.) * up, turn = slope * (1. - up);
    // They also overlap there. A tiny slope settles which one is in front.
    tileCenter = vec3(cell.x * spread, (y + s * lift) * spread, (back + c * lift) * (1. - up) + dot(cell.xy, vec2(.002, -.004)) * up);
    tileTurn = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    tileSize = 1. + (near * depth - 1.) * up;
    // Distant tiles fade.
    vGlow = color * light * (up > 0. ? 1. : sqrt(near * depth));
    vEdge = edge;
  }

  // The color #0b111c on a half rough surface that is about one third metal.
  const vec3 PAINT = vec3(.0033, .0056, .0116), BASE = .026 + PAINT * .35, MATTE = PAINT * .65;
  const float ROUGH = .0625;

  /** Light that a lamp sends to the camera, both scattered and mirrored. */
  vec3 lamp(IncidentLight light, vec3 n, vec3 v) {
    vec3 h = normalize(light.direction + v), mirrored = BASE + (1. - BASE) * pow(1. - saturate(dot(v, h)), 5.);
    float nl = saturate(dot(n, light.direction)), nv = saturate(dot(n, v)), nh = saturate(dot(n, h));
    float spot = ROUGH / (PI * pow2(nh * nh * (ROUGH - 1.) + 1.));
    float shade = .5 / max(nl * sqrt(ROUGH + (1. - ROUGH) * nv * nv) + nv * sqrt(ROUGH + (1. - ROUGH) * nl * nl), EPSILON);
    return light.color * nl * (MATTE / PI * (1. - mirrored) + mirrored * spot * shade);
  }

  /** Light from the lamps and the room. Tiles are small and flat, so their corners are enough. */
  vec3 lightAt(vec3 p, vec3 n) {
    vec3 v = normalize(-p), sum = vec3(0.);
    IncidentLight light;
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      getDirectionalLightInfo(directionalLights[i], light);
      sum += lamp(light, n, v);
    }
    #pragma unroll_loop_end
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      getPointLightInfo(pointLights[i], p, light);
      sum += lamp(light, n, v);
    }
    #pragma unroll_loop_end
    // This fits the table that three.js uses for the other materials.
    float nv = saturate(dot(n, v));
    vec3 mirrored = BASE * (.7 + nv * (.31 - .1 * nv)) + .185 * pow(1. - nv, 3.);
    vec3 mirror = normalize(mix(reflect(-v, n), n, ROUGH));
    return sum + roomLight * (textureLod(room, (vec4(n, 0.) * viewMatrix).xyz, roomSize).rgb * MATTE * (1. - mirrored)
      + textureLod(room, (vec4(mirror, 0.) * viewMatrix).xyz, roomSize * .75).rgb * mirrored);
  }

  void main() {
    placeTile();
    vec4 p = viewMatrix * vec4(vec3(position.x, tileTurn * position.yz) * tileSize + tileCenter, 1.);
    vLight = lightAt(p.xyz, normalize(mat3(viewMatrix) * vec3(normal.x, tileTurn * normal.yz)));
    gl_Position = projectionMatrix * p;
  }`;

/** @return {!InstancedBufferGeometry} One tile without its hidden underside. */
function tileGeometry() {
  const solid = new CylinderGeometry(CELL * .93, CELL * .93, 40, 6).rotateX(Math.PI / 2).translate(0, 0, -20);
  const [sides, top] = solid.groups, { position, normal } = solid.attributes, tile = new InstancedBufferGeometry();
  const edge = new Float32Array(position.count);
  for (let i = top.start; i < top.start + top.count; i++) {
    const v = solid.index.getX(i);
    edge[v] = Math.min(1, Math.round(Math.hypot(position.getX(v), position.getY(v))));
  }
  tile.setIndex(solid.index);
  tile.setDrawRange(0, sides.count + top.count);
  tile.setAttribute("position", position);
  tile.setAttribute("normal", normal);
  tile.setAttribute("edge", new BufferAttribute(edge, 1));
  return tile;
}

/**
 * @param {!Scene} scene Its environment is the room that the floor reflects.
 * @param {!PerspectiveCamera} camera
 * @param {number} lean How far the camera follows the ship, as a share of the ship's distance from the center.
 * @param {string} alarm Color of panicking tiles.
 * @return {{mesh: !Mesh, lay: function(number, number), update: function(!Game, number), depth: function(number, number): number,
 *     slope: function(number): number}} A tilt runs from zero, flat, to one. "slope" turns it into an angle.
 */
export function createFloor(scene, camera, lean, alarm) {
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.lights),
    room: { value: scene.environment }, roomSize: { value: scene.environment.mipmaps.length - 1 },
    roomLight: { value: scene.environmentIntensity },
    view: { value: new Vector3() }, tint: { value: new Color() }, ship: { value: new Vector3() },
    panic: { value: new Color(alarm) }, caution: { value: new Color("#ffb020") },
    time: { value: 0 }, slope: { value: 0 }, panicking: { value: false }, rippleCount: { value: 0 }, lineCount: { value: 0 },
    ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new Vector4()) },
    rippleColors: { value: Array.from({ length: MAX_RIPPLES }, () => new Color()) },
    lines: { value: Array.from({ length: MAX_LINES }, () => new Vector4()) },
  };
  const material = new ShaderMaterial({ lights: true, uniforms, vertexShader: TILE, fragmentShader: `
    varying vec3 vLight, vGlow;
    varying float vEdge;
    void main() {
      // The sides are flat, but the two ends of a step must differ.
      float soft = max(fwidth(vEdge), .0001) / 2.;
      gl_FragColor = vec4(vLight + vGlow * smoothstep(.9355 - soft, .9355 + soft, vEdge), 1.);
    }` });
  const geometry = tileGeometry(), mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  let near = 0, all = 0;

  /**
   * Lays tiles wherever the camera can see. Call this after the size of the view has changed.
   * @param {number} W Width of the window in CSS pixels.
   * @param {number} H Height of the window in CSS pixels.
   */
  function lay(W, H) {
    const cells = [], laid = new Map(), { x, y, z } = camera.position, bottom = -H * (1 + DROP / z) / 2;
    const stepX = Math.sqrt(3) * CELL, stepY = 1.5 * CELL;
    // Lay the flat floor first, then the rest that comes into view when it tilts around the bottom of the screen.
    for (const angle of [0, TILT]) {
      const sin = Math.sin(angle), cos = Math.cos(angle), points = [], corners = [], edge = [];
      const above = (/** !Vector3 */ point) => (point.y - bottom) * sin + (point.z + DROP) * cos;
      // The camera leans with the ship. All it can see on the way lies between what it sees from these places, or just
      // past that, because the view turns. The left mirrors the right.
      for (const side of [0, .5, 1]) {
        for (const up of [-1, 1]) {
          camera.position.set(W / 2 * lean * side, H / 2 * lean * up, z);
          camera.lookAt(0, 0, 0);
          camera.updateMatrixWorld();
          const ends = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([right, top]) => new Vector3(right, top, 1).unproject(camera));
          points.push(camera.position.clone(), ...ends.map((end) => end.sub(camera.position).multiplyScalar(1.02).add(camera.position)));
        }
      }
      // The floor in view is a flat shape. Its corners lie on lines that cross the floor.
      for (const start of points.filter((point) => above(point) > 0)) {
        for (const end of points.filter((point) => above(point) <= 0)) {
          const corner = start.clone().lerp(end, above(start) / (above(start) - above(end)));
          corners.push([Math.abs(corner.x), bottom + (corner.y - bottom) / cos]);
        }
      }
      // Follow its right edge from the bottom to the top, and drop the corners inside.
      for (const [x3, y3] of corners.sort((a, b) => a[1] - b[1])) {
        const inside = ([x1, y1], [x2, y2]) => (x2 - x1) * (y3 - y1) <= (x3 - x1) * (y2 - y1);
        while (edge.length > 1 && inside(...edge.slice(-2))) edge.pop();
        edge.push([x3, y3]);
      }
      const first = edge[0][1], last = edge.at(-1)[1];
      for (let row = Math.floor(first / stepY) - 1; row <= Math.ceil(last / stepY) + 1; row++) {
        const at = Math.min(last, Math.max(first, row * stepY));
        const next = Math.max(1, edge.findIndex(([, y]) => y >= at)), [[x1, y1], [x2, y2]] = edge.slice(next - 1);
        const reach = x1 + (x2 - x1) * (at - y1) / (y2 - y1 || 1);
        const cols = Math.ceil(Math.min(reach, MAX_REACH) / stepX) + 1, done = laid.get(row) ?? -1;
        for (let col = -cols; col <= cols; col++) {
          if (Math.abs(col) > done) cells.push((col + (row & 1) / 2) * stepX, row * stepY, Math.random());
        }
        laid.set(row, Math.max(done, cols));
      }
      if (!angle) near = cells.length / 3;
    }
    camera.position.set(x, y, z);
    all = cells.length / 3;
    geometry.dispose();
    geometry.setAttribute("cell", new InstancedBufferAttribute(new Float32Array(cells), 3));
    uniforms.view.value.set(W, H, z);
  }

  /**
   * @param {!Game} state
   * @param {number} tilt From zero, flat, to one.
   */
  function update({ time, tint, ship, boss, ripples, hazards }, tilt) {
    const { x: W, y: H } = uniforms.view.value, fade = Math.max(W, H) * 1.2;
    geometry.instanceCount = tilt > .001 ? all : near;
    uniforms.time.value = time;
    uniforms.slope.value = TILT * tilt;
    uniforms.tint.value.set(tint);
    uniforms.ship.value.set(ship?.x ?? 0, ship?.y ?? 0, ship ? 1 : 0);
    uniforms.panicking.value = Boolean(boss);
    // The oldest ripples have faded the most.
    const waves = ripples.filter((r) => r.t < fade).slice(-MAX_RIPPLES), rows = hazards.slice(-MAX_LINES);
    uniforms.rippleCount.value = waves.length;
    waves.forEach((r, i) => {
      uniforms.ripples.value[i].set(r.x, r.y, r.t, 1 - r.t / fade);
      uniforms.rippleColors.value[i].set(r.color);
    });
    uniforms.lineCount.value = rows.length;
    rows.forEach(({ axis, at, half, rise, warning }, i) => {
      uniforms.lines.value[i].set(axis === "x" ? 1 : 0, at, half, warning ? -1 : rise);
    });
  }

  /**
   * @param {number} y Pixels from the top edge of the window.
   * @param {number} tilt
   * @return {number} How far something there must recede to reach the floor, as a multiple of its distance.
   */
  function depth(y, tilt) {
    const { x: W, y: H, z } = uniforms.view.value, slope = Math.tan(TILT * tilt);
    return (z + DROP + H * (1 + DROP / z) / 2 * slope) / (z - (H / 2 - y) * slope);
  }

  return { mesh, lay, update, depth, slope: (/** number */ tilt) => TILT * tilt };
}
