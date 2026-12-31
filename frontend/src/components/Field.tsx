import { forwardRef, type InputHTMLAttributes } from 'react';

/** ラベル・補足の文言・入力欄・項目の下のエラーをまとめた入力項目（prototype/app.jsのfieldと同じ並び）。 */
interface Props extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  hint?: string;
  error?: string;
}

export const Field = forwardRef<HTMLInputElement, Props>(function Field({ id, label, hint, error, ...input }, ref) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = `${id}-err`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
      <input
        ref={ref}
        id={id}
        name={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errId].filter(Boolean).join(' ')}
        {...input}
      />
      <p className="error" id={errId}>
        {error}
      </p>
    </div>
  );
});
