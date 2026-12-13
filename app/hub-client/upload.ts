export type UploadRead = { ref: string } | { why: string };

const CLOSED = 'The app stopped. Run kage app in your terminal to open it again.';

export function readUpload(status: number, body: unknown): UploadRead {
  if (status === 200 && typeof body === 'object' && body !== null && 'ref' in body && typeof body.ref === 'string') return { ref: body.ref };
  if (status === 401) return { why: 'Signed out. Run kage app in your terminal to sign in again.' };
  if (status === 413) return { why: 'That file is over the 25 MB limit.' };
  return { why: 'That file could not be saved. Try again.' };
}

export async function uploadFile(key: string, file: File): Promise<UploadRead> {
  try {
    const res = await fetch(`/api/upload?${new URLSearchParams({ key })}`, { method: 'POST', credentials: 'same-origin', headers: { 'x-file-name': encodeURIComponent(file.name), 'content-type': file.type || 'application/octet-stream' }, body: file });
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    return readUpload(res.status, body);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return { why: CLOSED };
  }
}
