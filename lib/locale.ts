import "server-only";

/**
 * Where the catalogs are asked from: which country's store (Apple's podcast and film charts, TMDB's release dates,
 * Google's map results) and which language names and addresses come back in. One place, so Trove can be set up for
 * another country without touching each catalog.
 *
 * TROVE_COUNTRY (two letters, default US) and TROVE_LANGUAGE (two letters, default en). Searching in any language
 * works whatever these are: they decide which edition of a catalog answers, not what can be found.
 */
export function catalogLocale() {
  const country = /^[a-z]{2}$/i.test(process.env.TROVE_COUNTRY?.trim() ?? "") ? process.env.TROVE_COUNTRY!.trim().toUpperCase() : "US";
  const language = /^[a-z]{2}$/i.test(process.env.TROVE_LANGUAGE?.trim() ?? "") ? process.env.TROVE_LANGUAGE!.trim().toLowerCase() : "en";
  return { country, language };
}

/** Photon names places in English, German, French or Italian, or else in the local language ("default"). */
export const photonLanguage = (language: string) => (["en", "de", "fr", "it"].includes(language) ? language : "default");
