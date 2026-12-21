/** Runs before the article is parsed. The body class is the no-script fallback. */
export function colorSchemeControl(unavailable = false): string {
  return `
    <label class="export-scheme" hidden>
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
          var missing = !style.getPropertyValue("--background-primary").trim() ||
                        !style.getPropertyValue("--text-normal").trim();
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
