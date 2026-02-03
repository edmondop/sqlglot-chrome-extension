import { getConfig, saveConfig, getDefaultConfig } from "./lib/config";

type ToastType = "success" | "error";

const domainsTextarea = document.getElementById("domains") as HTMLTextAreaElement;
const dialectsTextarea = document.getElementById("dialects") as HTMLTextAreaElement;
const saveButton = document.getElementById("save") as HTMLButtonElement;
const resetButton = document.getElementById("reset") as HTMLButtonElement;

async function loadConfig(): Promise<void> {
  const config = await getConfig();

  domainsTextarea.value = config.domains.join("\n");
  dialectsTextarea.value = config.dialects.join("\n");
}

async function handleSave(): Promise<void> {
  const domains = domainsTextarea.value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const dialects = dialectsTextarea.value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (domains.length === 0) {
    showToast("Please enter at least one domain", "error");
    return;
  }

  if (dialects.length < 2) {
    showToast("Please enter at least two dialects", "error");
    return;
  }

  await saveConfig({ domains, dialects });
  showToast("Settings saved successfully!", "success");

  chrome.runtime.sendMessage({ type: "RELOAD_MENUS" }, (response) => {
    if (response?.success) {
      setTimeout(() => {
        showToast("Context menus updated!", "success");
      }, 1000);
    }
  });
}

function handleReset(): void {
  const config = getDefaultConfig();

  domainsTextarea.value = config.domains.join("\n");
  dialectsTextarea.value = config.dialects.join("\n");

  showToast("Reset to defaults", "success");
}

function showToast(message: string, type: ToastType): void {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;

  document.body.appendChild(toast);

  setTimeout(() => toast.remove(), 4000);
}

saveButton.addEventListener("click", handleSave);
resetButton.addEventListener("click", handleReset);

loadConfig();
