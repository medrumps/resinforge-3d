"""
ResinForge 3D v2.0 — Motor Local 360° Real (Hunyuan3D-2-mini + TripoSR)
Compativel com GTX 1060 (Pascal 6GB/3GB), RTX e CPU-only, sem compilador C++.
"""

import gc
import io
import json
import os
import sys
import threading
import time
import traceback
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
VENDOR_DIR = BASE_DIR / "vendor"
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))
if VENDOR_DIR.exists() and str(VENDOR_DIR) not in sys.path:
    sys.path.insert(0, str(VENDOR_DIR))

import numpy as np
import torch
import trimesh
from PIL import Image

PORT = int(os.environ.get("RESINFORGE_360_PORT", "5179"))

STATE = {
    "busy": False,
    "stage_message": "Pronto",
    "lock": threading.Lock(),
    "triposr_model": None,
    "hunyuan_pipe": None,
}


def detect_hardware():
    has_cuda = torch.cuda.is_available()
    gpu_name = "CPU (Sem GPU NVIDIA CUDA)"
    vram_mb = 0
    device = "cpu"

    if has_cuda:
        try:
            props = torch.cuda.get_device_properties(0)
            gpu_name = props.name
            vram_mb = int(props.total_memory / (1024 * 1024))
            # Use GPU if at least ~3.5 GB VRAM (GTX 1060 3GB has ~3072 MB -> safer on CPU for 360°)
            if vram_mb >= 3500:
                device = "cuda"
        except Exception:
            device = "cpu"

    available = []
    if (VENDOR_DIR / "hy3dgen").exists() and device == "cuda" and vram_mb >= 5500:
        available.append("hunyuan_mini")
    if (VENDOR_DIR / "tsr").exists():
        available.append("triposr")

    recommended = "hunyuan_mini" if "hunyuan_mini" in available else "triposr"
    return {
        "gpu_name": gpu_name,
        "vram_mb": vram_mb,
        "device": device,
        "recommended_engine": recommended,
        "available_engines": available,
    }


HW = detect_hardware()


def set_stage(msg: str):
    STATE["stage_message"] = msg
    print(f"[Engine360] {msg}", flush=True)


def remove_background_clean(img: Image.Image) -> Image.Image:
    # Already has meaningful transparency?
    if img.mode == "RGBA":
        alpha = np.array(img.split()[-1])
        if (alpha < 128).mean() > 0.03:
            return img

    try:
        from rembg import remove as rembg_remove
        set_stage("Recortando fundo com IA (rembg)...")
        out = rembg_remove(img.convert("RGB"))
        return out.convert("RGBA")
    except Exception:
        # Clean fallback: flood-fill border white/uniform background
        rgb = img.convert("RGB")
        arr = np.array(rgb, dtype=np.float32)
        corners = np.array([arr[0, 0], arr[0, -1], arr[-1, 0], arr[-1, -1]])
        bg = corners.mean(axis=0)
        dist = np.linalg.norm(arr - bg, axis=-1)
        alpha = np.where(dist > 28.0, 255, 0).astype(np.uint8)
        rgba = np.dstack([arr.astype(np.uint8), alpha])
        return Image.fromarray(rgba, "RGBA")


def center_crop_rgba(img_rgba: Image.Image, target_size: int = 512, ratio: float = 0.85) -> Image.Image:
    alpha = np.array(img_rgba.split()[-1])
    ys, xs = np.where(alpha > 32)
    if len(xs) > 0 and len(ys) > 0:
        x0, x1 = int(xs.min()), int(xs.max())
        y0, y1 = int(ys.min()), int(ys.max())
        crop = img_rgba.crop((x0, y0, x1 + 1, y1 + 1))
    else:
        crop = img_rgba

    w, h = crop.size
    side = int(max(w, h) / ratio)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(crop, ((side - w) // 2, (side - h) // 2), crop)
    return canvas.resize((target_size, target_size), Image.LANCZOS)


def run_triposr(img_rgba: Image.Image, resolution: int) -> trimesh.Trimesh:
    from tsr.system import TSR

    device = HW["device"]
    if STATE["triposr_model"] is None:
        set_stage("Carregando TripoSR (na 1a vez baixa ~1.6 GB e fica salvo)...")
        model = TSR.from_pretrained(
            "stabilityai/TripoSR",
            config_name="config.yaml",
            weight_name="model.ckpt",
        )
        model.renderer.set_chunk_size(4096 if device == "cuda" else 2048)
        model.to(device)
        STATE["triposr_model"] = model

    model = STATE["triposr_model"]
    # Composite on neutral gray background as expected by TripoSR
    fg = center_crop_rgba(img_rgba, 512, 0.85)
    bg = Image.new("RGBA", fg.size, (127, 127, 127, 255))
    comp = Image.alpha_composite(bg, fg).convert("RGB")

    set_stage(f"Gerando volume 360° no TripoSR ({device.upper()})...")
    with torch.no_grad():
        scene_codes = model([comp], device=device)
        set_stage(f"Extraindo malha 3D (res={resolution})...")
        meshes = model.extract_mesh(scene_codes, has_vertex_color=True, resolution=resolution)
    mesh = meshes[0]
    # Rotate TripoSR output to standard Y-up front-facing
    rot = trimesh.transformations.rotation_matrix(np.radians(-90), [1, 0, 0])
    mesh.apply_transform(rot)
    return mesh


def run_hunyuan_mini(img_rgba: Image.Image, resolution: int, steps: int) -> trimesh.Trimesh:
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

    device = HW["device"]
    if STATE["hunyuan_pipe"] is None:
        set_stage("Carregando Hunyuan3D-2-mini-Turbo (na 1a vez baixa os pesos e fica salvo)...")
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            "tencent/Hunyuan3D-2mini",
            subfolder="hunyuan3d-dit-v2-mini-turbo",
            use_safetensors=True,
            device=device,
        )
        if device == "cuda":
            try:
                pipe.enable_flashvdm()
            except Exception:
                pass
        STATE["hunyuan_pipe"] = pipe

    pipe = STATE["hunyuan_pipe"]
    fg = center_crop_rgba(img_rgba, 512, 0.88)

    # Cap octree safely for 6GB GTX 1060
    octree = min(resolution, 256 if HW["vram_mb"] < 7500 else 320)
    set_stage(f"Esculpindo modelo 360° no Hunyuan3D-2-mini ({steps} passos, octree {octree})...")
    with torch.no_grad():
        mesh = pipe(
            image=fg,
            num_inference_steps=max(8, min(steps, 35)),
            octree_resolution=octree,
            num_chunks=8000 if HW["vram_mb"] < 7500 else 20000,
            generator=torch.manual_seed(42),
            output_type="trimesh",
        )[0]
    return mesh


def parse_multipart(headers, body: bytes):
    content_type = headers.get("Content-Type", "")
    raw = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    msg = BytesParser(policy=email_policy).parsebytes(raw)
    fields = {}
    files = {}
    for part in msg.iter_parts():
        cd = part.get("Content-Disposition", "")
        if not cd:
            continue
        name = part.get_param("name", header="Content-Disposition")
        filename = part.get_param("filename", header="Content-Disposition")
        payload = part.get_payload(decode=True)
        if filename:
            files[name] = payload
        elif name:
            fields[name] = payload.decode("utf-8", errors="replace").strip()
    return fields, files


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # Keep console clean

    def _cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Expose-Headers", "X-ResinForge-Engine, X-ResinForge-Elapsed")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/health":
            payload = {
                "ok": True,
                "gpu_name": HW["gpu_name"],
                "vram_mb": HW["vram_mb"],
                "device": HW["device"],
                "recommended_engine": HW["recommended_engine"],
                "available_engines": HW["available_engines"],
                "busy": STATE["busy"],
                "stage_message": STATE["stage_message"],
            }
            data = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self._cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        self.send_response(404)
        self._cors_headers()
        self.end_headers()

    def do_POST(self):
        if self.path != "/api/generate360":
            self.send_response(404)
            self._cors_headers()
            self.end_headers()
            return

        if not STATE["lock"].acquire(blocking=False):
            err = json.dumps({"error": "Ja existe uma geracao 360 em andamento. Aguarde concluir."}).encode("utf-8")
            self.send_response(429)
            self._cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
            return

        STATE["busy"] = True
        t0 = time.time()
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length)
            fields, files = parse_multipart(self.headers, body)
            if "image" not in files:
                raise ValueError("Nenhuma imagem recebida.")

            engine = fields.get("engine", "auto")
            if engine == "auto":
                engine = HW["recommended_engine"]
            if engine not in HW["available_engines"]:
                if HW["available_engines"]:
                    engine = HW["available_engines"][0]
                else:
                    raise RuntimeError("Nenhum motor 360° instalado na pasta engine3d/vendor.")

            resolution = max(128, min(320, int(fields.get("resolution", "256"))))
            steps = max(8, min(35, int(fields.get("steps", "25"))))
            remove_bg = fields.get("remove_bg", "1") == "1"

            img = Image.open(io.BytesIO(files["image"]))
            if remove_bg:
                img_rgba = remove_background_clean(img)
            else:
                img_rgba = img.convert("RGBA")

            if engine == "hunyuan_mini":
                mesh = run_hunyuan_mini(img_rgba, resolution, steps)
            else:
                mesh = run_triposr(img_rgba, resolution)

            set_stage("Exportando malha 360° (.glb)...")
            glb_bytes = mesh.export(file_type="glb")
            elapsed = time.time() - t0
            set_stage(f"Concluido ({engine}) em {elapsed:.1f}s")

            self.send_response(200)
            self._cors_headers()
            self.send_header("Content-Type", "model/gltf-binary")
            self.send_header("X-ResinForge-Engine", engine)
            self.send_header("X-ResinForge-Elapsed", f"{elapsed:.2f}")
            self.send_header("Content-Length", str(len(glb_bytes)))
            self.end_headers()
            self.wfile.write(glb_bytes)
        except Exception as exc:
            traceback.print_exc()
            err = json.dumps({"error": str(exc)}).encode("utf-8")
            self.send_response(500)
            self._cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
        finally:
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            STATE["busy"] = False
            STATE["lock"].release()


if __name__ == "__main__":
    print("============================================================", flush=True)
    print(f"  ResinForge 3D — Motor 360° Real na porta {PORT}", flush=True)
    print(f"  Hardware: {HW['gpu_name']} ({HW['vram_mb']} MB) -> {HW['device'].upper()}", flush=True)
    print(f"  Motores disponiveis: {', '.join(HW['available_engines']) or 'nenhum'}", flush=True)
    print("============================================================", flush=True)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    srv.serve_forever()
