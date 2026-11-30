-- 照片獨立放在 fish-photos 資料庫（D1 免費版每個資料庫上限 500MB，跟天氣、紀錄分開）。
-- 欄位跟原本 fish-db 的 photos 表一樣；key 對應 catches.photo_key / photo_keys。
CREATE TABLE photos (
  key           TEXT    PRIMARY KEY,
  content_type  TEXT    NOT NULL,
  size          INTEGER NOT NULL,
  data          BLOB    NOT NULL,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  thumb         BLOB
);
