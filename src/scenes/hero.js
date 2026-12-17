import * as THREE from 'three';

/**
 * Hero scene — a procedurally generated white-ink scribble sculpture (a fresh
 * one every visit: rays with looped tips, tangled loops, slashes, a zigzag
 * scrub and a spiral scrawl) that is continuously scribbled stroke by stroke
 * with a small pen nib, hangs in the air, lifts away and starts over, floating
 * in the sky with drifting dandelion seeds. Renders a finished static frame
 * for reduced motion, pauses when off-screen, and falls back to a static SVG
 * doodle if WebGL is unavailable.
 */
export function initHeroScene(container) {
  if (!container) return;

  const hero = container.closest('.hero') || container.parentElement;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    hero?.classList.add('no-webgl');
    return;
  }

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);

  /* ---------- Scribble sculpture ---------- */

  const group = new THREE.Group();
  scene.add(group);

  // A small bright "nib" that rides the head of whichever stroke is being drawn
  const nib = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false })
  );
  nib.visible = false;
  group.add(nib);

  // TubeGeometry lays its index buffer out ring by ring, so trimming the draw
  // range to the first N rings reveals the tube progressively along its length —
  // which lets the scribble draw itself stroke by stroke.
  const RADIAL = 5;
  const INDICES_PER_RING = RADIAL * 6;
  const strokes = [];
  const specs = []; // stroke groups, shuffled before they are turned into tubes

  function addStroke(pts, radius, baseOpacity, closed = false) {
    const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal', 0.5);
    const segments = THREE.MathUtils.clamp(Math.round(curve.getLength() * 95), 40, 560);
    const geo = new THREE.TubeGeometry(curve, segments, radius, RADIAL, closed);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    geo.setDrawRange(0, 0);
    group.add(mesh);
    strokes.push({
      curve,
      geo,
      mat,
      baseOpacity,
      segments,
      len: Math.max(0.5, curve.getLength()),
      start: 0,
      end: 1,
    });
    return mesh;
  }

  /* ---------- Procedural scribble ----------
     Every visit draws a fresh one: a seeded RNG lays out spiky rays with looped
     tips, tangled loops, long slashes, a zigzag scrub and a spiral scrawl —
     the vocabulary of the reference scribbles — as 3D white-ink tubes. */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const SEED = (Math.random() * 0xffffffff) >>> 0;
  container.dataset.scribbleSeed = String(SEED);
  const rnd = mulberry32(SEED);
  const rr = (a, b) => a + (b - a) * rnd();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ray: out from near the centre, a little loop at the tip, back in offset
  function rayPts(a, rOut, rIn, wob, zTilt) {
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    const at = (ang, rad, off, z) => V(Math.cos(ang) * rad + nx * off, Math.sin(ang) * rad + ny * off, z);
    return [
      at(a, rIn, rr(-0.06, 0.06), zTilt * 0.15),
      at(a + 0.08, rOut * 0.44, wob * 0.5, zTilt * 0.65),
      at(a + 0.02, rOut, wob, zTilt),
      at(a - 0.05, rOut * 0.98, wob + 0.07, zTilt + rr(-0.1, 0.1)),
      at(a - 0.11, rOut * 0.92, wob + 0.1, zTilt + rr(-0.1, 0.1)),
      at(a - 0.04, rOut * 0.52, wob * 0.45 - 0.04, zTilt * 0.45),
      at(a + 0.26, rr(0.08, 0.24), rr(-0.08, 0.08), -zTilt * 0.2),
    ];
  }

  // arc: a long open swoosh sweeping around the centre
  function arcPts(r, a0, sweep, cx, cy, cz, wob) {
    const pts = [];
    const n = 22;
    const ph = rr(0, Math.PI * 2);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const t = a0 + sweep * u;
      const rad = r * (0.84 + 0.24 * Math.sin(u * Math.PI)) + 0.07 * Math.sin(t * 3 + ph);
      pts.push(V(cx + Math.cos(t) * rad * 1.1, cy + Math.sin(t) * rad * 0.92, cz + 0.32 * Math.sin(t * 1.6 + ph) + wob * (u - 0.5)));
    }
    return pts;
  }

  // loop: a wobbly rose-curve loop tangled around an offset centre
  function loopPts(rx, ry, rot, ox, oy, oz, lobes, turns, dir) {
    const pts = [];
    const n = 28;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const ph = rr(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2 * turns * dir;
      const wob = 1 + 0.1 * Math.sin(lobes * t + ph);
      const x = Math.cos(t) * rx * wob;
      const y = Math.sin(t) * ry * wob;
      pts.push(V(ox + x * cr - y * sr, oy + x * sr + y * cr, oz + 0.2 * Math.sin(t * 1.7 + rot)));
    }
    return pts;
  }

  // slash: a long crossing scratch with a slight bow
  function slashPts(a, r, z) {
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    const bow = rr(-0.2, 0.2);
    return [
      V(-dx + rr(-0.08, 0.08), -dy + rr(-0.08, 0.08), z + rr(-0.2, 0.2)),
      V(-dx * 0.36 - dy * bow, -dy * 0.36 + dx * bow, z + rr(-0.15, 0.15)),
      V(rr(-0.1, 0.1), rr(-0.1, 0.1), rr(-0.15, 0.15)),
      V(dx * 0.4 + dy * bow, dy * 0.4 - dx * bow, z + rr(-0.15, 0.15)),
      V(dx + rr(-0.08, 0.08), dy + rr(-0.08, 0.08), z + rr(-0.2, 0.2)),
    ];
  }

  // zigzag: a back-and-forth pen scrub drifting along a direction
  function zigzagPts(cx, cy, len, amp, teeth, angle) {
    const pts = [];
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const total = teeth * 2;
    for (let i = 0; i <= total; i++) {
      const u = (i / total - 0.5) * len;
      const side = i % 2 === 0 ? 1 : -1;
      const v = side * amp * rr(0.6, 1.15) + rr(-0.04, 0.04);
      pts.push(V(cx + u * ca - v * sa, cy + u * sa + v * ca, rr(-0.35, 0.35)));
    }
    return pts;
  }

  // spiral: an outward scrawl
  function spiralPts(turns, r0, r1, cx, cy, cz, dir) {
    const pts = [];
    const n = Math.round(turns * 13);
    const ph = rr(0, Math.PI * 2);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const t = u * Math.PI * 2 * turns * dir + ph;
      const r = r0 + (r1 - r0) * Math.pow(u, 0.92) + 0.05 * Math.sin(t * 2.7);
      pts.push(V(cx + Math.cos(t) * r * 1.12, cy + Math.sin(t) * r * 0.9, cz + 0.22 * Math.sin(t * 1.3)));
    }
    return pts;
  }

  const jitterPts = (pts, xy, z) => pts.map((p) => V(p.x + rr(-xy, xy), p.y + rr(-xy, xy), p.z + rr(-z, z)));

  // 1. Spiky rays with looped tips (+ lighter echo passes on every other one)
  const rays = 9 + Math.floor(rnd() * 4);
  const rayRot = rr(0, Math.PI * 2);
  for (let k = 0; k < rays; k++) {
    const a = rayRot + (k / rays) * Math.PI * 2 + rr(-0.16, 0.16);
    const rOut = rr(1.12, 1.9) * (k % 4 === 0 ? 1.06 : 0.93);
    const pts = rayPts(a, rOut, rr(0.05, 0.18), rr(-0.16, 0.16), rr(-0.45, 0.45));
    const group = [{ pts, r: k % 3 === 0 ? 0.019 : 0.015, op: 0.96 }];
    if (k % 2 === 0) group.push({ pts: jitterPts(pts, 0.055, 0.07), r: 0.010, op: 0.52 });
    specs.push(group);
  }

  // 2. Tangled loops
  const loopCount = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < loopCount; i++) {
    specs.push([
      {
        pts: loopPts(rr(0.6, 1.12), rr(0.42, 0.82), rr(0, Math.PI), rr(-0.18, 0.18), rr(-0.18, 0.18), rr(-0.25, 0.25), 3 + Math.floor(rnd() * 3), rr(1.0, 1.08), rnd() < 0.5 ? 1 : -1),
        r: 0.014,
        op: i === 0 ? 0.92 : 0.56,
      },
    ]);
  }

  // 3. Open swooshes sweeping around the ball
  const arcs = 3;
  for (let i = 0; i < arcs; i++) {
    specs.push([
      {
        pts: arcPts(rr(0.95, 1.62), rr(0, Math.PI * 2), rr(1.5, 2.7) * (rnd() < 0.5 ? 1 : -1), rr(-0.18, 0.18), rr(-0.18, 0.18), rr(-0.2, 0.2), rr(-0.3, 0.3)),
        r: i === 0 ? 0.015 : 0.012,
        op: i === 0 ? 0.9 : 0.55,
      },
    ]);
  }

  // 4. Long crossing slashes
  const slashes = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < slashes; i++) {
    specs.push([{ pts: slashPts(rr(0, Math.PI), rr(1.15, 1.8), rr(-0.2, 0.2)), r: 0.011, op: 0.55 }]);
  }

  // 5. A zigzag scrub or two off to one side
  const scrubs = 1 + (rnd() < 0.55 ? 1 : 0);
  for (let i = 0; i < scrubs; i++) {
    const a = rr(0, Math.PI * 2);
    const d = rr(1.05, 1.5);
    specs.push([
      {
        pts: zigzagPts(Math.cos(a) * d, Math.sin(a) * d * 0.8, rr(0.55, 0.9), rr(0.2, 0.34), 5 + Math.floor(rnd() * 3), rr(0, Math.PI)),
        r: 0.013,
        op: 0.88,
      },
    ]);
  }

  // 6. One spiral scrawl near the middle
  specs.push([
    {
      pts: spiralPts(rr(1.5, 2.3), rr(0.06, 0.12), rr(0.42, 0.66), rr(-0.16, 0.16), rr(-0.16, 0.16), rr(-0.2, 0.2), rnd() < 0.5 ? 1 : -1),
      r: 0.013,
      op: 0.82,
    },
  ]);

  // Scribble order: shuffle the stroke groups so the pen jumps around the
  // ball like a hand scribbling, instead of drawing every ray in a neat row.
  for (let i = specs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = specs[i];
    specs[i] = specs[j];
    specs[j] = tmp;
  }
  specs.forEach((group) => group.forEach((s) => addStroke(s.pts, s.r, s.op)));

  group.rotation.set(-0.14, 0.3, 0.1);

  /* ---------- Scribble timing ----------
     Loop: every stroke is drawn one after another at a roughly even pen speed;
     the finished scribble hangs in the air for a beat, then the ink lifts away
     and the hand starts over. */

  const DRAW_TIME = 5.8;
  const HOLD_TIME = 2.2;
  const FADE_TIME = 1.1;
  const BLANK_TIME = 0.25;
  const CYCLE = DRAW_TIME + HOLD_TIME + FADE_TIME + BLANK_TIME;
  const START_DELAY = 0.55; // let the hero entrance settle before the pen starts

  {
    const weights = strokes.map((st) => Math.pow(st.len, 0.72));
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    strokes.forEach((st, i) => {
      st.start = acc / total;
      acc += weights[i];
      st.end = acc / total;
    });
  }

  const nibPos = new THREE.Vector3();

  function updateScribble(time) {
    const t = time - START_DELAY;
    if (t < 0) {
      for (const st of strokes) {
        st.geo.setDrawRange(0, 0);
        st.mat.opacity = 0;
      }
      nib.visible = false;
      return;
    }
    const c = ((t % CYCLE) + CYCLE) % CYCLE;
    let active = null;
    let activeLocal = 0;

    if (c < DRAW_TIME) {
      const g = c / DRAW_TIME;
      for (const st of strokes) {
        const span = Math.max(1e-5, st.end - st.start);
        const local = THREE.MathUtils.clamp((g - st.start) / span, 0, 1);
        if (local <= 0) {
          st.geo.setDrawRange(0, 0);
          st.mat.opacity = 0;
          continue;
        }
        const rings = Math.floor(local * st.segments);
        st.geo.setDrawRange(0, rings * INDICES_PER_RING);
        st.mat.opacity = st.baseOpacity * Math.min(1, 0.25 + local * 16);
        if (local < 1) {
          active = st;
          activeLocal = local;
        }
      }
    } else if (c < DRAW_TIME + HOLD_TIME) {
      for (const st of strokes) {
        st.geo.setDrawRange(0, st.segments * INDICES_PER_RING);
        st.mat.opacity = st.baseOpacity;
      }
    } else {
      const f = (c - DRAW_TIME - HOLD_TIME) / FADE_TIME;
      const fade = f >= 1 ? 0 : Math.pow(1 - f, 1.7);
      for (const st of strokes) {
        st.geo.setDrawRange(0, st.segments * INDICES_PER_RING);
        st.mat.opacity = st.baseOpacity * fade;
      }
    }

    if (active && activeLocal > 0.012 && activeLocal < 0.988) {
      active.curve.getPointAt(activeLocal, nibPos);
      nib.position.copy(nibPos);
      nib.visible = true;
      nib.scale.setScalar(0.8 + 0.3 * Math.sin(time * 30));
    } else {
      nib.visible = false;
    }
  }

  function showAllStrokes() {
    for (const st of strokes) {
      st.geo.setDrawRange(0, st.segments * INDICES_PER_RING);
      st.mat.opacity = st.baseOpacity;
    }
    nib.visible = false;
  }

  /* ---------- Dandelion seeds ---------- */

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

  const dotTex = makeDotTexture();
  const seedLayers = [];

  function makeSeeds(count, color, size, opacity) {
    const positions = new Float32Array(count * 3);
    const data = [];
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 8.2;
      const y = (Math.random() - 0.5) * 5.2;
      const z = (Math.random() - 0.5) * 3.2;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      data.push({
        speed: 0.06 + Math.random() * 0.13,
        phase: Math.random() * Math.PI * 2,
        sway: 0.12 + Math.random() * 0.22,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      size,
      map: dotTex,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    scene.add(points);
    const layer = { points, data, positions };
    seedLayers.push(layer);
    return layer;
  }

  makeSeeds(64, 0xffffff, 0.065, 0.85);
  makeSeeds(14, 0xf7e08a, 0.085, 0.9);

  /* ---------- Sizing ---------- */

  let width = 0;
  let height = 0;
  let isMobile = false;
  const base = { x: 0.85, y: 0.2, scale: 0.72 };

  function resize() {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const vw = window.innerWidth;
    isMobile = vw <= 640;
    const mid = vw <= 1100;

    if (isMobile) {
      camera.position.set(0, 0, 9.8);
      base.x = 1.3;
      base.y = 1.3;
      base.scale = 0.46;
    } else if (mid) {
      camera.position.set(0, 0, 9.6);
      base.x = 1.2;
      base.y = 0.55;
      base.scale = 0.58;
    } else {
      camera.position.set(0, 0, 8.6);
      base.x = 0.85;
      base.y = 0.2;
      base.scale = 0.72;
    }
    group.position.set(base.x, base.y, 0);
    group.scale.setScalar(base.scale);
    camera.updateProjectionMatrix();
    renderFrame(0);
  }

  // Scroll progress through the hero (0 at top, 1 once it has left the viewport)
  function heroScroll() {
    const h = hero.offsetHeight || window.innerHeight;
    return THREE.MathUtils.clamp((window.scrollY || 0) / h, 0, 1.2);
  }

  /* ---------- Interaction state ---------- */

  const pointer = { x: 0, y: 0 };
  const smooth = { x: 0, y: 0 };
  let elapsed = 0;
  let visible = true;
  let rafId = 0;
  let lastTime = 0;
  let contextLost = false;

  function onPointerMove(e) {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  }

  function updateSeeds(dt, t) {
    for (const layer of seedLayers) {
      const pos = layer.positions;
      for (let i = 0; i < layer.data.length; i++) {
        const d = layer.data[i];
        pos[i * 3 + 1] += d.speed * dt;
        pos[i * 3] += Math.sin(t * 0.45 + d.phase) * d.sway * dt;
        if (pos[i * 3 + 1] > 2.9) {
          pos[i * 3 + 1] = -2.9;
          pos[i * 3] = (Math.random() - 0.5) * 8.2;
        }
      }
      layer.points.geometry.attributes.position.needsUpdate = true;
    }
  }

  function renderFrame(dt) {
    elapsed += dt;
    const t = elapsed;
    const sp = heroScroll();
    smooth.x += (pointer.x - smooth.x) * Math.min(1, dt * 3.2);
    smooth.y += (pointer.y - smooth.y) * Math.min(1, dt * 3.2);

    // The scribble keeps turning and lifting as you scroll past the hero
    group.rotation.y = 0.3 + Math.sin(t * 0.2) * 0.42 + smooth.x * 0.4 + sp * 2.2;
    group.rotation.x = -0.14 + Math.sin(t * 0.16 + 1) * 0.1 + smooth.y * 0.22 + sp * 0.45;
    group.rotation.z = 0.1 + Math.sin(t * 0.12) * 0.05 - sp * 0.35;
    group.position.y = base.y + Math.sin(t * 0.5) * 0.06 + sp * 0.9;
    group.position.x = base.x + sp * 0.35;
    group.scale.setScalar(base.scale * (1 - sp * 0.12));

    if (prefersReduced) {
      showAllStrokes();
    } else {
      updateScribble(t);
    }
    if (dt > 0) updateSeeds(dt, t);

    renderer.render(scene, camera);
  }

  function loop(now) {
    if (!visible || contextLost || document.hidden) {
      rafId = 0;
      lastTime = 0;
      return;
    }
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
    lastTime = now;
    renderFrame(dt);
    rafId = requestAnimationFrame(loop);
  }

  function start() {
    if (prefersReduced || contextLost) return;
    if (!rafId && visible && !document.hidden) {
      lastTime = 0;
      rafId = requestAnimationFrame(loop);
    }
  }

  /* ---------- Observe visibility ---------- */

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        if (visible) start();
      },
      { threshold: 0.01 }
    );
    io.observe(hero);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    hero?.classList.add('no-webgl');
  });

  if (!prefersReduced) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
  }

  window.addEventListener('resize', resize, { passive: true });
  if ('ResizeObserver' in window) {
    new ResizeObserver(resize).observe(container);
  } else {
    window.addEventListener('resize', resize, { passive: true });
  }

  resize();
  if (!prefersReduced) start();
}
