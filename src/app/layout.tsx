import type { Metadata } from "next";
import { GlobalLiquidBackground } from "@/components/global-liquid-background";
import "./globals.css";

const appUrl = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: appUrl,
  title: "隐线 Shadow Logic",
  description: "语言与关系的认知分析 Agent",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "隐线 Shadow Logic",
    description: "语言与关系的认知分析 Agent",
    url: "/",
    siteName: "隐线 Shadow Logic",
    locale: "zh_CN",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "隐线 Shadow Logic",
    description: "语言与关系的认知分析 Agent",
  },
  icons: {
    icon: [
      { url: "/brand/shadowlogic-icon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/brand/shadowlogic-icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/brand/shadowlogic-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <GlobalLiquidBackground />
        {children}
      </body>
    </html>
  );
}
