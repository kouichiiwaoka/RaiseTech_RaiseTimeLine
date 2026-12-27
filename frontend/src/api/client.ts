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

export interface RequestOptions {
  method: string;
  body?: unknown;
  token?: string | null;
  /** 'blob'なら2xxの本文をBlobで返す（画像の取得に使う） */
  responseType?: 'json' | 'blob';
}

/**
 * JSONを送り、2xxなら本文（204ならundefined）を返す。それ以外はApiErrorを投げる。
 * bodyがFormDataならmultipart/form-dataで送る（境界はブラウザが付けるため、Content-Typeは付けない）。
 */
export async function request<T>(path: string, init: RequestOptions): Promise<T> {
  const headers: Record<string, string> = {};
  const isForm = init.body instanceof FormData;
  if (init.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method,
      headers,
      // Stryker disable next-line ConditionalExpression: undefinedはJSON.stringifyに渡してもundefinedになる
      body: init.body === undefined ? undefined
        : isForm ? (init.body as FormData) : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, '通信できませんでした');
  }

  if (res.ok) {
    if (init.responseType === 'blob') {
      try {
        return (await res.blob()) as T;
      } catch {
        throw new ApiError(0, '通信できませんでした');
      }
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }
  let message = '';
  let errors: FieldError[] = [];
  try {
    const data = await res.json();
    // Stryker disable next-line OptionalChaining: 本文がnullなら例外になり、下のcatchで同じ空の値になる
    message = typeof data?.message === 'string' ? data.message : '';
    // Stryker disable next-line OptionalChaining: 同上
    errors = Array.isArray(data?.errors) ? data.errors : [];
  } catch {
    // 本文がJSONでなければ、状態コードだけで扱う
  }
  throw new ApiError(res.status, message, errors);
}
