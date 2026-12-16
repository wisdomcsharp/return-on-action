import "./globals.css";
import type { ReactNode } from "react";
import { Noto_Sans } from "next/font/google";

// A plain, humanist sans: the enterprise look comes from type, spacing and restraint, not effects.
const sans = Noto_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--sans" });

export const metadata = {
  title: "Return on Action",
  description: "From messy energy data to a board-ready business case, with every number traceable to its source.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
