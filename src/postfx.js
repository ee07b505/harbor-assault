// 电影级零依赖 WebGL 后处理管线：双层选择性辉光（Selective Bloom）+ 黄金黄昏青金电影调色 + 动态冲击色散 + 胶片暗角
import * as THREE from '../vendor/three.module.min.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_EXTRACT_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;

  void main() {
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float soft = clamp((lum - uThreshold + uKnee) / (2.0 * uKnee + 0.0001), 0.0, 1.0);
    soft = soft * soft * uKnee;
    float contrib = max(lum - uThreshold, soft) / max(lum, 0.0001);
    vec3 bright = col * clamp(contrib, 0.0, 3.5);
    gl_FragColor = vec4(bright, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    vec2 stepUv = uDirection * uTexelSize;
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.22702703;
    sum += texture2D(tDiffuse, vUv + stepUv * 1.3846154).rgb * 0.31621622;
    sum += texture2D(tDiffuse, vUv - stepUv * 1.3846154).rgb * 0.31621622;
    sum += texture2D(tDiffuse, vUv + stepUv * 3.2307692).rgb * 0.07027027;
    sum += texture2D(tDiffuse, vUv - stepUv * 3.2307692).rgb * 0.07027027;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloomTight;
  uniform sampler2D tBloomWide;
  uniform float uBloomStrength;
  uniform float uExposure;
  uniform float uTime;
  uniform float uChromatic;
  uniform float uVignette;
  varying vec2 vUv;

  vec3 acesToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float distSq = dot(centered, centered);

    vec2 caOffset = centered * (uChromatic * 0.0055) * (0.25 + distSq * 1.4);
    float r = texture2D(tScene, vUv + caOffset).r;
    float g = texture2D(tScene, vUv).g;
    float b = texture2D(tScene, vUv - caOffset).b;
    vec3 col = vec3(r, g, b);

    vec3 bTight = texture2D(tBloomTight, vUv).rgb;
    vec3 bWide = texture2D(tBloomWide, vUv).rgb;
    col += (bTight * 0.56 + bWide * 0.50) * uBloomStrength;

    col *= uExposure;
    col = acesToneMap(col);

    // 纯粹好莱坞黄金黄昏冷暖分离（暗部大西洋青钢蓝，高光纯暖金琥珀，杜绝灰泥偏紫）
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 shadowTint = vec3(0.88, 0.99, 1.05);
    vec3 highlightTint = vec3(1.06, 1.02, 0.89);
    col *= mix(shadowTint, highlightTint, smoothstep(0.14, 0.78, lum));

    col = clamp((col - 0.5) * 1.09 + 0.5, 0.0, 1.0);
    float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l2), col, 1.07);

    float vig = smoothstep(0.95, 0.25, distSq * 1.42);
    col *= mix(1.0, vig, uVignette);

    col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
    float grain = (hash12(vUv * 720.0 + fract(uTime * 11.3)) - 0.5) * 0.016;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class HarborPostFX {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.enabled = true;
    this.bloomStrength = 0.78;
    this.exposure = 1.22;
    this.chromaticBoost = 0;
    this.time = 0;
    this.lastSceneCalls = 0;
    this.lastSceneTriangles = 0;

    try {
      const gl = renderer.getContext();
      const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const hasHalfFloat = isWebGL2
        ? Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
        : Boolean(gl.getExtension('OES_texture_half_float') && gl.getExtension('OES_texture_half_float_linear'));

      this.rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
      this.isHDR = hasHalfFloat;

      const makeRT = (w, h, withDepth = false) => new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: this.rtType,
        depthBuffer: withDepth,
        stencilBuffer: false,
      });

      const dpr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
      const pw = Math.max(2, Math.floor(width * dpr));
      const ph = Math.max(2, Math.floor(height * dpr));
      this.sceneRT = makeRT(pw, ph, true);
      this.brightRT = makeRT(Math.floor(pw * 0.5), Math.floor(ph * 0.5), false);
      this.blurHalfA = makeRT(Math.floor(pw * 0.5), Math.floor(ph * 0.5), false);
      this.blurHalfB = makeRT(Math.floor(pw * 0.5), Math.floor(ph * 0.5), false);
      this.blurQuarterA = makeRT(Math.floor(pw * 0.25), Math.floor(ph * 0.25), false);
      this.blurQuarterB = makeRT(Math.floor(pw * 0.25), Math.floor(ph * 0.25), false);

      this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.quadGeo = new THREE.PlaneGeometry(2, 2);

      this.brightMat = new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uThreshold: { value: this.isHDR ? 0.80 : 0.64 },
          uKnee: { value: 0.24 },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: BRIGHT_EXTRACT_FRAG,
        depthTest: false,
        depthWrite: false,
      });

      this.blurMat = new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uDirection: { value: new THREE.Vector2(1, 0) },
          uTexelSize: { value: new THREE.Vector2(1 / Math.max(2, width * 0.5), 1 / Math.max(2, height * 0.5)) },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: BLUR_FRAG,
        depthTest: false,
        depthWrite: false,
      });

      this.compMat = new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: this.sceneRT.texture },
          tBloomTight: { value: this.blurHalfA.texture },
          tBloomWide: { value: this.blurQuarterA.texture },
          uBloomStrength: { value: this.bloomStrength },
          uExposure: { value: this.exposure },
          uTime: { value: 0 },
          uChromatic: { value: 0 },
          uVignette: { value: 0.40 },
        },
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: COMPOSITE_FRAG,
        depthTest: false,
        depthWrite: false,
      });

      this.quadMesh = new THREE.Mesh(this.quadGeo, this.compMat);
      this.quadScene = new THREE.Scene();
      this.quadScene.add(this.quadMesh);
    } catch {
      this.enabled = false;
    }
  }

  resize(width, height) {
    if (!this.enabled) return;
    const dpr = this.renderer.getPixelRatio();
    const pw = Math.max(2, Math.floor(width * dpr));
    const ph = Math.max(2, Math.floor(height * dpr));
    this.sceneRT.setSize(pw, ph);
    this.brightRT.setSize(Math.max(2, Math.floor(pw * 0.5)), Math.max(2, Math.floor(ph * 0.5)));
    this.blurHalfA.setSize(Math.max(2, Math.floor(pw * 0.5)), Math.max(2, Math.floor(ph * 0.5)));
    this.blurHalfB.setSize(Math.max(2, Math.floor(pw * 0.5)), Math.max(2, Math.floor(ph * 0.5)));
    this.blurQuarterA.setSize(Math.max(2, Math.floor(pw * 0.25)), Math.max(2, Math.floor(ph * 0.25)));
    this.blurQuarterB.setSize(Math.max(2, Math.floor(pw * 0.25)), Math.max(2, Math.floor(ph * 0.25)));
  }

  triggerImpact(strength = 0.5) {
    this.chromaticBoost = Math.min(1.0, Math.max(this.chromaticBoost, strength));
  }

  render(scene, camera, dt = 0.016) {
    this.time += dt;
    this.chromaticBoost = Math.max(0, this.chromaticBoost - dt * 3.8);

    if (!this.enabled) {
      this.renderer.render(scene, camera);
      this.lastSceneCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return;
    }

    const r = this.renderer;
    const prevTone = r.toneMapping;
    const prevTarget = r.getRenderTarget();

    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);
    this.lastSceneCalls = r.info.render.calls;
    this.lastSceneTriangles = r.info.render.triangles;

    this.quadMesh.material = this.brightMat;
    this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
    r.setRenderTarget(this.brightRT);
    r.render(this.quadScene, this.orthoCam);

    this.quadMesh.material = this.blurMat;
    this.blurMat.uniforms.uTexelSize.value.set(1 / this.blurHalfA.width, 1 / this.blurHalfA.height);
    this.blurMat.uniforms.tDiffuse.value = this.brightRT.texture;
    this.blurMat.uniforms.uDirection.value.set(1.2, 0);
    r.setRenderTarget(this.blurHalfB);
    r.render(this.quadScene, this.orthoCam);

    this.blurMat.uniforms.tDiffuse.value = this.blurHalfB.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1.2);
    r.setRenderTarget(this.blurHalfA);
    r.render(this.quadScene, this.orthoCam);

    this.blurMat.uniforms.uTexelSize.value.set(1 / this.blurQuarterA.width, 1 / this.blurQuarterA.height);
    this.blurMat.uniforms.tDiffuse.value = this.blurHalfA.texture;
    this.blurMat.uniforms.uDirection.value.set(1.9, 0);
    r.setRenderTarget(this.blurQuarterB);
    r.render(this.quadScene, this.orthoCam);

    this.blurMat.uniforms.tDiffuse.value = this.blurQuarterB.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1.9);
    r.setRenderTarget(this.blurQuarterA);
    r.render(this.quadScene, this.orthoCam);

    this.quadMesh.material = this.compMat;
    this.compMat.uniforms.tScene.value = this.sceneRT.texture;
    this.compMat.uniforms.tBloomTight.value = this.blurHalfA.texture;
    this.compMat.uniforms.tBloomWide.value = this.blurQuarterA.texture;
    this.compMat.uniforms.uBloomStrength.value = this.bloomStrength;
    this.compMat.uniforms.uExposure.value = this.exposure;
    this.compMat.uniforms.uTime.value = this.time;
    this.compMat.uniforms.uChromatic.value = this.chromaticBoost;
    r.setRenderTarget(prevTarget);
    r.render(this.quadScene, this.orthoCam);

    r.toneMapping = prevTone;
  }
}
