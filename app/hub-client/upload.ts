import { whileSending } from './new-build.ts';
import { SIGNED_OUT } from './words.ts';
export type UploadRead = { ref: string } | { why: string };

const UNFINISHED = 'That file did not finish uploading. Try again.';

export function readUpload(status: number, body: unknown): UploadRead {
  if (status === 200 && typeof body === 'object' && body !== null && 'ref' in body && typeof body.ref === 'string') return { ref: body.ref };
  if (status === 401) return { why: SIGNED_OUT };
  if (status === 408) return { why: UNFINISHED };
  if (status === 413) return { why: 'That file is over the 25 MB limit.' };
  return { why: 'That file could not be saved. Try again.' };
}

export function uploadFile(key: string, file: File, onProgress?: (done: number) => void): Promise<UploadRead> {
  return whileSending(new Promise<UploadRead>(resolve => {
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
    xhr.onerror = () => resolve({ why: UNFINISHED });
    xhr.send(file);
  }));
}
