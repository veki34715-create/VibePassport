import { analyzeZip } from './analysis';
import { ArchiveError } from './zip';

self.addEventListener('message', async (event: MessageEvent<Blob>) => {
  try {
    self.postMessage({ ok: true, result: await analyzeZip(event.data) });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof ArchiveError
      ? error.message : 'This project could not be analyzed. Try a fresh ZIP with fewer or smaller files.' });
  }
});
