import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { countChars, hasVisible, normalizeBody, POST_MAX } from '../lib/text';
import { SAVE_FAILED } from './Composer';

const TOO_LONG = `${POST_MAX}文字以内で入力してください`;

/**
 * コメントの入力欄（docs/design/screen-design.md「SCR-04」、F-10）。文字数とボタンの動きは投稿の入力欄と同じ。
 * send が成功したら入力を空にし、失敗したら本文を残して理由を出す。
 */
export function CommentForm({ send }: { send: (body: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const sendingRef = useRef(false);

  const body = normalizeBody(text);
  const count = countChars(body);
  const over = count > POST_MAX;
  const canSend = hasVisible(body) && !over && !sending;

  // 高さを中身に合わせる。描画より先に測ると前の本文の高さが残るため、本文が変わった描画の直後に測る
  useLayoutEffect(() => {
    const area = areaRef.current!;
    // Stryker disable next-line StringLiteral: CSSにheightの指定が無く、空にしても自動の高さに戻る
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError('');
    try {
      await send(body);
      setText('');
    } catch (err) {
      const reason = err instanceof ApiError && err.status === 400 ? err.errors.find((f) => f.field === 'body')?.message : undefined;
      setError(reason ?? SAVE_FAILED);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const shown = over ? TOO_LONG : error;
  return (
    <form className="section composer" noValidate onSubmit={onSubmit}>
      <label className="visually-hidden" htmlFor="comment-body">
        コメントの本文
      </label>
      <textarea
        ref={areaRef}
        id="comment-body"
        placeholder="コメントを入力"
        rows={2}
        value={text}
        readOnly={sending}
        aria-invalid={shown ? true : undefined}
        aria-describedby="comment-count comment-error"
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
      />
      <p className="error" id="comment-error" role="alert">
        {shown}
      </p>
      <div className="composer-bar">
        <span id="comment-count" className={over ? 'count over' : 'count'}>
          {count}/{POST_MAX}
        </span>
        <button className="btn primary" type="submit" disabled={!canSend}>
          {sending ? '送信中' : 'コメントする'}
        </button>
      </div>
    </form>
  );
}
