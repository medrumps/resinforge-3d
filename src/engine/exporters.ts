import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSTL(geometry: THREE.BufferGeometry, baseName: string) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  // Rotate Y-up (Three.js) to Z-up (standard 3D printer / slicer STL convention)
  mesh.rotation.x = Math.PI / 2;
  mesh.updateMatrixWorld(true);
  const exporter = new STLExporter();
  const data = exporter.parse(mesh, { binary: true }) as DataView;
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  triggerDownload(new Blob([bytes.slice()], { type: 'application/octet-stream' }), `${baseName}.stl`);
}

export function exportOBJ(geometry: THREE.BufferGeometry, baseName: string) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  const exporter = new OBJExporter();
  const text = exporter.parse(mesh);
  triggerDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${baseName}.obj`);
}

export async function exportGLB(geometry: THREE.BufferGeometry, baseName: string, useVertexColors: boolean) {
  const mat = new THREE.MeshStandardMaterial({
    color: useVertexColors ? 0xffffff : 0xb4bac4,
    vertexColors: useVertexColors,
    roughness: 0.42,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  const exporter = new GLTFExporter();
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      mesh,
      (res) => resolve(res as ArrayBuffer),
      (err) => reject(err),
      { binary: true }
    );
  });
  triggerDownload(new Blob([buffer], { type: 'model/gltf-binary' }), `${baseName}.glb`);
}
