const STARTER_TUPLES = [
  [
    'Auditar GLB Aventureiro',
    'inspect_glb_asset',
    'Inspecione o modelo 3D adventurer-male.glb e avalie o orçamento WebGL mobile.',
  ],
  [
    'Simular Física Havok',
    'simulate_havok_physics',
    'Simule uma cápsula de personagem em 60Hz no Havok Physics e gere o snippet.',
  ],
  [
    'Scaffold Babylon.js',
    'scaffold_babylon_scene',
    'Gere o esqueleto lazy de cena Babylon.js + Havok para o módulo combat-arena-stage.',
  ],
  [
    'Auditar Tokens HUD',
    'audit_hud_tokens_and_contrast',
    'Audite os tokens --game-* e verifique o contraste WCAG AA no HUD.',
  ],
  [
    'Check Workspace (HITL)',
    'run_workspace_check',
    'Execute typecheck:mcp no workspace com validação humana (HITL).',
  ],
  [
    'Consultar Docs (RAG + MCP)',
    'search_devkit_knowledge',
    'Explique como funcionam MCP, RAG, LangChain e LangGraph neste projeto.',
  ],
] as const;

export const DEVKIT_STARTER_PROMPTS = STARTER_TUPLES.map(([label, tool, prompt]) => ({
  label,
  tool,
  prompt,
}));
