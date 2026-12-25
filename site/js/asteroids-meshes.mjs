// Models for the easter egg that are built in code, and the helpers that shape and paint them.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CatmullRomCurve3, Color, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Shape, SphereGeometry, SRGBColorSpace,
  TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TAU } from "./asteroids-world.mjs";

/** @import {BufferGeometry, Material} from "three" */
/** @import {Boss, Rock, Ship} from "./asteroids-world.mjs" */

/**
 * @param {number} width
 * @param {number} height
 * @param {function(!CanvasRenderingContext2D)} draw
 * @return {!CanvasTexture}
 */
export function paint(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Draws an image as large as fits in a square, if it has loaded.
 * @param {!CanvasRenderingContext2D} ctx
 * @param {!HTMLImageElement} image
 * @param {number} x Center of the square.
 * @param {number} y Center of the square.
 * @param {number} box Side of the square.
 */
export function drawImage(ctx, image, x, y, box) {
  if (!image.complete || !image.naturalWidth) return;
  const scale = box / Math.max(image.naturalWidth, image.naturalHeight);
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
}

/** @return {!Shape} A pointy-top hexagon with a radius of one. */
export function hexagon() {
  const shape = new Shape();
  for (let k = 0; k < 6; k++) {
    const angle = TAU * k / 6 + Math.PI / 6;
    shape[k ? "lineTo" : "moveTo"](Math.cos(angle), Math.sin(angle));
  }
  shape.closePath();
  return shape;
}

/**
 * Extrudes shapes into a beveled solid. The bevel stays inside the outline.
 * @param {(!Shape|!Array<!Shape>)} shapes
 * @param {number} depth Without the bevels.
 * @param {number} bevel
 * @return {!ExtrudeGeometry} Centered on its own depth.
 */
export function solid(shapes, depth, bevel) {
  const geometry = new ExtrudeGeometry(shapes, {
    depth, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 8,
  });
  return geometry.translate(0, 0, -depth / 2);
}

/**
 * @param {number} width
 * @param {number} height
 * @return {!Shape} Centered on the origin.
 */
function rectangle(width, height) {
  const shape = new Shape();
  const x = width / 2, y = height / 2;
  shape.moveTo(-x, -y);
  shape.lineTo(x, -y);
  shape.lineTo(x, y);
  shape.lineTo(-x, y);
  shape.closePath();
  return shape;
}

/**
 * Extrudes a rectangle whose front shows a whole picture.
 * @param {number} width
 * @param {number} height
 * @param {number} depth Without the bevels.
 * @param {number} bevel
 * @return {!ExtrudeGeometry}
 */
export function slab(width, height, depth, bevel) {
  const geometry = solid(rectangle(width, height), depth, bevel);
  geometry.attributes.uv.array.forEach((v, i, uv) => { uv[i] = v / (i % 2 ? height : width) + .5; });
  return geometry;
}

/**
 * @param {!Array<!Array<number>>} points Three coordinates each.
 * @param {number} thick Radius at the first point.
 * @param {number} thin Radius at the last point.
 * @return {!TubeGeometry} A curved limb through the points.
 */
function limb(points, thick, thin) {
  const SEGMENTS = 18, SIDES = 8;
  const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, "catmullrom", .3);
  const geometry = new TubeGeometry(curve, SEGMENTS, 1, SIDES), { position } = geometry.attributes, v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = Math.floor(i / (SIDES + 1)) / SEGMENTS, center = curve.getPointAt(t);
    v.fromBufferAttribute(position, i).sub(center).multiplyScalar(thick + (thin - thick) * t).add(center);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  return geometry;
}

/** @return {!SphereGeometry} An ellipsoid. */
const blob = (x, y, z, rx, ry, rz) => new SphereGeometry(1, 28, 20).scale(rx, ry, rz).translate(x, y, z);

// Half the width of the square picture that covers a bug from above.
const BUG_REACH = 1.3;

/**
 * Wraps a part of a bug in the picture of its back.
 * @param {!BufferGeometry} geometry Changed in place.
 * @return {!BufferGeometry}
 */
function fromAbove(geometry) {
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, position.getX(i) / BUG_REACH / 2 + .5, position.getY(i) / BUG_REACH / 2 + .5);
  }
  return geometry;
}

/**
 * Bends a part's outline, seen from above, into plates of armor.
 * @param {!BufferGeometry} geometry Changed in place.
 * @param {function(number, number): !Array<number>} bend Moves a point.
 * @return {!BufferGeometry}
 */
function armor(geometry, bend) {
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) position.setXY(i, ...bend(position.getX(i), position.getY(i)));
  geometry.computeVertexNormals();
  return geometry;
}

/** Paints the back of a beetle that faces right. */
const beetleTexture = () => paint(512, 512, (ctx) => {
  const LIME = "#b8ff1a", ARMOR = "#0a3a1c", BLACK = "#020a05";
  ctx.scale(256 / BUG_REACH, 256 / BUG_REACH);
  ctx.translate(BUG_REACH, BUG_REACH);
  ctx.fillStyle = BLACK;
  ctx.fillRect(-BUG_REACH, -BUG_REACH, BUG_REACH * 2, BUG_REACH * 2);
  const back = ctx.createLinearGradient(-1.15, 0, .2, 0);
  back.addColorStop(0, "#1c8a2c");
  back.addColorStop(1, ARMOR);
  ctx.fillStyle = back;
  ctx.fillRect(-1.3, -.8, 1.46, 1.6);
  ctx.lineJoin = "miter";
  ctx.strokeStyle = ctx.fillStyle = LIME;
  for (const side of [-1, 1]) {
    // Bright edges and jagged bands on the wing cases.
    ctx.lineWidth = .11;
    ctx.beginPath();
    ctx.moveTo(.14, side * .5);
    ctx.bezierCurveTo(-.3, side * .62, -.85, side * .46, -1.16, side * .02);
    ctx.stroke();
    for (const [x, width] of [[-.12, .1], [-.46, .085], [-.76, .06]]) {
      ctx.beginPath();
      ctx.moveTo(x, side * .07);
      ctx.lineTo(x - .12, side * .2);
      ctx.lineTo(x - .02, side * .3);
      ctx.lineTo(x - .12, side * .6);
      ctx.lineTo(x - .12 - width, side * .6);
      ctx.lineTo(x - .04 - width, side * .3);
      ctx.lineTo(x - .16 - width, side * .2);
      ctx.fill();
    }
    // Two false eyes on the neck shield.
    ctx.lineWidth = .06;
    ctx.beginPath();
    ctx.moveTo(.1, side * .44);
    ctx.lineTo(.3, side * .4);
    ctx.lineTo(.5, side * .24);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(.18, side * .1);
    ctx.lineTo(.42, side * .1);
    ctx.lineTo(.24, side * .28);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(.6, side * .03);
    ctx.lineTo(.8, side * .1);
    ctx.lineTo(.62, side * .15);
    ctx.fill();
  }
  ctx.fillStyle = BLACK;
  ctx.fillRect(-1.3, -.022, 1.46, .044);
});

/**
 * Prepares a beetle that faces right.
 * @param {!CanvasTexture} glow Soft round light.
 * @return {function(!Color): !Group} Builds one. Its "crawl" function poses it.
 */
export function beetles(glow) {
  const skin = beetleTexture();
  // The neck shield is broad and flat, with swept back corners. The head is a wedge.
  const front = fromAbove(mergeGeometries([
    armor(blob(0, 0, 0, .27, .45, .24), (x, y) => [x - Math.abs(y) ** 2 * .5, y * (1 - x * .9)]).translate(.32, 0, .1),
    armor(blob(0, 0, 0, .21, .27, .17), (x, y) => [x, y * (1 - x * 1.1)]).translate(.63, 0, .07),
  ]));
  const belly = blob(-.46, 0, -.08, .56, .42, .16);
  // One wing case, broad at the shoulders and pointed at the tail. Its flat inner side meets the other one.
  const wing = fromAbove(armor(blob(0, 0, 0, .67, .54, .3), (x, y) => [x, Math.max(0, y) * (1 + x * .42)]).translate(-.49, 0, .1));
  const other = wing.clone().scale(1, -1, 1);
  // Mirroring turns the triangles inside out.
  other.index.array.forEach((v, i, index) => { if (i % 3 === 1) { index[i] = index[i + 1]; index[i + 1] = v; } });
  other.computeVertexNormals();
  fromAbove(other);
  const jaw = mergeGeometries([
    limb([[.74, .1, .04], [.95, .3, .06], [1.16, .27, .05], [1.28, .06, .03]], .075, .012),
    limb([[1.03, .29, .06], [1.09, .2, .06], [1.1, .13, .05]], .04, .01),
  ]);
  const eyes = mergeGeometries([blob(.68, .19, .13, .11, .075, .09).rotateZ(-.06), blob(.68, -.19, .13, .11, .075, .09).rotateZ(.06)]);
  const feeler = limb([[.74, .14, .14], [.92, .46, .3], [1.12, .62, .26], [1.3, .66, .16]], .022, .014);
  // Hip, then the knee, ankle and toe relative to it.
  const legs = [
    [[.36, .32, 0], [.16, .3, .2], [.42, .5, -.04], [.62, .6, -.26]],
    [[.02, .4, 0], [.02, .38, .22], [-.04, .68, -.02], [.02, .92, -.26]],
    [[-.3, .38, 0], [-.18, .34, .22], [-.5, .56, -.02], [-.78, .7, -.26]],
  ].map(([hip, knee, ankle, toe]) => ({ hip, geometry: mergeGeometries([
    limb([[0, 0, 0], knee.map((v) => v * .6), knee], .07, .05),
    limb([knee, ankle, toe], .06, .012),
    blob(...knee, .056, .056, .056),
    // A spur behind each knee.
    limb([knee, [knee[0] - .05, knee[1] + .04, knee[2] + .1], [knee[0] - .14, knee[1] + .06, knee[2] + .16]], .045, .006),
  ]) }));
  const halo = new PlaneGeometry(3.7, 3.4);

  return (color) => {
    const bug = new Group(), body = new Group();
    bug.add(body);
    const shell = new MeshStandardMaterial({ map: skin, emissiveMap: skin, emissive: "#fff", emissiveIntensity: .5,
      metalness: .5, roughness: .28 });
    const limbs = new MeshStandardMaterial({ color: "#6fc414", emissive: color, emissiveIntensity: .3, metalness: .4, roughness: .35 });
    const horn = new MeshStandardMaterial({ color: "#b9cf86", emissive: color, emissiveIntensity: .16, metalness: .5, roughness: .3 });
    const eye = new MeshStandardMaterial({ color: "#c00", emissive: "#f00800", emissiveIntensity: 1.1, roughness: .15 });
    const inside = new MeshStandardMaterial({ color: "#c22a00", emissive: "#ff3c00", emissiveIntensity: .9, roughness: .5 });
    const add = (/** !Object3D */ parent, /** !BufferGeometry */ geometry, /** !Material */ material) => {
      const mesh = new Mesh(geometry, material);
      parent.add(mesh);
      return mesh;
    };
    const light = add(bug, halo, new MeshBasicMaterial({ map: glow, color: "#4dff1c", transparent: true, opacity: .38,
      blending: AdditiveBlending, depthWrite: false }));
    light.position.z = -.5;
    add(body, front, shell);
    add(body, eyes, eye);
    add(body, belly, inside);
    // Wing cases and jaws hinge where they meet the body.
    const hinge = (/** !BufferGeometry */ geometry, /** !Material */ material, /** number */ x, /** number */ y) => {
      const joint = new Group();
      joint.position.set(x, y, 0);
      add(joint, geometry, material).position.set(-x, -y, 0);
      body.add(joint);
      return joint;
    };
    const wings = [hinge(wing, shell, .1, .12), hinge(other, shell, .1, -.12)];
    const sides = [1, -1].map((side) => {
      const half = new Group();
      half.scale.y = side;
      body.add(half);
      const bite = new Group();
      bite.position.set(.74, .1, 0);
      add(bite, jaw, horn).position.set(-.74, -.1, 0);
      half.add(bite);
      const antenna = add(half, feeler, limbs);
      const walk = legs.map(({ hip, geometry }) => {
        const leg = add(half, geometry, limbs);
        leg.position.set(...hip);
        return leg;
      });
      return { bite, antenna, walk };
    });
    let open = 0, last = 0;

    /**
     * @param {!Rock} state Heading, distance walked and whether it is about to lunge.
     * @param {number} time
     */
    function crawl({ a, steps, dashing }, time) {
      bug.rotation.z = -a;
      open += ((dashing ? 0 : 1) - open) * (1 - Math.exp(-11 * (time - last)));
      last = time;
      // Three legs carry it while the other three swing forward.
      sides.forEach(({ bite, antenna, walk }, s) => {
        walk.forEach((leg, i) => {
          const phase = steps * 5 + ((i + s) % 2) * Math.PI;
          leg.rotation.z = Math.sin(phase) * .34;
          leg.rotation.x = Math.max(0, Math.cos(phase)) * .4;
        });
        bite.rotation.z = open * .34 + Math.sin(time * 9 + s) * .05;
        antenna.rotation.z = Math.sin(time * 5 + s * 2) * .07;
      });
      wings.forEach((joint, i) => {
        const side = i ? -1 : 1;
        joint.rotation.z = -side * open * (.36 + Math.sin(time * 60) * .03);
        joint.rotation.x = side * open * .3;
      });
      body.rotation.set(Math.sin(steps * 5) * .07, -.12 - open * .1, Math.sin(steps * 5) * .04);
    }
    bug.userData = { crawl, materials: [shell, limbs, horn, eye, inside, light.material] };
    return bug;
  };
}

/** Paints a lens that glows from a small yellow center out to a black rim. */
const lensTexture = () => paint(512, 512, (ctx) => {
  const gradient = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  for (const [stop, color] of [[0, "#fffbe0"], [.07, "#ffe04a"], [.13, "#ff5a10"], [.3, "#e00d08"], [.58, "#5c0202"], [.85, "#120000"], [1, "#000"]]) {
    gradient.addColorStop(stop, color);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  // Reflections of the room around the lens.
  ctx.strokeStyle = "#ff8a7a55";
  ctx.lineWidth = 7;
  for (const radius of [120, 165, 205]) {
    ctx.beginPath();
    ctx.arc(256, 256, radius, -2.3, -.85);
    ctx.stroke();
  }
});

const plateTexture = () => paint(256, 56, (ctx) => {
  ctx.fillStyle = "#1767c4";
  ctx.fillRect(0, 0, 118, 56);
  ctx.fillStyle = "#0a0a0c";
  ctx.fillRect(118, 0, 138, 56);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = "700 42px sans-serif";
  ctx.fillText("HAL", 59, 43);
  ctx.fillText("9000", 187, 43);
});

/** Paints the ramp below the Monolith's backdoor. */
const rampTexture = () => paint(256, 256, (ctx) => {
  ctx.fillStyle = "#020803";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = ctx.fillStyle = "#b8ff1a";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);
  ctx.textAlign = "center";
  ctx.font = "700 38px monospace";
  ctx.fillText("BACKDOOR", 128, 140);
});

/**
 * Builds the final boss: a black slab in the proportions 1:4:9 with a watching eye at the top.
 * The slab is made of memory modules that fit together without a seam.
 * @param {{modules: !Array<!Object>, width: number, height: number, eye: number}} layout Module
 *     positions and size, and the height of the eye. The slab is one unit wide.
 * @param {!CanvasTexture} glow Soft round light.
 * @return {{body: !Group, halo: !Mesh, eye: !Object3D, update: function(!Boss, number, ?Ship)}} The slab, the light behind
 *     it, the center of its eye, and what poses it from the boss, the time and the ship.
 */
export function createMonolith({ modules, width, height, eye }, glow) {
  const DEPTH = .25, body = new Group();
  const black = () => new MeshStandardMaterial({ color: "#030406", metalness: .7, roughness: .3, envMapIntensity: 1.5 });
  // Light on the floor behind keeps the black slab visible.
  const halo = new Mesh(new PlaneGeometry(4.6, 6.4), new MeshBasicMaterial({
    map: glow, color: "#5f6fff", transparent: true, opacity: .55, blending: AdditiveBlending, depthWrite: false,
  }));

  const geometry = new BoxGeometry(width, height, DEPTH);
  const blocks = modules.map(() => {
    const block = new Mesh(geometry, black());
    body.add(block);
    return block;
  });

  const top = new Mesh(new BoxGeometry(1, .5, DEPTH), black());
  top.position.y = eye;
  const socket = new Group(), front = DEPTH / 2;
  socket.position.set(0, eye - .03, front);
  const ring = new Mesh(new TorusGeometry(.185, .016, 12, 48),
    new MeshStandardMaterial({ color: "#c9d2dc", metalness: 1, roughness: .18 }));
  const dome = new SphereGeometry(.178, 40, 20, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2);
  for (let i = 0; i < dome.attributes.uv.count; i++) {
    dome.attributes.uv.setXY(i, dome.attributes.position.getX(i) / .356 + .5, dome.attributes.position.getY(i) / .356 + .5);
  }
  const lens = new Mesh(dome.scale(1, 1, .5), new MeshStandardMaterial({
    color: "#000", emissive: "#fff", emissiveMap: lensTexture(), metalness: .2, roughness: .08,
  }));
  const plate = new Mesh(new PlaneGeometry(.3, .066), new MeshBasicMaterial({ map: plateTexture() }));
  plate.position.set(0, .222, .012);
  const center = new Object3D();
  center.position.z = .1;
  lens.add(center);
  socket.add(ring, lens, plate);
  body.add(top, socket);
  // A backdoor in either side: a bright opening with a ramp, which light spills over.
  const LIME = "#8dff1a", doorway = new Group();
  const opening = new Mesh(new BoxGeometry(.012, height * 1.1, DEPTH * .8), new MeshBasicMaterial({ color: LIME }));
  const ramp = new Mesh(new BoxGeometry(.4, height * 1.1, .02).translate(.2, 0, 0), new MeshBasicMaterial({ map: rampTexture() }));
  ramp.position.z = -DEPTH * .7;
  const spill = new Mesh(new PlaneGeometry(1.5, 1.2), new MeshBasicMaterial({
    map: glow, color: LIME, transparent: true, blending: AdditiveBlending, depthWrite: false,
  }));
  // Below the ramp, so that bugs stand out against it.
  spill.position.z = -DEPTH;
  doorway.add(opening, ramp, spill);
  body.add(doorway);
  const hot = new Color("#ff2010"), cold = new Color("#000");

  /**
   * @param {!Boss} boss
   * @param {number} time
   * @param {?Ship} ship
   */
  function update(boss, time, ship) {
    body.scale.setScalar(boss.r);
    // It sways, but turns its side to the player while the backdoor is open.
    const { door } = boss, sway = Math.sin(time * .45) * .34, open = door?.open ?? 0;
    body.rotation.set(.16 + Math.sin(time * .6) * .05, sway + (-.36 * (door?.side ?? 0) - sway) * open, 0);
    doorway.visible = open > 0;
    if (door) {
      doorway.position.set(door.side * .5, -door.y, 0);
      opening.scale.y = ramp.scale.y = Math.max(.01, open);
      // The left ramp is moved rather than mirrored, so its label stays readable.
      ramp.position.x = door.side < 0 ? -.4 * open : 0;
      ramp.scale.x = Math.max(.01, open);
      spill.material.opacity = open * .75;
    }
    blocks.forEach((block, i) => {
      const { hp, heat, x, y } = boss.blocks[i];
      block.visible = hp > 0;
      block.position.set(x + (Math.random() - .5) * heat * .03, -y + (Math.random() - .5) * heat * .03, 0);
      block.material.emissive.lerpColors(cold, hot, heat * .8);
    });
    // The eye follows the ship. It dims while protected and burns once it can be hurt.
    if (ship) {
      const dx = ship.x - boss.x, dy = ship.y - boss.y + eye * boss.r, far = Math.hypot(dx, dy) || 1;
      lens.rotation.set(dy / far * .5, dx / far * .5, 0);
    }
    lens.material.emissiveIntensity = (boss.exposed ? 2 + Math.sin(time * 7) * .4 : 1.15) + boss.heat * 2;
    top.material.emissive.lerpColors(cold, hot, boss.heat * .5);
  }
  return { body, halo, eye: center, update };
}
