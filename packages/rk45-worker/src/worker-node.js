// worker-node.js - Node worker_threads entry. Browsers use worker.js.
import { parentPort } from 'node:worker_threads';
import { createHandler } from './protocol.js';

const handle = createHandler((msg, transfer) => parentPort.postMessage(msg, transfer ?? []));
parentPort.on('message', handle);
