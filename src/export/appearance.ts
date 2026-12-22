import type { App } from "obsidian";

export interface ExportAppearance {
  palette: "light" | "dark";
  theme: ArrayBuffer | null;
  themeUnavailable?: boolean;
}

/** Start the read before awaiting document resources. Never follow CSS URLs. */
export async function captureAppearance(app: App): Promise<ExportAppearance> {
  const palette = document.body.classList.contains("theme-dark") ? "dark" : "light";
  const name = (app as App & { customCss?: { theme?: string } }).customCss?.theme;
  const { adapter, configDir } = app.vault;
  if (name && name !== "." && name !== ".." && !/[\\/\0]/.test(name)) {
    try {
      const theme = await adapter.readBinary(`${configDir}/themes/${name}/theme.css`);
      return { palette, theme };
    } catch {
      return { palette, theme: null, themeUnavailable: true };
    }
  }
  return { palette, theme: null };
}
