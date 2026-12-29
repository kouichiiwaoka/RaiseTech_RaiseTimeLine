// 画面のURL（/posts/1 など）を直接開いたときに、Reactの入口の index.html を返す。
// CloudFront Functions（cloudfront-js-2.0）で、/api/* 以外の経路だけに付ける。
// 最後の区切りに「.」があるパスはファイルとみなし、そのまま渡す。画面のURLに「.」は入らない。
function handler(event) {
  var request = event.request;
  var lastSegment = request.uri.substring(request.uri.lastIndexOf('/') + 1);
  if (!lastSegment.includes('.')) {
    request.uri = '/index.html';
  }
  return request;
}
