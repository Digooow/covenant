"""Converte um -ultra.glb de planta do Tripo (Draco + WebP) em OBJ + PNG para o Blender.

O Blender do Ubuntu vem sem a biblioteca do Draco, então o cartaz assado lê a malha por aqui.
Uso: python3 plant-glb-to-obj.py <entrada.glb> <saida-sem-extensao>
Precisa de DracoPy, numpy e Pillow (com WebP).
"""

import io
import json
import struct
import sys

import DracoPy
import numpy as np
from PIL import Image


def read_glb(path):
    data = open(path, 'rb').read()
    json_len = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + json_len])
    bin_at = 20 + json_len
    bin_len = struct.unpack('<I', data[bin_at:bin_at + 4])[0]
    return gltf, data[bin_at + 8:bin_at + 8 + bin_len]


def main(src, out):
    gltf, blob = read_glb(src)

    def view(index):
        bv = gltf['bufferViews'][index]
        start = bv.get('byteOffset', 0)
        return blob[start:start + bv['byteLength']]

    lines, offset = [], 0
    for mesh in gltf['meshes']:
        for prim in mesh['primitives']:
            draco = DracoPy.decode(view(prim['extensions']['KHR_draco_mesh_compression']['bufferView']))
            points = np.array(draco.points).reshape(-1, 3)
            faces = np.array(draco.faces).reshape(-1, 3) + 1 + offset
            uvs = np.array(draco.tex_coord).reshape(-1, 2)
            lines += [f'v {p[0]:.5f} {p[1]:.5f} {p[2]:.5f}' for p in points]
            lines += [f'vt {t[0]:.5f} {1 - t[1]:.5f}' for t in uvs]
            lines += ['f ' + ' '.join(f'{i}/{i}' for i in f) for f in faces]
            offset += len(points)
    open(f'{out}.obj', 'w').write('\n'.join(lines) + '\n')
    material = gltf['materials'][0]
    texture = gltf['textures'][material['pbrMetallicRoughness']['baseColorTexture']['index']]
    source = texture.get('extensions', {}).get('EXT_texture_webp', {}).get('source', texture.get('source'))
    Image.open(io.BytesIO(view(gltf['images'][source]['bufferView']))).convert('RGB').save(f'{out}.png')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
