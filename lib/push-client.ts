"use client";

import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { inApp } from "./native";

/**
 * Push notifications in the iPhone app (lib/push.ts sends them). Only in an app build that has the plugin: older
 * builds, and the website, simply go without.
 */
export const pushAvailable = () => inApp() && Capacitor.isPluginAvailable("PushNotifications");

const TOKEN_KEY = "trove:push:token";

/** This phone's token, once it has one: signing out sends it, so the phone stops getting your notifications. */
export function savedPushToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

let listening = false;

/**
 * Once per app start: send the phone's token to Trove whenever Apple gives one, open the right page when a
 * notification is tapped, and if notifications are already allowed, refresh the token (it can change).
 */
export async function startPush(open: (url: string) => void) {
  if (!pushAvailable() || listening) return;
  listening = true;
  await PushNotifications.addListener("registration", ({ value }) => {
    try {
      localStorage.setItem(TOKEN_KEY, value);
    } catch {
      // Not remembered: it's still sent.
    }
    void sendToken(value);
  });
  await PushNotifications.addListener("registrationError", (err) => console.warn("Push registration failed:", err.error));
  await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const url = (notification.data as { url?: unknown } | undefined)?.url;
    if (typeof url === "string" && url.startsWith("/")) open(url);
  });
  if ((await PushNotifications.checkPermissions()).receive === "granted") await PushNotifications.register();
}

/**
 * Tells Trove this phone's token, for whoever is signed in. Not through api(): signed out, Trove answers 401 and api()
 * reloads the page, which registers again, gets 401 again, and so on: the sign-in screen would never stop reloading.
 * Signed out, it's simply not sent; signing in sends it (sendSavedPushToken).
 */
async function sendToken(token: string) {
  await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => {});
}

/** Once signed in (Home): send the token this phone already has, so notifications reach whoever signed in on it. */
export async function sendSavedPushToken() {
  const token = savedPushToken();
  if (pushAvailable() && token && (await PushNotifications.checkPermissions()).receive === "granted") await sendToken(token);
}

/** "prompt" until they've been asked; "unavailable" on the website or an app build without notifications. */
export async function pushPermission(): Promise<"granted" | "denied" | "prompt" | "unavailable"> {
  if (!pushAvailable()) return "unavailable";
  const { receive } = await PushNotifications.checkPermissions();
  return receive === "granted" ? "granted" : receive === "denied" ? "denied" : "prompt";
}

/** Asks iPhone for permission (its own dialog), and if they say yes, signs this phone up. */
export async function turnOnPush() {
  const { receive } = await PushNotifications.requestPermissions();
  if (receive === "granted") await PushNotifications.register();
  return receive === "granted";
}
