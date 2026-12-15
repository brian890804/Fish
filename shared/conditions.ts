// 前端與 Worker 共用：時間換算、月相、潮汐判斷、分析用的條件分組
import SunCalc from "suncalc";

export const TW_OFFSET = 8 * 3600;

/** unix 秒 → 台灣日期 YYYY-MM-DD */
export function twDate(t: number): string {
  return new Date((t + TW_OFFSET) * 1000).toISOString().slice(0, 10);
}

/** unix 秒 → 台灣時間的小時 0-23 */
export function twHour(t: number): number {
  return new Date((t + TW_OFFSET) * 1000).getUTCHours();
}

/** 台灣日期 YYYY-MM-DD 00:00 → unix 秒 */
export function twDayStart(date: string): number {
  return Date.parse(`${date}T00:00:00+08:00`) / 1000;
}

/** 預報表除了未來，也顯示前幾天（從前一天 0 點開始，變淡顯示） */
export const PAST_DAYS = 1;

export function hourFloor(t: number): number {
  return Math.floor(t / 3600) * 3600;
}

export interface MoonInfo {
  /** 月面被照亮的比例 0-1 */
  illumination: number;
  /** 月相 0=新月 0.25=上弦 0.5=滿月 0.75=下弦 */
  phase: number;
  name: string;
  emoji: string;
}

export function moonAt(t: number): MoonInfo {
  const m = SunCalc.getMoonIllumination(new Date(t * 1000));
  const p = m.phase;
  const idx = Math.round(p * 8) % 8;
  const names = ["新月", "眉月", "上弦月", "盈凸月", "滿月", "虧凸月", "下弦月", "殘月"];
  const emojis = ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"];
  return { illumination: m.fraction, phase: p, name: names[idx], emoji: emojis[idx] };
}

export type TideState = "rising" | "falling" | "high" | "low";

export const TIDE_LABEL: Record<TideState, string> = {
  rising: "漲潮",
  falling: "退潮",
  high: "滿潮",
  low: "乾潮",
};

/**
 * 用前後一小時的海面高度判斷潮汐狀態。
 * 變化很小時視為平潮，再依前後趨勢判斷是滿潮還是乾潮。
 */
export function tideState(
  prev: number | null | undefined,
  cur: number | null | undefined,
  next: number | null | undefined,
): TideState | null {
  if (cur == null) return null;
  const before = prev ?? cur;
  const after = next ?? cur;
  const diff = after - before;
  if (Math.abs(diff) < 0.06) {
    // 轉折點附近：比前後都高是滿潮，比前後都低是乾潮
    if (cur >= before && cur >= after) return "high";
    if (cur <= before && cur <= after) return "low";
  }
  return diff >= 0 ? "rising" : "falling";
}

/**
 * 大潮／中潮／小潮：依月相判斷。新月、滿月前後約 2.5 天是大潮，上弦、下弦前後約 2 天是小潮，其他是中潮。
 * （實際潮差另外用氣象署的滿／乾潮高度算）
 */
export function tideRangeClass(t: number): "大潮" | "中潮" | "小潮" {
  const p = moonAt(t).phase;
  const toSyzygy = Math.min(p, Math.abs(p - 0.5), 1 - p) * 29.53;
  const toQuarter = Math.min(Math.abs(p - 0.25), Math.abs(p - 0.75)) * 29.53;
  if (toSyzygy <= 2.5) return "大潮";
  if (toQuarter <= 2) return "小潮";
  return "中潮";
}

export interface TideEvent {
  time: number;
  type: "high" | "low";
  height_cm?: number | null;
}

/** 滿潮／乾潮前後幾分鐘內算「平潮」 */
export const SLACK_MINUTES = 40;

/**
 * 用氣象署的滿潮／乾潮時間判斷某個時間點的潮汐狀態。
 * events 要依時間排序；前後找不到事件（或間隔不合理）時回傳 null，呼叫端改用模型備援。
 */
export function tideFromEvents(t: number, events: TideEvent[]): TideState | null {
  let prev: TideEvent | undefined;
  let next: TideEvent | undefined;
  for (const e of events) {
    if (e.time <= t) prev = e;
    else {
      next = e;
      break;
    }
  }
  if (!prev || !next || next.time - prev.time > 9 * 3600) return null;
  const slack = SLACK_MINUTES * 60;
  if (t - prev.time <= slack) return prev.type;
  if (next.time - t <= slack) return next.type;
  return prev.type === "low" ? "rising" : "falling";
}

const DIRS = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
const DIRS16 = ["北", "北北東", "東北", "東北東", "東", "東南東", "東南", "南南東", "南", "南南西", "西南", "西南西", "西", "西北西", "西北", "北北西"];

/** 16 方位（畫面顯示用，每個方位 22.5°）。分析分組仍用 8 方位，避免每組樣本太少 */
export function dirName16(deg: number | null | undefined): string {
  if (deg == null) return "-";
  return DIRS16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/** 角度的平均（風向不能直接算數平均，350° 和 10° 平均要是 0° 不是 180°） */
export function meanDirection(degs: (number | null | undefined)[]): number | null {
  const v = degs.filter((d): d is number => d != null);
  if (v.length === 0) return null;
  const x = v.reduce((a, d) => a + Math.cos((d * Math.PI) / 180), 0);
  const y = v.reduce((a, d) => a + Math.sin((d * Math.PI) / 180), 0);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

/** 8 方位（分析分組用） */
export function dirName(deg: number | null | undefined): string {
  if (deg == null) return "-";
  return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * 潮汐的哪一段（評分用，比 TideState 細）：
 * - slackHigh／slackLow：滿潮、乾潮正前後 30 分鐘，流幾乎不動
 * - earlyFlood：乾潮後剛開始漲（平潮後 2 小時內），外海新水灌進來
 * - midFlood：漲潮前半段
 * - lateFlood：漲潮後半段到滿潮前（漲六七分以後），水深、流在動，最好釣
 * - earlyEbb：滿潮後剛轉退的 1 小時（平潮後 1 小時內）
 * - midEbb：退潮前半段
 * - lateEbb：退潮後半段到乾潮前，水淺、最難釣
 */
export type TideSeg = "slackHigh" | "slackLow" | "earlyFlood" | "midFlood" | "lateFlood" | "earlyEbb" | "midEbb" | "lateEbb";

export const TIDE_SEG_LABEL: Record<TideSeg, string> = {
  slackHigh: "滿潮平潮",
  slackLow: "乾潮平潮",
  earlyFlood: "初漲",
  midFlood: "漲潮前段",
  lateFlood: "漲潮後段",
  earlyEbb: "初退",
  midEbb: "退潮前段",
  lateEbb: "退潮後段",
};

const SEG_SLACK = 30 * 60;

/** 用氣象署的滿潮／乾潮時間判斷在潮汐的哪一段；前後找不到事件時回傳 null */
export function tideSegment(t: number, events: TideEvent[]): TideSeg | null {
  let prev: TideEvent | undefined;
  let next: TideEvent | undefined;
  for (const e of events) {
    if (e.time <= t) prev = e;
    else {
      next = e;
      break;
    }
  }
  if (!prev || !next || next.time - prev.time > 9 * 3600) return null;
  if (t - prev.time <= SEG_SLACK) return prev.type === "high" ? "slackHigh" : "slackLow";
  if (next.time - t <= SEG_SLACK) return next.type === "high" ? "slackHigh" : "slackLow";
  const since = t - prev.time;
  const frac = since / (next.time - prev.time);
  if (prev.type === "low") return since <= SEG_SLACK + 2 * 3600 && frac < 0.5 ? "earlyFlood" : frac < 0.5 ? "midFlood" : "lateFlood";
  return since <= SEG_SLACK + 3600 ? "earlyEbb" : frac < 0.5 ? "midEbb" : "lateEbb";
}

/** 日出、日落時間（unix 秒）。東北角各釣點相距不到幾十公里，日出日落差不到 1 分鐘，用同一個位置算 */
const NE_COAST = { lat: 25.12, lon: 121.82 };
export function sunTimes(t: number): { sunrise: number; sunset: number } {
  // 用台灣當天中午算，避免 UTC 換日算到前一天
  const noon = new Date((twDayStart(twDate(t)) + 12 * 3600) * 1000);
  const s = SunCalc.getTimes(noon, NE_COAST.lat, NE_COAST.lon);
  return { sunrise: s.sunrise.getTime() / 1000, sunset: s.sunset.getTime() / 1000 };
}

/** 分析時每個小時的條件 */
export interface HourConditions {
  time: number;
  temp_c: number | null;
  wind_ms: number | null;
  wind_dir: number | null;
  cloud_pct: number | null;
  precip_mm: number | null;
  wave_m: number | null;
  swell_m: number | null;
  sea_temp_c: number | null;
  tide: TideState | null;
  moon: number; // 照亮比例 0-1
  /** 陣風（m/s） */
  gust_ms?: number | null;
  /** 前 48 小時累積雨量（mm）；資料不夠時是 null */
  rain48_mm?: number | null;
  /** 潮汐的哪一段（要有氣象署滿乾潮時間） */
  tide_seg?: TideSeg | null;
}

export interface Factor {
  key: string;
  label: string;
  buckets: string[];
  bucketOf: (c: HourConditions) => string | null;
}

function range(v: number | null, edges: number[], labels: string[]): string | null {
  if (v == null) return null;
  for (let i = 0; i < edges.length; i++) if (v < edges[i]) return labels[i];
  return labels[labels.length - 1];
}

export const FACTORS: Factor[] = [
  {
    key: "wave",
    label: "浪高",
    buckets: ["< 0.5m", "0.5-1m", "1-1.5m", "1.5-2m", "> 2m"],
    bucketOf: (c) => range(c.wave_m, [0.5, 1, 1.5, 2], ["< 0.5m", "0.5-1m", "1-1.5m", "1.5-2m", "> 2m"]),
  },
  {
    key: "tide",
    label: "潮汐",
    buckets: ["漲潮", "滿潮", "退潮", "乾潮"],
    bucketOf: (c) => (c.tide ? TIDE_LABEL[c.tide] : null),
  },
  {
    key: "moon",
    label: "月亮亮度",
    buckets: ["暗 0-15%", "15-50%", "50-85%", "亮 85%+"],
    bucketOf: (c) => range(c.moon * 100, [15, 50, 85], ["暗 0-15%", "15-50%", "50-85%", "亮 85%+"]),
  },
  {
    key: "windDir",
    label: "風向",
    buckets: DIRS,
    bucketOf: (c) => (c.wind_dir == null ? null : dirName(c.wind_dir)),
  },
  {
    key: "wind",
    label: "風速",
    buckets: ["< 6 kn", "6-12 kn", "12-18 kn", "> 18 kn"],
    bucketOf: (c) =>
      range(c.wind_ms == null ? null : c.wind_ms * 1.943844, [6, 12, 18], ["< 6 kn", "6-12 kn", "12-18 kn", "> 18 kn"]),
  },
  {
    key: "cloud",
    label: "雲量",
    buckets: ["晴 <25%", "25-60%", "60-90%", "陰 90%+"],
    bucketOf: (c) => range(c.cloud_pct, [25, 60, 90], ["晴 <25%", "25-60%", "60-90%", "陰 90%+"]),
  },
  {
    key: "timeOfDay",
    label: "時段",
    buckets: ["清晨 3-7", "白天 7-17", "傍晚 17-19", "前夜 19-23", "深夜 23-3"],
    bucketOf: (c) => {
      const h = twHour(c.time);
      if (h >= 3 && h < 7) return "清晨 3-7";
      if (h >= 7 && h < 17) return "白天 7-17";
      if (h >= 17 && h < 19) return "傍晚 17-19";
      if (h >= 19 && h < 23) return "前夜 19-23";
      return "深夜 23-3";
    },
  },
  {
    key: "temp",
    label: "氣溫",
    buckets: ["< 18°C", "18-22°C", "22-26°C", "> 26°C"],
    bucketOf: (c) => range(c.temp_c, [18, 22, 26], ["< 18°C", "18-22°C", "22-26°C", "> 26°C"]),
  },
  {
    key: "seaTemp",
    label: "海溫",
    buckets: ["< 20°C", "20-23°C", "23-26°C", "> 26°C"],
    bucketOf: (c) => range(c.sea_temp_c, [20, 23, 26], ["< 20°C", "20-23°C", "23-26°C", "> 26°C"]),
  },
  {
    key: "rain",
    label: "降雨",
    buckets: ["無雨", "有雨"],
    bucketOf: (c) => (c.precip_mm == null ? null : c.precip_mm >= 0.2 ? "有雨" : "無雨"),
  },
];

export interface BucketStat {
  label: string;
  hours: number;
  catches: number;
  /** 每小時釣獲數 */
  rate: number;
  /** 0-100，50 = 跟平均一樣 */
  score: number | null;
}

export interface FactorStat {
  key: string;
  label: string;
  buckets: BucketStat[];
}

/** 樣本少時往平均值拉（單位：小時），避免只去過一次就變 100 分 */
export const SMOOTHING_HOURS = 3;

export function ratioToScore(ratio: number): number {
  return Math.round((100 * ratio) / (1 + ratio));
}

/** 用各條件的歷史表現替某個小時打分，回傳 0-100；資料不足回傳 null */
export function scoreHour(c: HourConditions, factors: FactorStat[], overallRate: number): number | null {
  if (overallRate <= 0) return null;
  let logSum = 0;
  let n = 0;
  for (const f of FACTORS) {
    const stat = factors.find((s) => s.key === f.key);
    const b = f.bucketOf(c);
    if (!stat || !b) continue;
    const bs = stat.buckets.find((x) => x.label === b);
    const hours = bs?.hours ?? 0;
    const catches = bs?.catches ?? 0;
    const smoothed = (catches + SMOOTHING_HOURS * overallRate) / (hours + SMOOTHING_HOURS);
    logSum += Math.log(Math.max(smoothed, 1e-3) / overallRate);
    n++;
  }
  if (n === 0) return null;
  return ratioToScore(Math.exp(logSum / n));
}

// ---------------- 一般經驗（先驗）評分 ----------------
// 還沒有足夠的個人紀錄時，用一般經驗打分；軟絲與魚各一套（時段、浪的偏好不同）。
// 個人紀錄越多，越以個人紀錄為主（見 blendedScore）。

/** 個人紀錄要累積多少小時，權重才跟一般經驗各半 */
export const PRIOR_HOURS = 10;

export type PriorSpecies = "squid" | "fish";

/** 每個條件的倍率：>1 比平常好、<1 比平常差 */
function priorRatios(c: HourConditions, species: PriorSpecies = "squid"): number[] {
  if (species === "fish") return fishPriorRatios(c);
  // 岸邊餌木釣軟絲
  const r: number[] = [];
  // 風：看陣風（控不控得住木蝦、會不會有風肚）。5 級（≤21 節）以下正常，6 級以上大扣；沒有陣風資料才用平均風速
  const gustKn = c.gust_ms == null ? null : c.gust_ms * 1.943844;
  const windKn = c.wind_ms == null ? null : c.wind_ms * 1.943844;
  if (gustKn != null) r.push(gustKn <= 16 ? 1.2 : gustKn <= 21 ? 1.0 : gustKn <= 27 ? 0.5 : gustKn <= 33 ? 0.3 : 0.2);
  else if (windKn != null) r.push(windKn <= 8 ? 1.3 : windKn <= 12 ? 1.1 : windKn <= 15 ? 0.8 : windKn <= 20 ? 0.45 : 0.25);
  // 浪：有一點浪幫忙遮光最好，太平靜軟絲戒心高
  if (c.wave_m != null) r.push(c.wave_m < 0.3 ? 0.9 : c.wave_m <= 1.0 ? 1.25 : c.wave_m <= 1.5 ? 0.95 : c.wave_m <= 2 ? 0.55 : 0.3);
  r.push(squidTimeRatio(c.time));
  // 潮汐：流在動才好釣。漲潮後段到滿潮、剛轉退最好；初漲次之；正滿潮、正乾潮流不動扣分；退潮後段最差
  if (c.tide_seg) {
    r.push({ lateFlood: 1.4, earlyEbb: 1.35, earlyFlood: 1.2, midFlood: 1.1, midEbb: 0.95, slackHigh: 0.85, slackLow: 0.7, lateEbb: 0.7 }[c.tide_seg]);
  } else if (c.tide) {
    r.push({ rising: 1.2, high: 0.9, falling: 0.9, low: 0.75 }[c.tide]);
  }
  // 當下下雨略扣（前兩天的累積雨量在 rainPenalty 另外直接扣）
  if (c.precip_mm != null) r.push(c.precip_mm >= 2 ? 0.7 : c.precip_mm >= 0.5 ? 0.9 : 1);
  if (c.sea_temp_c != null) r.push(c.sea_temp_c < 18 ? 0.6 : c.sea_temp_c < 20 ? 0.85 : 1.05);
  return r;
}

/**
 * 軟絲的時段：依當天實際的日出日落。
 * 日出、日落前後 1 小時最好；日落後到 23 點（前半夜）次之；深夜到天亮前普通；白天最差（日落前 2 小時開始回升）。
 */
function squidTimeRatio(time: number): number {
  const t = time + 1800; // 用這個小時的中間判斷
  const { sunrise, sunset } = sunTimes(t);
  const H = 3600;
  if (Math.abs(t - sunset) <= H || Math.abs(t - sunrise) <= H) return 1.6;
  const h = twHour(t);
  if (t > sunset && (h >= 17 && h < 23)) return 1.4;
  if (t > sunset || t < sunrise) return 1.15;
  if (sunset - t <= 2 * H) return 1.0;
  return 0.6;
}

/**
 * 岸邊／磯釣釣魚的一般經驗（還沒有魚的紀錄時用）：
 * - 時段：清晨到上午最好，傍晚次之，半夜與正中午較差（跟軟絲相反，軟絲是傍晚到前半夜）。
 * - 浪：有一點白浪（0.5–1.5 m）魚比較敢靠岸覓食；太平靜略差，超過 2 m 危險也難釣。
 * - 風（看陣風）、雨（含前兩天累積）、海溫、潮汐的方向跟軟絲差不多，但影響稍小。
 * 這些是一般經驗值，累積自己的魚紀錄後會逐漸以紀錄為主。
 */
function fishPriorRatios(c: HourConditions): number[] {
  const r: number[] = [];
  const windKn = c.wind_ms == null ? null : c.wind_ms * 1.943844;
  const gustKn = c.gust_ms == null ? null : c.gust_ms * 1.943844;
  if (gustKn != null) r.push(gustKn <= 21 ? 1.1 : gustKn <= 27 ? 0.6 : 0.3);
  else if (windKn != null) r.push(windKn <= 10 ? 1.15 : windKn <= 15 ? 0.9 : windKn <= 20 ? 0.5 : 0.25);
  if (c.wave_m != null) r.push(c.wave_m < 0.3 ? 0.85 : c.wave_m < 0.5 ? 1.0 : c.wave_m <= 1.5 ? 1.25 : c.wave_m <= 2 ? 0.7 : 0.3);
  const h = twHour(c.time);
  r.push(h >= 5 && h <= 8 ? 1.5 : h >= 9 && h <= 10 ? 1.2 : h >= 15 && h <= 18 ? 1.2 : h >= 11 && h <= 14 ? 0.75 : h >= 19 && h <= 22 ? 0.85 : 0.65);
  if (c.tide) r.push({ rising: 1.2, high: 1.15, falling: 1.0, low: 0.85 }[c.tide]);
  if (c.precip_mm != null) r.push(c.precip_mm >= 2 ? 0.75 : 1);
  if (c.sea_temp_c != null) r.push(c.sea_temp_c < 17 ? 0.7 : c.sea_temp_c < 19 ? 0.9 : 1.05);
  return r;
}

/**
 * 前兩天累積雨量的扣分：水變濁、變淡，軟絲會整群退到外海，其他條件再好也很難釣。
 * 不跟其他條件一起平均（會被沖淡），而是最後直接乘上去：48 小時 50mm 以上，最好的時段也只剩 30 分左右。
 */
function rainPenalty(c: HourConditions, species: PriorSpecies): number {
  const r = c.rain48_mm;
  if (r == null) return 1;
  if (species === "fish") return r < 15 ? 1 : r < 30 ? 0.8 : r < 50 ? 0.6 : 0.4;
  return r < 5 ? 1 : r < 15 ? 0.8 : r < 30 ? 0.55 : r < 50 ? 0.35 : 0.2;
}

/** 只用一般經驗的分數（0–100，50 = 普通） */
export function priorScore(c: HourConditions, species: PriorSpecies = "squid"): number {
  const product = priorRatios(c, species).reduce((a, b) => a * b, 1);
  return ratioToScore(Math.pow(product, 0.6) * rainPenalty(c, species));
}

/** 個人紀錄占的權重（0–1） */
export const personalWeight = (historyHours: number) => historyHours / (historyHours + PRIOR_HOURS);

/** 一般經驗與個人紀錄混合後的分數 */
export function blendedScore(c: HourConditions, factors: FactorStat[], overallRate: number, historyHours: number, species: PriorSpecies = "squid"): number {
  const prior = priorScore(c, species);
  const personal = historyHours > 0 ? scoreHour(c, factors, overallRate) : null;
  if (personal == null) return prior;
  const w = personalWeight(historyHours);
  return Math.round((1 - w) * prior + w * personal);
}
