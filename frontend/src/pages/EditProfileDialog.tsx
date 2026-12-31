import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError } from '../api/client';
import type { Profile, ProfileInput } from '../api/users';
import { keepFocus } from '../lib/keepFocus';
import { countChars, hasVisible, normalizeBody } from '../lib/text';
import { SAVE_FAILED } from './Composer';

export const NAME_MAX = 30;
export const BIO_MAX = 160;

type Errors = Partial<Record<keyof ProfileInput, string>>;

/** サーバーのUpdateProfileRequestと同じルール。前後の空白と改行を除いた形で確かめる。 */
function validate(v: ProfileInput): Errors {
  const e: Errors = {};
  if (!v.displayName) e.displayName = '表示名を入力してください';
  else if (countChars(v.displayName) > NAME_MAX) e.displayName = `表示名は${NAME_MAX}文字までです`;
  else if (/[\n\0]/.test(v.displayName)) e.displayName = '表示名に改行や使えない文字は使えません';
  else if (!hasVisible(v.displayName)) e.displayName = '表示名を入力してください';
  if (countChars(v.bio) > BIO_MAX) e.bio = `自己紹介は${BIO_MAX}文字までです`;
  else if (v.bio.includes('\0')) e.bio = '自己紹介に使えない文字が含まれています';
  return e;
}

/**
 * MDL-04 プロフィールの編集（docs/design/screen-design.md「ダイアログ」、F-14）。表示名の入力欄に最初のフォーカスを置き、
 * Tabキーはダイアログの中だけを回る。送信中は閉じられない。失敗したら入力を残して理由を出す。
 * 閉じた後のフォーカスは、開いた側が「編集」ボタンへ戻す。
 */
export function EditProfileDialog({
  profile,
  save,
  onSaved,
  onCancel,
}: {
  profile: Profile;
  save: (input: ProfileInput) => Promise<Profile>;
  onSaved: (saved: Profile) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    nameRef.current?.focus();
  }, []);

  // 押したボタンが押せなくなるとフォーカスが外へ出るため、送信中はダイアログに置き、Escを受け取れるようにする
  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    if (busy) dialogRef.current?.focus();
  }, [busy]);

  const input: ProfileInput = { displayName: normalizeBody(name), bio: normalizeBody(bio) };
  const bioCount = countChars(input.bio);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const found = validate(input);
    setErrors(found);
    setFailed('');
    if (found.displayName || found.bio) {
      // Stryker disable next-line OptionalChaining: ダイアログが出ている間に動くため、要素は必ずある
      (found.displayName ? nameRef.current : dialogRef.current?.querySelector('textarea'))?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      onSaved(await save(input));
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 400 &&
        // Stryker disable next-line ConditionalExpression, EqualityOperator: 項目が無ければ、中の処理も同じ文言を出す
        err.errors.length > 0
      ) {
        const fromApi: Errors = {};
        // Stryker disable next-line ConditionalExpression: 知らない項目を入れても、後で読まない
        for (const f of err.errors) if (f.field === 'displayName' || f.field === 'bio') fromApi[f.field] = f.message;
        if (fromApi.displayName || fromApi.bio) setErrors(fromApi);
        else setFailed(SAVE_FAILED);
        busyRef.current = false;
        setBusy(false);
        // 送信中はダイアログにフォーカスを置いているため、理由の出た入力欄へ移す
        if (fromApi.displayName) {
          // Stryker disable next-line OptionalChaining: ダイアログが出ている間に動くため、要素は必ずある
          requestAnimationFrame(() => nameRef.current?.focus());
        } else if (fromApi.bio) {
          // Stryker disable next-line OptionalChaining: 同上
          requestAnimationFrame(() => dialogRef.current?.querySelector('textarea')?.focus());
        }
        return;
      }
      setFailed(SAVE_FAILED);
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!busyRef.current) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(
      // Stryker disable next-line OptionalChaining, ArrayDeclaration: ダイアログが出ている間に動くため、要素は必ずある
      dialogRef.current?.querySelectorAll<HTMLElement>('input, textarea, button') ?? [],
    ).filter((el) => !(el as HTMLButtonElement).disabled);
    // Stryker disable next-line ConditionalExpression: 入力欄は送信中もフォーカスできるため、0件にならない
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    // 送信中、保存の失敗の後、見出しを押した後は、ダイアログ自身にフォーカスがある。そこからのShift+Tabも外へ出さない
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={keepFocus}>
      <form
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-title"
        tabIndex={-1}
        noValidate
        onSubmit={onSubmit}
        onKeyDown={onKeyDown}
      >
        <h2 id="edit-title" className="modal-title">
          プロフィールの編集
        </h2>
        <div className="field">
          <label htmlFor="edit-name">表示名</label>
          <input
            ref={nameRef}
            id="edit-name"
            value={name}
            readOnly={busy}
            aria-invalid={errors.displayName ? true : undefined}
            aria-describedby="edit-name-err"
            onChange={(e) => {
              setName(e.target.value);
              setErrors((v) => ({ ...v, displayName: undefined }));
            }}
          />
          <p className="error" id="edit-name-err">
            {errors.displayName}
          </p>
        </div>
        <div className="field">
          <label htmlFor="edit-bio">自己紹介</label>
          <textarea
            id="edit-bio"
            rows={4}
            value={bio}
            readOnly={busy}
            aria-invalid={errors.bio ? true : undefined}
            aria-describedby="edit-bio-count edit-bio-err"
            onChange={(e) => {
              setBio(e.target.value);
              setErrors((v) => ({ ...v, bio: undefined }));
            }}
          />
          <p id="edit-bio-count" className={bioCount > BIO_MAX ? 'count over' : 'count'}>
            {bioCount}/{BIO_MAX}
          </p>
          <p className="error" id="edit-bio-err">
            {errors.bio}
          </p>
        </div>
        <p className="error" role="alert">
          {failed}
        </p>
        <div className="buttons">
          <button className="btn" type="button" onClick={onCancel} disabled={busy}>
            キャンセル
          </button>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? '送信中' : '保存する'}
          </button>
        </div>
      </form>
    </div>
  );
}
