import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js';

export const LIMITS = { archive: 24 * 1024 ** 2, entries: 2500, file: 512 * 1024, total: 6 * 1024 ** 2 } as const;
export class ArchiveError extends Error {}
const ignored = /^(?:node_modules|\.git|dist|__MACOSX|\.vite|coverage|\.next)$/i;
export const sourceFile = (name: string) => /(?:^|\/)[^/]+\.(?:js|jsx|ts|tsx)$/i.test(name)
  && !name.split('/').some(part => /^\.env(?:\.|$)/i.test(part));
const allowText = (path: string) => /(?:^|\/)(?:package\.json|\.env\.(?:example|sample))$/.test(path) || sourceFile(path);

export async function openZip(input: Blob) {
  if (input.size > LIMITS.archive) throw new ArchiveError('This ZIP exceeds the 24 MiB archive limit.');
  const zip = new ZipReader(new BlobReader(input), { useWebWorkers: false, useCompressionStream: true });
  const entries = new Map<string, FileEntry>();
  const seen = new Set<string>();
  let total = 0;
  try {
    let count = 0;
    for await (const entry of zip.getEntriesGenerator()) {
      if (++count > LIMITS.entries) throw new ArchiveError('This ZIP exceeds the 2,500-entry limit.');
      const path = entry.filename.replace(/\/$/, '');
      const parts = path.split('/');
      if (!path || path.length > 1024 || /[\\:\x00-\x1f\x7f]/.test(path)
          || parts.some(p => !p || p === '.' || p === '..')) {
        throw new ArchiveError('This ZIP contains an unsupported or unsafe path. Export a fresh ZIP.');
      }
      if (seen.has(path)) throw new ArchiveError('This ZIP contains duplicate paths. Export a fresh ZIP.');
      seen.add(path);
      if (!entry.directory && !parts.some(p => ignored.test(p))) entries.set(path, entry);
    }
    for (const path of seen) {
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) {
        if (entries.has(parts.slice(0, i).join('/'))) throw new ArchiveError('This ZIP has conflicting file and folder paths.');
      }
    }
  } catch (error) {
    await zip.close();
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('This file is not a readable ZIP. Export it again as a standard ZIP.');
  }

  return {
    paths: [...entries.keys()].sort(),
    close: () => zip.close(),
    async readText(path: string) {
      const entry = entries.get(path);
      if (!entry || !allowText(path)) throw new ArchiveError('This file is outside the analyzer’s text allowlist.');
      if (entry.encrypted) throw new ArchiveError('This ZIP has encrypted project files. Use an unencrypted export.');
      if (entry.uncompressedSize > LIMITS.file) throw new ArchiveError('A project text file exceeds the 512 KiB limit.');
      if (entry.uncompressedSize > LIMITS.total - total) throw new ArchiveError('This project exceeds the 6 MiB text reading limit.');
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const chunks: string[] = [];
      let file = 0;
      let limitError: ArchiveError | undefined;
      try {
        await entry.getData(new WritableStream<Uint8Array>({
          write(chunk) {
            file += chunk.byteLength;
            total += chunk.byteLength;
            if (file > LIMITS.file || total > LIMITS.total || file > entry.uncompressedSize) {
              limitError = new ArchiveError('Expanded project text exceeds the ZIP reading limits or its declared size.');
              throw limitError;
            }
            chunks.push(decoder.decode(chunk, { stream: true }));
          },
        }), { checkSignature: true, useWebWorkers: false, useCompressionStream: true });
        if (file !== entry.uncompressedSize) throw new Error('size mismatch');
        chunks.push(decoder.decode());
        return chunks.join('');
      } catch {
        if (limitError) throw limitError;
        throw new ArchiveError('A project file could not be read as valid UTF-8 ZIP text. Export a fresh ZIP.');
      }
    },
  };
}
