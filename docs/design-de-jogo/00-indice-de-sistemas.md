# Índice de Sistemas do Jogo

> Atualizado: 2026-12-19. Cada sistema tem um GDD próprio nesta pasta, escrito com a skill `jogo-design-sistema`. Quando um GDD e outro documento do repositório discordarem sobre **como o jogo funciona**, vale o GDD; o resto do repositório deve ser corrigido.

| Sistema | Camada | Prioridade | Depende de | Status | Doc |
| :--- | :--- | :---: | :--- | :--- | :--- |
| Loop principal do jogo | Núcleo | P0 | — | Em design | [loop-principal.md](loop-principal.md) |
| Combate em tempo real no mundo | Gameplay | P1 | Loop principal, Personagem, Mundo sincronizado | Em design (plano pronto) | [combate-em-tempo-real.md](combate-em-tempo-real.md) |
| Relevo, biomas e estruturas | Mundo | Alta | — | Em design | [catalogo-de-relevo-e-estruturas.md](catalogo-de-relevo-e-estruturas.md) |
| Escala real da natureza | Mundo | Alta | Relevo e biomas | Em design | [escala-real-da-natureza.md](escala-real-da-natureza.md) |
| Biomas e ecologia | Mundo | Alta | Escala, Relevo | Em design | [biomas-e-ecologia.md](biomas-e-ecologia.md) |
| Gerador procedural do mundo | Mundo | Alta | Biomas e ecologia, Escala | Em design | [gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md) |
| Raridade e qualidade | Economia e Mundo | Alta | Gerador, Combate em tempo real | Em design | [raridade-e-qualidade.md](raridade-e-qualidade.md) |
| Lifeskills e coleta | Gameplay | P1 | Raridade, Gerador, Personagem e progressão | Em design | [lifeskills-e-coleta.md](lifeskills-e-coleta.md) |
| Mundo vivo: incoerências, impacto e backend | Mundo, Economia | Alta | Todos acima | Em design | [mundo-vivo-impacto-e-backend.md](mundo-vivo-impacto-e-backend.md) |
