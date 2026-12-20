# Loop Principal do Jogo

> Status: Em design · Atualizado: 2026-12-19 · Camada: Núcleo · Prioridade: P0

## Resumo

Define o que o jogador faz no Covenant, minuto a minuto e semana a semana. Existe para que todo sistema novo (e todo agente que trabalhe no repositório) siga a mesma direção. **Decisão do responsável (2026-12-19): o combate é em tempo real, dentro do mundo 3D. Não há combate por turnos.**

## Visão Geral

O jogador cria um personagem sem classe no Estúdio (`/personagem`), entra no mundo compartilhado (`/mundo/explorar`) e vê os outros jogadores andando ao seu redor. A partir da praça central ele explora biomas, enfrenta criaturas em tempo real, junta materiais e itens, melhora o personagem pelo uso das habilidades e, mais tarde, constrói e funda vilas (`MEL-35`).

## Fantasia do Jogador

"Eu vivo num mundo pintado à mão que é de todo mundo. Fico mais forte fazendo as coisas, não escolhendo uma classe. Cada bioma mais longe da praça é mais perigoso e mais rico."

## Pilares

1. **Mundo único e compartilhado:** tudo acontece no mesmo mapa sincronizado, sem telas separadas de batalha ou de cidade.
2. **Ação em tempo real:** combate de ação em terceira pessoa (atacar, defender, esquivar), com o servidor decidindo acerto, dano e morte.
3. **Sem classes, progressão pelo uso:** os 7 atributos e a árvore de skills sobem com o que o personagem faz no mundo (bater, esquivar, coletar, correr), usando as regras que já existem em `character-progression.ts`.
4. **Risco cresce com a distância:** perto da praça é seguro; biomas distantes têm criaturas mais fortes e loot melhor.
5. **Leve e honesto:** roda do perfil `lite` ao `ultra` e nenhuma regra que muda estado compartilhado roda só no cliente.

## Regras Detalhadas

### Loop de minutos (uma sessão de 10 a 30 minutos)

| Passo | O jogador | O jogo |
| :--- | :--- | :--- |
| 1. Partir | Sai da praça (ou do ponto onde parou) | Mostra o bioma ao redor e o nível de perigo da região |
| 2. Explorar | Anda, corre, escala, usa o mapa | Revela criaturas, pontos de coleta e marcos |
| 3. Lutar | Enfrenta criaturas em tempo real, sozinho ou com outros jogadores | Servidor resolve ataques, dano, esquiva e morte; telegrafa os golpes inimigos |
| 4. Recolher | Pega loot e materiais | Itens vão para o inventário e a hotbar |
| 5. Crescer | Vê skills e atributos subirem pelo uso | XP de skill e de atributo aplicado no servidor |
| 6. Voltar ou avançar | Retorna à praça para descansar e trocar, ou segue para um bioma mais perigoso | Morte leva de volta à praça mais próxima |

### Loop de dias e semanas

- Juntar materiais para equipamento melhor e, depois do `MEL-35`, para construir casas, plantar e fundar vilas.
- Abrir biomas mais distantes conforme o personagem cresce.
- Escrever e ler crônicas na Biblioteca (`/biblioteca`) sobre o que aconteceu no mundo.

### O que fica fora do loop principal por enquanto

- PvP aberto. Se existir, será opt-in (duelo combinado ou zona marcada), decidido em GDD próprio.
- Arena separada por turnos. O protótipo `/combate/arena` (`MEL-21`) foi feito por turnos por engano e será removido ou substituído pelo combate no mundo, conforme o plano em [combate-em-tempo-real.md](combate-em-tempo-real.md).

## Fórmulas

O loop em si não define números. Os números de combate estão em [combate-em-tempo-real.md](combate-em-tempo-real.md); os de vitais em `computeCharacterDerivedVitals` (`packages/shared/src/domain/character-rules.ts`); os de XP em `character-progression.ts`.

## Casos de Borda

- **Desconexão no meio da luta:** o personagem fica no mundo por um curto período e pode ser atingido; ao voltar, retoma vida e posição do servidor. Detalhes no GDD de combate.
- **Muitos jogadores na mesma região:** criaturas e loot são do servidor e iguais para todos; quem causou dano participa do loot.
- **Visitante sem conta:** não entra no mundo (regra atual do `authGuard`).

## Dependências

- **Consome:** Personagem e progressão (`@covenant/shared/domain/character-*`), Mundo sincronizado (`/ws/world-sync`), Áudio adaptativo (trilhas de exploração e batalha).
- **É consumido por:** Combate em tempo real, [Itens e inventário](itens-e-inventario.md), [Criação e receitas](criacao-e-receitas.md), [Lifeskills e coleta](lifeskills-e-coleta.md), Construção e vilas (`MEL-35`), Missões e primeira sessão guiada (a definir).

## Ajustes

Nenhum valor próprio. Os ajustes ficam nos GDDs de cada sistema e viram constantes tipadas em `@covenant/shared`.

## Requisitos de Arte/Áudio/UI

- HUD do mundo já tem vitais, bússola e hotbar; o combate deve usá-los, sem tela nova (ver `arte-ui-hud-game`).
- A trilha já separa exploração e batalha (`GameAudioDirectorStore`); entrar e sair de combate deve trocar a trilha.

## Critérios de Aceite

- **Dado** um jogador logado com personagem, **quando** ele entra em `/mundo/explorar`, **então** consegue sair da praça, encontrar uma criatura, lutar com ela em tempo real, vencer, recolher um item e ver uma skill subir, sem trocar de tela.
- **Dado** que o jogador morre, **quando** a morte é confirmada pelo servidor, **então** ele reaparece na praça mais próxima e pode voltar a jogar.

## Questões em Aberto

- **Provisório (thread assíncrona):** perda ao morrer. Recomendação atual: no MVP não perde itens, só volta para a praça com metade da vida. Revisar quando houver economia.
- PvP: opt-in ou inexistente? A definir com o responsável.
- Missões: NPCs com tarefas ou só objetivos de exploração? A definir em GDD próprio.
