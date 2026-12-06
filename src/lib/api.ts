// In-memory session & media stream tokens (never persisted in localStorage/sessionStorage for security)
let memoryAuthToken: string | null = null;
let memoryMediaToken: string | null = null;

export function setMemoryAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryAuthToken;
}

export function setMemoryMediaToken(token: string | null) {
  memoryMediaToken = token;
}

export function getMemoryMediaToken(): string | null {
  return memoryMediaToken;
}

export function buildSongStreamUrl(song: { id: number; offlineBlobUrl?: string }): string {
  if (song.offlineBlobUrl) return song.offlineBlobUrl;
  const mt = memoryMediaToken;
  return mt ? `/api/songs/${song.id}/stream?mt=${encodeURIComponent(mt)}` : `/api/songs/${song.id}/stream`;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'POMELIX');
  if (memoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Error HTTP ${res.status}`;
    const err = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}

export function uploadWithProgress<T = unknown>(
  url: string,
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'POMELIX');
    if (memoryAuthToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryAuthToken}`);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as T);
        } else {
          reject(new Error(parsed.error || `Error ${xhr.status}`));
        }
      } catch {
        reject(new Error('Respuesta inválida del servidor.'));
      }
    };

    xhr.onerror = () => reject(new Error('Error de red al subir el archivo.'));
    xhr.send(formData);
  });
}
