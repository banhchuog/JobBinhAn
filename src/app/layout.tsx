import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chợ Job Bình An",
  description: "Giao việc theo dự án, duyệt công việc và tính lương theo tháng",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" data-theme="light">
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
