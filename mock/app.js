'use strict';
// RaiseTimeLine の画面モック。データはメモリにだけ持ち、読み込み直すと初期状態に戻る。
// 名前・メールアドレス・パスワードはすべて架空の値。

const PAGE = 20;
const MAX_TEXT = 280;
const MAX_BIO = 160;
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 5242880;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// ---------- 架空データ ----------
const now0 = Date.now();
const db = { users: [], posts: [], comments: [], likes: new Set(), follows: [], nextId: 1 };

function addUser(handle, name, bio, email, joinedMonthsAgo) {
  const d = new Date(now0);
  d.setMonth(d.getMonth() - joinedMonthsAgo);
  db.users.push({ handle, name, bio, email, password: 'password123', joinedAt: d.getTime() });
}
addUser('hanako', '山田花子', 'Webアプリを勉強中です。\nReactとSpring Bootを使っています。', 'hanako@example.com', 0);
addUser('taro', '佐藤太郎', 'Javaを勉強中です。', 'taro@example.com', 1);
addUser('misaki', '鈴木美咲', 'デザインとフロントエンドが好きです。', 'misaki@example.com', 2);
addUser('ken', '高橋健', '', 'ken@example.com', 3);
addUser('hana_dev', '花田開発', '表示名がとても長い人のサンプルです。一行に収まらないときは省略されます。', 'hanadev@example.com', 1);
addUser('nobody', '投稿なし', 'まだ投稿もフォローもしていない人です。', 'nobody@example.com', 0);
for (let i = 1; i <= 20; i++) {
  const n = String(i).padStart(2, '0');
  addUser('user' + n, '受講生' + n, '受講生' + n + 'の自己紹介です。', 'user' + n + '@example.com', 1);
}

function sampleImage(label, hue) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500">' +
    '<rect width="800" height="500" fill="hsl(' + hue + ',60%,70%)"/>' +
    '<text x="400" y="270" font-size="64" text-anchor="middle" fill="#fff" font-family="sans-serif">' + label + '</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function addPost(author, text, ago, images) {
  const post = { id: db.nextId++, author, text, createdAt: ago === null ? Date.now() : now0 - ago, images: images || [] };
  db.posts.push(post);
  return post;
}
const p1 = addPost('hanako', '今日はログイン機能を作りました。\n次は画像の投稿です。', 5 * MIN, [sampleImage('画像1', 200), sampleImage('画像2', 30)]);
addPost('taro', 'Spring Bootのテストが通りました。', 30 * 1000);
addPost('misaki', '画面のデザイン案です。', 3 * HOUR, [sampleImage('デザイン案', 280)]);
addPost('ken', '4枚の画像を付けた投稿です。', 26 * HOUR, [1, 2, 3, 4].map((n) => sampleImage('写真' + n, n * 70)));
addPost('hana_dev', 'HTMLは文字として表示されます: <script>alert(1)</script>', 2 * DAY);
for (let i = 0; i < 25; i++) {
  addPost('user' + String((i % 20) + 1).padStart(2, '0'), '受講生の投稿 ' + (i + 1) + ' 件目です。', 3 * DAY + i * HOUR);
}
for (let i = 1; i <= 25; i++) {
  const author = i % 3 === 0 ? 'hanako' : i % 3 === 1 ? 'taro' : 'misaki';
  db.comments.push({ id: db.nextId++, postId: p1.id, author, text: 'コメント ' + i + ' 件目です。', createdAt: p1.createdAt + i * 1000 });
}
['taro', 'misaki', 'ken', 'hanako'].forEach((h) => db.likes.add(p1.id + ':' + h));
db.likes.add(db.posts[1].id + ':hanako');
['taro', 'misaki', 'ken'].concat(db.users.filter((u) => u.handle.startsWith('user')).map((u) => u.handle))
  .forEach((h, i) => db.follows.push({ from: 'hanako', to: h, at: now0 - i * HOUR }));
db.users.filter((u) => u.handle.startsWith('user')).concat([{ handle: 'taro' }, { handle: 'misaki' }])
  .forEach((u, i) => db.follows.push({ from: u.handle, to: 'hanako', at: now0 - i * HOUR }));
db.follows.push({ from: 'taro', to: 'misaki', at: now0 - DAY });

// ---------- データ操作 ----------
const findUser = (h) => db.users.find((u) => u.handle === h);
const findPost = (id) => db.posts.find((p) => p.id === id);
const likeCount = (id) => [...db.likes].filter((k) => k.startsWith(id + ':')).length;
const commentCount = (id) => db.comments.filter((c) => c.postId === id).length;
const isFollowing = (a, b) => db.follows.some((f) => f.from === a && f.to === b);
const followingOf = (h) => db.follows.filter((f) => f.from === h).sort((a, b) => b.at - a.at).map((f) => f.to);
const followersOf = (h) => db.follows.filter((f) => f.to === h).sort((a, b) => b.at - a.at).map((f) => f.from);
const byNewest = (a, b) => b.createdAt - a.createdAt;
const countChars = (s) => [...s.trim()].length;

// ---------- ログインの状態 ----------
const SESSION_KEY = 'raisetimeline-mock-user';
let me = null;
function restoreSession() {
  const h = sessionStorage.getItem(SESSION_KEY);
  me = h && findUser(h) ? h : null;
}
function setSession(h) {
  me = h;
  if (h) sessionStorage.setItem(SESSION_KEY, h); else sessionStorage.removeItem(SESSION_KEY);
}

// ---------- 失敗の再現 ----------
const failSelect = document.getElementById('fail-select');
function shouldFail(kind) {
  if (failSelect.value === kind) { failSelect.value = ''; return true; }
  return false;
}
function checkExpired() {
  if (!shouldFail('expire')) return false;
  setSession(null);
  closeModal(true);
  pendingNotice = 'もう一度ログインしてください';
  navigate('/login?next=' + encodeURIComponent(currentPath()));
  return true;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 400));

// ---------- DOMの小道具 ----------
function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}
const ACTION_FAILED = '操作できませんでした。もう一度お試しください';
const SAVE_FAILED = '保存できませんでした。もう一度お試しください';

function fmtDate(t) {
  const d = new Date(t);
  return d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function relTime(t) {
  const diff = Date.now() - t;
  if (diff < MIN) return '今';
  if (diff < HOUR) return Math.floor(diff / MIN) + '分前';
  if (diff < DAY) return Math.floor(diff / HOUR) + '時間前';
  return new Date(t).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' });
}

// ---------- ルーティング ----------
let pendingNotice = '';
function currentPath() { return location.hash.slice(1) || '/'; }
function navigate(path) {
  if (currentPath() === path) render(); else location.hash = path;
}
function parse(path) {
  const [p, q] = path.split('?');
  return { parts: p.split('/').filter(Boolean), query: new URLSearchParams(q || '') };
}

function render() {
  const path = currentPath();
  const { parts, query } = parse(path);
  const main = document.getElementById('main');
  const publicPage = parts[0] === 'login' || parts[0] === 'signup';
  let view;
  if (publicPage && parts.length === 1) {
    if (me) return navigate('/');
    view = parts[0] === 'login' ? viewLogin(query) : viewSignup(query);
  } else {
    const known = parts.length === 0 ||
      (parts[0] === 'posts' && parts.length === 2) ||
      (parts[0] === 'users' && (parts.length === 2 || (parts.length === 3 && ['following', 'followers'].includes(parts[2])))) ||
      (parts[0] === 'search' && parts.length === 1);
    if (known && !me) return navigate('/login?next=' + encodeURIComponent(path));
    if (!known) view = viewNotFound();
    else if (parts.length === 0) view = viewTimeline(query);
    else if (parts[0] === 'posts') view = viewPost(Number(parts[1]));
    else if (parts[0] === 'search') view = viewSearch(query);
    else if (parts.length === 2) view = viewProfile(parts[1]);
    else view = viewFollowList(parts[1], parts[2]);
  }
  renderHeader();
  main.replaceChildren(view);
  window.scrollTo(0, 0);
  const auto = main.querySelector('[data-autofocus]');
  if (auto) auto.focus();
}

function renderHeader() {
  const header = document.getElementById('header');
  if (!me) { header.hidden = true; header.replaceChildren(); return; }
  const u = findUser(me);
  header.hidden = false;
  header.replaceChildren(
    el('a', { href: '#/', class: 'app-name', onclick: (e) => { e.preventDefault(); navigate('/'); } }, 'RaiseTimeLine'),
    el('button', { class: 'btn icon', 'aria-label': 'ユーザーを探す', onclick: () => navigate('/search') }, '🔍'),
    el('a', { class: 'me', href: '#/users/' + me, title: u.name + ' @' + me }, u.name + ' @' + me),
    el('button', { class: 'btn', onclick: () => { setSession(null); navigate('/login'); } }, 'ログアウト'),
  );
}

// ---------- 共通の部品 ----------
function userLink(handle, extraClass) {
  const u = findUser(handle);
  return el('a', { href: '#/users/' + handle, class: 'who ' + (extraClass || ''), style: 'color:inherit;text-decoration:none' },
    el('span', { class: 'name' }, u.name), ' ', el('span', { class: 'muted' }, '@' + handle));
}

function followButton(handle, onChange) {
  if (handle === me) return null;
  const btn = el('button', { class: 'btn' });
  const paint = () => {
    const on = isFollowing(me, handle);
    btn.textContent = on ? 'フォロー中' : 'フォローする';
    btn.classList.toggle('following', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  btn.addEventListener('click', async () => {
    if (checkExpired()) return;
    const was = isFollowing(me, handle);
    const apply = (on) => {
      db.follows = db.follows.filter((f) => !(f.from === me && f.to === handle));
      if (on) db.follows.push({ from: me, to: handle, at: Date.now() });
      paint();
      if (onChange) onChange();
    };
    apply(!was);
    btn.disabled = true;
    await wait(300);
    btn.disabled = false;
    if (shouldFail('action')) { apply(was); toast(ACTION_FAILED); }
  });
  paint();
  return btn;
}

function userRow(handle) {
  const u = findUser(handle);
  return el('div', { class: 'user-row' },
    el('a', { class: 'info', href: '#/users/' + handle, style: 'color:inherit;text-decoration:none' },
      el('div', { class: 'line' }, el('strong', {}, u.name), ' ', el('span', { class: 'muted' }, '@' + handle)),
      u.bio ? el('div', { class: 'bio' }, u.bio) : null),
    followButton(handle));
}

// 一覧の読み込み中・失敗・空・続きの読み込み（下までスクロールで足す）をまとめて扱う
function pagedList(getItems, renderItem, emptyNode) {
  const box = el('div');
  let limit = PAGE;
  let observer = null;
  async function load() {
    box.replaceChildren(el('p', { class: 'section center muted' }, '読み込み中です'));
    await wait(250);
    if (shouldFail('load')) {
      box.replaceChildren(el('div', { class: 'section center' }, el('p', {}, '読み込めませんでした'),
        el('button', { class: 'btn', onclick: load }, 'もう一度読み込む')));
      return;
    }
    draw();
  }
  function draw() {
    if (observer) { observer.disconnect(); observer = null; }
    const items = getItems();
    if (items.length === 0) { box.replaceChildren(emptyNode()); return; }
    const nodes = items.slice(0, limit).map(renderItem);
    if (items.length > limit) {
      // 一覧の下の目印が見えたら続きを足す。失敗したら自動では取り直さず、ボタンで読み直す
      const mark = el('div', { class: 'section center muted', 'aria-live': 'polite' });
      nodes.push(mark);
      observer = new IntersectionObserver((entries) => {
        if (entries.some((en) => en.isIntersecting)) { observer.disconnect(); more(mark); }
      });
      observer.observe(mark);
    }
    box.replaceChildren(...nodes);
  }
  async function more(mark) {
    mark.replaceChildren('読み込み中…');
    await wait(250);
    if (shouldFail('load')) {
      mark.replaceChildren(el('p', {}, '読み込めませんでした'), el('button', { class: 'btn', onclick: () => more(mark) }, 'もう一度読み込む'));
      return;
    }
    limit += PAGE;
    draw();
  }
  box.reload = () => { limit = PAGE; load(); };
  box.showAll = () => { limit = Infinity; draw(); };
  box.redraw = draw;
  load();
  return box;
}

function postCard(post, opts) {
  const u = findUser(post.author);
  const detail = opts && opts.detail;
  const open = () => navigate('/posts/' + post.id);
  const likeBtn = el('button', { class: 'btn like' });
  const paintLike = () => {
    const on = db.likes.has(post.id + ':' + me);
    likeBtn.replaceChildren((on ? '♥' : '♡') + ' いいね ' + likeCount(post.id));
    likeBtn.classList.toggle('on', on);
    likeBtn.setAttribute('aria-label', (on ? 'いいねを外す' : 'いいねする') + '（' + likeCount(post.id) + '件）');
    likeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  likeBtn.addEventListener('click', async () => {
    if (checkExpired()) return;
    const key = post.id + ':' + me;
    const was = db.likes.has(key);
    const apply = (on) => { if (on) db.likes.add(key); else db.likes.delete(key); paintLike(); };
    apply(!was);
    likeBtn.disabled = true;
    await wait(300);
    likeBtn.disabled = false;
    if (shouldFail('action')) { apply(was); toast(ACTION_FAILED); }
  });
  paintLike();

  const card = el('article', { class: 'card' });
  const delBtn = post.author === me ? el('button', { class: 'btn del', onclick: (e) => confirmDeletePost(post, e.currentTarget, opts) }, '削除') : null;
  const images = post.images.length ? el('div', { class: 'images' + (post.images.length === 1 ? ' one' : '') },
    post.images.map((src, i) => el('button', { 'aria-label': '画像' + (i + 1) + 'を拡大する', onclick: (e) => openViewer(post, i, e.currentTarget) },
      el('img', { src, alt: u.name + 'さんの投稿の画像' + (i + 1) })))) : null;
  card.append(...[
    el('div', { class: 'card-head' }, userLink(post.author),
      el('time', { class: 'time', title: fmtDate(post.createdAt), datetime: new Date(post.createdAt).toISOString() }, relTime(post.createdAt)),
      delBtn),
    detail ? el('p', { class: 'body' }, post.text)
      : el('p', { class: 'body clickable', tabindex: '0', role: 'link', onclick: open, onkeydown: (e) => { if (e.key === 'Enter') open(); } }, post.text),
    images,
    el('div', { class: 'actions' },
      detail ? el('span', { class: 'btn', 'data-comment-count': '' }, '💬 コメント ' + commentCount(post.id))
        : el('button', { class: 'btn', onclick: open, 'aria-label': 'コメント' + commentCount(post.id) + '件を見る' }, '💬 コメント ' + commentCount(post.id)),
      likeBtn)].filter(Boolean));
  return card;
}

// 投稿・コメントの入力欄（文字数・送信中・失敗時の保全）
function composer(opts) {
  const id = 'composer-' + opts.kind;
  const area = el('textarea', { id, placeholder: opts.placeholder, rows: '2', 'aria-describedby': id + '-err' });
  const count = el('span', { class: 'count', 'aria-live': 'polite' }, '0/' + MAX_TEXT);
  const err = el('p', { class: 'error', id: id + '-err', role: 'alert' });
  const submit = el('button', { class: 'btn primary', disabled: true }, opts.button);
  const images = [];
  const previews = el('div', { class: 'previews' });
  const fileInput = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: true, hidden: true });
  const addBtn = opts.withImages ? el('button', { class: 'btn', onclick: () => fileInput.click() }, '画像を追加') : null;
  let sending = false;

  function update() {
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + 'px';
    const n = countChars(area.value);
    count.textContent = n + '/' + MAX_TEXT;
    count.classList.toggle('over', n > MAX_TEXT);
    if (n > MAX_TEXT) err.textContent = MAX_TEXT + '文字以内で入力してください';
    else if (err.textContent === MAX_TEXT + '文字以内で入力してください') err.textContent = '';
    submit.disabled = sending || n === 0 || n > MAX_TEXT;
    submit.textContent = sending ? '送信中' : opts.button;
    if (addBtn) addBtn.disabled = sending || images.length >= MAX_IMAGES;
    previews.replaceChildren(...images.map((img, i) => el('div', { class: 'preview' },
      el('img', { src: img.url, alt: '選んだ画像' + (i + 1) }),
      el('button', { 'aria-label': '画像' + (i + 1) + 'を取り消す', disabled: sending, onclick: () => { images.splice(i, 1); err.textContent = ''; update(); } }, '×'))));
  }
  fileInput.addEventListener('change', () => {
    const errors = [];
    for (const f of fileInput.files) {
      if (images.length >= MAX_IMAGES) { errors.push('画像は4枚まで選べます'); break; }
      if (!['image/jpeg', 'image/png'].includes(f.type)) { errors.push('JPEGかPNGの画像を選んでください'); continue; }
      if (f.size > MAX_IMAGE_BYTES) { errors.push('画像は1枚5MBまでです'); continue; }
      images.push({ url: URL.createObjectURL(f) });
    }
    err.textContent = [...new Set(errors)].join(' ');
    fileInput.value = '';
    update();
  });
  area.addEventListener('input', update);
  submit.addEventListener('click', async () => {
    if (checkExpired()) return;
    sending = true; err.textContent = ''; area.readOnly = true; update();
    await wait();
    sending = false; area.readOnly = false;
    if (shouldFail('save')) { err.textContent = SAVE_FAILED; update(); return; }
    opts.onSubmit(area.value.trim(), images.map((i) => i.url));
    area.value = ''; images.length = 0; update();
  });
  const node = el('div', { class: 'section composer' },
    el('label', { for: id, class: 'muted', style: 'font-size:0.85em' }, opts.label),
    area, previews, err,
    el('div', { class: 'composer-bar' }, addBtn, fileInput, count, submit));
  return node;
}

// ---------- ダイアログ ----------
let modalState = null;
function openModal(content, opts) {
  closeModal(true);
  const root = document.getElementById('modal-root');
  const backdrop = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: 'modal ' + (opts.className || ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.label, tabindex: '-1' });
  box.append(content);
  backdrop.append(box);
  root.replaceChildren(backdrop);
  modalState = { opener: opts.opener, busy: () => (opts.busy ? opts.busy() : false), onKey: opts.onKey };
  if (opts.closeOnBackdrop) backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
  (opts.initialFocus || box.querySelector('button, input, textarea')).focus();
}
function closeModal(silent) {
  if (!modalState) return;
  if (!silent && modalState.busy()) return;
  const opener = modalState.opener;
  modalState = null;
  document.getElementById('modal-root').replaceChildren();
  if (!silent && opener && document.contains(opener)) opener.focus();
}
document.addEventListener('keydown', (e) => {
  if (!modalState) return;
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
  if (e.key === 'Tab') {
    const items = [...document.querySelectorAll('#modal-root button:not(:disabled), #modal-root input, #modal-root textarea')];
    const root = document.getElementById('modal-root');
    if (!items.length) { e.preventDefault(); root.querySelector('[role=dialog]').focus(); return; }
    const first = items[0], last = items[items.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    return;
  }
  if (modalState.onKey) modalState.onKey(e);
});

function confirmDialog(message, label, opener, onConfirm) {
  let busy = false;
  const cancel = el('button', { class: 'btn', onclick: () => closeModal() }, 'キャンセル');
  const ok = el('button', { class: 'btn danger' }, '削除する');
  ok.addEventListener('click', async () => {
    if (checkExpired()) return;
    busy = true; ok.disabled = true; cancel.disabled = true; ok.textContent = '送信中';
    await wait();
    busy = false;
    if (shouldFail('action')) { closeModal(); toast(ACTION_FAILED); return; }
    closeModal(true);
    onConfirm();
    // 押したボタンは消えるため、画面の先頭へフォーカスを移す
    document.getElementById('main').focus();
  });
  openModal(el('div', {}, el('p', {}, message), el('div', { class: 'buttons' }, cancel, ok)),
    { label, opener, initialFocus: cancel, busy: () => busy });
}

function confirmDeletePost(post, opener, opts) {
  confirmDialog('この投稿を削除しますか？画像・いいね・コメントも削除され、元に戻せません', '投稿の削除確認', opener, () => {
    db.posts = db.posts.filter((p) => p.id !== post.id);
    db.comments = db.comments.filter((c) => c.postId !== post.id);
    db.likes = new Set([...db.likes].filter((k) => !k.startsWith(post.id + ':')));
    if (opts && opts.detail) navigate('/');
    else if (opts && opts.onDeleted) opts.onDeleted();
  });
}

function openViewer(post, index, opener) {
  let i = index;
  const img = el('img');
  const counter = el('p');
  const prev = el('button', { class: 'btn', onclick: () => go(-1) }, '前へ');
  const next = el('button', { class: 'btn', onclick: () => go(1) }, '次へ');
  const close = el('button', { class: 'btn', onclick: () => closeModal() }, '閉じる');
  const multi = post.images.length > 1;
  const name = findUser(post.author).name;
  function paint() {
    img.src = post.images[i];
    img.alt = name + 'さんの投稿の画像' + (i + 1);
    counter.textContent = (i + 1) + '/' + post.images.length;
    prev.disabled = i === 0;
    next.disabled = i === post.images.length - 1;
  }
  function go(d) {
    const n = i + d;
    if (n < 0 || n >= post.images.length) return;
    i = n; paint();
    if (document.activeElement && document.activeElement.disabled) close.focus();
  }
  paint();
  openModal(el('div', {}, img, counter, el('div', { class: 'buttons' }, multi ? prev : null, close, multi ? next : null)), {
    label: '画像の拡大', className: 'viewer', opener, initialFocus: close, closeOnBackdrop: true,
    onKey: (e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); },
  });
}

function openProfileEditor(opener, onSaved) {
  const u = findUser(me);
  let busy = false;
  const nameInput = el('input', { id: 'edit-name', value: u.name, 'aria-describedby': 'edit-name-err' });
  const nameErr = el('p', { class: 'error', id: 'edit-name-err' });
  const bio = el('textarea', { id: 'edit-bio', rows: '4', 'aria-describedby': 'edit-bio-count edit-bio-err' });
  bio.value = u.bio;
  const bioCount = el('p', { class: 'hint', id: 'edit-bio-count' });
  const bioErr = el('p', { class: 'error', id: 'edit-bio-err' });
  const saveErr = el('p', { class: 'error', role: 'alert' });
  const cancel = el('button', { class: 'btn', onclick: () => closeModal() }, 'キャンセル');
  const save = el('button', { class: 'btn primary' }, '保存する');
  const paint = () => { bioCount.textContent = countChars(bio.value) + '/' + MAX_BIO; };
  bio.addEventListener('input', paint);
  paint();
  save.addEventListener('click', async () => {
    const name = nameInput.value.trim();
    nameErr.textContent = !name ? '表示名を入力してください' : [...name].length > 30 ? '表示名は30文字までです' : /\n/.test(name) ? '表示名に改行は使えません' : '';
    bioErr.textContent = countChars(bio.value) > MAX_BIO ? '自己紹介は160文字までです' : '';
    if (nameErr.textContent || bioErr.textContent) return;
    if (checkExpired()) return;
    busy = true; save.disabled = true; cancel.disabled = true; save.textContent = '送信中'; saveErr.textContent = '';
    await wait();
    busy = false; save.disabled = false; cancel.disabled = false; save.textContent = '保存する';
    if (shouldFail('save')) { saveErr.textContent = SAVE_FAILED; return; }
    u.name = name; u.bio = bio.value.trim();
    closeModal();
    onSaved();
  });
  openModal(el('div', {},
    el('h2', { style: 'margin-top:0' }, 'プロフィールの編集'),
    el('div', { class: 'field' }, el('label', { for: 'edit-name' }, '表示名'), nameInput, nameErr),
    el('div', { class: 'field' }, el('label', { for: 'edit-bio' }, '自己紹介'), bio, bioCount, bioErr),
    saveErr,
    el('div', { class: 'buttons' }, cancel, save)),
  { label: 'プロフィールの編集', opener, initialFocus: nameInput, busy: () => busy });
}

// ---------- SCR-01 ユーザー登録・SCR-02 ログイン ----------
function field(id, label, hint, attrs) {
  const input = el('input', Object.assign({ id, name: id, 'aria-describedby': id + '-err' }, attrs || {}));
  const err = el('p', { class: 'error', id: id + '-err' });
  return { input, err, node: el('div', { class: 'field' }, el('label', { for: id }, label), hint ? el('p', { class: 'hint' }, hint) : null, input, err) };
}

const MOCK_INVITE_CODE = 'DummyInviteCode1';
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK = 15 * MIN;
const loginFailures = new Map(); // メールアドレス → { count, until }

function viewSignup(query) {
  const email = field('email', 'メールアドレス', 'ほかのユーザーには表示されません', { type: 'email', autocomplete: 'email', 'data-autofocus': true });
  const pw = field('password', 'パスワード', '半角の英字・数字・記号で8文字以上', { type: 'password', autocomplete: 'new-password' });
  const handle = field('handle', 'ユーザーID', '半角の英小文字・数字・_で3〜15文字', { autocomplete: 'username' });
  const name = field('name', '表示名', '30文字まで');
  const invite = field('inviteCode', '招待コード', '運営から受け取ったコード', { autocomplete: 'off', autocapitalize: 'none' });
  const submit = el('button', { class: 'btn primary', type: 'submit' }, '登録する');
  const form = el('form', { class: 'form', novalidate: true },
    el('h1', {}, 'ユーザー登録'), email.node, pw.node, handle.node, name.node, invite.node, submit,
    el('p', {}, 'アカウントをお持ちの方 ', el('a', { href: '#/login' + (query.get('next') ? '?next=' + encodeURIComponent(query.get('next')) : '') }, 'ログインへ')),
    el('p', { class: 'demo-note' }, 'モック用の架空の招待コード：' + MOCK_INVITE_CODE));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = { email: email.input.value.trim().toLowerCase(), pw: pw.input.value, handle: handle.input.value.trim(), name: name.input.value.trim() };
    email.err.textContent = !v.email ? 'メールアドレスを入力してください'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) || v.email.length > 254 ? 'メールアドレスの形式で入力してください' : '';
    pw.err.textContent = !/^[\x21-\x7e]{8,72}$/.test(v.pw) ? 'パスワードは半角の英字・数字・記号で8〜72文字です' : '';
    handle.err.textContent = !/^[a-z0-9_]{3,15}$/.test(v.handle) ? 'ユーザーIDは半角の英小文字・数字・_で3〜15文字です' : '';
    name.err.textContent = !v.name ? '表示名を入力してください' : [...v.name].length > 30 ? '表示名は30文字までです' : '';
    invite.err.textContent = '';
    const fields = [email, pw, handle, name, invite];
    const firstBad = () => fields.find((f) => f.err.textContent);
    // 形、招待コード、登録済みの順に確かめる。招待コードを知らない人に、登録済みかどうかを答えないため
    if (!firstBad()) {
      const code = invite.input.value.trim();
      invite.err.textContent = !code ? '招待コードを入力してください' : code !== MOCK_INVITE_CODE ? '招待コードが違います' : '';
    }
    if (!firstBad()) {
      if (db.users.some((u) => u.email === v.email)) email.err.textContent = 'このメールアドレスは使えません';
      if (findUser(v.handle)) handle.err.textContent = 'このユーザーIDは使えません';
    }
    const bad = firstBad();
    if (bad) { bad.input.focus(); return; }
    submit.disabled = true; submit.textContent = '送信中';
    await wait();
    db.users.push({ handle: v.handle, name: v.name, bio: '', email: v.email, password: v.pw, joinedAt: Date.now() });
    setSession(v.handle);
    navigate(query.get('next') || '/');
  });
  return form;
}

function viewLogin(query) {
  const email = field('email', 'メールアドレス', null, { type: 'email', autocomplete: 'email', 'data-autofocus': true });
  const pw = field('password', 'パスワード', null, { type: 'password', autocomplete: 'current-password' });
  const formErr = el('p', { class: 'error', role: 'alert' }, pendingNotice);
  pendingNotice = '';
  const submit = el('button', { class: 'btn primary', type: 'submit' }, 'ログイン');
  const next = query.get('next');
  const form = el('form', { class: 'form', novalidate: true },
    el('h1', {}, 'ログイン'), formErr, email.node, pw.node, submit,
    el('p', {}, 'アカウントをお持ちでない方 ', el('a', { href: '#/signup' + (next ? '?next=' + encodeURIComponent(next) : '') }, '新規登録へ')),
    el('p', { class: 'demo-note' }, 'モック用の架空アカウント：hanako@example.com ／ password123（ほかに taro@example.com なども同じパスワード）'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true; submit.textContent = '送信中';
    await wait();
    submit.disabled = false; submit.textContent = 'ログイン';
    const mail = email.input.value.trim().toLowerCase();
    let failed = loginFailures.get(mail);
    if (!failed || failed.until <= Date.now()) failed = { count: 0 };
    if (failed.count >= LOGIN_MAX_FAILURES) {
      formErr.textContent = 'ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください';
      return;
    }
    const u = db.users.find((x) => x.email === mail && x.password === pw.input.value);
    if (u) loginFailures.delete(mail);
    // 空の項目があれば、本物は照合の前に断るため数えない
    else if (mail && pw.input.value) loginFailures.set(mail,{ count: failed.count + 1, until: Date.now() + LOGIN_LOCK });
    if (!u) { formErr.textContent = 'メールアドレスかパスワードが違います'; pw.input.value = ''; pw.input.focus(); return; }
    setSession(u.handle);
    navigate(next || '/');
  });
  return form;
}

// ---------- SCR-03 タイムライン ----------
function viewTimeline(query) {
  const tab = query.get('tab') === 'following' ? 'following' : 'all';
  const getPosts = () => {
    const visible = tab === 'following' ? new Set(followingOf(me).concat(me)) : null;
    return db.posts.filter((p) => !visible || visible.has(p.author)).sort(byNewest);
  };
  let list;
  const empty = () => tab === 'following'
    ? el('div', { class: 'section center' }, el('p', {}, 'フォロー中の人の投稿がここに出ます'), el('a', { href: '#/search' }, 'ユーザーを探す'))
    : el('p', { class: 'section center' }, 'まだ投稿がありません。最初の投稿をしてみましょう');
  const tabBtn = (key, label) => el('button', { class: 'tab', role: 'tab', 'aria-selected': tab === key ? 'true' : 'false',
    onclick: () => navigate(key === 'following' ? '/?tab=following' : '/') }, label);
  list = pagedList(getPosts, (p) => postCard(p, { onDeleted: () => list.redraw() }), empty);
  return el('div', {},
    composer({ kind: 'post', label: '投稿の本文', placeholder: 'いまどうしてる？', button: '投稿する', withImages: true,
      onSubmit: (text, images) => { addPost(me, text, null, images); list.reload(); } }),
    el('div', { class: 'section tabs', role: 'tablist' }, tabBtn('all', '全員'), tabBtn('following', 'フォロー中'),
      el('span', { class: 'spacer' }), el('button', { class: 'btn', onclick: () => list.reload() }, '更新')),
    list);
}

// ---------- SCR-04 投稿の詳細 ----------
function viewPost(id) {
  const post = findPost(id);
  if (!post) return notFoundBlock('この投稿は見つかりません');
  const wrap = el('div');
  const refreshCard = () => { const card = postCard(findPost(id), { detail: true }); wrap.querySelector('.card').replaceWith(card); };
  const getComments = () => db.comments.filter((c) => c.postId === id).sort((a, b) => a.createdAt - b.createdAt);
  let list;
  const renderComment = (c) => el('div', { class: 'card' },
    el('div', { class: 'card-head' }, userLink(c.author),
      el('time', { class: 'time', title: fmtDate(c.createdAt) }, relTime(c.createdAt)),
      c.author === me ? el('button', { class: 'btn del', onclick: (e) => confirmDialog('このコメントを削除しますか？元に戻せません', 'コメントの削除確認', e.currentTarget, () => {
        db.comments = db.comments.filter((x) => x.id !== c.id); list.redraw(); refreshCard();
      }) }, '削除') : null),
    el('p', { class: 'body' }, c.text));
  list = pagedList(getComments, renderComment, () => el('p', { class: 'section center' }, 'まだコメントがありません'));
  wrap.append(
    el('div', { class: 'section' }, el('button', { class: 'btn', onclick: () => navigate('/') }, '戻る')),
    postCard(post, { detail: true }),
    composer({ kind: 'comment', label: 'コメントの本文', placeholder: 'コメントを入力', button: 'コメントする',
      onSubmit: (text) => {
        db.comments.push({ id: db.nextId++, postId: id, author: me, text, createdAt: Date.now() });
        // 古い順のため、残りを読み込んでから最後に足す
        refreshCard();
        list.showAll();
      } }),
    list);
  return wrap;
}

// ---------- SCR-05 プロフィール ----------
function viewProfile(handle) {
  const u = findUser(handle);
  if (!u) return notFoundBlock('このユーザーは見つかりません');
  const joined = new Date(u.joinedAt);
  const stats = el('div', { class: 'stats' });
  const paintStats = () => stats.replaceChildren(
    el('span', {}, joined.getFullYear() + '年' + (joined.getMonth() + 1) + '月に登録'),
    el('span', {}, '投稿 ' + db.posts.filter((p) => p.author === handle).length),
    el('a', { href: '#/users/' + handle + '/following' }, 'フォロー中 ' + followingOf(handle).length),
    el('a', { href: '#/users/' + handle + '/followers' }, 'フォロワー ' + followersOf(handle).length));
  paintStats();
  const action = handle === me
    ? el('button', { class: 'btn', id: 'edit-profile', onclick: (e) => openProfileEditor(e.currentTarget, () => { render(); document.getElementById('edit-profile').focus(); }) }, '編集')
    : followButton(handle, paintStats);
  let list;
  list = pagedList(() => db.posts.filter((p) => p.author === handle).sort(byNewest),
    (p) => postCard(p, { onDeleted: () => { list.redraw(); paintStats(); } }),
    () => el('p', { class: 'section center' }, 'まだ投稿がありません'));
  return el('div', {},
    el('div', { class: 'section profile' },
      el('div', { class: 'profile-top' }, el('div', {}, el('h1', {}, u.name), el('div', { class: 'muted' }, '@' + handle)), action),
      u.bio ? el('p', { class: 'body' }, u.bio) : null,
      stats),
    list);
}

// ---------- SCR-07 ユーザー検索 ----------
function viewSearch(query) {
  const q = (query.get('q') || '').trim();
  const input = el('input', { id: 'search-q', placeholder: 'ユーザーIDを入力', value: q, 'data-autofocus': true, 'aria-describedby': 'search-err' });
  const btn = el('button', { class: 'btn primary', type: 'submit', disabled: !q.trim() }, '検索');
  const err = el('p', { class: 'error', id: 'search-err' });
  input.addEventListener('input', () => { btn.disabled = !input.value.trim(); });
  const form = el('form', { class: 'section', role: 'search' },
    el('label', { for: 'search-q', class: 'muted', style: 'font-size:0.85em' }, 'ユーザーID'),
    el('div', { class: 'search-row' }, input, btn), err);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (v) navigate('/search?q=' + encodeURIComponent(v));
  });
  let results;
  const norm = q.trim().replace(/^@/, '').toLowerCase();
  if (!q) results = el('p', { class: 'section center muted' }, 'ユーザーIDの先頭の文字を入力してください');
  else if (!/^[a-z0-9_]{1,15}$/.test(norm)) {
    err.textContent = 'ユーザーIDは半角の英数字と_で15文字までです';
    results = el('div');
  } else {
    results = pagedList(() => db.users.map((u) => u.handle).filter((h) => h.startsWith(norm))
      .sort((a, b) => (a === norm ? -1 : b === norm ? 1 : a.localeCompare(b))),
    userRow, () => el('p', { class: 'section center' }, '該当するユーザーはいません'));
  }
  return el('div', {}, form, results);
}

// ---------- SCR-08 フォローの一覧 ----------
function viewFollowList(handle, kind) {
  const u = findUser(handle);
  if (!u) return notFoundBlock('このユーザーは見つかりません');
  const tabBtn = (key, label) => el('button', { class: 'tab', role: 'tab', 'aria-selected': kind === key ? 'true' : 'false',
    onclick: () => navigate('/users/' + handle + '/' + key) }, label);
  // 一覧は開いた時点のものを使い、解除してもその場では消さない
  const snapshot = kind === 'following' ? followingOf(handle) : followersOf(handle);
  return el('div', {},
    el('div', { class: 'section' },
      el('div', { class: 'card-head' }, el('button', { class: 'btn', onclick: () => navigate('/users/' + handle) }, '戻る'),
        el('span', { class: 'who' }, el('strong', {}, u.name), ' ', el('span', { class: 'muted' }, '@' + handle))),
      el('div', { class: 'tabs', role: 'tablist', style: 'margin-top:8px' }, tabBtn('following', 'フォロー中'), tabBtn('followers', 'フォロワー'))),
    pagedList(() => snapshot, userRow, () => el('p', { class: 'section center' }, kind === 'following' ? 'まだ誰もフォローしていません' : 'まだフォロワーがいません')));
}

// ---------- SCR-06 見つからない画面 ----------
function notFoundBlock(message) {
  return el('div', { class: 'section center' }, el('p', {}, message), el('a', { href: '#/' }, 'タイムラインへ'));
}
function viewNotFound() {
  return el('div', { class: 'section center' }, el('h1', {}, 'ページが見つかりません'), el('a', { href: '#/' }, 'タイムラインへ'));
}

// ---------- 起動 ----------
restoreSession();
window.addEventListener('hashchange', () => { closeModal(true); render(); });
render();
