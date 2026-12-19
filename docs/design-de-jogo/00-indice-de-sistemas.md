# Índice de Sistemas do Jogo

> Atualizado: 2026-12-19. Cada sistema tem um GDD próprio nesta pasta, escrito com a skill `jogo-design-sistema`. Quando um GDD e outro documento do repositório discordarem sobre **como o jogo funciona**, vale o GDD; o resto do repositório deve ser corrigido.

| Sistema | Camada | Prioridade | Depende de | Status | Doc |
| :--- | :--- | :---: | :--- | :--- | :--- |
| Loop principal do jogo | Núcleo | P0 | — | Em design | [loop-principal.md](loop-principal.md) |
| Combate em tempo real no mundo | Gameplay | P1 | Loop principal, Personagem, Mundo sincronizado | Em design (plano pronto) | [combate-em-tempo-real.md](combate-em-tempo-real.md) |
| Relevo, biomas e estruturas | Mundo | Alta | — | Em design | [catalogo-de-relevo-e-estruturas.md](catalogo-de-relevo-e-estruturas.md) |
