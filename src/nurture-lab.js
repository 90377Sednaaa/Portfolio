/* ==========================================================================
   Nurture Spatial Studies — Three.js L-Shaped Video Stage Diorama
   Inspired by Porter Robinson's "Get Your Wish" / "Nurture" stage aesthetic:
     - Suspended architectural L-shaped glowing LED stage in black void
     - Back vertical screen playing seamless looping sky MP4 (VideoTexture)
     - Horizontal water pool with rotated-FBM photorealistic rippling water
       reflection shader + interactive click-to-ripple raycaster
     - Sculpted, sky-rim-lit kneeling human silhouette figure in shallow water
     - Continuous looping seeded procedural 3D scribble rising out of the
       water into the right void (draw up -> boil -> unravel -> next seed)
   ========================================================================== */

import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = (rng, min, max) => min + (max - min) * rng();
const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

/* --- GLSL: Glowing Vertical Sky LED Wall --- */
const WALL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WALL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    float cloudLuma = smoothstep(0.42, 0.92, dot(tex.rgb, vec3(0.299, 0.587, 0.114)));
    vec3 pastelPink = vec3(1.0, 0.85, 0.96);
    vec3 cyanTint = vec3(0.42, 0.89, 1.0);

    vec3 col = mix(tex.rgb * vec3(0.88, 1.04, 1.12), pastelPink, cloudLuma * 0.24);
    col = mix(col, cyanTint, (1.0 - cloudLuma) * 0.15);

    // Soft bright mist glow right along the horizon crease where sky meets water
    float creaseGlow = exp(-vUv.y * 4.5) * (0.14 + 0.025 * sin(uTime * 1.2));
    col += vec3(0.58, 0.92, 1.0) * creaseGlow;

    // Subtle analog film grain
    float grain = (fract(sin(dot(vUv * 410.0 + uTime * 2.5, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.026;
    col += grain;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* --- GLSL: Organic Rotated-FBM Photorealistic Shallow Water Reflection --- */
const WATER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform vec2 uRippleOrigin;
  uniform float uRippleAge;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float waterHeight(vec2 p, float t) {
    // 4 rotated non-orthogonal FBM octaves -> realistic wind-rippled shallow water (no grid dots!)
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    float h = 0.0;
    float amp = 0.5;
    vec2 q = p * 5.2;
    for (int i = 0; i < 4; i++) {
      vec2 drift = vec2(t * 0.24 * (i == 1 ? -1.0 : 1.0), t * 0.19);
      h += vnoise(q + drift) * amp;
      q = rot * q * 1.92 + vec2(1.7, 3.1);
      amp *= 0.48;
    }

    // Gentle concentric ripples around the kneeling figure
    vec2 df = p - vec2(0.46, 0.54);
    float distF = length(df);
    h += sin(distF * 42.0 - t * 2.4) * exp(-distF * 6.5) * 0.14;

    // Interactive click-cast ripple ring
    vec2 dc = p - uRippleOrigin;
    float distC = length(dc);
    h += sin(distC * 54.0 - uRippleAge * 10.0) * exp(-distC * 4.8) * exp(-uRippleAge * 1.1) * 0.42;

    return h;
  }

  void main() {
    vec2 eps = vec2(0.004, 0.0);
    float hC = waterHeight(vUv, uTime);
    float hX = waterHeight(vUv + eps.xy, uTime);
    float hY = waterHeight(vUv + eps.yx, uTime);

    // True surface gradient normal from height field
    vec2 grad = vec2(hX - hC, hY - hC) / eps.x;
    vec3 normal = normalize(vec3(-grad.x * 0.085, 1.0, -grad.y * 0.085));

    // Mirror vertical sky screen cleanly across the back fold (vUv.y = 1.0)
    vec2 refUv = vec2(vUv.x, 1.0 - vUv.y);
    vec2 distorted = clamp(refUv + normal.xz * 0.16, 0.006, 0.994);
    vec3 skyRef = texture2D(uMap, distorted).rgb;

    // Luminous cyan shallow pool tint & Fresnel depth toward foreground
    vec3 shallowCyan = vec3(0.42, 0.85, 0.96);
    vec3 deepCyan = vec3(0.16, 0.52, 0.68);
    float depthMix = smoothstep(1.0, 0.0, vUv.y);
    vec3 baseWater = mix(shallowCyan, deepCyan, depthMix * 0.55);

    vec3 col = mix(skyRef * vec3(0.78, 0.98, 1.08), baseWater, 0.34);

    // Realistic organic sky-light specular sheen from the back wall
    vec3 lightDir = normalize(vec3(-0.15, 0.55, -0.82));
    vec3 viewDir = normalize(vec3(0.35, 0.62, 0.70));
    vec3 halfVec = normalize(lightDir + viewDir);
    float spec = pow(max(dot(normal, halfVec), 0.0), 42.0);
    col += vec3(0.85, 0.97, 1.0) * spec * 0.52;

    // Soft organic shadow & rippled reflection of the kneeling figure
    vec2 sh = (vUv - vec2(0.45, 0.41) + normal.xz * 0.06) / vec2(0.075, 0.16);
    float figShadow = exp(-dot(sh, sh) * 2.2);
    col *= 1.0 - figShadow * 0.46;

    // Bright crease reflection where the LED screen meets the pool
    float seam = exp(-(1.0 - vUv.y) * 8.5);
    col += vec3(0.62, 0.94, 1.0) * seam * 0.28;

    // Crisp subtle vignette on front slab corners
    float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, 1.0 - vUv.x) * smoothstep(0.0, 0.12, vUv.y);
    col *= 0.78 + 0.22 * edge;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* --- GLSL: Dark-Glass Fresnel Prism Shader for the Hovering Nurture Core --- */
const CORE_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CORE_FRAG = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float fresnel = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewDir)), 0.0), 2.4);
    vec3 obsidian = vec3(0.03, 0.07, 0.11);
    vec3 skyGlow = vec3(0.72, 0.95, 1.0);
    vec3 col = mix(obsidian, skyGlow, fresnel * 0.85);
    gl_FragColor = vec4(col, 0.92);
  }
`;

/* --- GLSL: Soft Vertical Fade Under-Glow beneath the floating diorama --- */
const UNDER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const UNDER_FRAG = /* glsl */ `
  varying vec2 vUv;
  void main() {
    float fade = pow(vUv.y, 2.2) * (0.28 * smoothstep(0.0, 0.18, vUv.x) * smoothstep(0.0, 0.18, 1.0 - vUv.x));
    gl_FragColor = vec4(0.18, 0.62, 0.82, fade);
  }
`;

/** Architectural Nurture Core: suspended crystalline prism + nested wireframe cube & compass rings */
function createNurtureCore() {
  const g = new THREE.Group();

  // Inner dark-glass Fresnel octahedron
  const prismGeo = new THREE.OctahedronGeometry(0.42, 0);
  const prismMat = new THREE.ShaderMaterial({
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    transparent: true,
  });
  const prism = new THREE.Mesh(prismGeo, prismMat);
  g.add(prism);

  // Crisp outer wireframe prism edges
  const prismEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.45, 0)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 })
  );
  g.add(prismEdges);

  // Nested architectural Nurture wireframe cube (homage to Image 6)
  const cubeEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.76, 0.76, 0.76)),
    new THREE.LineBasicMaterial({ color: 0xc2ecff, transparent: true, opacity: 0.42 })
  );
  g.add(cubeEdges);

  // Counter-rotating thin orbital compass rings
  const mkRing = (radius, opacity) => {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity })
    );
  };

  const ringA = mkRing(0.68, 0.55);
  ringA.rotation.x = 0.42;
  g.add(ringA);

  const ringB = mkRing(0.84, 0.28);
  ringB.rotation.x = -0.62;
  ringB.rotation.z = 0.48;
  g.add(ringB);

  // Delicate vertical tether hairline down into the water surface
  const stem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -0.45, 0),
      new THREE.Vector3(0, -0.96, 0),
    ]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65 })
  );
  g.add(stem);

  g.userData = { prism, prismEdges, cubeEdges, ringA, ringB };
  return g;
}

export function initNurtureLab(container, { initialSeed = 0x4a9c12 } = {}) {
  const canvasHost = container.querySelector('[data-lab-canvas]');
  if (!canvasHost) return null;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    container.classList.add('is-fallback');
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x040404, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  canvasHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040404);
  scene.fog = new THREE.FogExp2(0x040404, 0.026);

  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 80);

  let currentSeed = initialSeed >>> 0;
  let loopGen = 0;
  let currentMode = 'stage'; // 'stage' | 'knot' | 'water'
  let isPaused = prefersReduced;
  let isVisible = true;

  // --- 1. Live Looping Sky Video Texture ---
  const texLoader = new THREE.TextureLoader();
  const fallbackTex = texLoader.load('./assets/images/nurture-sky.jpg');
  fallbackTex.colorSpace = THREE.SRGBColorSpace;

  const video = document.createElement('video');
  video.src = './assets/video/nurture-stage-sky.mp4';
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';

  const videoTex = new THREE.VideoTexture(video);
  videoTex.colorSpace = THREE.SRGBColorSpace;
  videoTex.minFilter = THREE.LinearFilter;
  videoTex.magFilter = THREE.LinearFilter;

  const wallUniforms = {
    uMap: { value: fallbackTex },
    uTime: { value: 0 },
  };
  const waterUniforms = {
    uMap: { value: fallbackTex },
    uTime: { value: 0 },
    uRippleOrigin: { value: new THREE.Vector2(0.46, 0.54) },
    uRippleAge: { value: 10.0 },
  };

  video.addEventListener(
    'canplay',
    () => {
      wallUniforms.uMap.value = videoTex;
      waterUniforms.uMap.value = videoTex;
      if (!isPaused) video.play().catch(() => {});
    },
    { once: true }
  );
  video.load();
  if (!isPaused) video.play().catch(() => {});

  // --- 2. Architectural L-Shaped Glowing Video Stage ---
  const stageGroup = new THREE.Group();
  stageGroup.position.set(-0.65, -1.15, 0);
  stageGroup.rotation.y = -0.58;
  scene.add(stageGroup);

  const SIZE = 4.35;

  // Vertical glowing LED video wall
  const wallGeo = new THREE.PlaneGeometry(SIZE, SIZE);
  const wallMat = new THREE.ShaderMaterial({
    vertexShader: WALL_VERT,
    fragmentShader: WALL_FRAG,
    uniforms: wallUniforms,
    side: THREE.DoubleSide,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, SIZE * 0.5, -SIZE * 0.5);
  stageGroup.add(wallMesh);

  // Subtle physical dark LED panel backing thickness
  const slabMat = new THREE.MeshBasicMaterial({ color: 0x0b1014 });
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.04, SIZE + 0.04, 0.06), slabMat);
  wallBack.position.set(0, SIZE * 0.5, -SIZE * 0.5 - 0.04);
  stageGroup.add(wallBack);

  const floorBase = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.04, 0.08, SIZE + 0.04), slabMat);
  floorBase.position.set(0, -0.045, 0);
  stageGroup.add(floorBase);

  // Horizontal FBM reflective rippling water pool
  const waterGeo = new THREE.PlaneGeometry(SIZE, SIZE);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms: waterUniforms,
    side: THREE.DoubleSide,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  stageGroup.add(waterMesh);

  // Soft vertical under-glow reflection beneath floating slab (exact reference bounce)
  const underMat = new THREE.ShaderMaterial({
    vertexShader: UNDER_VERT,
    fragmentShader: UNDER_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const underGeo = new THREE.PlaneGeometry(SIZE, 1.35);
  const underLeft = new THREE.Mesh(underGeo, underMat);
  underLeft.position.set(-SIZE * 0.5, -0.72, 0);
  underLeft.rotation.y = Math.PI / 2;
  stageGroup.add(underLeft);

  const underFront = new THREE.Mesh(underGeo, underMat);
  underFront.position.set(0, -0.72, SIZE * 0.5);
  stageGroup.add(underFront);

  // Hovering architectural Nurture crystalline wireframe core
  const core = createNurtureCore();
  core.position.set(-0.2, 0.96, -0.18);
  stageGroup.add(core);

  // --- 3. Continuous Looping Rising 3D Chaotic Scribble ---
  const scribbleGroup = new THREE.Group();
  stageGroup.add(scribbleGroup);

  let threadLine = null;
  let knotLine = null;

  // Continuous loop timeline (seconds)
  const DRAW_END = 1.75;
  const HOLD_END = 3.75;
  const UNRAVEL_END = 4.95;
  const CYCLE_DUR = 5.2;
  let cycleTime = prefersReduced ? DRAW_END : 0;

  function buildRising3DScribble(seed) {
    if (threadLine) {
      threadLine.geometry.dispose();
      threadLine.material.dispose();
      scribbleGroup.remove(threadLine);
    }
    if (knotLine) {
      knotLine.geometry.dispose();
      knotLine.material.dispose();
      scribbleGroup.remove(knotLine);
    }

    const rng = mulberry32((seed ^ Math.imul(loopGen + 1, 0x9e3779b9) ^ 0x6b43a9b5) >>> 0);

    // A: Delicate organic white thread emerging from beside the figure's hand in the water,
    //    gliding across the right water edge, climbing up the black void, and sweeping into
    //    tight, expressive calligraphic loops neatly framed to the right of the glowing wall
    const anchorPts = [
      new THREE.Vector3(-0.2, 0.96, -0.18),
      new THREE.Vector3(0.28, 0.04, 0.34),
      new THREE.Vector3(1.12, 0.025, 0.14),
      new THREE.Vector3(2.05, 0.05, -0.18),
      new THREE.Vector3(2.42, 0.52, -0.35),
      new THREE.Vector3(2.12, 1.12, -0.48),
      new THREE.Vector3(2.58, 1.72, -0.62),
      new THREE.Vector3(2.26, 2.25, -0.78),
    ];

    const cx = 2.72;
    const cy = 2.85;
    const cz = -0.95;

    // Expressive calligraphic loops (framed cleanly inside viewport)
    const loops = 5 + Math.floor(rng() * 3);
    for (let l = 0; l < loops; l++) {
      const rx = rand(rng, 0.42, 1.12);
      const ry = rand(rng, 0.36, 0.98);
      const rz = rand(rng, 0.28, 0.85);
      const ox = cx + rand(rng, -0.32, 0.38);
      const oy = cy + rand(rng, -0.58, 0.52);
      const oz = cz + rand(rng, -0.35, 0.35);
      const a0 = rand(rng, 0, Math.PI * 2);
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + (i / steps) * Math.PI * 1.55;
        anchorPts.push(
          new THREE.Vector3(
            ox + Math.cos(a) * rx,
            oy + Math.sin(a) * ry,
            oz + Math.sin(a * 0.8 + l) * rz
          )
        );
      }
    }
    anchorPts.push(new THREE.Vector3(cx + 1.55, cy - 0.35, cz + 0.2));

    const curve = new THREE.CatmullRomCurve3(anchorPts);
    const sampled = curve.getPoints(280);
    const threadGeo = new THREE.BufferGeometry().setFromPoints(sampled);
    const threadMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
    threadLine = new THREE.Line(threadGeo, threadMat);
    threadLine.userData.base = new Float32Array(threadGeo.attributes.position.array);
    threadLine.userData.count = sampled.length;
    scribbleGroup.add(threadLine);

    // B: Razor-sharp chaotic spiky star-knot crowning the upper-right tangle
    const knotPts = [];
    const spikes = 34;
    for (let i = 0; i < spikes; i++) {
      const theta = rand(rng, 0, Math.PI * 2);
      const phi = Math.acos(rand(rng, -0.9, 0.9));
      const r = rand(rng, 0.18, 0.82);
      knotPts.push(
        new THREE.Vector3(
          cx + 0.1 + Math.sin(phi) * Math.cos(theta) * r * 1.15,
          cy + 0.38 + Math.cos(phi) * r * 0.78,
          cz + Math.sin(phi) * Math.sin(theta) * r
        )
      );
    }
    const knotGeo = new THREE.BufferGeometry().setFromPoints(knotPts);
    const knotMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.94 });
    knotLine = new THREE.Line(knotGeo, knotMat);
    knotLine.userData.base = new Float32Array(knotGeo.attributes.position.array);
    knotLine.userData.count = knotPts.length;
    scribbleGroup.add(knotLine);
  }

  buildRising3DScribble(currentSeed);

  // --- 4. Subtle Atmospheric Motes ---
  const moteCount = 140;
  const motePos = new Float32Array(moteCount * 3);
  const mRng = mulberry32(currentSeed ^ 0x33cc99aa);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = rand(mRng, -8, 8);
    motePos[i * 3 + 1] = rand(mRng, -2, 6);
    motePos[i * 3 + 2] = rand(mRng, -8, 6);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0xcbeeff, size: 0.036, transparent: true, opacity: 0.38 })
  );
  scene.add(motes);

  // --- Pointer Orbit + Interactive Water Click Ripple Raycaster ---
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const targetOrbit = { rx: 0, ry: 0 };
  const smoothOrbit = { rx: 0, ry: 0 };
  let dragging = false;
  let pointerMoved = false;
  let dragStart = { x: 0, y: 0, rx: 0, ry: 0 };

  canvasHost.addEventListener('pointerdown', (e) => {
    dragging = true;
    pointerMoved = false;
    dragStart = { x: e.clientX, y: e.clientY, rx: targetOrbit.rx, ry: targetOrbit.ry };
    canvasHost.setPointerCapture(e.pointerId);
  });

  canvasHost.addEventListener('pointermove', (e) => {
    const rect = canvasHost.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    if (dragging) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 4) pointerMoved = true;
      targetOrbit.ry = clamp(dragStart.ry + dx * 0.0055, -0.95, 0.95);
      targetOrbit.rx = clamp(dragStart.rx + dy * 0.004, -0.35, 0.42);
    } else {
      targetOrbit.ry = nx * 0.14;
      targetOrbit.rx = ny * 0.07;
    }
  });

  canvasHost.addEventListener('pointerup', (e) => {
    if (dragging && !pointerMoved) {
      const rect = canvasHost.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(waterMesh);
      if (hits.length > 0 && hits[0].uv) {
        waterUniforms.uRippleOrigin.value.copy(hits[0].uv);
        waterUniforms.uRippleAge.value = 0;
      }
    }
    dragging = false;
  });

  canvasHost.addEventListener('pointercancel', () => {
    dragging = false;
  });

  // --- Resize & Visibility ---
  function handleResize() {
    const w = canvasHost.clientWidth || 800;
    const h = canvasHost.clientHeight || 520;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  const ro = new ResizeObserver(handleResize);
  ro.observe(canvasHost);
  handleResize();

  const io = new IntersectionObserver(
    (entries) => {
      isVisible = entries[0]?.isIntersecting ?? true;
      if (isVisible && !isPaused) video.play().catch(() => {});
      else video.pause();
    },
    { threshold: 0.04 }
  );
  io.observe(container);

  // --- Mode & Pause Controls ---
  const modeButtons = Array.from(container.querySelectorAll('[data-lab-mode]'));
  const pauseBtn = container.querySelector('[data-lab-pause]');

  function setMode(mode) {
    currentMode = mode;
    modeButtons.forEach((btn) => {
      const active = btn.dataset.labMode === mode;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    });
    if (isPaused) renderFrame(0.016);
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.labMode));
  });

  if (pauseBtn) {
    const syncPause = () => {
      pauseBtn.textContent = isPaused ? 'play' : 'pause';
      pauseBtn.setAttribute('aria-pressed', String(isPaused));
    };
    syncPause();
    pauseBtn.addEventListener('click', () => {
      isPaused = !isPaused;
      if (isPaused) video.pause();
      else video.play().catch(() => {});
      syncPause();
    });
  }

  // --- Main Render Loop ---
  const timer = new THREE.Timer();
  timer.connect(document);
  let elapsed = 0;
  let boilClock = 0;
  let boilStep = 0;

  const camTarget = new THREE.Vector3(0.45, 1.05, -0.35);

  function updateLoopingScribble(dt) {
    if (!prefersReduced) {
      cycleTime += dt;
      if (cycleTime >= CYCLE_DUR) {
        cycleTime = 0;
        loopGen += 1;
        buildRising3DScribble(currentSeed);
      }
    }

    let headFrac = 1;
    let tailFrac = 0;
    if (!prefersReduced) {
      if (cycleTime < DRAW_END) {
        const u = clamp(cycleTime / DRAW_END, 0, 1);
        headFrac = 1 - Math.pow(1 - u, 2.0);
      } else if (cycleTime < HOLD_END) {
        headFrac = 1;
        tailFrac = 0;
      } else if (cycleTime < UNRAVEL_END) {
        const u = clamp((cycleTime - HOLD_END) / (UNRAVEL_END - HOLD_END), 0, 1);
        tailFrac = Math.pow(u, 1.65);
      } else {
        headFrac = 0;
        tailFrac = 0;
      }
    }

    // Apply live draw-range window to the rising thread
    if (threadLine) {
      const n = threadLine.userData.count;
      const start = Math.floor(tailFrac * n);
      const end = Math.ceil(headFrac * n);
      threadLine.geometry.setDrawRange(start, Math.max(0, end - start));

      const base = threadLine.userData.base;
      const attr = threadLine.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const weight = Math.min(1, i / 30);
        const jx = Math.sin(i * 17.3 + boilStep * 7.1) * 0.015 * weight;
        const jy = Math.cos(i * 23.9 + boilStep * 11.3) * 0.015 * weight;
        attr.setXYZ(i, base[i * 3] + jx, base[i * 3 + 1] + jy, base[i * 3 + 2]);
      }
      attr.needsUpdate = true;
    }

    // Crown star-knot blooms right as the thread reaches the top & unravels last
    if (knotLine) {
      const n = knotLine.userData.count;
      const kHead = clamp((headFrac - 0.45) / 0.55, 0, 1);
      const kTail = clamp((tailFrac - 0.35) / 0.65, 0, 1);
      const start = Math.floor(kTail * n);
      const end = Math.ceil(kHead * n);
      knotLine.geometry.setDrawRange(start, Math.max(0, end - start));

      const base = knotLine.userData.base;
      const attr = knotLine.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const jx = Math.sin(i * 19.7 + boilStep * 9.3) * 0.024;
        const jy = Math.cos(i * 29.1 + boilStep * 13.1) * 0.024;
        attr.setXYZ(i, base[i * 3] + jx, base[i * 3 + 1] + jy, base[i * 3 + 2]);
      }
      attr.needsUpdate = true;
    }
  }

  function renderFrame(dt) {
    elapsed += dt;
    wallUniforms.uTime.value = elapsed;
    waterUniforms.uTime.value = elapsed;
    waterUniforms.uRippleAge.value = Math.min(12, waterUniforms.uRippleAge.value + dt);

    boilClock += dt;
    if (boilClock >= 0.095) {
      boilClock = 0;
      boilStep = (boilStep + 1) % 6;
    }

    const damp = 1 - Math.exp(-5.5 * dt);
    smoothOrbit.rx += (targetOrbit.rx - smoothOrbit.rx) * damp;
    smoothOrbit.ry += (targetOrbit.ry - smoothOrbit.ry) * damp;

    let desiredPos;
    let desiredLook;
    if (currentMode === 'knot') {
      const a = smoothOrbit.ry + elapsed * 0.16;
      desiredPos = new THREE.Vector3(2.2 + Math.sin(a) * 4.4, 2.4 + smoothOrbit.rx * 2.0, Math.cos(a) * 4.4 - 0.6);
      desiredLook = new THREE.Vector3(1.85, 1.95, -0.9);
    } else if (currentMode === 'water') {
      const a = smoothOrbit.ry * 0.8 + Math.sin(elapsed * 0.25) * 0.1;
      desiredPos = new THREE.Vector3(-0.35 + Math.sin(a) * 4.9, 1.25 + smoothOrbit.rx * 1.2, 4.7);
      desiredLook = new THREE.Vector3(-0.4, 0.35, -0.6);
    } else {
      const a = smoothOrbit.ry + Math.sin(elapsed * 0.2) * 0.05;
      desiredPos = new THREE.Vector3(Math.sin(a) * 10.6 + 0.55, 4.35 + smoothOrbit.rx * 2.6, Math.cos(a) * 10.6);
      desiredLook = new THREE.Vector3(0.45, 1.05, -0.35);
    }

    camera.position.lerp(desiredPos, damp);
    camTarget.lerp(desiredLook, damp);
    camera.lookAt(camTarget);

    stageGroup.position.y = -1.15 + Math.sin(elapsed * 0.65) * 0.05;

    // Animate hovering architectural Nurture core
    const { prism, prismEdges, cubeEdges, ringA, ringB } = core.userData;
    core.position.y = 0.96 + Math.sin(elapsed * 1.15) * 0.07;
    prism.rotation.y = elapsed * 0.45;
    prismEdges.rotation.y = elapsed * 0.45;
    cubeEdges.rotation.y = -elapsed * 0.24;
    cubeEdges.rotation.x = Math.sin(elapsed * 0.35) * 0.28;
    ringA.rotation.y = elapsed * 0.55;
    ringB.rotation.y = -elapsed * 0.38;

    updateLoopingScribble(dt);

    const mAttr = moteGeo.attributes.position;
    for (let i = 0; i < moteCount; i++) {
      let y = mAttr.getY(i) + dt * 0.12;
      if (y > 6) y = -2;
      mAttr.setY(i, y);
    }
    mAttr.needsUpdate = true;

    renderer.render(scene, camera);
  }

  // Initial draw at mid-loop so first paint immediately shows the rising scribble
  cycleTime = prefersReduced ? DRAW_END : DRAW_END * 0.82;
  camera.position.set(0.55, 4.35, 10.6);
  camera.lookAt(camTarget);
  renderFrame(0.016);

  renderer.setAnimationLoop(() => {
    timer.update();
    if (!isVisible || isPaused) return;
    const dt = Math.min(timer.getDelta(), 0.05);
    renderFrame(dt);
  });

  return {
    reseed(nextSeed) {
      currentSeed = nextSeed >>> 0;
      loopGen = 0;
      cycleTime = prefersReduced ? DRAW_END : 0;
      buildRising3DScribble(currentSeed);
      if (isPaused) renderFrame(0.016);
    },
    destroy() {
      renderer.setAnimationLoop(null);
      video.pause();
      video.src = '';
      ro.disconnect();
      io.disconnect();
      videoTex.dispose();
      fallbackTex.dispose();
      wallGeo.dispose();
      wallMat.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      underGeo.dispose();
      underMat.dispose();
      moteGeo.dispose();
      if (threadLine) {
        threadLine.geometry.dispose();
        threadLine.material.dispose();
      }
      if (knotLine) {
        knotLine.geometry.dispose();
        knotLine.material.dispose();
      }
      renderer.dispose();
    },
  };
}
