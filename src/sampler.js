/**
 * Particle coordinate generators:
 * 1. Hexagonal halftone portrait sampler with local-contrast enhancement
 * 2. Particle text sampler for the name below the portrait
 * 3. 3D Fibonacci Sphere & ambient cloud generators
 */

const sampleCanvas = document.createElement('canvas');
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

const textCanvas = document.createElement('canvas');
const textCtx = textCanvas.getContext('2d', { willReadFrequently: true });

/**
 * Computes normalized luminance [0..1] array for an RGBA buffer.
 */
function computeLuminance(data, width, height) {
  const lum = new Float32Array(width * height);
  for (let i = 0; i < lum.length; i++) {
    const idx = i * 4;
    const a = data[idx + 3] / 255;
    const r = data[idx] / 255;
    const g = data[idx + 1] / 255;
    const b = data[idx + 2] / 255;
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) * a;
  }
  return lum;
}

/**
 * Fast separable box blur on a Float32Array grayscale buffer for unsharp masking.
 */
function boxBlur(src, width, height, radius) {
  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);
  const diam = radius * 2 + 1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = Math.max(0, Math.min(width - 1, x + k));
        sum += src[row + sx];
      }
      tmp[row + x] = sum / diam;
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = Math.max(0, Math.min(height - 1, y + k));
        sum += tmp[sy * width + x];
      }
      dst[y * width + x] = sum / diam;
    }
  }
  return dst;
}

/**
 * Bilinearly samples a Float32Array buffer at floating-point coordinates (x, y).
 */
function sampleBilinear(buf, width, height, x, y) {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)));
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;

  const v00 = buf[y0 * width + x0];
  const v10 = buf[y0 * width + x1];
  const v01 = buf[y1 * width + x0];
  const v11 = buf[y1 * width + x1];

  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

/**
 * Samples an image into a clean hexagonal halftone lattice of 3D points.
 */
export function samplePortraitPoints(img, options = {}) {
  const {
    gridCols = 112,
    threshold = 0.08,
    depthScale = 1.2,
    worldWidth = 10.5,
    yOffset = 0.65,
    autoVignette = false,
  } = options;

  const aspect = img.height / img.width;
  const targetW = 320;
  const targetH = Math.round(targetW * aspect);

  sampleCanvas.width = targetW;
  sampleCanvas.height = targetH;
  sampleCtx.clearRect(0, 0, targetW, targetH);
  sampleCtx.drawImage(img, 0, 0, targetW, targetH);

  const imgData = sampleCtx.getImageData(0, 0, targetW, targetH);
  const rawLum = computeLuminance(imgData.data, targetW, targetH);
  const blurred = boxBlur(rawLum, targetW, targetH, 4);

  const worldHeight = worldWidth * aspect;
  const stepX = targetW / gridCols;
  const stepY = stepX * 0.8660254; // Hexagonal packing vertical ratio

  const points = [];
  let rowIndex = 0;

  for (let py = stepY * 0.5; py < targetH - stepY * 0.5; py += stepY) {
    const xShift = (rowIndex % 2) * (stepX * 0.5);
    rowIndex++;

    for (let px = stepX * 0.5 + xShift; px < targetW - stepX * 0.5; px += stepX) {
      const rawVal = sampleBilinear(rawLum, targetW, targetH, px, py);
      let l = rawVal;

      // Optional radial vignette for user-uploaded photos with busy backgrounds
      if (autoVignette) {
        const nx = (px / targetW - 0.5) * 2.0;
        const ny = (py / targetH - 0.46) * 2.0;
        const dist = Math.sqrt(nx * nx * 1.15 + ny * ny * 0.9);
        const vig = 1.0 - Math.max(0, Math.min(1, (dist - 0.58) / 0.44));
        l *= vig * vig;
      }

      if (l < threshold) continue;

      // Local contrast / unsharp enhancement keeps eyes, lips, and hair strands crisp
      const blurVal = sampleBilinear(blurred, targetW, targetH, px, py);
      const detail = rawVal - blurVal;
      const enhanced = Math.max(0, Math.min(1, l + detail * 0.85));

      // Map pixel brightness to dot weight
      const norm = Math.max(0, Math.min(1, (enhanced - threshold) / (1.0 - threshold)));
      const weight = Math.pow(norm, 0.88);
      if (weight < 0.06) continue;

      const wx = (px / targetW - 0.5) * worldWidth;
      const wy = (0.5 - py / targetH) * worldHeight + yOffset;
      const wz = (weight - 0.35) * depthScale;

      points.push({
        x: wx,
        y: wy,
        z: wz,
        size: 0.42 + weight * 0.92,
        alpha: 0.25 + weight * 0.75,
      });
    }
  }

  return points;
}

/**
 * Samples uppercase text into a clean grid of glowing particle dots.
 */
export function sampleTextPoints(text, options = {}) {
  const clean = (text || '').trim().toUpperCase();
  if (!clean) return [];

  const {
    worldWidth = 8.4,
    yCenter = -5.15,
    dotStep = 2.6,
  } = options;

  const canvasW = 640;
  const canvasH = 110;
  textCanvas.width = canvasW;
  textCanvas.height = canvasH;

  textCtx.clearRect(0, 0, canvasW, canvasH);
  textCtx.fillStyle = '#000000';
  textCtx.fillRect(0, 0, canvasW, canvasH);

  // Dynamically fit font size so longer names never clip
  let fontSize = 54;
  textCtx.textAlign = 'center';
  textCtx.textBaseline = 'middle';
  while (fontSize > 22) {
    textCtx.font = `600 ${fontSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    if (textCtx.measureText(clean).width <= canvasW * 0.86) break;
    fontSize -= 2;
  }

  textCtx.fillStyle = '#ffffff';
  textCtx.fillText(clean, canvasW / 2, canvasH / 2);

  const imgData = textCtx.getImageData(0, 0, canvasW, canvasH).data;
  const points = [];
  const scale = worldWidth / canvasW;

  for (let py = 2; py < canvasH - 2; py += dotStep) {
    for (let px = 2; px < canvasW - 2; px += dotStep) {
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const lum = imgData[(iy * canvasW + ix) * 4] / 255;
      if (lum > 0.32) {
        points.push({
          x: (px - canvasW / 2) * scale,
          y: (canvasH / 2 - py) * scale + yCenter,
          z: 0.25,
          size: 0.48 + lum * 0.34,
          alpha: 0.6 + lum * 0.4,
        });
      }
    }
  }

  return points;
}

/**
 * Generates evenly distributed points on a 3D Fibonacci sphere.
 */
export function generateFibonacciSphere(count, radius = 4.2) {
  const pts = new Float32Array(count * 3);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(1, count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;

    pts[i * 3] = Math.cos(theta) * r * radius;
    pts[i * 3 + 1] = y * radius;
    pts[i * 3 + 2] = Math.sin(theta) * r * radius;
  }
  return pts;
}

/**
 * Generates an initial swirling 3D cloud for the opening burst.
 */
export function generateCloudPositions(count, spread = 11) {
  const pts = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    const r = Math.pow(Math.random(), 0.5) * spread;

    pts[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pts[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
    pts[i * 3 + 2] = r * Math.cos(phi);
  }
  return pts;
}
