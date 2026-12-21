---
name: arte-keyart-aaa
description: Use para gerar backgrounds de site, telas iniciais, capas e key arts cinematográficas AAA (alta fantasia mágica e luminosa 2026) do Covenant com identidade única, memória anti-padrões, banco de âncoras/elementos e auditoria do agente keyart-critic.
---

# Trilha A — Key Art, Site e Tela Inicial AAA (Covenant)

Use esta skill para **backgrounds de site, tela inicial, capas, banners e key art promocional/conceitual** de calibre AAA em **Alta Fantasia Cinematográfica Mágica & Luminosa (2026)**.
Para assets *in-game* (3D, sprites, ícones, UI `--game-*`), roteie para `arte-direcao-atlas` + `arte-prompts-ia`.

---

## 1. Regra de Velocidade (Zero Burocracia)

- Ao gerar Key Art ou Background AAA, vá **direto para geração + auditoria visual**.
- **PROIBIDO** ler múltiplos documentos, código do app ou guias longos antes de gerar. Leia apenas:
  - `docs/direcao-de-arte/privado/ancoras-aaa/CATALOGO.md`
  - `docs/direcao-de-arte/privado/biblioteca-elementos/CATALOGO.md` (referências de cor `referencias-cor/` e blocos de elementos aprovados).

---

## 2. Identidade Visual Suprema do Covenant (Alta Fantasia Viva & Mágica)

Toda cena deve unir **escala cinematográfica AAA** com **vida, cor mágica e arquitetura monumental habitada**:

1. **Castelos de Torres Esguias & Cidades Vivas (Zero Cúpula/Bunker):**
   - **PROIBIDO** castelo-cúpula/bunker ou esfera-astrolábio no topo.
   - Exigir **castelo majestoso de torres esguias e pontiagudas** (arquitetura de alta fantasia, pontes em arco, janelas iluminadas, bandeiras sutis).
   - Todo castelo/marco DEVE estar **cercado por cidade ou vila viva no morro e encostas** (casario escalonado, telhados quentes/ardósia, lanternas, estradas de pedra, jardins, barcos ou carroças — jamais fortaleza isolada e morta).
2. **Céus Limpos & Montanhas Recortadas Nítidas:**
   - **PROIBIDO** neblina densa/sopa cobrindo ou escondendo montanhas, e proibida estética cinzenta/morta/dessaturada.
   - Exigir **céus limpos, nítidos e encantadores** (azul-safira cristalino, pôr do sol dourado-coral ou crepúsculo índigo-violeta estrelado) com **picos montanhosos recortados e perfeitamente nítidos** ao fundo.
3. **DNA Cromático Mágico (Baseado nas 9 Referências em `biblioteca-elementos/referencias-cor/`):**
   - **Águas e cachoeiras:** turquesa / ciano cristalino luminoso (com reflexos mágicos e transparência viva).
   - **Flora & campos:** árvores floridas e campos de flores em **magenta, rosa, coral e calêndula** em alto contraste com verde-esmeralda vivo.
   - **Luz:** luz âmbar-dourada quente (raios de sol, janelas e lanternas acolhedoras) contra céus ricos e profundos.
4. **Primeiro Plano com Narrativa & Propósito (Montarias / Cargas):**
   - Personagens em **3/4 de costas** contemplando ou viajando pelo mundo (nunca encarando/sorrindo para a câmera).
   - Se houver **animal de carga**, ele **DEVE** puxar carroça de madeira carregada ou carregar fardos/cargas amarradas com propósito.
   - Se houver **montaria**, ela **DEVE** ser um **cavalo encilhado e equipado** (sela, arreios, alforjes, manta/lanterna) — nunca criatura com sela vazia parada sem sentido.

---

## 3. Fórmula Cinematográfica AAA & Composição de Site

- **Captura:** `High-craft AAA photorealistic high-fantasy 16:9 widescreen cinematic frame`, lente anamórfica `35mm`, `luminous ACES color grading`, nitidez ótica cristalina, materiais PBR reais com textura de pedra, madeira, água e folhagem (sem aspecto cartoon chapado nem plástico de IA).
- **Composição de Tela Inicial / Site (Hero 16:9):** **marco monumental + vila viva (terço médio-direito ou centro-direito) + âncora narrativa no primeiro plano (terço inferior-esquerdo)**, mantendo o **terço superior-central limpo, aberto e respirável** para logo, título e CTA do site.

---

## 4. Memória Anti-Padrões (Banido Permanentemente)

- ❌ Castelo-cúpula, bunker ou esfera-astrolábio no topo.
- ❌ Neblina pesada escondendo ou borrando montanhas.
- ❌ Castelo isolado sem cidade/vila viva ao redor.
- ❌ Animal de carga/montaria sem carroça/fardos ou sem sela completa de cavalo encilhado.
- ❌ Paleta cinzenta, lavada, morta ou excessivamente escura/lamacenta.
- ❌ **Prompt "checklist"** com excesso de objetos competindo, ou estética infantil/cartoon chapado (`"storybook"`, `"cartoon"`, `"flat illustration"`, `"8k masterpiece"`).
- ❌ Texto, letras, assinaturas, títulos, logos, marcas d'água ou botões de UI na imagem.
- ❌ Gerar múltiplos rascunhos aleatórios sem objetivo: gerar **1 `.jpg` limpo por passada/opção**.
- ❌ Substituir arquivos em `apps/web/public/` sem aprovação explícita do usuário.

---

## 5. Fluxo de Execução (3 Passos)

1. **Consultar Âncoras & Biblioteca:** leia `ancoras-aaa/CATALOGO.md` e `biblioteca-elementos/CATALOGO.md`, anexando 1–4 referências relevantes ao `image-generator` (explicitando exatamente o que herdar — paleta, luz, textura — e o que **NÃO** copiar, como assinaturas ou neblina).
2. **Gerar 1 Imagem Limpa:** invoque `image-generator` para gerar **1 único `.jpg` 16:9** no diretório de artefatos.
3. **Crítica Real (`keyart-critic`) antes da entrega:**
   - Invoque o agente `keyart-critic` (`docs/direcao-de-arte/privado/pack/agents/keyart-critic.md`) e inspecione você mesmo via `read_file`.
   - Se **REPROVADO**, faça no máximo **1** rodada cirúrgica aplicando exatamente as correções do crítico e reavalie.
   - Salve o resultado aprovado em `docs/direcao-de-arte/privado/conceitos/`, registre em `conceitos/registro.md` e só promova para `ancoras-aaa/CATALOGO.md` após aprovação do usuário.
