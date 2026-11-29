import { Platform } from "obsidian";

export function isMobileApp(): boolean {
  return Platform.isMobile;
}
