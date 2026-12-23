import type { Metadata } from "next";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import { ClerkProvider } from "@clerk/nextjs";

export const metadata: Metadata = {
  title: "Menaheriya Transport",
  description: "Regional transport booking and fleet dispatch",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider>
      <html lang="en">
        <body>
          <StoreProvider>{children}</StoreProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}