import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Field } from './Field';

describe('Field', () => {
  it('FI-1 補足もエラーも無ければ、ラベルだけが付き、誤りの印は付かない', () => {
    render(<Field id="name" label="表示名" />);
    const input = screen.getByRole('textbox', { name: '表示名' });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAttribute('aria-describedby', 'name-err');
    expect(input).toHaveAccessibleDescription('');
    expect(document.querySelector('.hint')).not.toBeInTheDocument();
  });

  it('FI-1 補足とエラーを入力欄の説明として結び付け、誤りの印を付ける', () => {
    render(<Field id="name" label="表示名" hint="30文字まで" error="表示名を入力してください" />);
    const input = screen.getByRole('textbox', { name: '表示名' });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('30文字まで 表示名を入力してください');
  });

  it('FI-2 refと入力欄の属性を入力欄に渡す', async () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn();
    render(<Field ref={ref} id="email" label="メールアドレス" type="email" autoComplete="email" onChange={onChange} />);
    const input = screen.getByLabelText('メールアドレス');
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('autocomplete', 'email');
    expect(input).toHaveAttribute('name', 'email');
    await userEvent.type(input, 'a');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
