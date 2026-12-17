/**
 * Decide, no boot, se o `DevkitAgentModule` entra na aplicação.
 *
 * Só liga com `DEVKIT_AGENT_ENABLED=true` explícito. A imagem de produção não leva os
 * modelos 3D nem as texturas que as ferramentas do Devkit inspecionam, então o padrão é
 * desligado; o `.env.example` liga para o desenvolvimento local.
 */
export function isDevkitAgentEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.DEVKIT_AGENT_ENABLED?.trim().toLowerCase() === 'true';
}
