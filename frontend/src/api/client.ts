/** APIのエラーの応答（docs/technical-architecture.md「エラーの応答」）。status 0は通信の失敗。 */
export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly errors: FieldError[];

  constructor(status: number, message: string, errors: FieldError[] = []) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

/** JSONを送り、2xxなら本文（204ならundefined）を返す。それ以外はApiErrorを投げる。 */
export async function request<T>(path: string, init: { method: string; body?: unknown; token?: string | null }): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, '通信できませんでした');
  }

  if (res.ok) {
    return (res.status === 204 ? undefined : await res.json()) as T;
  }
  let message = '';
  let errors: FieldError[] = [];
  try {
    const data = await res.json();
    message = typeof data?.message === 'string' ? data.message : '';
    errors = Array.isArray(data?.errors) ? data.errors : [];
  } catch {
    // 本文がJSONでなければ、状態コードだけで扱う
  }
  throw new ApiError(res.status, message, errors);
}
