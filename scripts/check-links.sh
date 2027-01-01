#!/usr/bin/env bash
# 文書とIssue・PR・コメントにある、このリポジトリ内へのリンクが切れていないかを調べる。書き換えはしない。
#
# 使い方（リポジトリのルートで、最新のmainで実行。使うときは operations/documentation-rules.md「リンクの確認」）:
#   scripts/check-links.sh
#
# - 手元の文書にあるファイルと見出しを基準にする。IssueのリンクはmainのURLなので、マージの前に実行すると結果がずれる。
# - 切れたリンクがあれば一覧を出し、終了コード1で終わる。調べられなかったときは終了コード2で終わる。
# - リポジトリの外のURLと、コードの中（バッククォートで囲んだ部分）は調べない。
# - 絵文字を含む見出しと、文の下に --- を置いた見出しは、あっても「見出しなし」と出ることがある。
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -ne 0 ]; then
  echo "使い方: scripts/check-links.sh（引数はありません）" >&2
  exit 2
fi
for tool in gh git python3; do
  if ! command -v "$tool" >/dev/null; then
    echo "$tool が入っていません" >&2
    exit 2
  fi
done

python3 -I - <<'PYTHON'
import json
import os
import re
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote


def run(*args):
    try:
        return subprocess.run(args, check=True, capture_output=True, text=True).stdout
    except subprocess.CalledProcessError as e:
        print(f"調べられませんでした: {' '.join(args)}\n{e.stderr}", file=sys.stderr)
        sys.exit(2)


REPO = json.loads(run("gh", "repo", "view", "--json", "url"))["url"]
API = "repos/" + REPO.removeprefix("https://github.com/")
files = set(run("git", "-c", "core.quotePath=false", "ls-files").splitlines())
dirs = {"."}
for name in files:
    parent = os.path.dirname(name)
    while parent:
        dirs.add(parent)
        parent = os.path.dirname(parent)


def strip_fences(text):
    return re.sub(r"(?ms)^[ \t]*(```|~~~).*?^[ \t]*\1[`~]*[ \t]*$", "", text.replace("\r", ""))


def strip_code(text):
    return re.sub(r"(`+)(?!`).+?(?<!`)\1(?!`)", "", strip_fences(text))


anchor_cache = {}


def anchors(path):
    """GitHubが見出しに付けるIDを求める。"""
    if path not in anchor_cache:
        with open(path, encoding="utf-8") as f:
            text = strip_fences(f.read())
        seen, found = Counter(), set()
        for heading in re.findall(r"(?m)^#{1,6}[ \t]+(.+?)[ \t]*#*$", text):
            heading = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)
            slug = re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-")
            found.add(f"{slug}-{seen[slug]}" if seen[slug] else slug)
            seen[slug] += 1
        found |= set(re.findall(r'(?:id|name)="([^"]+)"', text))
        anchor_cache[path] = found
    return anchor_cache[path]


def check_path(path, fragment):
    path = os.path.normpath(path)
    if path not in files and path not in dirs:
        return "ファイルなし"
    if fragment and path.endswith(".md") and path in files and not re.match(r"L\d+", fragment):
        if unquote(fragment).lower() not in anchors(path):
            return "見出しなし"
    return None


def check_url(url, doc):
    """(調べる対象か, 切れている理由)を返す。docは文書のパスで、IssueとPRならNone。"""
    m = re.match(re.escape(REPO) + r"/(?:blob|tree|raw)/([^/#?]+)(?:/([^#?]*))?(?:\?[^#]*)?(?:#(.*))?$", url)
    if m:
        if re.fullmatch(r"[0-9a-f]{40}", m[1]):
            return False, None
        if m[1] != "main":
            return True, "main以外のブランチ"
        return True, check_path(unquote(m[2] or "."), m[3])
    m = re.match(re.escape(REPO) + r"/(?:issues|pull)/(\d+)", url)
    if m:
        return True, None if int(m[1]) in numbers else "Issueなし"
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]*:|//", url):
        return False, None
    if doc is None:
        return True, "URLでない書き方"
    path, _, fragment = url.partition("#")
    return True, check_path(os.path.join(os.path.dirname(doc), unquote(path)) if path else doc, fragment)


def links(text):
    text = strip_code(text or "")
    found = re.findall(r"\]\(<?([^)\s>]+)", text)
    found += re.findall(r'(?:href|src)="([^"]+)"', text)
    found += re.findall(r"(?m)^\[[^\]]+\]:\s*(\S+)", text)
    found += re.findall(r'(?<![(<"\w])https?://[^\s)>\]"、。）」]+', text)
    return found


def fetch(path):
    return [item for page in json.loads(run("gh", "api", "--paginate", "--slurp", path)) for item in page]


with ThreadPoolExecutor(3) as pool:
    issues, comments, reviews = pool.map(
        fetch,
        [f"{API}/issues?state=all&per_page=100", f"{API}/issues/comments?per_page=100", f"{API}/pulls/comments?per_page=100"],
    )
numbers = {i["number"] for i in issues}

sources = []
docs = sorted(f for f in files if f.endswith(".md") and os.path.exists(f))
for doc in docs:
    with open(doc, encoding="utf-8") as f:
        sources.append((doc, doc, f.read()))
for i in issues:
    sources.append((i["html_url"], None, i["body"]))
for c in comments + reviews:
    sources.append((c["html_url"], None, c["body"]))

checked, broken = 0, []
for label, doc, text in sources:
    for url in links(text):
        target, reason = check_url(url, doc)
        checked += target
        if reason:
            broken.append((label, reason, url))

if run("git", "rev-parse", "HEAD") != run("git", "rev-parse", "origin/main") or run("git", "status", "--porcelain"):
    print("注意: 手元がorigin/mainと違います。Issueのリンクの結果は、マージした後に実行し直して確かめてください")
print(f"文書{len(docs)}件、IssueとPR{len(issues)}件、コメント{len(comments) + len(reviews)}件の、リンク{checked}件を調べました")
for label, reason, url in broken:
    print(f"{reason}\n  場所: {label}\n  リンク: {url}")
if broken:
    print(f"切れたリンクが{len(broken)}件あります")
    sys.exit(1)
print("切れたリンクはありません")
PYTHON
