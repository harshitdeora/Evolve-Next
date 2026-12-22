import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EVOLVE — Autonomous Software Evolution Engine",
  description:
    "Code is no longer static. It evolves. Discover. Mutate. Compete. Verify. Learn. Evolve.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-midnight text-slate-200 antialiased">{children}</body>
    </html>
  );
}
