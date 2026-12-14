import { useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Card, CardContent, Chip, CircularProgress, MenuItem, TextField, Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMoreRounded";
import MyLocationIcon from "@mui/icons-material/MyLocationRounded";
import { getPosition, hasOwnLocation } from "../lib/geo";
import { post, put, logout } from "../lib/api";
import { useSpots } from "../hooks/useSpots";
import type { Spot } from "../lib/types";
import PushCard from "./PushCard";

const OWN = "own";

function SpotEditor({ spot, spots, onSaved }: { spot?: Spot; spots: Spot[]; onSaved: () => void }) {
  // 可以當天氣來源的：自己抓天氣、且不是自己
  const sources = spots.filter((s) => !s.weather_spot_id && s.id !== spot?.id);
  const defaultSource = spot ? (spot.weather_spot_id ? String(spot.weather_spot_id) : OWN) : sources[0] ? String(sources[0].id) : OWN;
  const [name, setName] = useState(spot?.name ?? "");
  const [source, setSource] = useState(defaultSource);
  // 舊的共用天氣釣點當初沒填位置（沿用天氣來源的座標），可以補填一次
  const needsLocation = !!spot && !hasOwnLocation(spot, spots);
  const editCoords = !spot || needsLocation;
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [wg, setWg] = useState(spot?.wg_spot_id?.toString() ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const own = source === OWN;
  const usedByOthers = !!spot && spots.some((s) => s.weather_spot_id === spot.id);
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState("");
  const useHere = async () => {
    setLocating(true);
    setLocMsg("");
    const pos = await getPosition(8000);
    setLocating(false);
    if (!pos) return setLocMsg("抓不到定位，請確認有允許瀏覽器使用位置");
    setLat(pos.lat.toFixed(5));
    setLon(pos.lon.toFixed(5));
    setLocMsg(`已填入目前位置（誤差約 ${Math.round(pos.accuracy)} 公尺），記得按儲存`);
  };

  const save = async () => {
    // 已經建立的釣點不再改座標（天氣、日出日落、定位選釣點都依建立時的座標）；只有還沒有自己位置的舊釣點能補填一次
    const coords = editCoords && lat && lon ? { lat: Number(lat), lon: Number(lon) } : {};
    const payload = own
      ? { name, weather_spot_id: null, ...coords, wg_spot_id: wg ? Number(wg) : null }
      : { name, weather_spot_id: Number(source), ...coords };
    try {
      if (spot) await put(`/spots/${spot.id}`, payload);
      else await post("/spots", payload);
      setMsg({ ok: true, text: "已儲存" });
      if (!spot) { setName(""); setLat(""); setLon(""); setWg(""); setSource(defaultSource); }
      onSaved();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <TextField size="small" label="名稱" value={name} onChange={(e) => setName(e.target.value)} />
      <TextField
        select size="small" label="天氣資料" value={source} onChange={(e) => setSource(e.target.value)}
        disabled={usedByOthers}
        helperText={usedByOthers ? "其他釣點正在共用這裡的天氣，所以這裡要自己抓" : own ? "自己抓天氣，需要填座標" : "在附近就直接共用，不用另外抓"}
      >
        {sources.map((s) => (
          <MenuItem key={s.id} value={String(s.id)}>使用「{s.name}」的天氣</MenuItem>
        ))}
        <MenuItem value={OWN}>自己抓天氣</MenuItem>
      </TextField>
      {/* 位置只在新增釣點時填（舊釣點沒有自己的位置時可補填一次）：自己抓天氣時是抓天氣的座標；也用在「新增今天的出釣時，依定位自動選最近的釣點」（2 公里內） */}
      {editCoords && (
        <>
          <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
            <TextField size="small" label="緯度" value={lat} onChange={(e) => setLat(e.target.value)} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
            <TextField size="small" label="經度" value={lon} onChange={(e) => setLon(e.target.value)} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: -0.5 }}>
            <Button size="small" variant="outlined" startIcon={locating ? <CircularProgress size={14} /> : <MyLocationIcon />} disabled={locating} onClick={useHere} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
              用目前位置
            </Button>
            <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
              {locMsg || (needsLocation
                ? "這個釣點還沒有自己的位置，所以不會依定位自動選到；補填一次後就不能再改"
                : "新增今天的出釣時，人在這個座標 2 公里內會自動選這個釣點；建立後就不能再改")}
            </Typography>
          </Box>
        </>
      )}
      {own && (
        <>
          <TextField size="small" label="溫古魯 spot id（選填）" value={wg} onChange={(e) => setWg(e.target.value)} helperText="只用來在今天頁加一個「在溫古魯開啟」的連結；天氣資料一律來自 Open-Meteo" slotProps={{ htmlInput: { inputMode: "numeric" } }} />
        </>
      )}
      {msg && <Alert severity={msg.ok ? "success" : "error"}>{msg.text}</Alert>}
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button variant="contained" onClick={save} disabled={!name.trim() || (!spot && (!lat || !lon))}>{spot ? "儲存" : "新增釣點"}</Button>
        {spot && !spot.is_default && (
          <Button onClick={async () => { await put(`/spots/${spot.id}`, { is_default: 1 }); onSaved(); }}>設為預設</Button>
        )}
      </Box>
    </Box>
  );
}

export default function SettingsContent() {
  const spots = useSpots();
  const [refreshMsg, setRefreshMsg] = useState("");

  const refresh = async () => {
    setRefreshMsg("更新中…");
    try {
      const r = await post<{ spot: string; rows: number; error?: string }[]>("/refresh", {});
      setRefreshMsg(r.map((x) => `${x.spot}：${x.rows} 筆${x.error ? `（${x.error}）` : ""}`).join("\n"));
    } catch (e) {
      setRefreshMsg(String(e));
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Card>
        <CardContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Typography variant="h6">釣點</Typography>
          <Box>
            {(spots.data ?? []).map((s) => {
              const src = spots.data!.find((x) => x.id === s.weather_spot_id);
              return (
                <Accordion key={s.id} disableGutters elevation={0} slotProps={{ transition: { unmountOnExit: true } }} sx={{ bgcolor: "transparent", "&:before": { display: "none" }, borderBottom: 1, borderColor: "divider" }}>
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                      <Typography sx={{ fontWeight: 700 }}>{s.name}</Typography>
                      {s.is_default ? <Chip size="small" label="預設" color="primary" /> : null}
                      <Typography variant="caption" color="text.secondary">
                        {src ? `天氣：${src.name}` : "天氣：自己抓"}
                      </Typography>
                    </Box>
                  </AccordionSummary>
                  {/* 收合時不掛載編輯表單（7 個釣點都掛著會讓切到設定頁時卡一下） */}
                  <AccordionDetails>
                    <SpotEditor spot={s} spots={spots.data!} onSaved={() => spots.mutate()} />
                  </AccordionDetails>
                </Accordion>
              );
            })}
          </Box>
          <Typography variant="subtitle2" color="text.secondary">新增釣點</Typography>
          {spots.data && <SpotEditor spots={spots.data} onSaved={() => spots.mutate()} />}
        </CardContent>
      </Card>
      <PushCard />
      <Card>
        <CardContent sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
          <Typography variant="h6">天氣資料</Typography>
          <Typography variant="body2" color="text.secondary">
            每 20 分鐘自動從 Open-Meteo 抓一次：風用 NOAA GFS、浪用 GFS-Wave，另有海溫與含潮汐的海面高度；滿／乾潮時間來自氣象署。已經過去的小時不會再被覆蓋。（溫古魯會擋雲端主機的連線，所以不再抓）
          </Typography>
          <Button variant="outlined" onClick={refresh}>立即更新</Button>
          {refreshMsg && <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>{refreshMsg}</Typography>}
        </CardContent>
      </Card>
      <Button color="error" variant="outlined" onClick={() => logout()} sx={{ alignSelf: "flex-start" }}>登出</Button>
    </Box>
  );
}
