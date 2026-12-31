/** 投稿の画像のルール（docs/design/functional-specification.md「投稿の画像」）と、選んだときの文言（docs/design/screen-design.md「SCR-03」）。 */
export const IMAGES_MAX = 4;
export const IMAGE_BYTES_MAX = 5_242_880;
export const IMAGE_PIXELS_MAX = 40_000_000;
export const IMAGE_TYPES = ['image/jpeg', 'image/png'];

export const TOO_MANY = '画像は4枚まで選べます';
export const TOO_LARGE = '画像は1枚5MBまでです';
export const TOO_MANY_PIXELS = '画像の縦横が大きすぎます';
export const WRONG_TYPE = 'JPEGかPNGの画像を選んでください';

/** 画像の縦横を読む。読めなければnullを返し、判断はAPIに任せる。テストで差し替えられるよう外に出す。 */
export async function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  // Stryker disable next-line ConditionalExpression: 関数が無ければ下の呼び出しが例外になり、同じnullを返す
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/**
 * 選んだファイルを確かめ、加えるものと最初の誤りの文言を返す。種類と大きさは手元で分かるため先に見る。
 * 種類は申告（file.type）で見るため、拡張子を変えたファイルはAPIが中身で断る。
 */
export async function checkImages(
  files: File[],
  already: number,
  readSize: (file: File) => Promise<{ width: number; height: number } | null> = readImageSize,
): Promise<{ accepted: File[]; error: string }> {
  const accepted: File[] = [];
  let error = '';
  for (const file of files) {
    let reason = '';
    if (already + accepted.length >= IMAGES_MAX) reason = TOO_MANY;
    else if (!IMAGE_TYPES.includes(file.type)) reason = WRONG_TYPE;
    else if (file.size > IMAGE_BYTES_MAX) reason = TOO_LARGE;
    else {
      const size = await readSize(file);
      if (size && size.width * size.height > IMAGE_PIXELS_MAX) reason = TOO_MANY_PIXELS;
    }
    if (reason) error ||= reason;
    else accepted.push(file);
  }
  return { accepted, error };
}
