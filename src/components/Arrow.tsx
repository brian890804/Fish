/** 箭頭圖形（同 MUI SouthRounded），直接畫 svg：預報表上百個箭頭，用 MUI 圖示元件每個都要算樣式，會拖慢畫面 */
const PATH =
  "M18.3 14.29a.996.996 0 0 0-1.41 0L13 18.17V3c0-.55-.45-1-1-1s-1 .45-1 1v15.18L7.12 14.3a.996.996 0 0 0-1.41 0c-.39.39-.39 1.02 0 1.41l5.59 5.59c.39.39 1.02.39 1.41 0l5.59-5.59c.38-.39.38-1.03 0-1.42";

/** 跟溫古魯一樣：箭頭指向風（浪）吹去的方向 */
export default function Arrow({ deg, size = 18, color = "currentColor" }: { deg: number | null; size?: number; color?: string }) {
  if (deg == null) return <span>-</span>;
  // 不用 mx: auto：放在 flex 並排時會把箭頭推到最遠，表格格子本身已經置中
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
      style={{ fill: color === "inherit" ? "currentColor" : color, transform: `rotate(${deg}deg)`, display: "block", flexShrink: 0 }}
    >
      <path d={PATH} />
    </svg>
  );
}
