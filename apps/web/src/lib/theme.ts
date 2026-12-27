export type Theme = "dark" | "light" | "system";
export const THEME_COOKIE = "alita-theme";
export const asTheme = (value: string | undefined): Theme =>
  value === "light" || value === "system" ? value : "dark";

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
}
