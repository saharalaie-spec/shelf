/**
 * Text folded for comparing, in any script: lower case, accents and other marks dropped, punctuation turned into
 * spaces. "Café Society!" → "cafe society", "صخره‌ی یقین" → "صخره ی یقین", "Война и мир" → "война и мир".
 *
 * Persian and Arabic are written in more than one way, so those are made the same too: Arabic ي and ى and Persian ی,
 * Arabic ك and Persian ک, ة and ه, hamza and madda forms (أ إ آ → ا, ؤ → و, ئ → ی), the stretching ـ dropped, the
 * zero-width non-joiner (as in می‌خواهم) a space, and Persian and Arabic digits as 0–9.
 *
 * For Latin text it gives what the app always has, so keys saved before stay the same.
 */
export function fold(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    // Accents (é, ñ) and Arabic-script vowel signs, hamza and madda; other scripts' marks are letters' vowels (Hindi,
    // Thai), so they stay.
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670]/g, "")
    .normalize("NFC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/ـ/g, "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
