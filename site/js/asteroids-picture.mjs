// Turns the easter egg's scene into the picture on the screen: smooth edges, glow, colors and glitches.
// Only the scene itself is antialiased, and the glow is made small, since it is blurry anyway.
import {
  HalfFloatType, Mesh, PlaneGeometry, RGBAFormat, RGBFormat, ShaderMaterial, UnsignedInt101111Type, Vector2, WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/** @import {Camera, Object3D, Scene, WebGLRenderer} from "three" */

// How far each layer of glow spreads, in pixels of that layer. Each is half the size of the one before.
const GLOW = [3, 5, 7, 9, 11], STRENGTH = .684;

const pass = (/** !Object */ uniforms, /** string */ fragmentShader) => new ShaderMaterial({
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
  vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }",
  fragmentShader: `varying vec2 v; ${fragmentShader}`, depthTest: false, depthWrite: false,
});

/**
 * @param {number} radius In pixels.
 * @return {!Array<!Vector2>} Where to sample a blur, and how strongly. A sample between two pixels reads both.
 */
function samples(radius) {
  const weight = (/** number */ i) => i < radius ? .39894 * Math.exp(-4.5 * (i / radius) ** 2) * 3 / radius : 0;
  return Array.from({ length: Math.max(...GLOW) >> 1 }, (_, k) => {
    const i = k * 2 + 1, both = weight(i) + weight(i + 1);
    return new Vector2(both && i + weight(i + 1) / both, both);
  }).concat(new Vector2(0, weight(0)));
}

/** Blurs along one direction. Every layer shares this shader. */
const blurPass = (/** number */ radius) => pass({ map: null, step: new Vector2(), samples: samples(radius), count: radius >> 1 }, `
  uniform sampler2D map; uniform vec2 step, samples[${(Math.max(...GLOW) >> 1) + 1}]; uniform int count;
  void main() {
    gl_FragColor = texture2D(map, v) * samples[${Math.max(...GLOW) >> 1}].y;
    for (int i = 0; i < count; i++) {
      gl_FragColor += (texture2D(map, v + step * samples[i].x) + texture2D(map, v - step * samples[i].x)) * samples[i].y;
    }
  }`);

/**
 * @param {!WebGLRenderer} renderer
 * @return {{compile: function(!Scene, !Camera): !Promise, resize: function(number, number, !Object),
 *     render: function(!Scene, !Camera, number, number)}}
 */
export function createPicture(renderer) {
  // Half the memory of the usual format, where the browser can draw to it.
  const format = renderer.extensions.has("EXT_color_buffer_float")
    ? { format: RGBFormat, type: UnsignedInt101111Type } : { format: RGBAFormat, type: HalfFloatType };
  const target = new WebGLRenderTarget(1, 1, { ...format, samples: 4, resolveDepthBuffer: false });
  const layer = () => new WebGLRenderTarget(1, 1, { ...format, depthBuffer: false });
  const bright = layer(), glow = layer();
  const layers = GLOW.map((radius) => ({ across: layer(), down: layer(), blur: blurPass(radius) }));
  const quad = new FullScreenQuad();
  // Keeps what is brighter than white, so that nothing else glows.
  const brightPass = pass({ map: target.texture, step: new Vector2() }, `uniform sampler2D map; uniform vec2 step;
    vec4 bright(vec2 p) { vec4 c = texture2D(map, p); return c * smoothstep(1., 1.01, luminance(c.rgb)); }
    void main() {
      gl_FragColor = (bright(v + step) + bright(v - step) + bright(v + vec2(step.x, -step.y)) + bright(v + vec2(-step.x, step.y))) / 4.;
    }`);
  const sumPass = pass(Object.fromEntries(layers.map(({ down }, i) => [`map${i}`, down.texture])), `
    ${GLOW.map((_, i) => `uniform sampler2D map${i};`).join(" ")}
    void main() { gl_FragColor = (${GLOW.map((_, i) => `texture2D(map${i}, v)`).join(" + ")}) * ${STRENGTH}; }`);
  // A glitch tears the picture into shifted rows and splits its colors. It never flashes the whole screen.
  const finalPass = pass({ map: target.texture, glow: glow.texture, glowing: true, amount: 0, time: 0 }, `
    uniform sampler2D map, glow; uniform bool glowing; uniform float amount, time;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 light(vec2 p) { return texture2D(map, p).rgb + (glowing ? texture2D(glow, p).rgb : vec3(0.)); }
    void main() {
      vec3 color;
      if (amount > 0.) {
        vec2 cell = vec2(floor(v.y * 34.), floor(time * 9.));
        float tear = step(1. - amount * .3, hash(cell)) * (hash(cell + 7.) - .5) * .1 * amount;
        vec2 p = vec2(v.x + tear, v.y), split = vec2(amount * .003 + abs(tear) * .2, 0.);
        color = vec3(light(p + split).r, light(p).g, light(p - split).b);
      } else {
        color = light(v);
      }
      gl_FragColor = vec4(color, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`);

  const draw = (/** !ShaderMaterial */ material, /** ?WebGLRenderTarget */ to) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };

  /**
   * @param {number} width In CSS pixels. The canvas has up to "ratio" times as many.
   * @param {number} height In CSS pixels.
   * @param {{ratio: number, glow: boolean, samples: number}} quality
   */
  function resize(width, height, { ratio, glow: glowing, samples }) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    renderer.setSize(width, height, false);
    const { width: w, height: h } = renderer.domElement;
    if (target.samples !== samples) target.dispose();
    target.samples = samples;
    target.setSize(w, h);
    finalPass.uniforms.glowing.value = glowing;
    brightPass.uniforms.step.value.set(1 / w, 1 / h);
    const size = (/** number */ level) => [w, h].map((v) => Math.max(1, Math.round(v / 4 / 2 ** level)));
    for (const layer of [bright, glow]) layer.setSize(...size(0));
    layers.forEach(({ across, down }, i) => {
      across.setSize(...size(i));
      down.setSize(...size(i));
    });
  }

  /**
   * @param {!Scene} scene
   * @param {!Camera} camera
   * @param {number} glitch From zero to one.
   * @param {number} time
   */
  function render(scene, camera, glitch, time) {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (finalPass.uniforms.glowing.value) {
      draw(brightPass, bright);
      let from = bright;
      for (const { across, down, blur } of layers) {
        blur.uniforms.map.value = from.texture;
        blur.uniforms.step.value.set(1 / down.width, 0);
        draw(blur, across);
        blur.uniforms.map.value = across.texture;
        blur.uniforms.step.value.set(0, 1 / down.height);
        draw(blur, down);
        from = down;
      }
      draw(sumPass, glow);
    }
    finalPass.uniforms.amount.value = glitch;
    finalPass.uniforms.time.value = time;
    draw(finalPass, null);
  }

  /**
   * Prepares every shader without blocking the page. A shader depends on what it draws to.
   * @param {!Scene} scene
   * @param {!Camera} camera
   * @return {!Promise}
   */
  function compile(scene, camera) {
    const compiled = (/** ?WebGLRenderTarget */ to, /** !Object3D */ thing) => {
      renderer.setRenderTarget(to);
      return renderer.compileAsync(thing, camera);
    };
    const plane = new PlaneGeometry().deleteAttribute("normal");
    const passes = [[bright, brightPass], [bright, layers[0].blur], [glow, sumPass], [null, finalPass]];
    return Promise.all([compiled(target, scene), ...passes.map(([to, material]) => compiled(to, new Mesh(plane, material)))]);
  }

  return { compile, resize, render };
}
