import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Cpu,
  Download,
  ImagePlus,
  Layers,
  ShieldCheck,
  Sliders,
  Sparkles,
  AlertTriangle,
  Box,
  RefreshCw,
  HelpCircle,
  Orbit,
  Zap,
} from 'lucide-react';
import { detectHardwareProfile, type HardwareProfile } from './engine/hardwareProfiler';
import {
  buildWatertightMesh,
  type BaseShape,
  type BuiltMeshStats,
  type DepthData,
  type ForgeSettings,
  type GenerationMode,
} from './engine/meshBuilder';
import {
  checkEngine360Health,
  generateModel360,
  rescaleGeometryHeight,
  type Engine360Choice,
  type Engine360Health,
} from './engine/local360Client';
import { exportGLB, exportOBJ, exportSTL } from './engine/exporters';
import { Viewport3D, type PreviewMaterialMode } from './components/Viewport3D';
import { TutorialModal } from './components/TutorialModal';

type WorkspaceTab = 'statue360' | 'relief';

const INITIAL_SETTINGS: ForgeSettings = {
  mode: 'double_3d',
  baseShape: 'silhouette',
  resolution: 224,
  heightMm: 100,
  depthMm: 16,
  baseThicknessMm: 3.0,
  smoothPasses: 2,
  removeBackground: true,
  bgThreshold: 22,
  backInflate: 0.65,
  invertDepth: false,
};

function createDemoEmblemDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);

  const grad = ctx.createRadialGradient(256, 230, 20, 256, 256, 200);
  grad.addColorStop(0, '#e2e8f0');
  grad.addColorStop(0.65, '#94a3b8');
  grad.addColorStop(1, '#475569');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(256, 56);
  ctx.lineTo(426, 118);
  ctx.quadraticCurveTo(426, 330, 256, 456);
  ctx.quadraticCurveTo(86, 330, 86, 118);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 96 : 42;
    const ang = (Math.PI / 5) * i - Math.PI / 2;
    const x = 256 + Math.cos(ang) * r;
    const y = 246 + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  return c.toDataURL('image/png');
}

export default function App() {
  const [hw, setHw] = useState<HardwareProfile | null>(null);
  const [engine360, setEngine360] = useState<Engine360Health | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('statue360');

  // 360° Real Engine settings
  const [engineChoice, setEngineChoice] = useState<Engine360Choice>('auto');
  const [res360, setRes360] = useState<number>(256);
  const [steps360, setSteps360] = useState<number>(25);
  const [removeBg360, setRemoveBg360] = useState<boolean>(true);
  const [height360Mm, setHeight360Mm] = useState<number>(120);
  const raw360GeomRef = useRef<THREE.BufferGeometry | null>(null);

  // 2.5D Relief settings
  const [settings, setSettings] = useState<ForgeSettings>(INITIAL_SETTINGS);
  const [unlockMaxRes, setUnlockMaxRes] = useState(false);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [imageName, setImageName] = useState<string>('modelo_3d');
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [depthData, setDepthData] = useState<DepthData | null>(null);
  const [depthPreviewUrl, setDepthPreviewUrl] = useState<string | null>(null);

  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [stats, setStats] = useState<BuiltMeshStats | null>(null);
  const [materialMode, setMaterialMode] = useState<PreviewMaterialMode>('resin');

  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string>('Pronto para gerar 3D localmente');
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [activeBackend, setActiveBackend] = useState<'webgpu' | 'wasm' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTutorial, setShowTutorial] = useState<boolean>(() => {
    try {
      return localStorage.getItem('resinforge3d_v2_seen_tutorial') !== '1';
    } catch {
      return true;
    }
  });

  const closeTutorial = () => {
    setShowTutorial(false);
    try {
      localStorage.setItem('resinforge3d_v2_seen_tutorial', '1');
    } catch {
      // ignore
    }
  };

  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1. Detect browser hardware + poll local 360° Python engine
  useEffect(() => {
    detectHardwareProfile().then((profile) => {
      setHw(profile);
      setSettings((prev) => ({
        ...prev,
        resolution: profile.recommendedResolution,
      }));
    });

    let alive = true;
    const poll = async () => {
      const h = await checkEngine360Health();
      if (!alive) return;
      setEngine360(h);
      if (h && h.busy && h.stageMessage) {
        setStatusText(h.stageMessage);
      }
    };
    poll();
    const timer = setInterval(poll, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  // 2. Setup WebGPU/WASM Depth Worker (for instant Relief/Lithophane tab)
  useEffect(() => {
    const worker = new Worker(new URL('./engine/depthWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg.type === 'status') {
        setStatusText(msg.message);
      } else if (msg.type === 'progress') {
        if (typeof msg.progress === 'number') {
          setDownloadPct(Math.round(msg.progress));
          setStatusText(`Baixando IA de relevo (cache local): ${Math.round(msg.progress)}%`);
        }
      } else if (msg.type === 'result') {
        setDownloadPct(null);
        setActiveBackend(msg.activeDevice);
        const dd: DepthData = {
          width: msg.width,
          height: msg.height,
          depth: msg.depth,
        };
        setDepthData(dd);
        const c = document.createElement('canvas');
        c.width = dd.width;
        c.height = dd.height;
        const ctx = c.getContext('2d')!;
        const imgData = ctx.createImageData(dd.width, dd.height);
        for (let i = 0; i < dd.width * dd.height; i++) {
          const v = Math.round(dd.depth[i] * 255);
          imgData.data[i * 4] = v;
          imgData.data[i * 4 + 1] = v;
          imgData.data[i * 4 + 2] = v;
          imgData.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
        setDepthPreviewUrl(c.toDataURL('image/png'));
        setBusy(false);
      } else if (msg.type === 'error') {
        setDownloadPct(null);
        setBusy(false);
        setErrorMsg(msg.error || 'Erro ao executar IA de relevo no navegador.');
        setStatusText('Erro na geração');
      }
    };

    return () => worker.terminate();
  }, []);

  // 3. Rebuild 2.5D relief mesh when in relief tab
  useEffect(() => {
    if (activeTab !== 'relief' || !loadedImg || !depthData) return;
    const timer = setTimeout(() => {
      try {
        const built = buildWatertightMesh(loadedImg, depthData, settings);
        setGeometry((prev) => {
          prev?.dispose();
          return built.geometry;
        });
        setStats(built.stats);
        setStatusText(
          `Relevo pronto (${activeBackend ? activeBackend.toUpperCase() : 'Local'}) — ${built.stats.triangles.toLocaleString('pt-BR')} triângulos`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [activeTab, loadedImg, depthData, settings, activeBackend]);

  // 4. Live rescale of 360° mesh when height slider changes
  useEffect(() => {
    if (activeTab !== 'statue360' || !raw360GeomRef.current) return;
    const scaled = rescaleGeometryHeight(raw360GeomRef.current, height360Mm);
    setGeometry((prev) => {
      prev?.dispose();
      return scaled.geometry;
    });
    setStats(scaled.stats);
  }, [height360Mm, activeTab]);

  const runReliefInference = (url: string, img: HTMLImageElement) => {
    if (!workerRef.current || !hw) return;
    setErrorMsg(null);
    setBusy(true);
    setDownloadPct(null);
    setLoadedImg(img);
    setDepthData(null);
    const id = ++reqIdRef.current;
    workerRef.current.postMessage({
      type: 'estimate',
      id,
      imageUrl: url,
      device: hw.recommendedDevice,
      dtype: hw.recommendedDtype,
    });
  };

  const runReal360Generation = async (blobOverride?: Blob) => {
    const blob = blobOverride || imageBlob;
    if (!blob) return;
    if (!engine360?.online) {
      setErrorMsg(
        'O Motor 360° Local não está rodando. Abra o ResinForge 3D pelo ícone da Área de Trabalho (ou use a aba Relevo/Medalhão).'
      );
      return;
    }
    setErrorMsg(null);
    setBusy(true);
    setDownloadPct(null);
    setStatusText('Gerando modelo 360° real na sua placa de vídeo (na 1ª vez baixa a IA)...');

    try {
      const res = await generateModel360(blob, {
        engine: engineChoice,
        resolution: res360,
        steps: steps360,
        removeBg: removeBg360,
        heightMm: height360Mm,
      });
      raw360GeomRef.current?.dispose();
      raw360GeomRef.current = res.geometry.clone();
      setGeometry((prev) => {
        prev?.dispose();
        return res.geometry;
      });
      setStats(res.stats);
      const label = res.engineUsed === 'hunyuan_mini' ? 'Hunyuan3D-2-mini' : 'TripoSR';
      setStatusText(
        `360° Real pronto (${label} em ${res.elapsedSec.toFixed(1)}s) — ${res.stats.triangles.toLocaleString('pt-BR')} triângulos`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setStatusText('Erro na geração 360°');
    } finally {
      setBusy(false);
    }
  };

  const handleImageFile = (file: File) => {
    const base = file.name.replace(/\.[^.]+$/, '') || 'modelo_3d';
    setImageName(base);
    setImageBlob(file);
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setLoadedImg(img);
      if (activeTab === 'relief') {
        runReliefInference(url, img);
      } else if (engine360?.online) {
        runReal360Generation(file);
      }
    };
    img.src = url;
  };

  const handleDemo = async () => {
    const url = createDemoEmblemDataUrl();
    setImageName('brasao_demo');
    setImageUrl(url);
    const blob = await (await fetch(url)).blob();
    setImageBlob(blob);
    const img = new Image();
    img.onload = () => {
      setLoadedImg(img);
      if (activeTab === 'statue360' && engine360?.online) {
        runReal360Generation(blob);
      } else {
        setActiveTab('relief');
        runReliefInference(url, img);
      }
    };
    img.src = url;
  };

  const maxAllowedRes = unlockMaxRes ? 512 : hw?.maxSafeResolution ?? 256;

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0b0e14] text-slate-100">
      {/* Top Bar */}
      <header className="h-14 shrink-0 border-b border-slate-800/90 bg-slate-950/90 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Box className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white">ResinForge 3D</h1>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                v2.0 • 360° Local
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Estátuas 360° reais + Alto-Relevo rodando 100% no seu PC
            </p>
          </div>
        </div>

        {/* Live Engine / Hardware Badge */}
        <div className="hidden md:flex items-center gap-2.5 rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs">
          <ShieldCheck
            className={`w-4 h-4 shrink-0 ${engine360?.online ? 'text-emerald-400' : 'text-amber-400'}`}
          />
          <div className="leading-tight">
            {engine360?.online ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-300">Motor 360° Real Ativo</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                    {engine360.device === 'cuda'
                      ? `GPU ${(engine360.vramMB / 1024).toFixed(1)} GB`
                      : 'Modo CPU Seguro'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 max-w-[300px] truncate" title={engine360.gpuName}>
                  {engine360.gpuName} • Padrão:{' '}
                  {engine360.recommendedEngine === 'hunyuan_mini' ? 'Hunyuan3D-2-mini' : 'TripoSR'}
                </p>
              </>
            ) : hw ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-100">{hw.tierLabel}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    {hw.cpuCores} threads
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 max-w-[300px] truncate">{hw.gpuName}</p>
              </>
            ) : null}
          </div>
        </div>

        {/* Export & Help Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowTutorial(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition cursor-pointer"
            title="Abrir Guia Passo a Passo"
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Como Usar</span>
          </button>
          <button
            disabled={!geometry || busy}
            onClick={() => geometry && exportSTL(geometry, imageName)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            STL (Resina)
          </button>
          <button
            disabled={!geometry || busy}
            onClick={() => geometry && exportOBJ(geometry, imageName)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            OBJ
          </button>
          <button
            disabled={!geometry || busy}
            onClick={() => geometry && exportGLB(geometry, imageName, materialMode === 'color')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            GLB
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Control Panel */}
        <aside className="w-80 shrink-0 border-r border-slate-800/90 bg-slate-950/75 overflow-y-auto p-4 flex flex-col gap-4">
          {/* Primary Mode Switcher: 360° Real vs Relief */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              onClick={() => setActiveTab('statue360')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'statue360'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Orbit className="w-3.5 h-3.5" />
              Estátua 360°
            </button>
            <button
              onClick={() => setActiveTab('relief')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'relief'
                  ? 'bg-cyan-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Relevo / Placa
            </button>
          </div>

          {/* Upload Box */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <ImagePlus className="w-3.5 h-3.5 text-emerald-400" />
                1. Imagem de Entrada
              </span>
              <button
                onClick={handleDemo}
                disabled={busy}
                className="text-[11px] text-emerald-400 hover:text-emerald-300 underline underline-offset-2 disabled:opacity-40 cursor-pointer"
              >
                Testar Demo
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImageFile(f);
              }}
            />

            <div
              onClick={() => !busy && fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f && !busy) handleImageFile(f);
              }}
              className="group relative rounded-xl border border-dashed border-slate-700 hover:border-emerald-500/60 bg-slate-900/60 p-3 text-center cursor-pointer transition"
            >
              {imageUrl ? (
                <div className={activeTab === 'relief' ? 'grid grid-cols-2 gap-2' : 'flex justify-center'}>
                  <div className="relative w-32 h-32 rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
                    <img src={imageUrl} alt="Entrada" className="w-full h-full object-contain" />
                    <span className="absolute bottom-1 left-1 text-[9px] px-1.5 py-0.5 rounded bg-black/70 text-slate-200">
                      Original
                    </span>
                  </div>
                  {activeTab === 'relief' && (
                    <div className="relative w-32 h-32 rounded-lg overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                      {depthPreviewUrl ? (
                        <img src={depthPreviewUrl} alt="Profundidade" className="w-full h-full object-contain" />
                      ) : (
                        <RefreshCw className={`w-5 h-5 text-emerald-400 ${busy ? 'animate-spin' : ''}`} />
                      )}
                      <span className="absolute bottom-1 left-1 text-[9px] px-1.5 py-0.5 rounded bg-black/70 text-emerald-300">
                        Profundidade IA
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-5">
                  <ImagePlus className="w-7 h-7 text-slate-500 group-hover:text-emerald-400 mx-auto mb-2 transition" />
                  <p className="text-xs font-medium text-slate-300">Clique ou arraste uma imagem</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Fundo branco/limpo dá o melhor 3D</p>
                </div>
              )}
            </div>
          </div>

          {/* Progress / Status Box */}
          <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <Sparkles className={`w-3.5 h-3.5 text-emerald-400 shrink-0 ${busy ? 'animate-pulse' : ''}`} />
              <span className="leading-snug">{statusText}</span>
            </div>
            {downloadPct !== null && (
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200"
                  style={{ width: `${downloadPct}%` }}
                />
              </div>
            )}
            {errorMsg && (
              <p className="mt-2 text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">
                {errorMsg}
              </p>
            )}
          </div>

          {/* TAB 1: REAL 360° STATUE ENGINE */}
          {activeTab === 'statue360' && (
            <div className="space-y-3">
              {!engine360?.online && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-[11px] text-amber-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Motor 360° Local iniciando ou offline
                  </div>
                  <p className="text-amber-200/80 leading-relaxed">
                    Se você acabou de abrir o app, aguarde alguns segundos. Para gerar estátuas 360° reais com costas, abra sempre pelo ícone <strong>ResinForge 3D</strong> instalado no seu PC.
                  </p>
                </div>
              )}

              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-2">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  2. Motor IA 360° Real
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      ['auto', 'Automático (Ideal pro seu PC)', 'Escolhe o melhor modelo para sua placa de vídeo'],
                      ['hunyuan_mini', 'Hunyuan3D-2-mini (Alta Qualidade)', 'Melhor anatomia e costas — pede GPU 6 GB+ (ex: GTX 1060 6GB)'],
                      ['triposr', 'TripoSR (Rápido / Leve)', 'Gera em 15–30s em GPU 4GB+ ou roda na CPU'],
                    ] as [Engine360Choice, string, string][]
                  ).map(([id, title, sub]) => {
                    const unavailable =
                      id !== 'auto' &&
                      engine360?.online &&
                      engine360.availableEngines.length > 0 &&
                      !engine360.availableEngines.includes(id);
                    return (
                      <button
                        key={id}
                        disabled={Boolean(unavailable)}
                        onClick={() => setEngineChoice(id)}
                        className={`text-left rounded-xl p-2.5 border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          engineChoice === id
                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                            : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-semibold">{title}</div>
                        <div className="text-[10px] text-slate-400">{sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                  3. Qualidade e Tamanho
                </span>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Resolução da Malha 360°</span>
                    <span className="font-mono text-emerald-400">{res360}</span>
                  </div>
                  <input
                    type="range"
                    min={128}
                    max={320}
                    step={64}
                    value={res360}
                    onChange={(e) => setRes360(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Passos de Detalhe (Hunyuan)</span>
                    <span className="font-mono text-slate-200">{steps360}</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={35}
                    step={5}
                    value={steps360}
                    onChange={(e) => setSteps360(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Altura Física (STL)</span>
                    <span className="font-mono text-slate-200">{height360Mm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={220}
                    step={5}
                    value={height360Mm}
                    onChange={(e) => setHeight360Mm(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <label className="flex items-center justify-between rounded-xl bg-slate-900/60 border border-slate-800 p-2.5 text-xs cursor-pointer">
                  <span className="text-slate-300">Remover fundo automaticamente</span>
                  <input
                    type="checkbox"
                    checked={removeBg360}
                    onChange={(e) => setRemoveBg360(e.target.checked)}
                    className="accent-emerald-500"
                  />
                </label>

                <button
                  disabled={!imageBlob || busy || !engine360?.online}
                  onClick={() => runReal360Generation()}
                  className="w-full py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500 to-cyan-400 hover:from-emerald-400 hover:to-cyan-300 text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  {busy ? 'Gerando 3D 360°...' : 'Gerar Modelo 3D 360° Real'}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: INSTANT 2.5D RELIEF / MEDALLION / LITHOPHANE */}
          {activeTab === 'relief' && (
            <>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-2">
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  2. Tipo de Relevo
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['double_3d', 'Dupla-Face', 'Pingente / token'],
                      ['bas_relief', 'Alto-Relevo', 'Medalhão / placa'],
                      ['lithophane', 'Litofania', 'Retroiluminada'],
                      ['textured_relief', 'Relevo PBR', 'Colorido (GLB)'],
                    ] as [GenerationMode, string, string][]
                  ).map(([m, title, sub]) => (
                    <button
                      key={m}
                      onClick={() => {
                        setSettings((s) => ({ ...s, mode: m }));
                        if (m === 'textured_relief') setMaterialMode('color');
                        else setMaterialMode('resin');
                      }}
                      className={`text-left rounded-xl p-2 border transition cursor-pointer ${
                        settings.mode === m
                          ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-200'
                          : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-semibold">{title}</div>
                      <div className="text-[10px] text-slate-400">{sub}</div>
                    </button>
                  ))}
                </div>

                {settings.mode === 'bas_relief' && (
                  <div className="mt-2 flex gap-1.5">
                    {(
                      [
                        ['silhouette', 'Silhueta'],
                        ['round', 'Medalhão'],
                        ['square', 'Placa'],
                      ] as [BaseShape, string][]
                    ).map(([shape, label]) => (
                      <button
                        key={shape}
                        onClick={() => setSettings((s) => ({ ...s, baseShape: shape }))}
                        className={`flex-1 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                          settings.baseShape === shape
                            ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                  3. Parâmetros do Relevo
                </span>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Resolução da Malha</span>
                    <span className="font-mono text-cyan-400">{settings.resolution} px</span>
                  </div>
                  <input
                    type="range"
                    min={96}
                    max={maxAllowedRes}
                    step={16}
                    value={Math.min(settings.resolution, maxAllowedRes)}
                    onChange={(e) => setSettings((s) => ({ ...s, resolution: Number(e.target.value) }))}
                    className="w-full accent-cyan-500"
                  />
                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5">
                    <span>Limite seguro: {hw?.maxSafeResolution ?? 256}px</span>
                    <button
                      onClick={() => setUnlockMaxRes((v) => !v)}
                      className="text-amber-400/90 hover:text-amber-300 underline cursor-pointer"
                    >
                      {unlockMaxRes ? 'Reativar trava' : 'Destravar'}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Altura Física</span>
                    <span className="font-mono text-slate-200">{settings.heightMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={220}
                    step={5}
                    value={settings.heightMm}
                    onChange={(e) => setSettings((s) => ({ ...s, heightMm: Number(e.target.value) }))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Profundidade do Relevo</span>
                    <span className="font-mono text-slate-200">{settings.depthMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={45}
                    step={1}
                    value={settings.depthMm}
                    onChange={(e) => setSettings((s) => ({ ...s, depthMm: Number(e.target.value) }))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Suavização</span>
                    <span className="font-mono text-slate-200">{settings.smoothPasses}×</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={1}
                    value={settings.smoothPasses}
                    onChange={(e) => setSettings((s) => ({ ...s, smoothPasses: Number(e.target.value) }))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                {loadedImg && !depthData && !busy && (
                  <button
                    onClick={() => imageUrl && runReliefInference(imageUrl, loadedImg)}
                    className="w-full py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition cursor-pointer"
                  >
                    Gerar Relevo desta Imagem
                  </button>
                )}
              </div>
            </>
          )}

          {/* Hardware Diagnostics Footer */}
          {hw && (
            <div className="mt-auto rounded-xl bg-slate-900/70 border border-slate-800 p-3 text-[11px] text-slate-400 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                Diagnóstico Automático
              </div>
              <p className="leading-relaxed">
                {engine360?.online
                  ? `Motor 360° calibrado para ${engine360.gpuName} (${engine360.device.toUpperCase()}).`
                  : hw.summary}
              </p>
            </div>
          )}
        </aside>

        {/* Center 3D Studio Viewport */}
        <Viewport3D
          geometry={geometry}
          stats={stats}
          materialMode={materialMode}
          onChangeMaterial={setMaterialMode}
        />
      </div>

      <TutorialModal open={showTutorial} onClose={closeTutorial} onTryDemo={handleDemo} />
    </div>
  );
}
