const settingsBtn = document.getElementById("settings-btn") as HTMLButtonElement;

settingsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
