/**
 * Troca a batalha só se ela ainda for exatamente a que o serviço leu
 * (compare-and-set). Duas ações simultâneas leem o mesmo turno; a primeira
 * grava e a segunda recebe 0, em vez de sobrescrever o turno já resolvido.
 *
 * KEYS[1] = chave da batalha; ARGV[1] = JSON lido; ARGV[2] = novo JSON;
 * ARGV[3] = TTL em segundos. Retorna 1 quando gravou e 0 quando a batalha mudou.
 */
export const REPLACE_COMBAT_MATCH_IF_UNCHANGED_LUA_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1
`;
