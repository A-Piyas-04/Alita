import { spread } from "./motion";

export type Theme = "dark" | "light" | "system";
export const THEME_COOKIE = "alita-theme";
export const asTheme = (value: string | undefined): Theme =>
  value === "light" || value === "system" ? value : "dark";

const shown = (theme: string | undefined) =>
  theme === "system"
    ? window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark"
    : theme;

/** Where a change that is still spreading is going. */
let coming: Theme | null = null;

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const before = coming ?? root.dataset.theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  if (before === theme) return;
  coming = theme;
  const change = () => {
    if (coming) root.dataset.theme = coming;
    coming = null;
  };
  if (shown(before) === shown(theme)) change();
  else spread(change);
}
