import type { Metadata } from "next";
import { Geist, IBM_Plex_Mono, Instrument_Serif } from "next/font/google";
import SessionGuard from "@/components/auth/SessionGuard";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Eswear | RF-shielding boxer briefs",
  description:
    "Knitted stainless steel fabric that blocks radio-frequency exposure from the phone you carry all day.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${instrumentSerif.variable} ${plexMono.variable} h-full antialiased`}
    >
      {/* Extensions (e.g. ColorZilla's cz-shortcut-listen) add attributes to <body> before
          React loads; ignore those here only. Mismatches inside the page still show. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <SessionGuard />
        {children}
      </body>
    </html>
  );
}
