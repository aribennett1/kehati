(() => {
  const storageKey = "kehatiTheme";
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let savedTheme;
  try {
    savedTheme = localStorage.getItem(storageKey);
  } catch {
    // The toggle still works when browser storage is unavailable.
  }
  let explicitChoice = savedTheme === "dark" || savedTheme === "light";

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const button = document.querySelector("#themeToggle");
    if (button) {
      button.setAttribute("aria-pressed", String(theme === "dark"));
      button.title = theme === "dark" ? "Light mode" : "Dark mode";
    }
  }

  applyTheme(explicitChoice ? savedTheme : systemTheme.matches ? "dark" : "light");

  systemTheme.addEventListener("change", (event) => {
    if (!explicitChoice) applyTheme(event.matches ? "dark" : "light");
  });

  document.addEventListener("DOMContentLoaded", () => {
    applyTheme(document.documentElement.dataset.theme);
    document.querySelector("#themeToggle").addEventListener("click", () => {
      const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      explicitChoice = true;
      applyTheme(theme);
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // Keep the selected theme for the current visit.
      }
    });
  });
})();
