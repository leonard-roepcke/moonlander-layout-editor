import { element, icon } from "./ui.js";

function dialogElement() {
  const existing = document.getElementById("confirm");
  if (existing) return existing;
  const dialog = element("dialog", { id: "confirm", className: "confirm-dialog" });
  dialog.setAttribute("aria-labelledby", "confirm-title");
  document.body.append(dialog);
  return dialog;
}

function choiceButton(label, className, value, dialog) {
  const button = element("button", { type: "button", className, textContent: label });
  button.dataset.choice = value;
  button.addEventListener("click", () => dialog.close(value));
  return button;
}

export function askToConfirm({ title, text, confirmLabel, alternativeLabel, iconName = "alert" }) {
  const dialog = dialogElement();
  const confirm = choiceButton(confirmLabel, "primary", "confirm", dialog);
  const buttons = [choiceButton("Cancel", "ghost", "cancel", dialog), alternativeLabel ? choiceButton(alternativeLabel, "", "alternative", dialog) : null, confirm];
  dialog.replaceChildren(
    element("div", { className: "confirm-body" }, [
      element("span", { className: "confirm-icon" }, [icon(iconName)]),
      element("div", { className: "confirm-text" }, [element("h2", { id: "confirm-title", textContent: title }), element("p", { textContent: text })]),
    ]),
    element("div", { className: "confirm-actions" }, buttons.filter(Boolean)),
  );
  dialog.returnValue = "cancel";
  dialog.showModal();
  confirm.focus();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue || "cancel"), { once: true }));
}
