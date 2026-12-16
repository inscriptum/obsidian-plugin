export function textForLocale(english: string, russian: string): string {
  return document.documentElement.lang.toLowerCase().startsWith("ru") ? russian : english;
}
