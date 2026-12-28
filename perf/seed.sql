-- パフォーマンステスト用の架空のデータ。scripts/run-perf.sh が、使い捨てのDB raisetimeline_perf だけに流す。
-- 前提: APIの起動で表ができていて、APIで登録した1人（id 1）だけがいる。その人のパスワードのハッシュを全員に写す。
-- 毎回同じデータになるよう、乱数の種を固定し、ほかは番号からの計算で割り当てる。
--
-- ユーザーの役割（perf/scenarios.ts も同じ番号を使う）
--   1〜1799    : 普通の人。投稿の数は番号の小さい人ほど多い。25人か26人と、1800番をフォローする
--   1800       : フォロワーの多い人（1,799人）
--   1801〜1900 : 投稿の少ない人だけを20人フォローする人
--   1901〜2000 : 投稿の少ない人。1801番からの200人は、最も古い投稿を2件ずつ持つ
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF current_database() <> 'raisetimeline_perf' THEN
    RAISE EXCEPTION '使い捨てのDB raisetimeline_perf ではないため、何も書きません: %', current_database();
  END IF;
  IF (SELECT count(*) FROM users) <> 1 OR (SELECT max(id) FROM users) <> 1 THEN
    RAISE EXCEPTION 'ユーザーがid 1の1人だけではないため、何も書きません';
  END IF;
END $$;

BEGIN;
SELECT setseed(0.102) \g /dev/null

INSERT INTO users (email, password_hash, handle, display_name, bio)
SELECT 'perf' || n || '@example.com', t.password_hash,
  (ARRAY['hana','haru','sakura','yuki','sora','ren','mio','riku','aoi','kai'])[n % 10 + 1] || '_' || n,
  '架空の利用者' || n, repeat('架空の自己紹介です。', n % 10)
FROM generate_series(2, 2000) n, (SELECT password_hash FROM users WHERE id = 1) t
ORDER BY n;

INSERT INTO posts (user_id, body, created_at)
SELECT CASE WHEN n <= 400 THEN 1801 + (n - 1) % 200 ELSE 1 + floor(1800 * power(random(), 2))::int END,
  repeat('架空の投稿です。', 1 + n % 30), now() - (100001 - n) * interval '1 minute'
FROM generate_series(1, 100000) n
ORDER BY n;

-- 投稿の1割に画像の行を付ける。ファイルは作らないため、画像の取得には使えない
INSERT INTO post_images (post_id, position, storage_key, content_type, width, height)
SELECT n, 1, 'perf-' || n, 'image/jpeg', 1200, 900 FROM generate_series(10, 100000, 10) n;

-- 最新の200件に1,000ずつ、残りに3つか4つ。1つの投稿の行が表の中で固まらないよう、kの順に入れる
INSERT INTO likes (post_id, user_id)
SELECT n, (n * 37 + k) % 2000 + 1
FROM generate_series(1, 100000) n,
  LATERAL generate_series(1, CASE WHEN n > 99800 THEN 1000 WHEN n <= 600 THEN 4 ELSE 3 END) k
ORDER BY k, n;

-- 最新の200件に100ずつ、残りに1つか2つ
INSERT INTO comments (post_id, user_id, body)
SELECT n, (n * 41 + k) % 2000 + 1, repeat('架空のコメントです。', 1 + (n + k) % 10)
FROM generate_series(1, 100000) n,
  LATERAL generate_series(1, CASE WHEN n > 99800 THEN 100 WHEN n <= 80200 THEN 2 ELSE 1 END) k
ORDER BY k, n;

-- 61と1799は互いに素で、同じ相手と自分自身には当たらない
INSERT INTO follows (follower_id, followee_id)
SELECT follower, followee FROM (
  SELECT 0 AS k, f AS follower, 1800 AS followee FROM generate_series(1, 1799) f
  UNION ALL
  SELECT k, f, (f - 1 + 61 * k) % 1799 + 1
  FROM generate_series(1, 1799) f, LATERAL generate_series(1, CASE WHEN f <= 1226 THEN 26 ELSE 25 END) k
  UNION ALL
  SELECT k, f, 1901 + (f + k) % 100 FROM generate_series(1801, 1900) f, generate_series(1, 20) k
) x
ORDER BY k, follower;

-- 件数と偏りが決めたとおりかを確かめる。違えば全部を取り消す
DO $$
DECLARE
  actual text;
  expected text := 'users=2000 posts=100000 likes=500000 comments=200000 follows=50000 '
    || 'maxPostId=100000 likesOnNewest=1000 mostFollowers=1799 sparseFollowers=100';
BEGIN
  SELECT format('users=%s posts=%s likes=%s comments=%s follows=%s maxPostId=%s likesOnNewest=%s mostFollowers=%s sparseFollowers=%s',
    (SELECT count(*) FROM users), (SELECT count(*) FROM posts), (SELECT count(*) FROM likes),
    (SELECT count(*) FROM comments), (SELECT count(*) FROM follows), (SELECT max(id) FROM posts),
    (SELECT count(*) FROM likes WHERE post_id = 100000),
    (SELECT max(c) FROM (SELECT count(*) AS c FROM follows GROUP BY followee_id) a),
    (SELECT count(*) FROM (
      SELECT follower_id FROM follows f
      JOIN (SELECT user_id, count(*) AS c FROM posts GROUP BY user_id) p ON p.user_id = f.followee_id
      GROUP BY follower_id HAVING max(p.c) = 2) b))
  INTO actual;
  IF actual <> expected THEN
    RAISE EXCEPTION 'データが決めたとおりではありません。実際: % 期待: %', actual, expected;
  END IF;
  RAISE NOTICE 'データ: %', actual;
END $$;
COMMIT;

-- 測る途中で自動のVACUUMと書き出しが走ると結果がぶれるため、先に済ませる
VACUUM (ANALYZE);
CHECKPOINT;
