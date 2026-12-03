// Token is held strictly in JS memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined | null>;
  } = {}
): Promise<T> {
  const url = new URL(path, window.location.origin);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url.toString(), {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof parsed.error === 'string' ? parsed.error : `Permintaan gagal (HTTP ${res.status}).`,
      res.status,
      typeof parsed.code === 'string' ? parsed.code : undefined
    );
  }

  return parsed as T;
}

export async function uploadPurchaseReceipt<T>(purchaseId: number, file: File): Promise<T> {
  const formData = new FormData();
  formData.append('receipt', file);

  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(`/api/purchases/${purchaseId}/receipt`, {
    method: 'POST',
    headers,
    body: formData,
  });

  const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof parsed.error === 'string' ? parsed.error : 'Gagal mengunggah struk.',
      res.status
    );
  }
  return parsed as T;
}

export async function fetchReceiptBlob(purchaseId: number): Promise<{ blob: Blob; mime: string }> {
  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(`/api/purchases/${purchaseId}/receipt`, { headers });
  if (!res.ok) {
    const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(
      typeof parsed.error === 'string' ? parsed.error : 'Gagal memuat bukti struk.',
      res.status
    );
  }
  const blob = await res.blob();
  return { blob, mime: res.headers.get('Content-Type') || blob.type };
}
