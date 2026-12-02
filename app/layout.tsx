import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Toaster } from "sonner";
import { PushBridge } from "@/components/PushBridge";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz", "SOFT"] });

export const metadata: Metadata = {
  // Without APP_URL, Next.js uses the Vercel production domain (or localhost) for preview images.
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
  title: "Trove",
  description: "Where curious minds open new worlds for one another. Keep the books, podcasts, shows and places you love, and find what’s next through friends.",
  appleWebApp: { capable: true, title: "Trove", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android: the keyboard shrinks the page instead of covering it, so what you type in stays on screen.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f0eb" },
    { media: "(prefers-color-scheme: dark)", color: "#111316" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <PushBridge />
        <Toaster
          position="top-center"
          // Below the iPhone's clock and camera when Trove fills the screen (the app, or added to the home screen).
          offset={{ top: "calc(env(safe-area-inset-top) + 16px)" }}
          mobileOffset={{ top: "calc(env(safe-area-inset-top) + 12px)", left: "12px", right: "12px" }}
          toastOptions={{
            classNames: {
              toast:
                "!bg-ink !text-paper !border-0 !rounded-2xl !shadow-float !font-sans !text-[15px] !py-3 !px-4",
              // One line, so a toast never grows down over a sheet's header buttons.
              title: "line-clamp-1",
              actionButton: "!bg-paper/15 !text-paper !rounded-full !px-3 !font-medium",
              cancelButton: "!bg-transparent !text-paper/70 !rounded-full !px-2 !font-medium",
              description: "!text-paper/70",
            },
          }}
        />
      </body>
    </html>
  );
}
