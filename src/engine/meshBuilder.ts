import * as THREE from 'three';

export type GenerationMode = 'double_3d' | 'bas_relief' | 'lithophane' | 'textured_relief';
export type BaseShape = 'silhouette' | 'round' | 'square';

export interface ForgeSettings {
  mode: GenerationMode;
  baseShape: BaseShape;
  resolution: number;        // Grid resolution (128..480)
  heightMm: number;          // Physical height in mm (e.g. 100)
  depthMm: number;           // Relief extrusion depth in mm (e.g. 14)
  baseThicknessMm: number;   // Solid base thickness in mm (e.g. 3.0)
  smoothPasses: number;      // Laplacian smoothing passes (0..6)
  removeBackground: boolean; // Auto flood-fill remove border background
  bgThreshold: number;       // 0..100 color distance tolerance
  backInflate: number;       // 0.2..1.0 back-shell volume ratio for double_3d
  invertDepth: boolean;      // Invert high/low
}

export interface DepthData {
  width: number;
  height: number;
  depth: Float32Array;
}

export interface BuiltMeshStats {
  vertices: number;
  triangles: number;
  sizeMm: [number, number, number];
}

/**
 * Extracts resampled RGB, Alpha, Depth, and foreground mask on a (cols x rows) grid.
 */
function sampleImageAndDepth(
  img: HTMLImageElement,
  depthData: DepthData,
  cols: number,
  rows: number,
  removeBg: boolean,
  bgThreshold: number
) {
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, cols, rows);
  const rgba = ctx.getImageData(0, 0, cols, rows).data;

  const total = cols * rows;
  const depthGrid = new Float32Array(total);
  const mask = new Uint8Array(total);
  const colors = new Float32Array(total * 3);

  // Bilinear sample depth map onto (cols x rows)
  for (let y = 0; y < rows; y++) {
    const sy = (y / Math.max(1, rows - 1)) * (depthData.height - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(depthData.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < cols; x++) {
      const sx = (x / Math.max(1, cols - 1)) * (depthData.width - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(depthData.width - 1, x0 + 1);
      const fx = sx - x0;

      const d00 = depthData.depth[y0 * depthData.width + x0];
      const d10 = depthData.depth[y0 * depthData.width + x1];
      const d01 = depthData.depth[y1 * depthData.width + x0];
      const d11 = depthData.depth[y1 * depthData.width + x1];
      const d = (d00 * (1 - fx) + d10 * fx) * (1 - fy) + (d01 * (1 - fx) + d11 * fx) * fy;
      const idx = y * cols + x;
      depthGrid[idx] = d;
      colors[idx * 3] = rgba[idx * 4] / 255;
      colors[idx * 3 + 1] = rgba[idx * 4 + 1] / 255;
      colors[idx * 3 + 2] = rgba[idx * 4 + 2] / 255;
    }
  }

  // Build foreground mask
  mask.fill(1);
  if (removeBg) {
    // Check if image already has transparent pixels
    let transparentCount = 0;
    for (let i = 0; i < total; i++) {
      if (rgba[i * 4 + 3] < 128) transparentCount++;
    }
    if (transparentCount > total * 0.02) {
      for (let i = 0; i < total; i++) {
        mask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0;
      }
    } else {
      // Sample average corner color & flood-fill from image border
      const corners = [0, cols - 1, (rows - 1) * cols, rows * cols - 1];
      let br = 0, bg = 0, bb = 0;
      for (const c of corners) {
        br += rgba[c * 4];
        bg += rgba[c * 4 + 1];
        bb += rgba[c * 4 + 2];
      }
      br /= 4; bg /= 4; bb /= 4;
      const maxDist = (bgThreshold / 100) * 180 + 12;
      const maxDistSq = maxDist * maxDist;

      const visited = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const trySeed = (idx: number) => {
        if (visited[idx]) return;
        const dr = rgba[idx * 4] - br;
        const dg = rgba[idx * 4 + 1] - bg;
        const db = rgba[idx * 4 + 2] - bb;
        if (dr * dr + dg * dg + db * db <= maxDistSq) {
          visited[idx] = 1;
          mask[idx] = 0;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < cols; x++) {
        trySeed(x);
        trySeed((rows - 1) * cols + x);
      }
      for (let y = 0; y < rows; y++) {
        trySeed(y * cols);
        trySeed(y * cols + (cols - 1));
      }

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % cols;
        const cy = (cur - cx) / cols;
        if (cx > 0) trySeed(cur - 1);
        if (cx < cols - 1) trySeed(cur + 1);
        if (cy > 0) trySeed(cur - cols);
        if (cy < rows - 1) trySeed(cur + cols);
      }
    }
  }

  // Re-normalize depth strictly within foreground pixels for maximum dynamic range
  let dMin = Infinity;
  let dMax = -Infinity;
  for (let i = 0; i < total; i++) {
    if (mask[i]) {
      if (depthGrid[i] < dMin) dMin = depthGrid[i];
      if (depthGrid[i] > dMax) dMax = depthGrid[i];
    }
  }
  if (isFinite(dMin) && dMax > dMin + 1e-4) {
    const span = dMax - dMin;
    for (let i = 0; i < total; i++) {
      depthGrid[i] = mask[i] ? (depthGrid[i] - dMin) / span : 0;
    }
  }

  return { depthGrid, mask, colors };
}

function smoothDepthGrid(grid: Float32Array, mask: Uint8Array, cols: number, rows: number, passes: number) {
  let src: Float32Array = grid;
  let dst: Float32Array = new Float32Array(grid.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const idx = y * cols + x;
        if (!mask[idx]) {
          dst[idx] = 0;
          continue;
        }
        let sum = src[idx] * 2;
        let w = 2;
        if (x > 0 && mask[idx - 1]) { sum += src[idx - 1]; w++; }
        if (x < cols - 1 && mask[idx + 1]) { sum += src[idx + 1]; w++; }
        if (y > 0 && mask[idx - cols]) { sum += src[idx - cols]; w++; }
        if (y < rows - 1 && mask[idx + cols]) { sum += src[idx + cols]; w++; }
        dst[idx] = sum / w;
      }
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }
  return src;
}

/**
 * Builds a watertight 3D BufferGeometry scaled cleanly in millimeters.
 */
export function buildWatertightMesh(
  img: HTMLImageElement,
  depthData: DepthData,
  settings: ForgeSettings
): { geometry: THREE.BufferGeometry; stats: BuiltMeshStats } {
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const rows = settings.resolution;
  const cols = Math.max(64, Math.round(rows * aspect));

  const effectiveRemoveBg =
    settings.mode === 'lithophane'
      ? false
      : settings.mode === 'bas_relief' && settings.baseShape !== 'silhouette'
        ? false
        : settings.removeBackground;

  const { depthGrid: rawDepth, mask: rawMask, colors } = sampleImageAndDepth(
    img,
    depthData,
    cols,
    rows,
    effectiveRemoveBg,
    settings.bgThreshold
  );

  // Apply medallion / round base clipping if selected
  const mask = new Uint8Array(rawMask);
  if (settings.mode === 'bas_relief' && settings.baseShape === 'round') {
    const cx = (cols - 1) / 2;
    const cy = (rows - 1) / 2;
    const rx = (cols - 2) / 2;
    const ry = (rows - 2) / 2;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny > 1.0) {
          mask[y * cols + x] = 0;
        }
      }
    }
  }

  // Smooth depth
  const depthGrid = smoothDepthGrid(rawDepth, mask, cols, rows, settings.smoothPasses);

  // Physical scale in millimeters
  const physH = settings.heightMm;
  const physW = physH * aspect;
  const depthScale = settings.mode === 'lithophane' ? Math.max(2.0, Math.min(4.5, settings.depthMm)) : settings.depthMm;
  const baseThick = settings.mode === 'lithophane' ? 0.8 : Math.max(0.8, settings.baseThicknessMm);

  // Map active grid vertices to compact indices for front & back surfaces
  const totalGrid = cols * rows;
  const frontIdx = new Int32Array(totalGrid).fill(-1);
  const backIdx = new Int32Array(totalGrid).fill(-1);

  const positions: number[] = [];
  const vertColors: number[] = [];

  const pushVert = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    const id = positions.length / 3;
    positions.push(x, y, z);
    vertColors.push(r, g, b);
    return id;
  };

  // Helper to check if a cell (x,y) is active (all 4 corners inside mask)
  const cellActive = new Uint8Array((cols - 1) * (rows - 1));
  const vertUsed = new Uint8Array(totalGrid);
  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const i00 = y * cols + x;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      if (mask[i00] && mask[i10] && mask[i01] && mask[i11]) {
        cellActive[y * (cols - 1) + x] = 1;
        vertUsed[i00] = 1;
        vertUsed[i10] = 1;
        vertUsed[i01] = 1;
        vertUsed[i11] = 1;
      }
    }
  }

  // Soft taper near silhouette boundary for double_3d so front & back join organically
  const boundaryDist = new Float32Array(totalGrid).fill(1.0);
  if (settings.mode === 'double_3d') {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (!vertUsed[i]) continue;
        const isEdge =
          x === 0 || y === 0 || x === cols - 1 || y === rows - 1 ||
          !vertUsed[i - 1] || !vertUsed[i + 1] || !vertUsed[i - cols] || !vertUsed[i + cols];
        boundaryDist[i] = isEdge ? 0.0 : 1.0;
      }
    }
    // 3 quick diffusion passes for smooth bevel at silhouette rim
    const tmp = new Float32Array(totalGrid);
    for (let p = 0; p < 3; p++) {
      for (let y = 1; y < rows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
          const i = y * cols + x;
          if (!vertUsed[i] || boundaryDist[i] === 0) { tmp[i] = 0; continue; }
          tmp[i] = (boundaryDist[i] + boundaryDist[i - 1] + boundaryDist[i + 1] + boundaryDist[i - cols] + boundaryDist[i + cols]) / 5;
        }
      }
      boundaryDist.set(tmp);
    }
  }

  for (let y = 0; y < rows; y++) {
    const py = (0.5 - y / Math.max(1, rows - 1)) * physH;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (!vertUsed[i]) continue;
      const px = (x / Math.max(1, cols - 1) - 0.5) * physW;
      let d = depthGrid[i];

      if (settings.mode === 'lithophane') {
        const luma = 0.299 * colors[i * 3] + 0.587 * colors[i * 3 + 1] + 0.114 * colors[i * 3 + 2];
        d = 1.0 - luma; // Darker areas thicker for light blocking
      } else if (settings.invertDepth) {
        d = 1.0 - d;
      }

      const r = colors[i * 3];
      const g = colors[i * 3 + 1];
      const b = colors[i * 3 + 2];

      let zFront: number;
      let zBack: number;

      if (settings.mode === 'double_3d') {
        const rimFactor = Math.pow(boundaryDist[i], 0.55);
        zFront = (baseThick * 0.5 + d * depthScale) * rimFactor;
        zBack = -(baseThick * 0.5 + d * depthScale * settings.backInflate) * rimFactor;
      } else {
        zFront = baseThick + d * depthScale;
        zBack = 0;
      }

      frontIdx[i] = pushVert(px, py, zFront, r, g, b);
      backIdx[i] = pushVert(px, py, zBack, r * 0.85, g * 0.85, b * 0.85);
    }
  }

  const indices: number[] = [];

  // Front & back faces
  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      if (!cellActive[y * (cols - 1) + x]) continue;
      const i00 = y * cols + x;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;

      const f00 = frontIdx[i00], f10 = frontIdx[i10], f01 = frontIdx[i01], f11 = frontIdx[i11];
      const b00 = backIdx[i00], b10 = backIdx[i10], b01 = backIdx[i01], b11 = backIdx[i11];

      // Front (CCW facing +Z)
      indices.push(f00, f01, f10);
      indices.push(f10, f01, f11);

      // Back (CCW facing -Z)
      indices.push(b00, b10, b01);
      indices.push(b10, b11, b01);

      // Stitch watertight side walls wherever a neighbor cell is inactive
      const cw = cols - 1;
      // Top edge (y-1)
      if (y === 0 || !cellActive[(y - 1) * cw + x]) {
        indices.push(f00, f10, b00);
        indices.push(f10, b10, b00);
      }
      // Bottom edge (y+1)
      if (y === rows - 2 || !cellActive[(y + 1) * cw + x]) {
        indices.push(f01, b01, f11);
        indices.push(f11, b01, b11);
      }
      // Left edge (x-1)
      if (x === 0 || !cellActive[y * cw + (x - 1)]) {
        indices.push(f00, b00, f01);
        indices.push(f01, b00, b01);
      }
      // Right edge (x+1)
      if (x === cols - 2 || !cellActive[y * cw + (x + 1)]) {
        indices.push(f10, f11, b10);
        indices.push(f11, b11, b10);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(vertColors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  // Place bottom of model cleanly on Y = 0 for studio viewport
  const bb = geometry.boundingBox!;
  const size = new THREE.Vector3();
  bb.getSize(size);
  const center = new THREE.Vector3();
  bb.getCenter(center);
  geometry.translate(-center.x, -bb.min.y, -center.z);
  geometry.computeBoundingBox();

  return {
    geometry,
    stats: {
      vertices: positions.length / 3,
      triangles: indices.length / 3,
      sizeMm: [
        Math.round(size.x * 10) / 10,
        Math.round(size.y * 10) / 10,
        Math.round(size.z * 10) / 10,
      ],
    },
  };
}
