// Models for the easter egg that are built in code, and the helpers that shape and paint them.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CapsuleGeometry, Color, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const TAU = Math.PI * 2;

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

/** Draws an image as large as fits in a centered box, if it has loaded. */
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

/** Extrudes shapes into a beveled solid centered on its own depth. */
export function solid(shapes, depth, bevel) {
  const geometry = new ExtrudeGeometry(shapes, {
    depth, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 8,
  });
  return geometry.translate(0, 0, -depth / 2);
}

/** @return {!Shape} A rectangle centered on the origin. */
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

/** Extrudes a rectangle whose front shows a whole picture. */
export function slab(width, height, depth, bevel) {
  const geometry = solid(rectangle(width, height), depth, bevel);
  geometry.attributes.uv.array.forEach((v, i, uv) => { uv[i] = v / (i % 2 ? height : width) + .5; });
  return geometry;
}

/** @return {!CapsuleGeometry} A limb between two points. */
function limb(from, to, radius) {
  const a = new Vector3(...from), b = new Vector3(...to), along = b.clone().sub(a);
  return new CapsuleGeometry(radius, along.length(), 3, 6)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()))
    .translate(...a.add(b).multiplyScalar(.5).toArray());
}

/** @return {!SphereGeometry} An ellipsoid. */
const blob = (x, y, z, rx, ry, rz) => new SphereGeometry(1, 16, 12).scale(rx, ry, rz).translate(x, y, z);

/** A beetle that faces right, as a dark shell and its glowing parts. */
export function bugGeometry() {
  const shell = [
    blob(-.3, .23, .12, .62, .3, .34), blob(-.3, -.23, .12, .62, .3, .34),
    blob(.38, 0, .06, .28, .36, .26), blob(.7, 0, 0, .2, .24, .18),
  ];
  const glow = [
    blob(-.3, 0, .1, .64, .07, .36), blob(.8, .14, .1, .08, .08, .08), blob(.8, -.14, .1, .08, .08, .08),
  ];
  for (const side of [-1, 1]) {
    for (const [hip, foot] of [[.4, .75], [.05, .1], [-.35, -.7]]) {
      const knee = [(hip + foot) / 2, side * .68, .22];
      glow.push(limb([hip, side * .25, 0], knee, .05), limb(knee, [foot, side * 1.02, -.3], .04));
    }
    // Mandibles and feelers.
    shell.push(limb([.82, side * .12, 0], [1.08, side * .16, 0], .045), limb([1.08, side * .16, 0], [1.2, side * .04, 0], .03));
    glow.push(limb([.78, side * .1, .12], [1.2, side * .5, .3], .016));
  }
  return mergeGeometries([mergeGeometries(shell), mergeGeometries(glow)], true);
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

/**
 * Builds the final boss: a black slab in the proportions 1:4:9 with a watching eye at the top.
 * The slab is made of memory modules that fit together without a seam.
 * @param {{modules: !Array<!Object>, width: number, height: number, eye: number}} layout Module
 *     positions and size, and the height of the eye. The slab is one unit wide.
 * @param {!CanvasTexture} glow Soft round light.
 */
export function createMonolith({ modules, width, height, eye }, glow) {
  const DEPTH = .25, body = new Group();
  const black = () => new MeshStandardMaterial({ color: "#030406", metalness: .7, roughness: .3, envMapIntensity: 1.5 });
  // Light from behind keeps the black slab visible against a dark floor.
  const halo = new Mesh(new PlaneGeometry(4.2, 5.4), new MeshBasicMaterial({
    map: glow, color: "#5f6fff", transparent: true, opacity: .55, blending: AdditiveBlending, depthWrite: false,
  }));
  halo.position.z = -.35;
  body.add(halo);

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
  const hot = new Color("#ff2010"), cold = new Color("#000");

  /** @param {!Object} boss @param {number} time @param {?Object} ship */
  function update(boss, time, ship) {
    body.scale.setScalar(boss.r);
    body.rotation.set(Math.sin(time * .6) * .07, Math.sin(time * .45) * .34, 0);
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
  return { body, eye: center, update };
}
