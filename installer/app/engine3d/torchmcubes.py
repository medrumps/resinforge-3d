"""
Drop-in pure-Python replacement for torchmcubes using scikit-image.
Eliminates the need for Visual Studio C++ Build Tools / nvcc on Windows.
"""
import numpy as np
import torch
from skimage.measure import marching_cubes as _sk_mc


def marching_cubes(volume, thresh: float = 0.0):
    if isinstance(volume, torch.Tensor):
        vol_np = volume.detach().float().cpu().numpy()
    else:
        vol_np = np.asarray(volume, dtype=np.float32)

    if vol_np.min() >= thresh or vol_np.max() <= thresh:
        thresh = float((vol_np.min() + vol_np.max()) * 0.5)

    verts, faces, _, _ = _sk_mc(vol_np, level=float(thresh))
    verts_t = torch.from_numpy(np.ascontiguousarray(verts, dtype=np.float32))
    faces_t = torch.from_numpy(np.ascontiguousarray(faces, dtype=np.int64))
    return verts_t, faces_t
