"""Casca fechada da árvore do Tripo para os LODs da web.

As folhas soltas do Tripo não se deixam reduzir (bordas de UV e lâminas finas).
Aqui a árvore vira uma grade de voxels: a superfície é marcada, fechada
(dilata, preenche, erode), suavizada e volta a ser malha por marching cubes.
Depois, tree-simplify.mjs reduz a casca e env_tree_tripo_bake.py pinta nela
a cor original do Tripo.

Uso (fora do Blender, com numpy, scipy, scikit-image e trimesh):
  python env_tree_tripo_shell.py <tripo.glb> <casca.glb> <divisoes> [fechamento]
Divisões por perfil: ultra 112, balanced 80, lite 56. Fechamento padrão: 2 voxels.
"""

import sys

import numpy as np
import trimesh
from scipy import ndimage
from skimage import measure

MIN_PART_SHARE = 0.002
SMOOTH_SIGMA = 0.8
TAUBIN_ITERATIONS = 6


def surface_grid(mesh, divisions, closing):
    points = np.vstack([mesh.vertices, mesh.triangles_center])
    low, high = points.min(0), points.max(0)
    voxel = (high - low).max() / divisions
    pad = closing + 2
    dims = np.ceil((high - low) / voxel).astype(int) + 2 * pad + 1
    grid = np.zeros(dims, bool)
    cells = np.floor((points - low) / voxel).astype(int) + pad
    grid[cells[:, 0], cells[:, 1], cells[:, 2]] = True
    return grid, low, voxel, pad


def close_solid(grid, closing):
    cross = ndimage.generate_binary_structure(3, 1)
    grid = ndimage.binary_dilation(grid, cross, iterations=closing)
    grid = ndimage.binary_fill_holes(grid)
    grid = ndimage.binary_erosion(grid, cross, iterations=closing)
    labels, count = ndimage.label(grid)
    if count <= 1:
        return grid
    sizes = ndimage.sum(grid, labels, range(1, count + 1))
    kept = [index + 1 for index, size in enumerate(sizes) if size > MIN_PART_SHARE * sizes.max()]
    return np.isin(labels, kept)


def shell_from(grid, low, voxel, pad):
    field = ndimage.gaussian_filter(grid.astype(np.float32), SMOOTH_SIGMA)
    vertices, faces, _, _ = measure.marching_cubes(field, 0.5)
    shell = trimesh.Trimesh((vertices - pad) * voxel + low, faces[:, ::-1], process=True)
    if shell.volume < 0:
        shell.invert()
    trimesh.smoothing.filter_taubin(shell, iterations=TAUBIN_ITERATIONS)
    return shell


def main(argv):
    source, target, divisions = argv[0], argv[1], int(argv[2])
    closing = int(argv[3]) if len(argv) > 3 else 2
    grid, low, voxel, pad = surface_grid(trimesh.load(source, force='mesh'), divisions, closing)
    shell = shell_from(close_solid(grid, closing), low, voxel, pad)
    shell.export(target)
    print('CASCA', len(shell.faces), 'triângulos, voxel', round(voxel, 4))


if __name__ == '__main__':
    main(sys.argv[1:])
