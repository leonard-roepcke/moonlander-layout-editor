import { element, icon, kbd } from "./ui.js";

const resultLimit = 60;

function commandScore(command, tokens) {
  const title = command.title.toLowerCase();
  const haystack = `${title} ${command.hint ?? ""} ${command.keywords ?? ""} ${command.group}`.toLowerCase();
  if (!tokens.every((token) => haystack.includes(token))) return -1;
  const phrase = tokens.join(" ");
  const base = command.weight ?? 0;
  if (title === phrase) return base + 100;
  if (title.startsWith(phrase)) return base + 60;
  if (title.split(/[\s/]+/).some((word) => word.startsWith(tokens[0]))) return base + 30;
  return base;
}

export function rankCommands(commands, query) {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return commands.filter((command) => command.featured).slice(0, resultLimit);
  return commands
    .map((command, order) => ({ command, order, score: commandScore(command, tokens) }))
    .filter((entry) => entry.score >= 0)
    .sort((first, second) => second.score - first.score || first.order - second.order)
    .slice(0, resultLimit)
    .map((entry) => entry.command);
}

function itemNode(command, index) {
  const marker = command.color ? element("span", { className: "dot", style: `--dot: ${command.color}` }) : icon(command.icon ?? "arrow-right");
  const text = element("span", { className: "item-text" }, [element("span", { className: "item-title", textContent: command.title }), command.hint ? element("span", { className: "item-hint", textContent: command.hint }) : null]);
  const trailing = command.shortcut ? kbd(...command.shortcut) : element("span", { className: "item-group", textContent: command.group });
  return element("li", { id: `palette-item-${index}`, className: "palette-item", role: "option" }, [element("span", { className: "item-icon" }, [marker]), text, trailing]);
}

function emptyNode(query) {
  return element("li", { className: "palette-empty" }, [`No results for “${query}”`]);
}

function setActive(dialog, index) {
  const items = [...dialog.querySelectorAll(".palette-item")];
  items.forEach((item, itemIndex) => item.setAttribute("aria-selected", String(itemIndex === index)));
  items[index]?.scrollIntoView({ block: "nearest" });
  dialog.querySelector("input").setAttribute("aria-activedescendant", items[index]?.id ?? "");
}

function moveActive(current, delta, count) {
  if (!count) return 0;
  return (current + delta + count) % count;
}

export function openPalette(dialog, commands, initialQuery = "") {
  const input = dialog.querySelector("input");
  const list = dialog.querySelector("ul");
  const view = { results: [], active: 0 };
  const run = (command) => {
    dialog.close();
    command?.run();
  };
  const update = () => {
    view.results = rankCommands(commands, input.value);
    view.active = 0;
    list.replaceChildren(...(view.results.length ? view.results.map(itemNode) : [emptyNode(input.value)]));
    setActive(dialog, 0);
  };
  input.oninput = update;
  input.onkeydown = (event) => {
    const delta = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (delta) {
      event.preventDefault();
      view.active = moveActive(view.active, delta, view.results.length);
      return setActive(dialog, view.active);
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    run(view.results[view.active]);
  };
  list.onclick = (event) => {
    const item = event.target.closest(".palette-item");
    if (item) run(view.results[[...list.children].indexOf(item)]);
  };
  list.onpointermove = (event) => {
    const item = event.target.closest(".palette-item");
    const index = item ? [...list.children].indexOf(item) : -1;
    if (index < 0 || index === view.active) return;
    view.active = index;
    setActive(dialog, index);
  };
  dialog.onclick = (event) => event.target === dialog && dialog.close();
  input.value = initialQuery;
  dialog.showModal();
  update();
  input.focus();
}
