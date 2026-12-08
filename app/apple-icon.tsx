import { ImageResponse } from "next/og";
import { AppIcon } from "@/lib/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/**
 * The home-screen icon. iOS rounds the corners itself and fills the whole square, so the bright tile sits inside a dark square with a margin:
 * on the home screen it then looks the same size as the other (dark, inset) icons instead of bigger and louder.
 */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: 180, height: 180, display: "flex", alignItems: "center", justifyContent: "center", background: "#0b1020" }}>
        <AppIcon size={118} />
      </div>
    ),
    size,
  );
}
