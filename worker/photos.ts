// 照片存在獨立的 D1 資料庫 fish-photos（binding PHOTOS）的 photos 表，跟紀錄、天氣分開，各自有 500MB 上限。
// D1 單筆資料上限約 2MB，前端上傳前已縮到長邊 1440px JPEG（目標約 300KB 以內），
// 另外存一張約 360px 的縮圖（約 20–30KB），清單和表單用縮圖，放大才載入原圖。

export const MAX_PHOTO_BYTES = 1_800_000;

export async function putPhoto(db: D1Database, key: string, contentType: string, data: ArrayBuffer) {
  await db
    .prepare("INSERT INTO photos (key, content_type, size, data) VALUES (?, ?, ?, ?)")
    .bind(key, contentType, data.byteLength, data)
    .run();
}

export const MAX_THUMB_BYTES = 200_000;

const toBytes = (v: ArrayBuffer | number[]) => (v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v));

/** 讀照片；thumb = true 時讀縮圖，舊照片沒有縮圖就退回原圖 */
export async function getPhoto(db: D1Database, key: string, thumb = false, legacy?: D1Database): Promise<{ contentType: string; bytes: Uint8Array; isThumb: boolean } | null> {
  if (thumb) {
    const t = await db
      .prepare("SELECT thumb FROM photos WHERE key = ? AND thumb IS NOT NULL")
      .bind(key)
      .first<{ thumb: ArrayBuffer | number[] }>();
    if (t) return { contentType: "image/jpeg", bytes: toBytes(t.thumb), isThumb: true };
  }
  const row = await db
    .prepare("SELECT content_type, data FROM photos WHERE key = ?")
    .bind(key)
    .first<{ content_type: string; data: ArrayBuffer | number[] }>();
  // 還沒搬到 fish-photos 的舊照片，從原本的 fish-db 讀
  if (!row) return legacy ? getPhoto(legacy, key, thumb).catch(() => null) : null;
  // D1 的 BLOB 會以 number[] 回傳，轉回位元組
  return { contentType: row.content_type, bytes: toBytes(row.data), isThumb: false };
}

export async function putThumb(db: D1Database, key: string, data: ArrayBuffer) {
  const r = await db.prepare("UPDATE photos SET thumb = ? WHERE key = ?").bind(data, key).run();
  return r.meta.changes > 0;
}

export async function deletePhotos(db: D1Database, keys: string[]) {
  if (keys.length === 0) return;
  await db.prepare(`DELETE FROM photos WHERE key IN (${keys.map(() => "?").join(",")})`).bind(...keys).run();
}

/**
 * 搬家用：照片原本存在 fish-db 的 photos 表，改放到獨立的 fish-photos 之後，
 * 排程每次搬幾張過去，確認大小一樣才把舊的刪掉。舊表空了就什麼都不做。
 */
export async function migrateLegacyPhotos(oldDb: D1Database, photosDb: D1Database, limit = 5) {
  const { results } = await oldDb
    .prepare("SELECT key, content_type, size, data, created_at, thumb FROM photos LIMIT ?")
    .bind(limit)
    .all<{ key: string; content_type: string; size: number; data: ArrayBuffer | number[]; created_at: number; thumb: ArrayBuffer | number[] | null }>()
    .catch(() => ({ results: [] })); // 舊表已經刪掉也沒關係
  let moved = 0;
  for (const r of results) {
    const data = toBytes(r.data);
    await photosDb
      .prepare("INSERT OR IGNORE INTO photos (key, content_type, size, data, created_at, thumb) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(r.key, r.content_type, r.size, data, r.created_at, r.thumb == null ? null : toBytes(r.thumb))
      .run();
    const check = await photosDb.prepare("SELECT LENGTH(data) AS n FROM photos WHERE key = ?").bind(r.key).first<{ n: number }>();
    if (check?.n !== data.byteLength) {
      console.error("照片搬家失敗，舊的先留著", r.key, check?.n, data.byteLength);
      continue;
    }
    await oldDb.prepare("DELETE FROM photos WHERE key = ?").bind(r.key).run();
    moved++;
  }
  return moved;
}
