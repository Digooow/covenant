# Plataforma Oficial: Desktop (Unreal Engine 5.9 + C++20) — Versão Web 3D Descontinuada

Regra permanente e inegociável derivada de [`docs/adr/0003-migracao-desktop-unreal-engine-cpp.md`](../../docs/adr/0003-migracao-desktop-unreal-engine-cpp.md) e [`docs/43-plano-migracao-unreal.md`](../../docs/43-plano-migracao-unreal.md) (decisão de **2026-12-28**).

1. **Plataforma ativa do jogo:** **Desktop em Unreal Engine 5.9** (Windows, DirectX 12, **C++20**, Chaos, **Slate em C++**, MetaSounds) + **servidor do mundo em C# / .NET 10** (`C:\covenant-jogo`, repositório privado `covenant-jogo`).
2. **Versão Web 3D descontinuada e congelada:** `apps/web/src/app/features/world-sandbox/` (**Babylon.js 9**, **Havok WASM**, shaders GLSL/WGSL, `gpu-world/`, `vista/`, `sky-lab/`), `combat-arena/` e toda otimização/melhoria de cliente 3D em **TypeScript / Babylon.js** foram **descontinuadas e congeladas**.
3. **Proibido evoluir a versão Web 3D:** **NUNCA** proponha, priorize ou implemente melhorias, correções visuais, otimizações WebGPU/WebGL2, shaders ou novas features em Babylon.js ou TypeScript de cliente 3D.
4. **Código existente é apenas referência:** mantenha os códigos TypeScript/Babylon.js presentes no repositório — **NÃO os apague** antes da Etapa 6 do `doc 43`. Eles servem **exclusivamente para guiar a refatoração/migração em C++ / C# / Unreal Engine**, gerar vetores de teste (`vetores/*.json`, doc 43 §3.3) e alimentar o gerador offline até a Etapa 2.
5. **Escopo TypeScript remanescente neste repositório (`covenant`):** conforme `doc 43` §1–§6, apenas a API NestJS (contas, personagem, inventário, criação, livros, admin, notificações, clima e futuro chat), o gerador offline do mundo (`packages/shared/src/domain/world-*.ts`), os GDDs/documentação e o futuro portal web de gerenciamento e chat (sem 3D do mundo).
6. **Uso obrigatório da fila de tarefas (`docs/00-fila-prioritaria-melhorias.md`):**
   - Ignore itens marcados com **`[WEB-DESCONTINUADO]`** (não listar como próximos passos ativos nem executar).
   - Itens marcados com **`[MIGRAR UE5.9/C++ · C#]`** devem ser planejados e executados **exclusivamente sob o plano do `doc 43` (Unreal Engine 5.9 + C++20 / C# .NET 10)**.
   - Novas melhorias, bugs e otimizações do cliente/servidor do jogo devem entrar apenas na seção ativa de **Desktop (Unreal Engine 5.9 / C++20 + C#/.NET 10)**.
