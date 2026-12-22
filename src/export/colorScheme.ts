/** Runs before the article is parsed. The body class is the no-script fallback. */
export function colorSchemeControl(unavailable = false): string {
  return `
    <label class="export-scheme" hidden>
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <g data-mode="auto"><circle cx="12" cy="12" r="9"/><path fill="currentColor" d="M12 3a9 9 0 0 1 0 18Z"/></g>
        <g data-mode="light"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></g>
        <path data-mode="dark" d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>
      </svg>
      <select aria-label="Color scheme">
        <option value="auto">Auto</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
    <div class="export-scheme-warning" role="status"${unavailable ? "" : " hidden"}>Theme palette unavailable. Using default colors.</div>
    <script data-export-scheme>
    (function () {
      var body = document.body;
      var control = body.querySelector(".export-scheme");
      var select = control.querySelector("select");
      var warning = body.querySelector(".export-scheme-warning");
      if (/^ru/i.test(navigator.language)) {
        select.setAttribute("aria-label", "Цветовая схема");
        ["Авто", "Светлая", "Тёмная"].forEach(function (text, i) { select.options[i].text = text; });
        warning.textContent = "Палитра темы недоступна. Используются базовые цвета.";
      }
      var theme = document.querySelector('link[data-export-theme]');
      var system = window.matchMedia("(prefers-color-scheme: dark)");
      var key = "inscriptum-color-scheme:" + location.pathname;
      try {
        var saved = localStorage.getItem(key);
        if (saved === "dark" || saved === "light") select.value = saved;
      } catch (_) {}

      function apply() {
        control.dataset.scheme = select.value;
        control.title = select.title = select.getAttribute("aria-label") + " · " + select.selectedOptions[0].text;
        var dark = select.value === "auto" ? system.matches : select.value === "dark";
        var changed = body.classList.contains("theme-dark") !== dark;
        body.classList.toggle("theme-dark", dark);
        body.classList.toggle("theme-light", !dark);
        if (theme) {
          // Probe effective Obsidian tokens, including inherited variables.
          // Do not read cssRules (unavailable for local file URLs).
          if (theme.sheet) theme.sheet.disabled = false;
          body.classList.add("has-theme");
          var style = getComputedStyle(body);
          function hasColor(token, base) {
            return style.getPropertyValue(token).trim() || style.getPropertyValue(base).trim();
          }
          var missing = !hasColor("--background-primary", "--color-base-00") ||
                        !hasColor("--text-normal", "--color-base-100");
          if (theme.sheet) theme.sheet.disabled = missing;
          body.classList.toggle("has-theme", !missing);
          warning.hidden = !missing;
        }
        if (changed) document.dispatchEvent(new Event("export-scheme-change"));
      }

      select.addEventListener("change", function () {
        try {
          if (select.value === "auto") localStorage.removeItem(key);
          else localStorage.setItem(key, select.value);
        } catch (_) {}
        apply();
      });
      system.addEventListener("change", function () {
        if (select.value === "auto") apply();
      });
      apply();
      control.hidden = false;
    })();
    </script>`;
}
