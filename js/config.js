// Local development talks to `wrangler dev`; everywhere else uses the deployed Worker.
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const API_BASE = local
  ? 'http://localhost:8787/api'
  : 'https://tee-times.tee-times-worker.workers.dev/api';
