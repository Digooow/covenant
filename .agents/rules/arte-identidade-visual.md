---
trigger: model_decision
description: Aplique ao criar, alterar ou revisar qualquer visual do jogo (criaturas, personagens, itens, ícones, texturas, sprites, molduras, HUD, fontes, VFX) para preservar a identidade "Atlas Vivo Estilizado" e evitar estilos misturados.
---

# Identidade visual do jogo (Atlas Vivo Estilizado)

Antes de produzir ou aprovar qualquer visual do **Covenant**, carregue a skill `arte-direcao-atlas` e consulte `docs/direcao-de-arte/privado/` (privado — nunca citar em README/docs públicos, commits ou issues).

1. **Paleta única ATLAS** (`--game-*`): nenhuma cor nova, nada de `#000`/`#FFF`; sombra fria, luz quente alto-esquerda.
2. **Silhueta + Regra 3-3-3** e quinas chanfradas a 45°; contorno `#16121c`; linha de 2 px na tela; escala inteira.
3. **Fonte Única 3D:** sprite, retrato, ícone e moldura vêm do mesmo modelo/câmera/luz; IA só para conceito.
4. **UI isolada em `--game-*`:** material tátil (ferro, latão, couro, pergaminho); sem glassmorphism.
5. **Anti-IP:** nada derivado de franquias ou propriedade intelectual de terceiros; Teste do Estranho em toda criatura.
6. **Portão G0–G11** antes de integrar; manifesto e licença para todo asset.
7. **Não substituir nem simplificar** visual existente sem aprovação explícita (Regra Zero de UI).
