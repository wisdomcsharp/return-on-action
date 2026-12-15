import "./globals.css";
import type { ReactNode } from "react";
import { Instrument_Serif, Inter } from "next/font/google";

const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--serif" });
const sans = Inter({ subsets: ["latin"], variable: "--sans" });

export const metadata = {
  title: "Return on Action",
  description: "From messy energy data to a board-ready business case, with every number traceable to its source.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB" className={`${serif.variable} ${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
