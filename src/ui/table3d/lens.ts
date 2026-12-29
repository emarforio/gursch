import { DepthTexture, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, UnsignedIntType, Vector2, WebGLRenderTarget } from 'three'
import type { PerspectiveCamera, WebGLRenderer } from 'three'

/**
 * What a camera and a real room add to the picture: darker creases where things
 * touch, light bleeding out of the brightest spots, a background out of focus,
 * darker corners and a little grain.
 */

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 nearFar;
float distanceAt(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
}`

/** How much of the light from all around reaches each point, from the depth of the points near it. */
const CREASES = /* glsl */ `
varying vec2 vUv;
uniform vec2 halfView;
uniform vec2 texel;
${DEPTH}
vec3 pointAt(vec2 uv) { float z = distanceAt(uv); return vec3((uv * 2.0 - 1.0) * halfView * z, -z); }
void main() {
  // This is drawn with fewer pixels than the depth it reads, so it keeps to the middle of one of those.
  vec2 here = vUv + texel * 0.25;
  vec3 p = pointAt(here);
  if (-p.z > nearFar.y * 0.9) { gl_FragColor = vec4(1.0); return; }
  // Which way the surface faces, from the neighbour on the side where it goes on. At an edge the other one is something else.
  vec3 l = p - pointAt(here - vec2(texel.x, 0.0)), r0 = pointAt(here + vec2(texel.x, 0.0)) - p;
  vec3 d = p - pointAt(here - vec2(0.0, texel.y)), u = pointAt(here + vec2(0.0, texel.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r0.z) ? l : r0, abs(d.z) < abs(u.z) ? d : u));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  // The hand is held close to the camera, so what counts as near is smaller there.
  float reach = min(0.85, -p.z * 0.05);
  float hidden = 0.0;
  for (int i = 0; i < 14; i++) {
    float r = (float(i) + 0.5) / 14.0;
    float a = turn + float(i) * 2.3999632;
    vec2 uv = here + vec2(cos(a), sin(a)) * r * reach / (-p.z * halfView) * 0.5;
    vec3 v = pointAt(uv) - p;
    float len = length(v);
    hidden += max(0.0, dot(v / max(len, 1e-4), n) - 0.12) * smoothstep(reach * 1.6, reach * 0.3, len);
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - hidden / 14.0 * 2.1, 0.0, 1.0)), 1.0);
}`

/** Takes out what glows (and in the other mode what is out of focus), smaller, for the blur. */
const PICK = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform bool far;
uniform vec2 focus;
${DEPTH}
void main() {
  vec3 c = min(texture2D(tColor, vUv).rgb, vec3(12.0));
  if (far) {
    float k = smoothstep(focus.x, focus.y, distanceAt(vUv)) + 1e-3;
    gl_FragColor = vec4(c * k, k);
  } else {
    float l = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * smoothstep(1.5, 3.5, l), 1.0);
  }
}`

const BLUR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 by;
void main() {
  vec4 sum = texture2D(tColor, vUv) * 0.1964825;
  sum += (texture2D(tColor, vUv + by * 1.4117647) + texture2D(tColor, vUv - by * 1.4117647)) * 0.2969069;
  sum += (texture2D(tColor, vUv + by * 3.2941176) + texture2D(tColor, vUv - by * 3.2941176)) * 0.0944703;
  sum += (texture2D(tColor, vUv + by * 5.1764706) + texture2D(tColor, vUv - by * 5.1764706)) * 0.0103814;
  gl_FragColor = sum;
}`

const DEVELOP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tCreases;
uniform sampler2D tGlow;
uniform sampler2D tFar;
uniform vec2 focus;
uniform vec2 creaseStep;
#include <tonemapping_pars_fragment>
${DEPTH}
float creases() {
  float here = distanceAt(vUv);
  float sum = 0.0;
  float weight = 0.0;
  for (int x = -2; x <= 1; x++) for (int y = -2; y <= 1; y++) {
    vec2 uv = vUv + (vec2(float(x), float(y)) + 0.5) * creaseStep;
    float w = exp(-abs(distanceAt(uv) - here) * 9.0) + 1e-4;
    sum += texture2D(tCreases, uv).r * w;
    weight += w;
  }
  return sum / weight;
}
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  c *= mix(vec3(0.05, 0.03, 0.025), vec3(1.0), creases());
  float blur = smoothstep(focus.x, focus.y, distanceAt(vUv));
  vec4 soft = texture2D(tFar, vUv);
  c = mix(c, soft.rgb / max(soft.a, 1e-3), blur);
  c += texture2D(tGlow, vUv).rgb * 0.16;
  // The white balance of a camera set for lamplight, so that the cards are white.
  c *= vec3(0.86, 1.0, 1.27);
  vec2 q = (vUv - vec2(0.5, 0.46)) * vec2(1.0, 0.92);
  c *= 1.0 - smoothstep(0.38, 0.86, length(q)) * 0.62;
  gl_FragColor = sRGBTransferOETF(vec4(ACESFilmicToneMapping(c), 1.0));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor.rgb += grain * 0.022 * (1.0 - gl_FragColor.rgb * 0.7);
}`

export class Lens {
  private sharp: WebGLRenderTarget
  private creases = new WebGLRenderTarget(1, 1)
  private glow = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter }))
  private far = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter }))
  private quad = new Mesh(new PlaneGeometry(2, 2))
  private stage = new Scene().add(this.quad)
  private eye = new OrthographicCamera()
  /** Shared by the steps, so each has to be set only once. */
  private shared = {
    tColor: { value: null as unknown },
    tDepth: { value: null as unknown },
    nearFar: { value: new Vector2() },
    halfView: { value: new Vector2() },
    /** From where on things get blurred, and where they are fully so. */
    focus: { value: new Vector2(24, 34) },
  }
  private steps

  constructor(private renderer: WebGLRenderer) {
    this.sharp = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(1, 1, UnsignedIntType) })
    const s = this.shared
    s.tDepth.value = this.sharp.depthTexture
    const step = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
      new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false })
    this.steps = {
      creases: step(CREASES, { tDepth: s.tDepth, nearFar: s.nearFar, halfView: s.halfView, texel: { value: new Vector2() } }),
      pick: step(PICK, { ...s, far: { value: false } }),
      blur: step(BLUR, { tColor: { value: null }, by: { value: new Vector2() } }),
      develop: step(DEVELOP, {
        ...s,
        tCreases: { value: this.creases.texture },
        tGlow: { value: this.glow[0]!.texture },
        tFar: { value: this.far[0]!.texture },
        creaseStep: { value: new Vector2() },
        toneMappingExposure: { value: renderer.toneMappingExposure },
      }),
    }
    this.quad.frustumCulled = false
  }

  /** The size on the page, and how many pixels are drawn for each of it in both directions. What is blurred anyway needs no more than the page has. */
  setSize(width: number, height: number, ratio: number) {
    const at = (k: number): [number, number] => [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
    this.sharp.setSize(...at(ratio))
    this.steps.creases.uniforms.texel!.value.set(1 / width, 1 / height)
    this.creases.setSize(...at(1))
    for (const t of this.glow) t.setSize(...at(0.25))
    for (const t of this.far) t.setSize(...at(0.5))
    this.steps.develop.uniforms.creaseStep!.value.set(1 / width, 1 / height)
  }

  private run(step: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = step
    this.renderer.setRenderTarget(to)
    this.renderer.render(this.stage, this.eye)
  }

  /** Blurs a picture in place, `times` times over. */
  private soften([a, b]: WebGLRenderTarget[], times: number) {
    const { tColor, by } = this.steps.blur.uniforms
    for (let i = 0; i < times; i++) {
      tColor!.value = a!.texture
      by!.value.set((i + 1) / a!.width, 0)
      this.run(this.steps.blur, b!)
      tColor!.value = b!.texture
      by!.value.set(0, (i + 1) / a!.height)
      this.run(this.steps.blur, a!)
    }
  }

  /** Takes the picture. `focus` is how far away the table is. */
  render(scene: Scene, camera: PerspectiveCamera, focus: number) {
    const { renderer, shared, steps } = this
    renderer.setRenderTarget(this.sharp)
    renderer.render(scene, camera)
    const half = Math.tan((camera.fov * Math.PI) / 360)
    shared.tColor.value = this.sharp.texture
    shared.nearFar.value.set(camera.near, camera.far)
    shared.halfView.value.set(half * camera.aspect, half)
    shared.focus.value.set(focus + 8, focus + 16)
    this.run(steps.creases, this.creases)
    steps.pick.uniforms.far!.value = true
    this.run(steps.pick, this.far[0]!)
    this.soften(this.far, 2)
    steps.pick.uniforms.far!.value = false
    this.run(steps.pick, this.glow[0]!)
    this.soften(this.glow, 3)
    this.run(steps.develop, null)
  }

  dispose() {
    this.sharp.depthTexture?.dispose()
    for (const t of [this.sharp, this.creases, ...this.glow, ...this.far]) t.dispose()
    for (const s of Object.values(this.steps)) s.dispose()
    this.quad.geometry.dispose()
  }
}
