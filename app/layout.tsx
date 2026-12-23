import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./dashboard.css";
import "./theme.css";

export async function generateMetadata(): Promise<Metadata> {
  const title = "MoneyMind – Tiết kiệm và Mục tiêu";
  const description =
    "Theo dõi khoản gửi, tính lãi tiết kiệm và lên kế hoạch cho từng mục tiêu.";
  const createMetadata = (socialImage: string): Metadata => ({
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: socialImage, width: 1731, height: 909, alt: title }],
      locale: "vi_VN",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [socialImage],
    },
  });

  if (process.env.GITHUB_PAGES_BUILD === "true") {
    return createMetadata(
      "https://namdtfu.github.io/tinh-lai-suat-tiet-kiem/og.png",
    );
  }

  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get("x-forwarded-host")?.split(",")[0];
  const host = forwardedHost ?? requestHeaders.get("host") ?? "localhost:3000";
  const forwardedProtocol = requestHeaders
    .get("x-forwarded-proto")
    ?.split(",")[0];
  const protocol =
    forwardedProtocol === "http" || host.startsWith("localhost")
      ? "http"
      : "https";
  const socialImage = new URL("/og.png", `${protocol}://${host}`).toString();
  return createMetadata(socialImage);
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="./manifest.webmanifest"/>
        <link rel="apple-touch-icon" href="./mm192.png"/>
        <script dangerouslySetInnerHTML={{__html:'if("serviceWorker" in navigator && location.protocol==="https:")navigator.serviceWorker.register("./mm-worker.js").catch(()=>{})'}}/>
        <script dangerouslySetInnerHTML={{ __html: `(function(){
          try {
            var p=JSON.parse(localStorage.getItem("moneymind.appearance.v1")||"{}");
            var dark=p.mode==="dark"||(p.mode!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);
            var r=document.documentElement, s=dark?"dark":"light";
            r.dataset.scheme=s;
            r.dataset.palette=["fortune","imperial","luxury"].includes(p[s])?p[s]:(dark?"luxury":"fortune");
          } catch(e) {}
        })();` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
