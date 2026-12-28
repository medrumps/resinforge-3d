import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuiltMeshStats } from './meshBuilder';

export const ENGINE_360_URL = 'http://127.0.0.1:5179';

export type Engine360Choice = 'auto' | 'hunyuan_mini' | 'triposr';

export interface Engine360Health {
  online: boolean;
  gpuName: string;
  vramMB: number;
  device: 'cuda' | 'cpu';
  recommendedEngine: 'hunyuan_mini' | 'triposr';
  availableEngines: string[];
  busy: boolean;
  stageMessage?: string;
}

export interface Generate360Options {
  engine: Engine360Choice;
  resolution: number;
  steps: number;
  removeBg: boolean;
  heightMm: number;
}

export async function checkEngine360Health(): Promise<Engine360Health | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    const res = await fetch(`${ENGINE_360_URL}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      online: true,
      gpuName: data.gpu_name || 'CPU',
      vramMB: Number(data.vram_mb || 0),
      device: data.device === 'cuda' ? 'cuda' : 'cpu',
      recommendedEngine: data.recommended_engine === 'hunyuan_mini' ? 'hunyuan_mini' : 'triposr',
      availableEngines: Array.isArray(data.available_engines) ? data.available_engines : [],
      busy: Boolean(data.busy),
      stageMessage: data.stage_message || '',
    };
  } catch {
    return null;
  }
}

export async function generateModel360(
  imageBlob: Blob,
  opts: Generate360Options
): Promise<{ geometry: THREE.BufferGeometry; stats: BuiltMeshStats; engineUsed: string; elapsedSec: number }> {
  const form = new FormData();
  form.append('image', imageBlob, 'input.png');
  form.append('engine', opts.engine);
  form.append('resolution', String(opts.resolution));
  form.append('steps', String(opts.steps));
  form.append('remove_bg', opts.removeBg ? '1' : '0');
  form.append('height_mm', String(opts.heightMm));

  const res = await fetch(`${ENGINE_360_URL}/api/generate360`, {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    let errText = `Erro HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j.error) errText = j.error;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }

  const engineUsed = res.headers.get('X-ResinForge-Engine') || opts.engine;
  const elapsedSec = Number(res.headers.get('X-ResinForge-Elapsed') || '0');
  const glbBuffer = await res.arrayBuffer();

  const { geometry, stats } = await parseGlbToNormalizedGeometry(glbBuffer, opts.heightMm);
  return { geometry, stats, engineUsed, elapsedSec };
}

export async function parseGlbToNormalizedGeometry(
  buffer: ArrayBuffer,
  heightMm: number
): Promise<{ geometry: THREE.BufferGeometry; stats: BuiltMeshStats }> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(buffer, '', resolve, reject);
  });

  gltf.scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (m.geometry) {
        const g = m.geometry.clone();
        g.applyMatrix4(m.matrixWorld);
        // Ensure non-indexed for safe merging across sub-meshes
        const nonIdx = g.index ? g.toNonIndexed() : g;
        // Strip incompatible attributes so mergeGeometries never fails
        const pos = nonIdx.getAttribute('position');
        if (pos) {
          const clean = new THREE.BufferGeometry();
          clean.setAttribute('position', pos);
          const col = nonIdx.getAttribute('color');
          if (col) clean.setAttribute('color', col);
          clean.computeVertexNormals();
          parts.push(clean);
        }
        g.dispose();
      }
    }
  });

  if (parts.length === 0) {
    throw new Error('O motor 360° retornou um arquivo vazio sem malha 3D.');
  }

  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (!merged) {
    throw new Error('Falha ao unir submalhas do modelo 360°.');
  }
  if (parts.length > 1) {
    parts.forEach((p) => p.dispose());
  }

  merged.computeBoundingBox();
  const bb = merged.boundingBox!;
  const size = new THREE.Vector3();
  bb.getSize(size);
  const maxY = Math.max(size.y, 1e-4);
  const scale = heightMm / maxY;
  merged.scale(scale, scale, scale);
  merged.computeBoundingBox();

  const bb2 = merged.boundingBox!;
  const center = new THREE.Vector3();
  bb2.getCenter(center);
  merged.translate(-center.x, -bb2.min.y, -center.z);
  merged.computeBoundingBox();
  merged.computeVertexNormals();

  const finalSize = new THREE.Vector3();
  merged.boundingBox!.getSize(finalSize);
  const posAttr = merged.getAttribute('position');
  const triCount = merged.index ? merged.index.count / 3 : posAttr.count / 3;

  return {
    geometry: merged,
    stats: {
      vertices: posAttr.count,
      triangles: Math.round(triCount),
      sizeMm: [
        Math.round(finalSize.x * 10) / 10,
        Math.round(finalSize.y * 10) / 10,
        Math.round(finalSize.z * 10) / 10,
      ],
    },
  };
}

export function rescaleGeometryHeight(
  source: THREE.BufferGeometry,
  targetHeightMm: number
): { geometry: THREE.BufferGeometry; stats: BuiltMeshStats } {
  const g = source.clone();
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const sz = new THREE.Vector3();
  bb.getSize(sz);
  const scale = targetHeightMm / Math.max(sz.y, 1e-4);
  g.scale(scale, scale, scale);
  g.computeBoundingBox();
  const bb2 = g.boundingBox!;
  const c = new THREE.Vector3();
  bb2.getCenter(c);
  g.translate(-c.x, -bb2.min.y, -c.z);
  g.computeBoundingBox();

  const finalSize = new THREE.Vector3();
  g.boundingBox!.getSize(finalSize);
  const posAttr = g.getAttribute('position');
  const triCount = g.index ? g.index.count / 3 : posAttr.count / 3;

  return {
    geometry: g,
    stats: {
      vertices: posAttr.count,
      triangles: Math.round(triCount),
      sizeMm: [
        Math.round(finalSize.x * 10) / 10,
        Math.round(finalSize.y * 10) / 10,
        Math.round(finalSize.z * 10) / 10,
      ],
    },
  };
}
