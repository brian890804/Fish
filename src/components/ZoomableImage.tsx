import { useEffect, useRef } from "react";
import { Box } from "@mui/material";
import LazyImage from "./LazyImage";

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

/**
 * 可以雙指放大、雙擊放大的照片。
 * 不用瀏覽器本身的整頁縮放：iPhone 整頁放大時會連底下的清單、圖表一起用高解析度重畫，
 * 記憶體爆掉就會出現「重複發生錯誤」。這裡只把這張照片用 transform 放大，負擔小很多。
 */
export default function ZoomableImage({ src, onZoomChange }: { src: string; onZoomChange?: (zoomed: boolean) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const zoomCb = useRef(onZoomChange);
  zoomCb.current = onZoomChange;

  useEffect(() => {
    const box = boxRef.current;
    const layer = layerRef.current;
    if (!box || !layer) return;

    let scale = 1, x = 0, y = 0;
    let pinch: { dist: number; scale: number; mx: number; my: number; x: number; y: number } | null = null;
    let pan: { px: number; py: number; x: number; y: number } | null = null;
    let lastTap = 0;
    let wasZoomed = false;

    const clamp = () => {
      scale = Math.min(MAX_SCALE, Math.max(1, scale));
      const maxX = ((scale - 1) * box.clientWidth) / 2;
      const maxY = ((scale - 1) * box.clientHeight) / 2;
      x = Math.min(maxX, Math.max(-maxX, x));
      y = Math.min(maxY, Math.max(-maxY, y));
    };
    const apply = (animate = false) => {
      layer.style.transition = animate ? "transform .2s ease" : "none";
      layer.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
      const zoomed = scale > 1.01;
      // 放大時停止左右滑動換張，手指拖曳改成移動照片
      box.style.touchAction = zoomed ? "none" : "pan-x";
      if (zoomed !== wasZoomed) {
        wasZoomed = zoomed;
        zoomCb.current?.(zoomed);
      }
    };
    // 以手指中心點為準縮放
    const center = (t: TouchList) => {
      const r = box.getBoundingClientRect();
      return { mx: (t[0].clientX + t[1].clientX) / 2 - r.left - r.width / 2, my: (t[0].clientY + t[1].clientY) / 2 - r.top - r.height / 2 };
    };
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = { dist: dist(e.touches), scale, x, y, ...center(e.touches) };
        pan = null;
      } else if (e.touches.length === 1 && scale > 1.01) {
        pan = { px: e.touches[0].clientX, py: e.touches[0].clientY, x, y };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const next = Math.min(MAX_SCALE, Math.max(1, (pinch.scale * dist(e.touches)) / pinch.dist));
        const k = next / pinch.scale;
        const c = center(e.touches);
        x = c.mx - (pinch.mx - pinch.x) * k;
        y = c.my - (pinch.my - pinch.y) * k;
        scale = next;
        clamp();
        apply();
      } else if (pan && e.touches.length === 1) {
        e.preventDefault();
        x = pan.x + e.touches[0].clientX - pan.px;
        y = pan.y + e.touches[0].clientY - pan.py;
        clamp();
        apply();
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) {
        const moved = pan && e.changedTouches[0] && Math.hypot(e.changedTouches[0].clientX - pan.px, e.changedTouches[0].clientY - pan.py) > 10;
        pan = null;
        // 雙擊：放大到 2.5 倍，再雙擊回原大小
        const now = Date.now();
        if (!moved && e.changedTouches.length === 1 && now - lastTap < 300) {
          lastTap = 0;
          if (scale > 1.01) {
            scale = 1; x = 0; y = 0;
          } else {
            const r = box.getBoundingClientRect();
            const t = e.changedTouches[0];
            scale = DOUBLE_TAP_SCALE;
            x = -(t.clientX - r.left - r.width / 2) * (scale - 1);
            y = -(t.clientY - r.top - r.height / 2) * (scale - 1);
            clamp();
          }
          apply(true);
        } else {
          lastTap = now;
        }
      }
    };
    // 擋掉 Safari 自己的縮放手勢
    const stopGesture = (e: Event) => e.preventDefault();

    box.addEventListener("touchstart", onStart, { passive: true });
    box.addEventListener("touchmove", onMove, { passive: false });
    box.addEventListener("touchend", onEnd);
    box.addEventListener("touchcancel", onEnd);
    box.addEventListener("gesturestart", stopGesture);
    box.addEventListener("dblclick", stopGesture);
    apply();
    return () => {
      box.removeEventListener("touchstart", onStart);
      box.removeEventListener("touchmove", onMove);
      box.removeEventListener("touchend", onEnd);
      box.removeEventListener("touchcancel", onEnd);
      box.removeEventListener("gesturestart", stopGesture);
      box.removeEventListener("dblclick", stopGesture);
      if (wasZoomed) zoomCb.current?.(false);
    };
  }, [src]);

  return (
    <Box ref={boxRef} sx={{ width: "100%", height: "100%", overflow: "hidden", touchAction: "pan-x" }}>
      <Box ref={layerRef} sx={{ width: "100%", height: "100%", transformOrigin: "center center" }}>
        <LazyImage src={src} alt="" fit="contain" sx={{ width: "100%", height: "100%", bgcolor: "transparent" }} />
      </Box>
    </Box>
  );
}
