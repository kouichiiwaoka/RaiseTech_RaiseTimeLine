/** APIのエラーの応答（docs/design/technical-architecture.md「エラーの応答」）。status 0は通信の失敗。 */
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

/** 応答を待つ上限。CloudFrontとALBは60秒で打ち切る。画像は、20MBを1Mbpsの回線で送ると約3分かかるため長くする。 */
const TIMEOUT_MS = 30_000;
const IMAGE_TIMEOUT_MS = 300_000;

const unreachable = () => new ApiError(0, '通信できませんでした');

/**
 * JSONを送り、2xxなら本文（204ならundefined）を返す。それ以外はApiErrorを投げる。
 * bodyがFormDataならmultipart/form-dataで送る（境界はブラウザが付けるため、Content-Typeは付けない）。
 * 本文を読み終えるまでに上限を過ぎたら打ち切り、通信の失敗として扱う。
 */
export async function request<T>(path: string, init: RequestOptions): Promise<T> {
  const headers: Record<string, string> = {};
  const isForm = init.body instanceof FormData;
  const hasImage = init.responseType === 'blob' || (isForm && (init.body as FormData).has('images'));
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
      signal: AbortSignal.timeout(hasImage ? IMAGE_TIMEOUT_MS : TIMEOUT_MS),
    });
  } catch {
    throw unreachable();
  }

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    try {
      return (await (init.responseType === 'blob' ? res.blob() : res.json())) as T;
    } catch {
      throw unreachable();
    }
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
