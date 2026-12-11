import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import {
  samplePortraitPoints,
  sampleTextPoints,
  generateFibonacciSphere,
  generateCloudPositions,
} from './sampler.js';

const MAX_PARTICLES = 22000;
const SPHERE_RADIUS = 3.85;

// DOM references
const canvas = document.getElementById('scene');
const stagePill = document.getElementById('stagePill');
const toggleUiBtn = document.getElementById('toggleUiBtn');
const controlPanel = document.getElementById('controlPanel');
const replayBtn = document.getElementById('replayBtn');
const sphereBtn = document.getElementById('sphereBtn');
const faceBtn = document.getElementById('faceBtn');
const nameInput = document.getElementById('nameInput');
const photoInput = document.getElementById('photoInput');
const vignetteCheck = document.getElementById('vignetteCheck');
const densityRange = document.getElementById('densityRange');
const densityVal = document.getElementById('densityVal');
const sizeRange = document.getElementById('sizeRange');
const sizeVal = document.getElementById('sizeVal');
const threshRange = document.getElementById('threshRange');
const threshVal = document.getElementById('threshVal');
const depthRange = document.getElementById('depthRange');
const depthVal = document.getElementById('depthVal');
const swatches = document.getElementById('swatches');

// Renderer & Scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x040509, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(0, 0.15, 16.0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 7;
controls.maxDistance = 30;
controls.enablePan = false;

// Subtle ambient stardust behind the hero particle system
function createAmbientDust() {
  const dustCount = 360;
  const pos = new Float32Array(dustCount * 3);
  const size = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 42;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 28;
    pos[i * 3 + 2] = -6 - Math.random() * 18;
    size[i] = 0.3 + Math.random() * 0.75;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: renderer.getPixelRatio() },
    },
    vertexShader: `
      attribute float aSize;
      uniform float uPixelRatio;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (24.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.0, d) * 0.24;
        gl_FragColor = vec4(0.85, 0.88, 1.0, a);
      }
    `,
  });

  scene.add(new THREE.Points(geo, mat));
}
createAmbientDust();

// Particle buffers
const positions = generateCloudPositions(MAX_PARTICLES, 10.5);
const starts = new Float32Array(positions);
const targets = new Float32Array(MAX_PARTICLES * 3);
const swirlDir = new Float32Array(MAX_PARTICLES * 3);
const hoverOffsets = new Float32Array(MAX_PARTICLES * 3);

const curSizes = new Float32Array(MAX_PARTICLES);
const startSizes = new Float32Array(MAX_PARTICLES);
const tgtSizes = new Float32Array(MAX_PARTICLES);

const curAlphas = new Float32Array(MAX_PARTICLES);
const startAlphas = new Float32Array(MAX_PARTICLES);
const tgtAlphas = new Float32Array(MAX_PARTICLES);

const seeds = new Float32Array(MAX_PARTICLES);

for (let i = 0; i < MAX_PARTICLES; i++) {
  curSizes[i] = 0.7;
  startSizes[i] = 0.7;
  tgtSizes[i] = 0.7;
  curAlphas[i] = 0.85;
  startAlphas[i] = 0.85;
  tgtAlphas[i] = 0.85;
  seeds[i] = Math.random();

  // Random 3D swirl vector used during mid-morph burst
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);
  const mag = 1.8 + Math.random() * 4.2;
  swirlDir[i * 3] = Math.sin(phi) * Math.cos(theta) * mag;
  swirlDir[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * mag * 0.8;
  swirlDir[i * 3 + 2] = Math.cos(phi) * mag;
}

const geometry = new THREE.BufferGeometry();
const posAttr = new THREE.BufferAttribute(positions, 3);
const sizeAttr = new THREE.BufferAttribute(curSizes, 1);
const alphaAttr = new THREE.BufferAttribute(curAlphas, 1);
const seedAttr = new THREE.BufferAttribute(seeds, 1);

posAttr.setUsage(THREE.DynamicDrawUsage);
sizeAttr.setUsage(THREE.DynamicDrawUsage);
alphaAttr.setUsage(THREE.DynamicDrawUsage);

geometry.setAttribute('position', posAttr);
geometry.setAttribute('aSize', sizeAttr);
geometry.setAttribute('aAlpha', alphaAttr);
geometry.setAttribute('aSeed', seedAttr);

const material = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uTime: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uSizeMult: { value: 1.0 },
    uColorCore: { value: new THREE.Color('#f7ead6') },
    uColorGlow: { value: new THREE.Color('#ffd9a0') },
  },
  vertexShader: `
    attribute float aSize;
    attribute float aAlpha;
    attribute float aSeed;

    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uSizeMult;

    varying float vAlpha;

    void main() {
      vAlpha = aAlpha;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float twinkle = 0.93 + 0.07 * sin(uTime * 2.1 + aSeed * 6.2831);
      gl_PointSize = aSize * uSizeMult * twinkle * uPixelRatio * (90.0 / max(1.0, -mv.z));
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: `
    uniform vec3 uColorCore;
    uniform vec3 uColorGlow;

    varying float vAlpha;

    void main() {
      if (vAlpha <= 0.01) discard;
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;

      float core = smoothstep(0.36, 0.06, d);
      float halo = smoothstep(0.50, 0.0, d);
      vec3 col = mix(uColorGlow, uColorCore, core);
      float alpha = (core * 0.95 + halo * 0.34) * vAlpha;

      gl_FragColor = vec4(col, alpha);
    }
  `,
});

const particleMesh = new THREE.Points(geometry, material);
scene.add(particleMesh);

// State
let activeImage = null;
let portraitData = [];
let spherePoints = generateFibonacciSphere(5200, SPHERE_RADIUS);
let currentStage = 'cloud'; // 'cloud' | 'sphere' | 'portrait'
let morphProgress = 1;
let morphDuration = 1.6;
let morphStartTime = performance.now();
let swirlStrength = 0;
let sequenceTimers = [];

// Pointer interaction
const pointerNDC = new THREE.Vector2(99, 99);
const pointerWorld = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const targetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let pointerActive = false;

window.addEventListener('pointermove', (e) => {
  pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
  pointerActive = true;
});

window.addEventListener('pointerleave', () => {
  pointerActive = false;
});

function setStageLabel(text) {
  stagePill.textContent = text;
}

function getDensityCols() {
  const val = Number(densityRange.value);
  if (val === 1) return 86;
  if (val === 3) return 134;
  return 112;
}

function snapshotStartState() {
  starts.set(positions);
  startSizes.set(curSizes);
  startAlphas.set(curAlphas);
}

function rebuildPortraitTargets() {
  if (!activeImage) return;

  const facePts = samplePortraitPoints(activeImage, {
    gridCols: getDensityCols(),
    threshold: Number(threshRange.value),
    depthScale: Number(depthRange.value),
    worldWidth: 9.2,
    yOffset: 0.58,
    autoVignette: vignetteCheck.checked,
  });

  const textPts = sampleTextPoints(nameInput.value, {
    worldWidth: 7.8,
    yCenter: -4.55,
    dotStep: 2.6,
  });

  // Preserve full text particles; stride face points only if total exceeds pool
  const faceBudget = Math.max(0, MAX_PARTICLES - textPts.length);
  let selectedFace = facePts;
  if (facePts.length > faceBudget) {
    const step = facePts.length / faceBudget;
    selectedFace = [];
    for (let i = 0; i < faceBudget; i++) {
      selectedFace.push(facePts[Math.floor(i * step)]);
    }
  }
  portraitData = selectedFace.concat(textPts);

  const sphereCount = Math.max(3600, Math.min(MAX_PARTICLES, portraitData.length));
  spherePoints = generateFibonacciSphere(sphereCount, SPHERE_RADIUS);

  if (currentStage === 'portrait') {
    applyPortraitTargets(false);
  } else if (currentStage === 'sphere') {
    applySphereTargets(false);
  }
}

function applyCloudTargets() {
  currentStage = 'cloud';
  setStageLabel('Phase 1/3 · Particle Cloud');
  snapshotStartState();
  const cloud = generateCloudPositions(MAX_PARTICLES, 10.5);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    targets[i * 3] = cloud[i * 3];
    targets[i * 3 + 1] = cloud[i * 3 + 1];
    targets[i * 3 + 2] = cloud[i * 3 + 2];
    tgtSizes[i] = i < 5500 ? 0.65 + (seeds[i] * 0.45) : 0.0;
    tgtAlphas[i] = i < 5500 ? 0.78 : 0.0;
  }
  morphProgress = 0;
  morphDuration = 0.7;
  morphStartTime = performance.now();
  swirlStrength = 0.25;
}

function applySphereTargets(withAnimation = true) {
  currentStage = 'sphere';
  setStageLabel('Phase 2/3 · 3D Fibonacci Sphere');
  snapshotStartState();

  const activeCount = spherePoints.length / 3;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (i < activeCount) {
      targets[i * 3] = spherePoints[i * 3];
      targets[i * 3 + 1] = spherePoints[i * 3 + 1];
      targets[i * 3 + 2] = spherePoints[i * 3 + 2];
      tgtSizes[i] = 0.85;
      tgtAlphas[i] = 0.92;
    } else {
      targets[i * 3] = 0;
      targets[i * 3 + 1] = 0;
      targets[i * 3 + 2] = 0;
      tgtSizes[i] = 0.0;
      tgtAlphas[i] = 0.0;
    }
  }

  morphDuration = withAnimation ? 1.45 : 0.35;
  morphProgress = 0;
  morphStartTime = performance.now();
  swirlStrength = withAnimation ? 0.55 : 0.0;
}

function applyPortraitTargets(withAnimation = true) {
  currentStage = 'portrait';
  setStageLabel('Phase 3/3 · Halftone Portrait');
  snapshotStartState();

  const count = portraitData.length;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (i < count) {
      const p = portraitData[i];
      targets[i * 3] = p.x;
      targets[i * 3 + 1] = p.y;
      targets[i * 3 + 2] = p.z;
      tgtSizes[i] = p.size;
      tgtAlphas[i] = p.alpha;
    } else {
      targets[i * 3] = 0;
      targets[i * 3 + 1] = 0;
      targets[i * 3 + 2] = 0;
      tgtSizes[i] = 0.0;
      tgtAlphas[i] = 0.0;
    }
  }

  morphDuration = withAnimation ? 2.1 : 0.25;
  morphProgress = 0;
  morphStartTime = performance.now();
  swirlStrength = withAnimation ? 1.0 : 0.0;
}

function clearSequenceTimers() {
  for (const id of sequenceTimers) clearTimeout(id);
  sequenceTimers = [];
}

function playMorphSequence() {
  clearSequenceTimers();

  const cloud = generateCloudPositions(MAX_PARTICLES, 10.5);
  positions.set(cloud);
  hoverOffsets.fill(0);
  particleMesh.rotation.set(0, 0, 0);

  applyCloudTargets();

  sequenceTimers.push(
    setTimeout(() => {
      applySphereTargets(true);
    }, 250)
  );

  sequenceTimers.push(
    setTimeout(() => {
      applyPortraitTargets(true);
    }, 2200)
  );
}

// UI Handlers
replayBtn.addEventListener('click', playMorphSequence);

sphereBtn.addEventListener('click', () => {
  clearSequenceTimers();
  applySphereTargets(true);
});

faceBtn.addEventListener('click', () => {
  clearSequenceTimers();
  applyPortraitTargets(true);
});

toggleUiBtn.addEventListener('click', () => {
  controlPanel.classList.toggle('hidden');
});

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'h' && document.activeElement !== nameInput) {
    controlPanel.classList.toggle('hidden');
  }
});

nameInput.addEventListener('input', () => {
  rebuildPortraitTargets();
});

densityRange.addEventListener('input', () => {
  const labels = { 1: 'Low', 2: 'Medium', 3: 'High' };
  densityVal.textContent = labels[densityRange.value];
  rebuildPortraitTargets();
});

sizeRange.addEventListener('input', () => {
  const v = Number(sizeRange.value);
  sizeVal.textContent = `${v.toFixed(1)}x`;
  material.uniforms.uSizeMult.value = v;
});

threshRange.addEventListener('input', () => {
  threshVal.textContent = Number(threshRange.value).toFixed(2);
  rebuildPortraitTargets();
});

depthRange.addEventListener('input', () => {
  depthVal.textContent = Number(depthRange.value).toFixed(1);
  rebuildPortraitTargets();
});

vignetteCheck.addEventListener('change', () => {
  rebuildPortraitTargets();
});

photoInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      activeImage = img;
      vignetteCheck.checked = true;
      rebuildPortraitTargets();
      playMorphSequence();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

swatches.addEventListener('click', (e) => {
  const btn = e.target.closest('.swatch');
  if (!btn) return;
  swatches.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
  btn.classList.add('active');
  material.uniforms.uColorCore.value.set(btn.dataset.color);
  material.uniforms.uColorGlow.value.set(btn.dataset.glow);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
});

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Animation Loop
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(0.05, clock.getDelta());
  const elapsed = clock.elapsedTime;
  material.uniforms.uTime.value = elapsed;

  if (morphProgress < 1) {
    morphProgress = Math.min(1, (performance.now() - morphStartTime) / (Math.max(0.05, morphDuration) * 1000));
  }

  // Pointer repulsion target in local mesh space
  let hasRepel = false;
  if (pointerActive && currentStage === 'portrait' && morphProgress > 0.85) {
    raycaster.setFromCamera(pointerNDC, camera);
    if (raycaster.ray.intersectPlane(targetPlane, pointerWorld)) {
      particleMesh.worldToLocal(pointerWorld);
      hasRepel = true;
    }
  }

  // Rotation per stage
  if (currentStage === 'sphere') {
    particleMesh.rotation.y += dt * 0.65;
    particleMesh.rotation.x = Math.sin(elapsed * 0.6) * 0.12;
  } else if (currentStage === 'cloud') {
    particleMesh.rotation.y += dt * 0.28;
  } else {
    const targetRotY = pointerActive ? pointerNDC.x * 0.14 : Math.sin(elapsed * 0.45) * 0.05;
    const targetRotX = pointerActive ? -pointerNDC.y * 0.08 : Math.cos(elapsed * 0.35) * 0.025;

    const twoPi = Math.PI * 2;
    let curY = particleMesh.rotation.y % twoPi;
    if (curY > Math.PI) curY -= twoPi;
    if (curY < -Math.PI) curY += twoPi;
    particleMesh.rotation.y = curY + (targetRotY - curY) * Math.min(1, dt * 5.0);
    particleMesh.rotation.x += (targetRotX - particleMesh.rotation.x) * Math.min(1, dt * 5.0);
  }

  const hoverDecay = Math.pow(0.02, dt);

  for (let i = 0; i < MAX_PARTICLES; i++) {
    const ix = i * 3;
    const iy = ix + 1;
    const iz = ix + 2;

    // Slight per-particle stagger (0..0.28) creates the wave-like breakup & assembly
    const delay = seeds[i] * 0.28;
    const localT = Math.max(0, Math.min(1, (morphProgress - delay) / (1 - 0.28)));
    const e = easeInOutCubic(localT);

    // Bell-curve swirl offset peaks mid-flight and returns cleanly to 0 at e = 1
    const burst = Math.sin(Math.PI * localT) * swirlStrength;

    let px = starts[ix] + (targets[ix] - starts[ix]) * e + swirlDir[ix] * burst;
    let py = starts[iy] + (targets[iy] - starts[iy]) * e + swirlDir[iy] * burst;
    let pz = starts[iz] + (targets[iz] - starts[iz]) * e + swirlDir[iz] * burst;

    // Interactive hover ripple
    hoverOffsets[ix] *= hoverDecay;
    hoverOffsets[iy] *= hoverDecay;
    hoverOffsets[iz] *= hoverDecay;

    if (hasRepel && tgtAlphas[i] > 0.05) {
      const rx = px - pointerWorld.x;
      const ry = py - pointerWorld.y;
      const distSq = rx * rx + ry * ry;
      const radius = 1.5;
      if (distSq < radius * radius && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const force = (1 - dist / radius) * 0.55;
        hoverOffsets[ix] += (rx / dist) * force * dt * 12;
        hoverOffsets[iy] += (ry / dist) * force * dt * 12;
        hoverOffsets[iz] += force * 0.6 * dt * 12;
      }
    }

    positions[ix] = px + hoverOffsets[ix];
    positions[iy] = py + hoverOffsets[iy];
    positions[iz] = pz + hoverOffsets[iz];

    curSizes[i] = startSizes[i] + (tgtSizes[i] - startSizes[i]) * e;
    curAlphas[i] = startAlphas[i] + (tgtAlphas[i] - startAlphas[i]) * e;
  }

  posAttr.needsUpdate = true;
  sizeAttr.needsUpdate = true;
  alphaAttr.needsUpdate = true;

  controls.update();
  renderer.render(scene, camera);
}

// Load default portrait of Shradha Khapra and start sequence
const defaultImg = new Image();
defaultImg.onload = () => {
  activeImage = defaultImg;
  rebuildPortraitTargets();
  playMorphSequence();
};
defaultImg.onerror = () => {
  setStageLabel('Error loading default portrait — upload a photo');
  applySphereTargets(false);
};
defaultImg.src = './assets/shradha-khapra.jpg';

animate();
