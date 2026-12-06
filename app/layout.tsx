import type { Metadata, Viewport } from "next";
import { Heebo } from "next/font/google";
import "./globals.css";

const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
});

export const metadata: Metadata = {
  title: "המשימות שלי",
  description: "מערכת אישית לניהול משימות עם סוכן AI",
  appleWebApp: { capable: true, title: "המשימות שלי", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the script below adds a class to <html> before React starts
    <html lang="he" dir="rtl" className={`${heebo.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* an iPhone gets a slightly larger base text size (see globals.css); set before the first paint so nothing jumps */}
        <script dangerouslySetInnerHTML={{ __html: `if(/iPhone|iPod/.test(navigator.userAgent))document.documentElement.classList.add("iphone")` }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
