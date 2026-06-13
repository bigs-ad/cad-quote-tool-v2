import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CAD 图 to 报价单 v2",
  description: "全屋定制柜体 CAD 图纸报价工具"
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

