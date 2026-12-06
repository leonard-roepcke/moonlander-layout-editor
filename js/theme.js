const storageKey = "theme";
const lightQuery = "(prefers-color-scheme: light)";
const themeColors = { dark: "#0e1016", light: "#f4f5f8" };

export function currentTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColors[theme]);
  const toggle = document.getElementById("theme-toggle");
  if (!toggle) return;
  const label = theme === "light" ? "Switch to dark theme" : "Switch to light theme";
  toggle.setAttribute("aria-label", label);
  toggle.dataset.tip = label;
}

export function toggleTheme() {
  const next = currentTheme() === "light" ? "dark" : "light";
  localStorage.setItem(storageKey, next);
  applyTheme(next);
  return next;
}

export function installTheme() {
  const media = window.matchMedia(lightQuery);
  applyTheme(localStorage.getItem(storageKey) ?? (media.matches ? "light" : "dark"));
  media.addEventListener("change", (event) => localStorage.getItem(storageKey) === null && applyTheme(event.matches ? "light" : "dark"));
}
