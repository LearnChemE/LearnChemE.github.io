// worker.js - browser module Worker entry. Node uses worker-node.js.
import { createHandler } from './protocol.js';

const handle = createHandler((msg, transfer) => self.postMessage(msg, transfer ?? []));
self.onmessage = (e) => handle(e.data);
