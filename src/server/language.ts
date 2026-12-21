export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en";

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

/**
 * The language a request asks for: the explicit `x-language` header (set by our own screens that know their Quiz's or
 * Game's Language), else the first supported entry of `Accept-Language`, else English.
 */
export function requestLanguage(headers: { get(name: string): string | null | undefined }): Language {
  const explicit = headers.get("x-language");
  if (isLanguage(explicit)) return explicit;
  // Highest q-value first; entries of equal weight keep their order.
  const entries = (headers.get("accept-language") ?? "").split(",").map((part, order) => {
    const [tag, ...params] = part.split(";");
    const q = Number(params.map((p) => p.trim()).find((p) => p.startsWith("q="))?.slice(2) ?? 1);
    return { base: tag.trim().toLowerCase().split("-")[0], q: Number.isNaN(q) ? 0 : q, order };
  });
  entries.sort((a, b) => b.q - a.q || a.order - b.order);
  return entries.find((e) => e.q > 0 && isLanguage(e.base))?.base as Language | undefined ?? DEFAULT_LANGUAGE;
}
