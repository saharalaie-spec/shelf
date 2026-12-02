"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { startPush } from "@/lib/push-client";

/** In the iPhone app: keeps this phone signed up for notifications, and opens the page a tapped one is about. */
export function PushBridge() {
  const router = useRouter();
  useEffect(() => {
    startPush((url) => router.push(url)).catch((err) => console.warn("Push setup failed:", (err as Error).message));
  }, [router]);
  return null;
}
