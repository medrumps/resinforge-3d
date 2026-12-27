export type HardwareTier = 'ultra' | 'balanced' | 'safe';

export interface HardwareProfile {
  tier: HardwareTier;
  tierLabel: string;
  tierColor: string;
  gpuName: string;
  hasWebGPU: boolean;
  hasF16: boolean;
  maxBufferMB: number;
  cpuCores: number;
  ramGB: number | null;
  recommendedDevice: 'webgpu' | 'wasm';
  recommendedDtype: 'fp16' | 'q8';
  recommendedResolution: number;
  maxSafeResolution: number;
  summary: string;
}

function detectWebGLRenderer(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'GPU Desconhecida (sem WebGL)';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const renderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (renderer) return String(renderer);
    }
    return String(gl.getParameter(gl.RENDERER) || 'GPU Padrão');
  } catch {
    return 'GPU Padrão';
  }
}

export async function detectHardwareProfile(): Promise<HardwareProfile> {
  const cpuCores = navigator.hardwareConcurrency || 4;
  const ramGB = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null;
  const webglName = detectWebGLRenderer();

  let hasWebGPU = false;
  let hasF16 = false;
  let maxBufferMB = 0;
  let gpuName = webglName;

  try {
    const navGpu = (navigator as unknown as {
      gpu?: {
        requestAdapter: (opts?: { powerPreference?: string }) => Promise<{
          features?: Set<string>;
          limits?: { maxBufferSize?: number };
          info?: { description?: string; vendor?: string; architecture?: string };
        } | null>;
      };
    }).gpu;

    if (navGpu) {
      const adapter = await navGpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        hasWebGPU = true;
        hasF16 = Boolean(adapter.features?.has('shader-f16'));
        maxBufferMB = Math.round(((adapter.limits?.maxBufferSize || 256 * 1024 * 1024) / (1024 * 1024)));
        const desc = adapter.info?.description || adapter.info?.vendor || '';
        if (desc && desc.trim().length > 2) {
          gpuName = desc.trim();
        }
      }
    }
  } catch {
    hasWebGPU = false;
  }

  const isDedicatedHint = /nvidia|rtx|gtx|radeon rx|arc a|apple m[2-4]/i.test(gpuName);
  const isWeakHint = /swiftshader|llvmpipe|microsoft basic|intel\(r\) uhd|hd graphics/i.test(gpuName);

  let tier: HardwareTier = 'safe';
  if (hasWebGPU && isDedicatedHint && maxBufferMB >= 1024 && (ramGB === null || ramGB >= 8)) {
    tier = 'ultra';
  } else if (hasWebGPU && !isWeakHint && maxBufferMB >= 256) {
    tier = 'balanced';
  } else {
    tier = 'safe';
  }

  if (tier === 'ultra') {
    return {
      tier,
      tierLabel: 'Alto Desempenho (WebGPU)',
      tierColor: 'emerald',
      gpuName,
      hasWebGPU,
      hasF16,
      maxBufferMB,
      cpuCores,
      ramGB,
      recommendedDevice: 'webgpu',
      recommendedDtype: hasF16 ? 'fp16' : 'q8',
      recommendedResolution: 320,
      maxSafeResolution: 480,
      summary: 'GPU dedicada detectada com WebGPU ativo. Processamento rápido em alta resolução diretamente na sua placa de vídeo.',
    };
  }

  if (tier === 'balanced') {
    return {
      tier,
      tierLabel: 'Equilibrado (WebGPU Seguro)',
      tierColor: 'amber',
      gpuName,
      hasWebGPU,
      hasF16,
      maxBufferMB,
      cpuCores,
      ramGB,
      recommendedDevice: 'webgpu',
      recommendedDtype: 'q8',
      recommendedResolution: 224,
      maxSafeResolution: 320,
      summary: 'GPU intermediária/integrada com WebGPU. Resolução calibrada automaticamente para manter memória e temperatura seguras.',
    };
  }

  return {
    tier: 'safe',
    tierLabel: 'Modo Seguro (CPU WebAssembly)',
    tierColor: 'sky',
    gpuName,
    hasWebGPU,
    hasF16,
    maxBufferMB,
    cpuCores,
    ramGB,
    recommendedDevice: 'wasm',
    recommendedDtype: 'q8',
    recommendedResolution: 160,
    maxSafeResolution: 224,
    summary: 'Modo leve via WebAssembly (CPU). Protege máquinas mais simples contra travamentos mantendo qualidade limpa para impressão 3D.',
  };
}
