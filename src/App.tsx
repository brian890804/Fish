import { useEffect, useState } from "react";
import { backfillThumbs, api, ApiError, wasAuthed, setAuthFlag } from "./lib/api";
import { Box, CircularProgress, CssBaseline, ThemeProvider, useMediaQuery } from "@mui/material";
import { SWRConfig } from "swr";
import { theme } from "./theme";
import MobileApp from "./mobile/MobileApp";
import DesktopApp from "./pc/DesktopApp";
import LoginPage from "./components/LoginPage";

export type AppTab = "home" | "calendar" | "analysis" | "settings";

/**
 * 回到 App 才重新抓資料：只看「離開 App 超過 30 秒再回來」。
 * 不用瀏覽器的 focus 事件，因為 iPhone 主畫面 App 選時間、選照片時也會觸發 focus，
 * 每次都整批重抓、整頁重畫，表單會卡住好幾秒按不了。
 */
const AWAY_MS = 30_000;
const SWR_CONFIG = {
  dedupingInterval: 5000,
  revalidateOnFocus: true,
  provider: () => new Map(),
  initFocus(callback: () => void) {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) {
        hiddenAt = 0;
        callback();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  },
};

export default function App() {
  // null = 還在確認登入狀態
  const [authed, setAuthed] = useState<boolean | null>(null);
  // 分頁狀態放在這裡，視窗寬度跨過手機／電腦切換時不會跳回首頁
  const [tab, setTab] = useState<AppTab>("home");
  // 900px 以上用電腦版
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"), { noSsr: true });

  // 啟動時確認有沒有登入；登入過期（任何 API 回 401）就回登入頁
  useEffect(() => {
    api("/me")
      .then(() => {
        setAuthFlag(true);
        setAuthed(true);
      })
      .catch((e) => {
        // 離線又沒有快取：沿用上次登入的狀態，讓上次存的資料還能看
        if (e instanceof ApiError && e.status === 0) setAuthed(wasAuthed());
        else setAuthed(false);
      });
    const onOut = () => setAuthed(false);
    window.addEventListener("fish:logout", onOut);
    return () => window.removeEventListener("fish:logout", onOut);
  }, []);

  // 啟動完成（登入狀態確認好）且開場畫面至少顯示過一小段，就淡出
  useEffect(() => {
    if (authed === null) return;
    const splash = document.getElementById("splash");
    if (!splash) return;
    const MIN_SHOW_MS = 800;
    const wait = Math.max(0, MIN_SHOW_MS - performance.now());
    const t = setTimeout(() => {
      splash.style.opacity = "0";
      setTimeout(() => splash.remove(), 320);
    }, wait);
    return () => clearTimeout(t);
  }, [authed]);

  // 背景幫舊照片補縮圖（延遲幾秒，不搶首頁載入）
  useEffect(() => {
    if (!authed) return;
    const t = setTimeout(backfillThumbs, 4000);
    return () => clearTimeout(t);
  }, [authed]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {authed === null ? (
        // 啟動中：轉圈圈，不要整頁空白
        <Box sx={{ position: "fixed", inset: 0, display: "grid", placeItems: "center" }}>
          <CircularProgress />
        </Box>
      ) : !authed ? (
        <LoginPage onLogin={() => setAuthed(true)} />
      ) : (
        <SWRConfig value={SWR_CONFIG}>
          {isDesktop ? <DesktopApp tab={tab} onTabChange={setTab} /> : <MobileApp tab={tab} onTabChange={setTab} />}
        </SWRConfig>
      )}
    </ThemeProvider>
  );
}
