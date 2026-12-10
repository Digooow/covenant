---
trigger: model_decision
description: Aplique antes de gerar, otimizar ou integrar qualquer asset do mundo aberto (texturas de chão, árvores, plantas, rochas, props e construções), inclusive com IA de modelos 3D ou de imagem.
---

# Pipeline de assets do mundo

Fonte de verdade: [docs/30-guia-de-estilo-do-mundo.md](../../docs/30-guia-de-estilo-do-mundo.md) (direção "Pintado com Relevo", aprovada em 2026-12-10).

- **Créditos:** nunca gaste créditos de geração, texturização ou remalha sem o OK escrito do responsável para aquele lote (o que, ferramenta/modelo, quantidade, custo estimado).
- **Prévia:** toda peça tem prévia visual 2D aprovada pelo responsável antes de qualquer gasto (preferir o app do Gemini dele, sem custo; fal só com pedido explícito).
- **Tripo:** P1.0 (35 créditos) para tudo que é rígido; P2.0 só para o que dobra; número de gerações sempre 1; nunca Textura 8K; um objeto isolado por geração, fundo branco, sem base de terra. O Tripo não faz chão.
- **Variação:** milhares de plantas saem de poucos modelos base + tint, escala, rotação e vento por instância (`ThinInstances`), num raio de ~25–35 m.
- **Estilo:** forma estilizada e legível, cor pintada à mão, relevo leve; paleta ATLAS por bioma; sem contorno em props de cenário.
- **Orçamento:** props e rochas 300–1.500 triângulos (árvore 1.500 + LOD1 + impostor, tufo ≤ 200); textura máxima 512² em props e 1024² em terreno, atlas de kit e _trim sheets_.
- **Formato:** `.glb` com Draco; texturas `.ktx2` quando o carregamento KTX2 estiver ligado, WebP até lá; cada material em `_cor` + `_nar`.
- **Rochas:** triplanar com as camadas do chão (ignorar a UV da IA). **Props:** Smart UV + bake 512². Origem no centro da base.
- **Chão:** duas escalas + ruído macro; hex-tiling fora do padrão.
- **Entrada no jogo:** `blender-asset-qa`, `arte-portao-de-qualidade`, manifesto + `npm run assets:gate`, antes × depois a 1440×900 e 375×812.
