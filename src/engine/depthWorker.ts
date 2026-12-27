import { pipeline, RawImage, env } from '@huggingface/transformers';

// Allow remote model fetch from Hugging Face Hub and cache locally in browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let depthPipeline: any = null;
let loadedKey = '';

const MODEL_ID = 'onnx-community/depth-anything-v2-small';

interface WorkerRequest {
  type: 'estimate';
  id: number;
  imageUrl: string;
  device: 'webgpu' | 'wasm';
  dtype: 'fp16' | 'q8';
}

async function getPipeline(device: 'webgpu' | 'wasm', dtype: 'fp16' | 'q8') {
  const key = `${device}:${dtype}`;
  if (depthPipeline && loadedKey === key) {
    return { pipe: depthPipeline, activeDevice: device };
  }

  const progressCb = (info: { status?: string; file?: string; progress?: number }) => {
    self.postMessage({
      type: 'progress',
      status: info.status || 'loading',
      file: info.file || '',
      progress: typeof info.progress === 'number' ? info.progress : null,
    });
  };

  try {
    depthPipeline = await pipeline('depth-estimation', MODEL_ID, {
      device,
      dtype: device === 'webgpu' ? dtype : 'q8',
      progress_callback: progressCb,
    });
    loadedKey = key;
    return { pipe: depthPipeline, activeDevice: device };
  } catch (err) {
    if (device === 'webgpu') {
      self.postMessage({
        type: 'status',
        message: 'WebGPU indisponível para este modelo — ativando fallback seguro em WebAssembly (CPU)...',
      });
      depthPipeline = await pipeline('depth-estimation', MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: progressCb,
      });
      loadedKey = 'wasm:q8';
      return { pipe: depthPipeline, activeDevice: 'wasm' as const };
    }
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'estimate') return;

  try {
    self.postMessage({
      type: 'status',
      message: `Carregando modelo neural Depth Anything V2 (${msg.device.toUpperCase()})...`,
    });

    const { pipe, activeDevice } = await getPipeline(msg.device, msg.dtype);

    self.postMessage({
      type: 'status',
      message: `Estimando profundidade 3D na sua máquina (${activeDevice.toUpperCase()})...`,
    });

    const rawImg = await RawImage.fromURL(msg.imageUrl);
    const result = await pipe(rawImg);

    const depthImg: RawImage = result.depth;
    const width = depthImg.width;
    const height = depthImg.height;
    const rawData = depthImg.data; // Uint8ClampedArray or Uint8Array (1 channel grayscale)
    const channels = depthImg.channels || 1;

    const normalized = new Float32Array(width * height);
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < width * height; i++) {
      const v = rawData[i * channels];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const range = Math.max(1e-5, maxV - minV);
    for (let i = 0; i < width * height; i++) {
      normalized[i] = (rawData[i * channels] - minV) / range;
    }

    self.postMessage(
      {
        type: 'result',
        id: msg.id,
        width,
        height,
        depth: normalized,
        activeDevice,
      },
      [normalized.buffer] as unknown as StructuredSerializeOptions
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
