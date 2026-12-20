"""Pré-processa uma camada de terreno PBR para o Covenant (offline).

1. Calcula a cavidade (visibilidade do céu) a partir do mapa de altura:
   raymarching em 8 direções com passos exponenciais (1, 2, 4, 8, 16, 32
   texels) e borda contínua (wrap), porque as texturas são sem emenda.
2. Grava a cavidade dentro da cor (albedo * cavidade) e empacota a camada
   em 2 imagens:
   - <nome>_cor.png   RGB = cor já escurecida nas frestas (sRGB), A = 255
   - <nome>_nar.png   RG = normal XY (convenção OpenGL), B = altura linear,
                      A = rugosidade linear

Uso (Python 3.10+, numpy e Pillow):
  python -I cavidade_empacotar.py --cor albedo.png --altura height.png \
      --normal normal_gl.png --rugosidade rough.png --nome cascalho \
      --saida saida/ --tamanho 1024

Não acessa a rede e não toca no jogo: só lê e grava arquivos locais.
"""
import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image

RAY_STEPS_TEXELS = (1, 2, 4, 8, 16, 32)
RAY_DIRECTIONS = 8
CHANNEL_MAX = 255.0
DEFAULT_SIZE = 1024
DEFAULT_RELIEF_TEXELS = 24.0
DEFAULT_STRENGTH = 0.85
DEFAULT_ROUGHNESS = 0.8
MODE_RGB = "RGB"
MODE_GREY = "L"
MODE_RGBA = "RGBA"


def load_channel(path, size, mode=MODE_GREY):
    image = Image.open(path).convert(mode)
    if image.size != (size, size):
        image = image.resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(image, dtype=np.float32) / CHANNEL_MAX


def ray_offsets():
    for index in range(RAY_DIRECTIONS):
        angle = 2.0 * math.pi * index / RAY_DIRECTIONS
        yield math.cos(angle), math.sin(angle)


def horizon_sine(height, direction, relief_texels):
    dx, dz = direction
    steepest = np.zeros_like(height)
    for step in RAY_STEPS_TEXELS:
        shift = (round(dz * step), round(dx * step))
        neighbour = np.roll(height, shift=shift, axis=(0, 1))
        rise = (neighbour - height) * relief_texels
        steepest = np.maximum(steepest, rise / step)
    return steepest / np.sqrt(1.0 + steepest * steepest)


def sky_visibility(height, relief_texels):
    occlusion = np.zeros_like(height)
    for direction in ray_offsets():
        occlusion += horizon_sine(height, direction, relief_texels)
    return np.clip(1.0 - occlusion / RAY_DIRECTIONS, 0.0, 1.0)


def to_bytes(values):
    return np.clip(np.rint(values * CHANNEL_MAX), 0, CHANNEL_MAX).astype(np.uint8)


def pack_colour(albedo, visibility, strength):
    cavity = 1.0 - strength * (1.0 - visibility)
    rgb = albedo * cavity[..., None]
    alpha = np.ones_like(visibility)
    return np.dstack([to_bytes(rgb), to_bytes(alpha)])


def pack_surface(normal, height, roughness):
    return np.dstack([to_bytes(normal[..., 0]), to_bytes(normal[..., 1]),
                      to_bytes(height), to_bytes(roughness)])


def roughness_or_default(path, size):
    if path is None:
        return np.full((size, size), DEFAULT_ROUGHNESS, dtype=np.float32)
    return load_channel(path, size)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cor", required=True, type=Path)
    parser.add_argument("--altura", required=True, type=Path)
    parser.add_argument("--normal", required=True, type=Path)
    parser.add_argument("--rugosidade", type=Path, default=None)
    parser.add_argument("--nome", required=True)
    parser.add_argument("--saida", required=True, type=Path)
    parser.add_argument("--tamanho", type=int, default=DEFAULT_SIZE)
    parser.add_argument("--relevo-texels", type=float,
                        default=DEFAULT_RELIEF_TEXELS,
                        help="altura máxima do relevo em texels (contraste)")
    parser.add_argument("--forca", type=float, default=DEFAULT_STRENGTH,
                        help="0 = sem cavidade, 1 = cavidade total")
    return parser.parse_args()


def run(args):
    size = args.tamanho
    albedo = load_channel(args.cor, size, MODE_RGB)
    height = load_channel(args.altura, size)
    normal = load_channel(args.normal, size, MODE_RGB)
    roughness = roughness_or_default(args.rugosidade, size)
    visibility = sky_visibility(height, args.relevo_texels)
    args.saida.mkdir(parents=True, exist_ok=True)
    colour_path = args.saida / f"{args.nome}_cor.png"
    surface_path = args.saida / f"{args.nome}_nar.png"
    colour = pack_colour(albedo, visibility, args.forca)
    surface = pack_surface(normal, height, roughness)
    Image.fromarray(colour, MODE_RGBA).save(colour_path)
    Image.fromarray(surface, MODE_RGBA).save(surface_path)
    return {"cor": str(colour_path), "nar": str(surface_path),
            "cavidade_media": round(float(visibility.mean()), 3)}


if __name__ == "__main__":
    print(run(parse_args()))
