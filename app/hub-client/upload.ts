export type UploadRead = { ref: string } | { why: string };

const CLOSED = 'The app stopped. Run kage app in your terminal to open it again.';

export function readUpload(status: number, body: unknown): UploadRead {
  if (status === 200 && typeof body === 'object' && body !== null && 'ref' in body && typeof body.ref === 'string') return { ref: body.ref };
  if (status === 401) return { why: 'Signed out. Run kage app in your terminal to sign in again.' };
  if (status === 413) return { why: 'That file is over the 25 MB limit.' };
  return { why: 'That file could not be saved. Try again.' };
}

export function uploadFile(key: string, file: File, onProgress?: (done: number) => void): Promise<UploadRead> {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?${new URLSearchParams({ key })}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = event => { if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total); };
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      resolve(readUpload(xhr.status, body));
    };
    xhr.onerror = () => resolve({ why: CLOSED });
    xhr.send(file);
  });
}
