import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { createPost, type Post } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { countChars, normalizeBody, POST_MAX } from '../lib/text';

export const SAVE_FAILED = '保存できませんでした。もう一度お試しください';
const TOO_LONG = `${POST_MAX}文字以内で入力してください`;

/**
 * 投稿の入力欄（docs/screen-design.md「SCR-03」、F-05）。画像の添付は画像のAPIを作るときに足す。
 * 送信中は入力欄を読み取り専用にし、送った本文と入力が食い違わないようにする。失敗したら本文を残す。
 */
export function Composer({ onPosted }: { onPosted: (post: Post) => void }) {
  const { authedRequest } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const body = normalizeBody(text);
  const count = countChars(body);
  const over = count > POST_MAX;
  const canSend = count > 0 && !over && !sending;

  const grow = () => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError('');
    try {
      const post = await createPost(authedRequest, body);
      setText('');
      onPosted(post);
      requestAnimationFrame(grow);
    } catch (err) {
      const reason = err instanceof ApiError && err.status === 400 ? err.errors.find((f) => f.field === 'body')?.message : undefined;
      setError(reason ?? SAVE_FAILED);
    } finally {
      setSending(false);
    }
  };

  const shown = over ? TOO_LONG : error;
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
        aria-invalid={shown ? true : undefined}
        aria-describedby="post-count post-error"
        onChange={(e) => {
          setText(e.target.value);
          setError('');
          grow();
        }}
      />
      <p className="error" id="post-error" role="alert">
        {shown}
      </p>
      <div className="composer-bar">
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
