import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BuiltMeshStats } from '../engine/meshBuilder';

export type PreviewMaterialMode = 'resin' | 'color' | 'wireframe';

interface Viewport3DProps {
  geometry: THREE.BufferGeometry | null;
  stats: BuiltMeshStats | null;
  materialMode: PreviewMaterialMode;
  onChangeMaterial: (mode: PreviewMaterialMode) => void;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  geometry,
  stats,
  materialMode,
  onChangeMaterial,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 2000);
    camera.position.set(0, 85, 190);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0, 50, 0);
    controlsRef.current = controls;

    // Studio 3-point lighting for crisp resin sculpt readability
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.8);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(110, 180, 140);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0x93c5fd, 0.9);
    fill.position.set(-140, 80, 90);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0x34d399, 0.85);
    rim.position.set(0, 120, -160);
    scene.add(rim);

    // Build plate grid (mm)
    const grid = new THREE.GridHelper(220, 22, 0x334155, 0x1e293b);
    scene.add(grid);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!scene || !camera || !controls) return;

    if (meshRef.current) {
      scene.remove(meshRef.current);
      (meshRef.current.material as THREE.Material).dispose();
      meshRef.current = null;
    }

    if (!geometry) return;

    const material = new THREE.MeshStandardMaterial({
      color: materialMode === 'color' ? 0xffffff : 0x9ca3af,
      vertexColors: materialMode === 'color',
      roughness: materialMode === 'resin' ? 0.36 : 0.55,
      metalness: materialMode === 'resin' ? 0.08 : 0.02,
      wireframe: materialMode === 'wireframe',
      side: THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    meshRef.current = mesh;

    // Frame camera neatly around the new mesh
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    if (bb) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      bb.getSize(size);
      bb.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 30);
      controls.target.copy(center);
      camera.position.set(center.x + maxDim * 0.35, center.y + maxDim * 0.25, center.z + maxDim * 1.65);
      controls.update();
    }
  }, [geometry, materialMode]);

  return (
    <div className="relative flex-1 h-full overflow-hidden bg-[#0b0e14]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Material mode switcher */}
      <div className="absolute top-3 left-3 flex items-center gap-1 rounded-xl bg-slate-900/85 border border-slate-700/70 p-1 backdrop-blur-md shadow-lg">
        {(
          [
            ['resin', 'Resina 8K'],
            ['color', 'Colorido'],
            ['wireframe', 'Malha'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => onChangeMaterial(id)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
              materialMode === id
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Live mesh stats HUD */}
      {stats && (
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-xl bg-slate-900/85 border border-slate-700/70 px-3.5 py-2 text-xs text-slate-300 backdrop-blur-md">
          <span>
            <strong className="text-emerald-400">{stats.triangles.toLocaleString('pt-BR')}</strong> triângulos
          </span>
          <span className="text-slate-600">•</span>
          <span>
            <strong className="text-slate-100">{stats.sizeMm[0]}</strong> ×{' '}
            <strong className="text-slate-100">{stats.sizeMm[1]}</strong> ×{' '}
            <strong className="text-slate-100">{stats.sizeMm[2]} mm</strong>
          </span>
          <span className="text-slate-600">•</span>
          <span className="text-emerald-400 font-medium">Malha Fechada (Watertight)</span>
        </div>
      )}

      {/* Empty state overlay */}
      {!geometry && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 px-8 py-6 backdrop-blur-sm max-w-md">
            <p className="text-sm font-semibold text-slate-200 mb-1">
              Envie uma imagem na barra esquerda para gerar seu modelo 3D
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              A rede neural (<span className="text-emerald-400">Depth Anything V2</span>) roda 100% na sua própria máquina via{' '}
              <strong>WebGPU / WebAssembly</strong> — nada vai para servidores externos.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
