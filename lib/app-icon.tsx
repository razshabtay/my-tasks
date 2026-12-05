/** One glyph (a check mark) in white on the brand gradient, built from plain flex/border shapes so Satori renders it reliably. */
export const ICON_GRADIENT = "linear-gradient(135deg, #4f46e5 0%, #0d9488 100%)";

export function AppIcon({ size }: { size: number }) {
  const w = Math.round(size * 0.3);
  const h = Math.round(size * 0.52);
  const t = Math.max(2, Math.round(size * 0.1));
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: ICON_GRADIENT,
        borderRadius: Math.round(size * 0.22),
      }}
    >
      <div
        style={{
          width: w,
          height: h,
          display: "flex",
          borderRight: `${t}px solid white`,
          borderBottom: `${t}px solid white`,
          transform: "rotate(45deg) translate(-8%, -8%)",
        }}
      />
    </div>
  );
}
