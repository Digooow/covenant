# Trechos de shader para o terreno (GLSL ES 3.00 e WGSL)

Trechos de referência para o `TerrainSplatPlugin` (`world-terrain-splat.material.ts`). Não são código pronto para colar: adapte aos nomes do plugin, aos uniforms por camada e aos limites de tamanho de arquivo do repositório (gere o GLSL por funções TypeScript pequenas, como o plugin já faz). Antes de usar, responda à regra de governança da `SKILL.md` §1.

Onde entra cada coisa no plugin:

| Trecho                                                            | Ponto de injeção do `StandardMaterial`                                                                   |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| funções (`hexTriangleGrid`, `hexHash`, `sampleHexLayer`, mistura) | `CUSTOM_FRAGMENT_DEFINITIONS`                                                                            |
| escolha das camadas, cor final em `baseColor.rgb`                 | `CUSTOM_FRAGMENT_UPDATE_DIFFUSE` (já usado hoje)                                                         |
| normal perturbada                                                 | no mesmo bloco, reatribuindo `normalW` (a variável já existe antes desse ponto e as luzes a leem depois) |
| deslocamento de vértice (só `ultra`, §4)                          | `CUSTOM_VERTEX_UPDATE_POSITION`                                                                          |

## 1. Grade triangular e hash

```glsl
const float HEX_SKEW = 0.57735027;   // 1 / sqrt(3)
const float HEX_STRETCH = 1.15470054; // 2 / sqrt(3)
const float HEX_DENSITY = 3.46410162; // 2 * sqrt(3): células por tile

void hexTriangleGrid(vec2 st, out vec3 weights, out ivec2 v1, out ivec2 v2, out ivec2 v3) {
  st *= HEX_DENSITY;
  vec2 skewed = vec2(st.x - HEX_SKEW * st.y, HEX_STRETCH * st.y);
  ivec2 base = ivec2(floor(skewed));
  vec3 f = vec3(fract(skewed), 0.0);
  f.z = 1.0 - f.x - f.y;
  float upper = step(0.0, -f.z);
  float flip = 2.0 * upper - 1.0;
  weights = vec3(-f.z * flip, upper - f.y * flip, upper - f.x * flip);
  v1 = base + ivec2(int(upper), int(upper));
  v2 = base + ivec2(int(upper), 1 - int(upper));
  v3 = base + ivec2(1 - int(upper), int(upper));
}

// centro do vértice da grade, de volta no espaço da UV (eixos (1, 0) e (0,5; sqrt(3)/2))
vec2 hexVertexCenter(ivec2 v) {
  return vec2(float(v.x) + 0.5 * float(v.y), 0.8660254 * float(v.y)) / HEX_DENSITY;
}

// hash inteiro (pcg2d): estável em fp32 mesmo longe da origem, ao contrário de fract(sin(x))
uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}

vec2 hexHash(ivec2 v) {
  return vec2(pcg2d(uvec2(v))) * (1.0 / 4294967295.0);
}
```

Sobre a emenda do mundo: no cliente as chaves de pedaço não são dobradas (o conteúdo é que se repete pela função periódica), então `vPositionW` é contínuo e o hash não cria costura. Se um dia entrar _rebase_ de origem (teleportar a câmera de volta para perto de 0 em viagens longas), o hash precisa usar a posição dobrada pelo tamanho do mapa, com um `tileMetres` que divida esse tamanho.

## 2. Amostra hex-tiled de uma camada

```glsl
struct LayerSample { vec3 color; vec4 nar; };

LayerSample sampleHexLayer(float layer, vec2 uv, vec2 dUVdx, vec2 dUVdy, float contrast) {
  vec3 bari; ivec2 v[3];
  hexTriangleGrid(uv, bari, v[0], v[1], v[2]);
  LayerSample taps[3];
  vec3 heights;
  for (int i = 0; i < 3; i++) {
    vec2 h = hexHash(v[i]);
    float angle = h.x * 6.2831853;
    mat2 r = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
    vec2 center = hexVertexCenter(v[i]);
    vec2 rotated = r * (uv - center) + center + h;        // gira em torno do próprio vértice
    vec2 gx = r * dUVdx;                                 // armadilha 1: derivadas giradas
    vec2 gy = r * dUVdy;
    taps[i].color = textureGrad(terrainColorLayers, vec3(rotated, layer), gx, gy).rgb;
    taps[i].nar = textureGrad(terrainNarLayers, vec3(rotated, layer), gx, gy);
    vec2 n = taps[i].nar.xy * 2.0 - 1.0;
    taps[i].nar.xy = transpose(r) * n;                   // armadilha 2: normal girada de volta
    heights[i] = taps[i].nar.z;
  }
  vec3 w = pow(bari, vec3(contrast)) * exp(6.0 * heights); // mistura por altura, sem fantasma
  w /= dot(w, vec3(1.0));
  LayerSample result;
  result.color = taps[0].color * w.x + taps[1].color * w.y + taps[2].color * w.z;
  result.nar = taps[0].nar * w.x + taps[1].nar * w.y + taps[2].nar * w.z;
  return result;
}
```

Regras:

- `uv` = `vPositionW.xz / tileMetres`. Calcule `dUVdx = dFdx(uv)` e `dUVdy = dFdy(uv)` **uma vez, fora do laço de camadas** e antes de qualquer `if`/`continue`. Derivada dentro de fluxo não uniforme é indefinida; com `textureGrad` a leitura em si pode ficar dentro do `if`.
- Observação sobre o código de hoje: `terrainPlanar` usa `texture()` (derivada implícita) dentro do laço com `continue`. Funciona na prática porque os pesos variam suave, mas é o mesmo risco; ao migrar para `textureGrad`, ele some.
- A normal resultante (`nar.xy`) está no espaço do plano XZ do mundo. Para combiná-la com a normal do relevo (`vNormalW`), use mistura _whiteout_: `normalize(vec3(n.x + N.x, N.y, n.y + N.z))` com `N = normalize(vNormalW)`. Confira o sinal do eixo Z com luz rasante (a cena do mundo é de mão esquerda).

## 3. Mistura entre camadas pela nota

```glsl
const float LAYER_HEIGHT_SHARE = 0.6;
const float LAYER_WINDOW = 0.15;

// notas[i] = peso do vértice + altura da camada * LAYER_HEIGHT_SHARE
// guarda só as camadas a até LAYER_WINDOW da maior nota e renormaliza
float layerBlend(float score, float top) {
  return max(score - (top - LAYER_WINDOW), 0.0);
}
```

Para não pagar as 13 camadas, faça em dois passos: (1) escolha as 2 ou 3 maiores **pelo peso do vértice** (sem ler textura); (2) só para elas, amostre e calcule a nota com a altura lida. No `lite`, use a altura de um mip alto (`textureLod` com nível 4 ou 5, uma leitura barata) em vez do hex-tiling.

## 4. Deslocamento de vértice com mip lock (só `ultra`, anel de detalhe)

```glsl
// espacamentoCelula em metros (0,04 no anel de detalhe), resolucao = lado da textura em px
float lockedMip(float cellSpacing, float textureSize, float tileMetres) {
  return log2(max(cellSpacing * textureSize / tileMetres, 1.0));
}
// no vertex shader: UMA leitura (canal B = altura; RG = normal na mesma leitura)
// float h = textureLod(terrainNarLayers, vec3(uv, layer), lockedMip(...)).b;
// positionUpdated.y += (h - 0.5) * MICRO_RELIEF_M;   // MICRO_RELIEF_M <= 0.05
```

No vertex shader não existe `dFdx`; por isso o mip vem do espaçamento da grade. Rode o mesmo hex-tiling do fragment com `textureLod` no lugar de `textureGrad`, senão a pedra do relevo e a pedra da cor ficam desalinhadas.

## 5. Equivalência WGSL (WebGPU)

| GLSL ES 3.00                              | WGSL                                                             |
| :---------------------------------------- | :--------------------------------------------------------------- |
| `uniform highp sampler2DArray t;`         | `var t: texture_2d_array<f32>;` + `var s: sampler;`              |
| `textureGrad(t, vec3(uv, layer), gx, gy)` | `textureSampleGrad(t, s, uv, i32(layer), gx, gy)`                |
| `textureLod(t, vec3(uv, layer), lod)`     | `textureSampleLevel(t, s, uv, i32(layer), lod)`                  |
| `dFdx` / `dFdy`                           | `dpdx` / `dpdy`                                                  |
| `fract`, `mod`                            | `fract`, `x - y * floor(x / y)` (o `%` do WGSL trunca para zero) |
| `transpose(r)`                            | `transpose(r)`                                                   |

No plugin, sobrescreva `isCompatible(shaderLanguage)` para aceitar `ShaderLanguage.WGSL` e devolva o código certo em `getCustomCode(shaderType, shaderLanguage)`. Teste os dois caminhos.
