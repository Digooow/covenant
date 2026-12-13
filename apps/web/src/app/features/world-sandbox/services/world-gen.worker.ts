import { type WorldGenRequest, collectTransferableBuffers } from './world-gen.protocol';
import { executeWorldGenRequest } from './world-gen.runner';

addEventListener('message', (event: MessageEvent<WorldGenRequest>) => {
  const response = executeWorldGenRequest(event.data);
  const transfer = collectTransferableBuffers(response);
  postMessage(response, { transfer });
});
