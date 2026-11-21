import type { Metadata } from "next";
import { Google_Sans } from "next/font/google";
import "./globals.css";
import Header from "@/app/components/Header";
import Footer from "@/app/components/Footer";
import ToastContainer from "@/app/components/ToastContainer";
import CapacitorBridge from "@/app/components/CapacitorBridge";

const googleSans = Google_Sans({
  subsets: ["latin", "vietnamese"],
  style: ["normal"],
  variable: "--font-google-sans",
  display: "swap",
  preload: true,
  fallback: ["system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
});

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://handy.id.vn").replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "HANDY - Thế giới to trong bàn tay nhỏ",
  description: "Giải pháp hỗ trợ học Ngôn ngữ ký hiệu ứng dụng công nghệ dành cho trẻ em và phụ huynh",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    url: "/",
    siteName: "HANDY",
    title: "HANDY - Thế giới to trong bàn tay nhỏ",
    description: "Giải pháp hỗ trợ học Ngôn ngữ ký hiệu ứng dụng công nghệ dành cho trẻ em và phụ huynh",
    images: [
      {
        url: "/screenshots/screenshot-wide.png",
        width: 1280,
        height: 720,
        alt: "HANDY - Học ngôn ngữ ký hiệu trực quan",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "HANDY - Thế giới to trong bàn tay nhỏ",
    description: "Giải pháp hỗ trợ học Ngôn ngữ ký hiệu ứng dụng công nghệ dành cho trẻ em và phụ huynh",
    images: ["/screenshots/screenshot-wide.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon.png", type: "image/png" }
    ],
    shortcut: "/favicon.ico",
    apple: "/handy-logo.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="vi"
      className={`${googleSans.variable} font-sans h-full`}
      style={{ colorScheme: "light" }}
    >
      <body
        className={`${googleSans.className} font-sans min-h-full flex flex-col bg-white text-[#1E1E1E]`}
      >
        <Header />
        <main className="flex-1 bg-white">
          {children}
        </main>
        <Footer />
        <ToastContainer />
        <CapacitorBridge />
      </body>
    </html>
  );
}
