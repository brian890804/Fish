// 天氣／海況抓取：全部來自 Open-Meteo（風用 NOAA GFS、浪用 GFS-Wave 16km、海溫與含潮汐的海面高度用 Marine 預設模型）。
// 溫古魯從 2026-11-26 左右開始擋 Cloudflare 的連線（HTTP 403），所以不再抓；釣點的溫古魯 spot id 只用來開啟溫古魯網頁。
import { hourFloor } from "../shared/conditions";

export interface Spot {
  id: number;
  name: string;
  lat: number;
  lon: number;
  wg_spot_id: number | null;
  /** 共用哪個釣點的天氣；NULL 表示自己抓 */
  weather_spot_id: number | null;
  /** 氣象署潮汐預報的地點名稱 */
  cwa_tide_location?: string | null;
  sort_order: number;
}

export interface WeatherRow {
  time: number;
  source: string;
  temp_c: number | null;
  wind_ms: number | null;
  gust_ms: number | null;
  wind_dir: number | null;
  cloud_pct: number | null;
  precip_mm: number | null;
  pressure_hpa: number | null;
  wave_m: number | null;
  wave_period_s: number | null;
  wave_dir: number | null;
  swell_m: number | null;
  sea_temp_c: number | null;
  sea_level_m: number | null;
}

const FIELDS = [
  "temp_c", "wind_ms", "gust_ms", "wind_dir", "cloud_pct", "precip_mm", "pressure_hpa",
  "wave_m", "wave_period_s", "wave_dir", "swell_m", "sea_temp_c", "sea_level_m",
] as const;

function emptyRow(time: number, source: string): WeatherRow {
  const r = { time, source } as WeatherRow;
  for (const f of FIELDS) (r as any)[f] = null;
  return r;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---------------- Open-Meteo ----------------

const OM_WEATHER_VARS =
  "temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,precipitation,pressure_msl";
// 浪用 GFS-Wave 16km；海溫與潮汐 GFS-Wave 沒有，用 Open-Meteo 預設模型
const OM_WAVE_VARS = "wave_height,wave_period,wave_direction,swell_wave_height";
const OM_SEA_VARS = "sea_surface_temperature,sea_level_height_msl";

type OmRange = { pastDays: number; forecastDays: number } | { start: string; end: string };

function omQuery(spot: Spot, vars: string, range: OmRange): string {
  const p = new URLSearchParams({
    latitude: String(spot.lat),
    longitude: String(spot.lon),
    hourly: vars,
    timeformat: "unixtime",
    timezone: "GMT",
    wind_speed_unit: "ms",
  });
  if ("start" in range) {
    p.set("start_date", range.start);
    p.set("end_date", range.end);
  } else {
    p.set("past_days", String(range.pastDays));
    p.set("forecast_days", String(range.forecastDays));
  }
  return p.toString();
}

async function omJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchOpenMeteo(spot: Spot, range: OmRange): Promise<Map<number, WeatherRow>> {
  // 超過約 3 個月前的資料要改打 historical-forecast-api
  const old = "start" in range && Date.parse(range.start) < Date.now() - 85 * 86400_000;
  const weatherHost = old ? "https://historical-forecast-api.open-meteo.com" : "https://api.open-meteo.com";
  const marine = "https://marine-api.open-meteo.com/v1/marine";
  const [w, wave, sea] = await Promise.all([
    // 風、氣溫、雲量用 NOAA GFS
    omJson(`${weatherHost}/v1/forecast?${omQuery(spot, OM_WEATHER_VARS, range)}&models=gfs_seamless`),
    omJson(`${marine}?${omQuery(spot, OM_WAVE_VARS, range)}&cell_selection=sea&models=ncep_gfswave016`).then(
      // 太久以前 GFS-Wave 16km 可能沒有資料，改用預設模型
      (r) => r ?? omJson(`${marine}?${omQuery(spot, OM_WAVE_VARS, range)}&cell_selection=sea`),
    ),
    omJson(`${marine}?${omQuery(spot, OM_SEA_VARS, range)}&cell_selection=sea`),
  ]);

  const out = new Map<number, WeatherRow>();
  const at = (t: number) => {
    let r = out.get(t);
    if (!r) out.set(t, (r = emptyRow(t, "open-meteo")));
    return r;
  };
  const wh = w?.hourly;
  if (wh?.time) {
    wh.time.forEach((t: number, i: number) => {
      const r = at(t);
      r.temp_c = num(wh.temperature_2m?.[i]);
      r.wind_ms = num(wh.wind_speed_10m?.[i]);
      r.gust_ms = num(wh.wind_gusts_10m?.[i]);
      r.wind_dir = num(wh.wind_direction_10m?.[i]);
      r.cloud_pct = num(wh.cloud_cover?.[i]);
      r.precip_mm = num(wh.precipitation?.[i]);
      r.pressure_hpa = num(wh.pressure_msl?.[i]);
    });
  }
  const vh = wave?.hourly;
  if (vh?.time) {
    vh.time.forEach((t: number, i: number) => {
      const r = at(t);
      r.wave_m = num(vh.wave_height?.[i]);
      r.wave_period_s = num(vh.wave_period?.[i]);
      r.wave_dir = num(vh.wave_direction?.[i]);
      r.swell_m = num(vh.swell_wave_height?.[i]);
    });
  }
  const sh = sea?.hourly;
  if (sh?.time) {
    sh.time.forEach((t: number, i: number) => {
      const r = at(t);
      r.sea_temp_c = num(sh.sea_surface_temperature?.[i]);
      r.sea_level_m = num(sh.sea_level_height_msl?.[i]);
    });
  }
  return out;
}

// ---------------- 寫入 D1 ----------------

const COLS = ["spot_id", "time", "source", ...FIELDS, "updated_at"];

/**
 * 寫入前的修正：GFS（溫古魯與 Open-Meteo 都一樣）有時給出比平均風速還小的陣風，
 * 物理上不合理，這時把陣風拉到跟平均風速一樣。
 */
export function normalize(r: WeatherRow): WeatherRow {
  if (r.gust_ms != null && r.wind_ms != null && r.gust_ms < r.wind_ms) return { ...r, gust_ms: r.wind_ms };
  return r;
}

/**
 * mode = "refresh"：已經過去的小時不再更新，只覆蓋現在與未來的預報；沒有的小時就新增。
 *   數值跟資料庫一樣就不寫（排程每 20 分鐘跑，但模型大約 6 小時才更新一次，整批重寫會吃光 D1 每天 10 萬列的免費寫入額度）。
 * mode = "fill"：只補沒有的小時（補抓過去資料用）。
 */
async function writeRows(db: D1Database, spotId: number, rows: WeatherRow[], mode: "refresh" | "fill") {
  if (rows.length === 0) return 0;
  const now = Math.floor(Date.now() / 1000);
  const currentHour = hourFloor(now);
  const placeholders = COLS.map(() => "?").join(",");
  const conflict =
    mode === "fill"
      ? "DO NOTHING"
      : `DO UPDATE SET ${["source", ...FIELDS, "updated_at"].map((c) => `${c}=excluded.${c}`).join(",")}
         WHERE excluded.time >= ${currentHour}
           AND (${["source", ...FIELDS].map((c) => `${c} IS NOT excluded.${c}`).join(" OR ")})`;
  const sql = `INSERT INTO weather_hourly (${COLS.join(",")}) VALUES (${placeholders})
               ON CONFLICT(spot_id, time) ${conflict}`;
  const stmt = db.prepare(sql);
  const batch = rows.map(normalize).map((r) =>
    stmt.bind(spotId, r.time, r.source, ...FIELDS.map((f) => r[f]), now),
  );
  // D1 一次 batch 不要太大
  for (let i = 0; i < batch.length; i += 100) await db.batch(batch.slice(i, i + 100));
  return rows.length;
}

export interface RefreshResult {
  spot: string;
  rows: number;
  error?: string;
}

/** 排程每 20 分鐘呼叫：抓今天起 8 天的預報（含昨天，補排程中斷時漏掉的小時） */
export async function refreshSpot(db: D1Database, spot: Spot): Promise<RefreshResult> {
  const om = await fetchOpenMeteo(spot, { pastDays: 1, forecastDays: 8 });
  const rows = [...om.values()].sort((a, b) => a.time - b.time);
  const n = await writeRows(db, spot.id, rows, "refresh");
  return { spot: spot.name, rows: n };
}

/** 新增／修改出釣時，若那段時間還沒有天氣資料就補抓（過去的資料只有 Open-Meteo 有） */
export async function ensureWeather(db: D1Database, spot: Spot, startAt: number, endAt: number) {
  const from = hourFloor(startAt) - 3600;
  const to = hourFloor(endAt) + 3600;
  const have = await db
    .prepare("SELECT COUNT(*) AS n FROM weather_hourly WHERE spot_id = ? AND time BETWEEN ? AND ?")
    .bind(spot.id, from, to)
    .first<{ n: number }>();
  const expected = (to - from) / 3600 + 1;
  if ((have?.n ?? 0) >= expected) return;

  const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10); // UTC 日期，配合 timezone=GMT
  const rows = await fetchOpenMeteo(spot, { start: day(from), end: day(to) });
  await writeRows(
    db,
    spot.id,
    [...rows.values()].filter((r) => r.time >= from && r.time <= to),
    "fill",
  );
}
