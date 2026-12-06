const viewportMargin = 8;
const anchorGap = 6;

function placeNear(panel, anchor, align) {
  const rect = anchor.getBoundingClientRect();
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const preferred = align === "end" ? rect.right - width : rect.left;
  const left = Math.min(Math.max(viewportMargin, preferred), window.innerWidth - width - viewportMargin);
  const below = rect.bottom + anchorGap;
  const fitsBelow = below + height <= window.innerHeight - viewportMargin;
  panel.style.left = `${left}px`;
  panel.style.top = `${fitsBelow ? below : Math.max(viewportMargin, rect.top - height - anchorGap)}px`;
  panel.dataset.side = fitsBelow ? "below" : "above";
}

function focusableItems(panel) {
  return [...panel.querySelectorAll("button:not(:disabled)")];
}

function moveFocus(panel, event) {
  const delta = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!delta) return;
  event.preventDefault();
  const items = focusableItems(panel);
  const current = items.indexOf(document.activeElement);
  items[(current + delta + items.length) % items.length]?.focus();
}

export function focusFirstItem(panel) {
  (panel.querySelector("[data-autofocus]") ?? focusableItems(panel)[0])?.focus({ preventScroll: true });
}

export function attachPopover(panel, { anchor, align = "start", onOpen = () => undefined }) {
  panel.addEventListener("beforetoggle", (event) => {
    delete panel.dataset.side;
    if (event.newState === "open") onOpen();
  });
  panel.addEventListener("toggle", (event) => {
    if (event.newState !== "open") return;
    placeNear(panel, anchor(), align);
    focusFirstItem(panel);
  });
  panel.addEventListener("keydown", (event) => moveFocus(panel, event));
  window.addEventListener("resize", () => panel.matches(":popover-open") && panel.hidePopover());
}

export function reposition(panel, anchor, align = "start") {
  if (panel.matches(":popover-open")) placeNear(panel, anchor, align);
}
