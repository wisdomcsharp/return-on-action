import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Return on Action",
  description: "From messy energy data to a board-ready business case, with every number traceable to its source.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
