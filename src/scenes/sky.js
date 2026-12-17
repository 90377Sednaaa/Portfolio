import * as THREE from 'three';

/**
 * Sky moment — a folded-paper origami bird (crane/dove) glides along a
 * looping path as you scroll through the section, banking into its turns,
 * flapping its faceted wings and leaving a thin white trail behind.
 * Static half-raised-wing frame for reduced motion; SVG fallback without WebGL.
 */
export function initSkyScene(section) {
  if (!section) return;
  const container = section.querySelector('[data-sky-canvas]');
  const sticky = section.querySelector('.sky-moment__sticky');
  if (!container || !sticky) return;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    section.classList.add('no-webgl');
    return;
  }

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  camera.position.set(0, 0, 8.2);

  /* ---------- Origami bird ---------- */

  const PAPER = {
    white: 0xffffff,
    bright: 0xf7f9fd,
    light: 0xf3f6fb,
    soft: 0xe8eef7,
    mid: 0xdfe7f2,
    shade: 0xd0dbea,
    deep: 0xc3d0e2,
    keel: 0xb4c3d9,
  };

  // Build a flat-shaded triangle soup with per-facet vertex colours so each
  // fold of the paper reads as its own plane against the sky.
  function facetGeometry(tris) {
    const pos = [];
    const col = [];
    for (const [a, b, c, hex] of tris) {
      const color = new THREE.Color(hex);
      for (const v of [a, b, c]) {
        pos.push(v[0], v[1], v[2]);
        col.push(color.r, color.g, color.b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  const paperMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const bird = new THREE.Group();
  scene.add(bird);

  // --- Fuselage: a folded diamond prism, nose toward +Z ---
  const F = [0, 0.02, 0.64]; // nose
  const T = [0, 0.06, -0.5]; // tail root
  const U = [0, 0.17, 0.06]; // top ridge
  const K = [0, -0.15, 0.04]; // keel
  const L = [-0.16, 0.0, 0.04]; // left flank
  const R = [0.16, 0.0, 0.04]; // right flank

  const bodyGeo = facetGeometry([
    // upper shell
    [F, U, L, PAPER.light],
    [F, R, U, PAPER.white],
    [U, T, L, PAPER.soft],
    [U, R, T, PAPER.bright],
    // lower shell
    [F, L, K, PAPER.shade],
    [F, K, R, PAPER.mid],
    [L, T, K, PAPER.keel],
    [K, T, R, PAPER.deep],
  ]);
  const bodyMesh = new THREE.Mesh(bodyGeo, paperMat);
  bird.add(bodyMesh);

  // --- Folded neck & head, crane-style tent rising forward ---
  const nB0 = [0, 0.1, 0.42]; // ridge base
  const nBm = [0, 0.24, 0.66]; // ridge mid
  const nBh = [0, 0.37, 0.86]; // ridge head
  const nL0 = [-0.09, 0.0, 0.44];
  const nLm = [-0.075, 0.16, 0.68];
  const nLh = [-0.055, 0.29, 0.86];
  const nR0 = [0.09, 0.0, 0.44];
  const nRm = [0.075, 0.16, 0.68];
  const nRh = [0.055, 0.29, 0.86];
  const beakRidge = [0, 0.29, 1.02];
  const beak = [0, 0.13, 1.16];

  const neckGeo = facetGeometry([
    [nB0, nL0, nLm, PAPER.soft],
    [nB0, nLm, nBm, PAPER.light],
    [nBm, nLm, nLh, PAPER.mid],
    [nBm, nLh, nBh, PAPER.light],
    [nB0, nRm, nR0, PAPER.white],
    [nB0, nBm, nRm, PAPER.bright],
    [nBm, nRh, nRm, PAPER.white],
    [nBm, nBh, nRh, PAPER.bright],
    // folded head & downward-pointing beak
    [nBh, nLh, beakRidge, PAPER.white],
    [nBh, beakRidge, nRh, PAPER.bright],
    [nLh, beak, beakRidge, PAPER.mid],
    [beakRidge, beak, nRh, PAPER.soft],
    [nLh, nRh, beak, PAPER.deep],
  ]);
  bird.add(new THREE.Mesh(neckGeo, paperMat));

  // --- Folded tail, a tent sweeping up and back ---
  const tB0 = [0, 0.07, -0.46];
  const tL0 = [-0.1, 0.0, -0.5];
  const tR0 = [0.1, 0.0, -0.5];
  const tTip = [0, 0.28, -1.02];
  const tL1 = [-0.14, 0.15, -0.9];
  const tR1 = [0.14, 0.15, -0.9];

  const tailGeo = facetGeometry([
    [tB0, tL0, tL1, PAPER.soft],
    [tB0, tL1, tTip, PAPER.light],
    [tB0, tTip, tR1, PAPER.white],
    [tB0, tR1, tR0, PAPER.bright],
  ]);
  bird.add(new THREE.Mesh(tailGeo, paperMat));

  // --- Wings: faceted paper triangles hinged at the shoulders ---
  function makeWing(sign) {
    const m = (x, y, z) => [x * sign, y, z];
    const A = m(0.0, 0.0, 0.32); // root leading edge
    const B = m(0.46, 0.06, 0.42); // mid leading fold (lifted)
    const C = m(0.96, 0.02, -0.06); // wing tip
    const D = m(0.42, -0.03, -0.36); // mid trailing fold (dropped)
    const E = m(0.0, 0.0, -0.28); // root trailing edge

    const geo = facetGeometry([
      [A, B, C, PAPER.white],
      [A, C, D, PAPER.light],
      [A, D, E, PAPER.mid],
    ]);
    const mesh = new THREE.Mesh(geo, paperMat);
    const pivot = new THREE.Group();
    pivot.position.set(0.1 * sign, 0.07, 0.06);
    pivot.add(mesh);
    return pivot;
  }

  const wingR = makeWing(1);
  const wingL = makeWing(-1);
  bird.add(wingR, wingL);

  /* ---------- Flight path & trail ---------- */

  // Normalised path: x in half-widths, y in half-heights, z in world units
  const PATH = [
    [-1.24, -0.44, 0.5],
    [-1.0, -0.08, 0.8],
    [-0.72, 0.48, 0.6],
    [-0.42, 0.74, 0.4],
    [-0.12, 0.34, 0.8],
    [-0.32, -0.16, 1.0],
    [-0.02, -0.46, 0.9],
    [0.28, -0.04, 0.7],
    [0.5, 0.48, 0.5],
    [0.76, 0.62, 0.4],
    [0.94, 0.14, 0.5],
    [1.1, 0.0, 0.4],
    [1.24, 0.3, 0.2],
  ];

  const TRAIL_SEGMENTS = 280;
  let curve = null;
  let trailPositions = null;

  const trailGeo = new THREE.BufferGeometry();
  trailPositions = new Float32Array((TRAIL_SEGMENTS + 1) * 3);
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  const trailMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
  });
  const trail = new THREE.Line(trailGeo, trailMat);
  trail.frustumCulled = false;
  scene.add(trail);

  const ghostGeo = new THREE.BufferGeometry();
  const ghostPositions = new Float32Array((TRAIL_SEGMENTS + 1) * 3);
  ghostGeo.setAttribute('position', new THREE.BufferAttribute(ghostPositions, 3));
  const ghostMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
  });
  const ghost = new THREE.Line(ghostGeo, ghostMat);
  ghost.frustumCulled = false;
  scene.add(ghost);

  /* ---------- Drifting motes ---------- */

  function makeDotTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const MOTE_COUNT = 34;
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const moteData = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 14;
    motePositions[i * 3 + 1] = (Math.random() - 0.5) * 8;
    motePositions[i * 3 + 2] = (Math.random() - 0.5) * 3;
    moteData.push({
      speed: 0.08 + Math.random() * 0.16,
      phase: Math.random() * Math.PI * 2,
      sway: 0.1 + Math.random() * 0.2,
    });
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      size: 0.075,
      map: makeDotTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  scene.add(motes);

  /* ---------- Sizing & curve ---------- */

  function buildPath() {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const halfW = halfH * camera.aspect;
    const pts = PATH.map(([nx, ny, z]) => new THREE.Vector3(nx * halfW, ny * halfH, z));
    curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);

    const spaced = curve.getSpacedPoints(TRAIL_SEGMENTS);
    for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
      const p = spaced[i];
      trailPositions[i * 3] = p.x;
      trailPositions[i * 3 + 1] = p.y;
      trailPositions[i * 3 + 2] = p.z;
      ghostPositions[i * 3] = p.x;
      ghostPositions[i * 3 + 1] = p.y;
      ghostPositions[i * 3 + 2] = p.z;
    }
    trailGeo.attributes.position.needsUpdate = true;
    ghostGeo.attributes.position.needsUpdate = true;
    trailGeo.computeBoundingSphere();
    ghostGeo.computeBoundingSphere();

    // Size the bird with the viewport (base wingspan ~2.1 units at scale 1)
    const scale = THREE.MathUtils.clamp(0.5 + camera.aspect * 0.28, 0.7, 0.95);
    bird.scale.setScalar(scale);
    motes.scale.setScalar(THREE.MathUtils.clamp(camera.aspect / 1.5, 0.6, 1.1));
  }

  let width = 0;
  let height = 0;

  function resize() {
    width = sticky.clientWidth || 1;
    height = sticky.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    buildPath();
    if (prefersReduced) {
      applyProgress(0.56, 0, 0, 0);
      renderer.render(scene, camera);
    }
  }

  /* ---------- Animation ---------- */

  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpTan2 = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const Z_AXIS = new THREE.Vector3(0, 0, 1);

  const FLAP_BASE = 0.52;
  let flapPhase = 0;
  let flapAmp = 0.5;
  let speedFactor = 0;

  let progress = 0;
  let lastProgress = 0;
  let elapsed = 0;
  let visible = false;
  let rafId = 0;
  let lastTime = 0;
  let contextLost = false;

  function smoothstep(a, b, x) {
    const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function applyProgress(raw, phase, amp, time) {
    const p = smoothstep(0.0, 0.94, raw);
    if (!curve) return;

    const cp = THREE.MathUtils.clamp(p, 0.0001, 0.9999);
    curve.getPointAt(cp, tmpPos);
    curve.getTangentAt(cp, tmpTan);

    // gentle bob in world space
    const bob = Math.sin(time * 2.3) * 0.055;
    bird.position.set(tmpPos.x, tmpPos.y + bob, tmpPos.z);

    // point the nose (+Z) along the path tangent
    tmpLook.copy(bird.position).add(tmpTan);
    bird.lookAt(tmpLook);

    // bank into turns: signed turn of the tangent in the screen plane
    curve.getTangentAt(Math.min(0.9999, cp + 0.03), tmpTan2);
    const turn = tmpTan.x * tmpTan2.y - tmpTan.y * tmpTan2.x;
    const bank = THREE.MathUtils.clamp(turn * 6.5, -0.55, 0.55) + Math.sin(time * 0.9) * 0.07;
    bird.quaternion.multiply(tmpQuat.setFromAxisAngle(Z_AXIS, bank));

    // wing flap: rotate around the body's forward (Z) axis
    const a = FLAP_BASE + Math.sin(phase) * amp;
    wingR.rotation.z = a;
    wingL.rotation.z = -a;

    // Trail
    const count = Math.max(2, Math.round(p * TRAIL_SEGMENTS) + 1);
    trailGeo.setDrawRange(0, count);
    trail.visible = p > 0.01;
  }

  function updateMotes(dt, t) {
    for (let i = 0; i < MOTE_COUNT; i++) {
      const d = moteData[i];
      motePositions[i * 3 + 1] += d.speed * dt;
      motePositions[i * 3] += Math.sin(t * 0.5 + d.phase) * d.sway * dt;
      if (motePositions[i * 3 + 1] > 4.4) {
        motePositions[i * 3 + 1] = -4.4;
        motePositions[i * 3] = (Math.random() - 0.5) * 14;
      }
    }
    moteGeo.attributes.position.needsUpdate = true;
  }

  function measureProgress() {
    const rect = section.getBoundingClientRect();
    const total = section.offsetHeight - window.innerHeight;
    if (total <= 0) return 0;
    return THREE.MathUtils.clamp(-rect.top / total, 0, 1);
  }

  function loop(now) {
    if (!visible || contextLost || document.hidden) {
      rafId = 0;
      lastTime = 0;
      return;
    }
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
    lastTime = now;
    elapsed += dt;
    progress = measureProgress();

    // scroll speed feeds the flap: faster scrolling -> quicker, wider beats
    const targetSpeed = THREE.MathUtils.clamp((Math.abs(progress - lastProgress) / Math.max(dt, 0.001)) * 1.4, 0, 1);
    lastProgress = progress;
    speedFactor += (targetSpeed - speedFactor) * Math.min(1, dt * 4);
    flapAmp = 0.46 + 0.2 * speedFactor;
    flapPhase += dt * (5.2 + 5.0 * speedFactor);

    applyProgress(progress, flapPhase, flapAmp, elapsed);
    updateMotes(dt, elapsed);
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(loop);
  }

  function start() {
    if (prefersReduced || contextLost) return;
    if (!rafId && visible && !document.hidden) {
      lastTime = 0;
      rafId = requestAnimationFrame(loop);
    }
  }

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        if (visible) start();
      },
      { rootMargin: '15% 0px 15% 0px', threshold: 0 }
    );
    io.observe(section);
  } else {
    visible = true;
    start();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    section.classList.add('no-webgl');
  });

  window.addEventListener('resize', resize, { passive: true });
  if ('ResizeObserver' in window) {
    new ResizeObserver(resize).observe(sticky);
  }

  resize();
  if (!prefersReduced) start();
}
