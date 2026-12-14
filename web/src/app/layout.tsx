import type { Metadata } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Footer, Nav } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: { default: "Doxxi — proof of income for people paid onchain", template: "%s · Doxxi" },
  description:
    "Turn what you earn in USDC, SOL and long-tail tokens into an income statement in your own currency, verifiable by anyone on Solana.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <Providers>
          <Nav />
          <main className="flex-1">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
