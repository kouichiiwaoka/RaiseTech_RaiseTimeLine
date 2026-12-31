import { Link } from 'react-router';

/** SCR-06 見つからない画面（docs/design/screen-design.md）。ログインしていなくても出す。 */
export function NotFoundPage() {
  return (
    <main className="page center">
      <h1>ページが見つかりません</h1>
      <p>
        <Link to="/">タイムラインへ</Link>
      </p>
    </main>
  );
}
