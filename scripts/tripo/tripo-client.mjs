// Cliente mínimo da API do Tripo (https://openapi.tripo3d.com/v3).
// A chave vem só da variável de ambiente TRIPO_API_KEY e nunca é impressa.
import fs from 'node:fs';
import path from 'node:path';

export const TRIPO_API = Object.freeze({
  BASE_URL: 'https://openapi.tripo3d.com/v3',
  KEY_ENV: 'TRIPO_API_KEY',
  BALANCE: '/account/balance',
  FILES: '/files',
  IMAGE_TO_MODEL: '/generation/image-to-model',
  RIG: '/animations/rig',
  RETARGET: '/animations/retarget',
  TASKS: '/tasks',
});

export const TASK_STATUS = Object.freeze({
  SUCCESS: 'success',
  TERMINAL_FAILURES: Object.freeze(['failed', 'cancelled', 'banned', 'expired']),
});

const OK_CODE = 0;
const UPLOAD_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.fbx': 'application/octet-stream',
});

export function readApiKey(env = process.env) {
  const key = env[TRIPO_API.KEY_ENV]?.trim();
  if (!key) throw new Error(`Defina ${TRIPO_API.KEY_ENV} no ambiente (a chave fica só no PC).`);
  return key;
}

async function parseEnvelope(response, label) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.code !== OK_CODE) {
    const detail = body.message ?? body.error ?? response.statusText;
    throw new Error(
      `Tripo ${label} falhou (HTTP ${response.status}, código ${body.code}): ${detail}`,
    );
  }
  return body.data;
}

export function createTripoClient({ apiKey, fetchImpl = fetch, baseUrl = TRIPO_API.BASE_URL }) {
  const authHeaders = { Authorization: `Bearer ${apiKey}` };

  const getJson = async (route, label) =>
    parseEnvelope(await fetchImpl(`${baseUrl}${route}`, { headers: authHeaders }), label);

  const uploadFile = async (filePath) => {
    const mime = UPLOAD_MIME[path.extname(filePath).toLowerCase()];
    if (!mime) throw new Error(`Arquivo com formato não aceito: ${filePath}`);
    const form = new FormData();
    const blob = new Blob([fs.readFileSync(filePath)], { type: mime });
    form.append('file', blob, path.basename(filePath));
    const response = await fetchImpl(`${baseUrl}${TRIPO_API.FILES}`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
    return (await parseEnvelope(response, 'envio do arquivo')).file_token;
  };

  const createTask = async (route, taskBody) => {
    const response = await fetchImpl(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(taskBody),
    });
    return (await parseEnvelope(response, 'criação da tarefa')).task_id;
  };

  return {
    balance: () => getJson(TRIPO_API.BALANCE, 'saldo'),

    uploadFile,
    createTask,
    uploadImage: uploadFile,
    createImageToModel: (taskBody) => createTask(TRIPO_API.IMAGE_TO_MODEL, taskBody),
    getTask: (taskId) => getJson(`${TRIPO_API.TASKS}/${encodeURIComponent(taskId)}`, 'consulta'),

    async download(url, destPath) {
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`Download falhou (HTTP ${response.status})`);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, Buffer.from(await response.arrayBuffer()));
    },
  };
}

export function isTerminalFailure(status) {
  return TASK_STATUS.TERMINAL_FAILURES.includes(status);
}
