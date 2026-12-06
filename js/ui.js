const svgNamespace = "http://www.w3.org/2000/svg";
const toastDuration = 4200;
const tooltipDelay = 380;

export function element(tag, properties = {}, children = []) {
  const created = Object.assign(document.createElement(tag), properties);
  created.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return created;
}

export function icon(name, className = "icon") {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svgNamespace, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export function kbd(...keys) {
  return element("span", { className: "kbd-group" }, keys.map((key) => element("kbd", { textContent: key })));
}

const toastIcons = { info: "info", success: "check", warning: "alert" };

function dismissToast(toast) {
  toast.classList.add("leaving");
  setTimeout(() => toast.remove(), 220);
}

export function toast(text, tone = "info") {
  document.querySelector(".toast")?.remove();
  const created = element("div", { className: `toast ${tone}`, role: "status" }, [icon(toastIcons[tone] ?? "info", "icon toast-icon"), element("span", { className: "toast-text", textContent: text })]);
  document.body.append(created);
  setTimeout(() => created.isConnected && dismissToast(created), toastDuration);
}

function tooltipBox() {
  return document.querySelector(".tooltip") ?? document.body.appendChild(element("div", { className: "tooltip", role: "tooltip" }));
}

function placeTooltip(box, target) {
  const rect = target.getBoundingClientRect();
  const width = box.offsetWidth;
  const height = box.offsetHeight;
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
  const above = rect.top - height - 10;
  box.style.left = `${left}px`;
  box.style.top = `${above > 8 ? above : rect.bottom + 10}px`;
}

function showTooltip(target) {
  const box = tooltipBox();
  box.textContent = target.dataset.tip;
  box.classList.add("visible");
  placeTooltip(box, target);
}

function hideTooltip() {
  document.querySelector(".tooltip")?.classList.remove("visible");
}

export function installTooltips() {
  let timer = 0;
  const schedule = (event) => {
    const target = event.target.closest?.("[data-tip]");
    clearTimeout(timer);
    if (!target) return hideTooltip();
    timer = setTimeout(() => target.isConnected && showTooltip(target), event.type === "focusin" ? 0 : tooltipDelay);
  };
  const cancel = () => {
    clearTimeout(timer);
    hideTooltip();
  };
  document.addEventListener("mouseover", schedule);
  document.addEventListener("focusin", (event) => event.target.matches?.(":focus-visible:not(.key)") && schedule(event));
  document.addEventListener("focusout", cancel);
  document.addEventListener("pointerdown", cancel);
  document.addEventListener("keydown", cancel);
  window.addEventListener("scroll", cancel, true);
}
