import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { createPost, type Post } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { checkImages, IMAGES_MAX, TOO_LARGE } from '../lib/imageRules';
import { countChars, hasVisible, normalizeBody, POST_MAX } from '../lib/text';

export const SAVE_FAILED = '保存できませんでした。もう一度お試しください';
const TOO_LONG = `${POST_MAX}文字以内で入力してください`;

interface Picked {
  file: File;
  url: string;
}

/**
 * 投稿の入力欄（docs/design/screen-design.md「SCR-03」、F-05・F-06）。
 * 送信中は入力欄を読み取り専用にし、画像の追加と取り消しもできなくして、送った内容と食い違わないようにする。
 * 失敗したら本文と選んだ画像を残す。
 */
export function Composer({ onPosted }: { onPosted: (post: Post) => void }) {
  const { authedRequest } = useAuth();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Picked[]>([]);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [imageError, setImageError] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  // 外れたときに、残っているプレビューのURLを解放する
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  // 確かめている間に外れたら、プレビューのURLを作らない（作っても解放する持ち主がいないため）
  // Stryker disable next-line BooleanLiteral: 描画の直後に下の効果がtrueにする
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pickedRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const body = normalizeBody(text);
  const count = countChars(body);
  const over = count > POST_MAX;
  const canSend = hasVisible(body) && !over && !sending && !checking;
  const full = picked.length >= IMAGES_MAX;

  // 高さを中身に合わせる。描画より先に測ると前の本文の高さが残るため、本文が変わった描画の直後に測る
  useLayoutEffect(() => {
    const area = areaRef.current!;
    // Stryker disable next-line StringLiteral: CSSにheightの指定が無く、空にしても自動の高さに戻る
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    // Stryker disable next-line ArrayDeclaration: ファイルの入力欄のfilesは必ずある
    const files = Array.from(e.target.files ?? []);
    // 同じファイルをもう一度選んでも変更として届くよう、選んだ内容は毎回空にする
    e.target.value = '';
    if (files.length === 0) return;
    setChecking(true);
    try {
      const { accepted, error: reason } = await checkImages(files, picked.length);
      if (!mountedRef.current) return;
      setPicked((now) => [...now, ...accepted.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
      setImageError(reason);
      setError('');
    } finally {
      setChecking(false);
    }
  };

  const remove = (index: number) => {
    const target = picked[index];
    URL.revokeObjectURL(target.url);
    setPicked((now) => now.filter((p) => p !== target));
    setImageError('');
    setError('');
    // 取り消したボタンが消えるため、フォーカスを「画像を追加」へ移す
    // Stryker disable next-line OptionalChaining: ボタンが無いのは画面を移った後だけで、フォーカスを移さなくても見た目は変わらない
    requestAnimationFrame(() => addRef.current?.focus());
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError('');
    setImageError('');
    try {
      const post = await createPost(
        authedRequest,
        body,
        picked.map((p) => p.file),
      );
      setText('');
      picked.forEach((p) => URL.revokeObjectURL(p.url));
      setPicked([]);
      onPosted(post);
    } catch (err) {
      const { message, field } = reasonOf(err);
      if (field === 'images') setImageError(message);
      else setError(message);
    } finally {
      setSending(false);
    }
  };

  const shown = over ? TOO_LONG : error || imageError;
  return (
    <form className="section composer" noValidate onSubmit={onSubmit}>
      <label className="visually-hidden" htmlFor="post-body">
        投稿の本文
      </label>
      <textarea
        ref={areaRef}
        id="post-body"
        placeholder="いまどうしてる？"
        rows={2}
        value={text}
        readOnly={sending}
        aria-invalid={over || error ? true : undefined}
        aria-describedby="post-count post-error"
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
      />
      {picked.length > 0 && (
        <ul className="picked" aria-label="選んだ画像">
          {picked.map((p, i) => (
            <li key={p.url}>
              <img src={p.url} alt={`選んだ画像${i + 1}`} />
              <button className="picked-remove" type="button" aria-label={`画像${i + 1}を取り消す`} disabled={sending || checking} onClick={() => remove(i)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="error" id="post-error" role="alert">
        {shown}
      </p>
      <div className="composer-bar">
        <input
          ref={fileRef}
          className="visually-hidden"
          type="file"
          accept="image/jpeg,image/png"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          data-testid="post-images"
          onChange={onPick}
        />
        <button
          ref={addRef}
          className="btn"
          type="button"
          disabled={full || sending || checking}
          aria-describedby="post-error"
          // Stryker disable next-line OptionalChaining: ボタンと一緒に描画するため、入力欄は必ずある
          onClick={() => fileRef.current?.click()}
        >
          画像を追加
        </button>
        <span id="post-count" className={over ? 'count over' : 'count'}>
          {count}/{POST_MAX}
        </span>
        <button className="btn primary" type="submit" disabled={!canSend}>
          {sending ? '送信中' : '投稿する'}
        </button>
      </div>
    </form>
  );
}

/** APIの誤りを画面の文言にする。本文か画像の理由が返ればそれを、画像が大きすぎれば決まった文言を出す。 */
function reasonOf(err: unknown): { message: string; field?: 'body' | 'images' } {
  // Stryker disable next-line ConditionalExpression: ApiErrorでなければstatusが無く、最後の行で同じ文言になる
  if (!(err instanceof ApiError)) return { message: SAVE_FAILED };
  if (err.status === 413) return { message: TOO_LARGE, field: 'images' };
  if (err.status === 400) {
    const found = err.errors.find((f) => f.field === 'body') ?? err.errors.find((f) => f.field === 'images');
    if (found) return { message: found.message, field: found.field as 'body' | 'images' };
  }
  return { message: SAVE_FAILED };
}
