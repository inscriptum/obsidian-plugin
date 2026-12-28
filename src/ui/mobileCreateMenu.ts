import type { Menu } from "obsidian";

type Action = { id: string; title: string; icon: string; symbol: string; available: () => boolean; run: () => void };
type Navbar = {
  createNewMenu?: (...args: never[]) => Menu;
  containerEl?: HTMLElement;
  openNewTab?: () => void;
};
type NativeSource = { pick: (id: string) => unknown };
type NativeChrome = {
  getAndroidToolbar?: (...args: never[]) => { fab?: { options?: Array<{ id: string; title: string; symbol?: string; image?: string }> } };
  sources?: Map<string, NativeSource>;
  getNativeButton?: (id: string, button: { title: string; icon: string }) => { image?: string };
  requestPost?: () => void;
};

/** Obsidian has no public extension point for the mobile create menu.
 * Keep the two version-dependent hooks isolated and leave the host menu intact. */
export function installMobileCreateMenu(
  navbar: Navbar | undefined,
  chrome: NativeChrome | undefined,
  actions: Action[],
  newTabTitle: string,
): { refresh: () => void; dispose: () => void } {
  let active = true;
  const originalMenu = navbar?.createNewMenu;
  const menuWrapper: NonNullable<Navbar["createNewMenu"]> = function (this: Navbar, ...args) {
    const menu = originalMenu!.apply(this, args);
    if (active && typeof menu?.addItem === "function") {
      for (const action of actions) {
        if (action.available()) menu.addItem((item) => item.setTitle(action.title).setIcon(action.icon).onClick(() => {
          if (active && action.available()) action.run();
        }));
      }
    }
    return menu;
  };
  if (navbar && typeof originalMenu === "function") navbar.createNewMenu = menuWrapper;

  // In the non-native interface Obsidian's + opens a tab directly. Open its
  // own create menu instead and retain the original action inside the menu.
  const onNavbarClick = (event: MouseEvent): void => {
    if (!active || document.body.classList.contains("has-native-chrome")) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>(".mobile-navbar-action-new-tab");
    if (!button || !navbar?.createNewMenu || !navbar.openNewTab) return;
    const menu = navbar.createNewMenu();
    if (typeof menu?.showAtPosition !== "function") return;
    menu.addItem((item) => item.setTitle(newTabTitle).setIcon("plus").onClick(() => navbar.openNewTab?.()));
    event.preventDefault();
    event.stopImmediatePropagation();
    const rect = button.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.top });
  };
  navbar?.containerEl?.addEventListener("click", onNavbarClick, true);

  const originalToolbar = chrome?.getAndroidToolbar;
  const toolbarWrapper: NonNullable<NativeChrome["getAndroidToolbar"]> = function (this: NativeChrome, ...args) {
    const toolbar = originalToolbar!.apply(this, args);
    const options = toolbar?.fab?.options;
    const source = chrome?.sources?.get("navbar:new");
    if (!active || !Array.isArray(options) || typeof source?.pick !== "function") return toolbar;
    const pick = source.pick;
    source.pick = function (id) {
      const action = active && actions.find((candidate) => candidate.id === id && candidate.available());
      if (action) return action.run();
      return pick.call(this, id);
    };
    for (const action of actions) {
      if (action.available() && !options.some((option) => option.id === action.id)) {
        // Obsidian rasterizes custom icons asynchronously and requests another
        // toolbar update when ready. Use its system symbol until then.
        const probeId = `${action.id}:icon`;
        const previous = chrome?.sources?.get(probeId);
        let image: string | undefined;
        try {
          image = chrome?.getNativeButton?.(probeId, { title: action.title, icon: action.icon })?.image;
        } catch {
          // Unsupported internal API: keep the fallback symbol.
        } finally {
          if (previous) chrome?.sources?.set(probeId, previous);
          else chrome?.sources?.delete(probeId);
        }
        options.push({ id: action.id, title: action.title, ...(image ? { image } : { symbol: action.symbol }) });
      }
    }
    return toolbar;
  };
  if (chrome && typeof originalToolbar === "function") chrome.getAndroidToolbar = toolbarWrapper;
  const refresh = (): void => { chrome?.requestPost?.(); };
  refresh();
  return { refresh, dispose: () => {
    active = false;
    navbar?.containerEl?.removeEventListener("click", onNavbarClick, true);
    if (navbar?.createNewMenu === menuWrapper) navbar.createNewMenu = originalMenu;
    if (chrome?.getAndroidToolbar === toolbarWrapper) chrome.getAndroidToolbar = originalToolbar;
    refresh();
  } };
}
