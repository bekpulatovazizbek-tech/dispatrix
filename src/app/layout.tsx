import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dispatrix — Logistics, in control",
  description: "A clear operating workspace for modern logistics teams.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
