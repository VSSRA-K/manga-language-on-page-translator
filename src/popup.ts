(() => {
  function getElement<T extends HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) {
      throw new Error(`The extension popup is missing ${selector}.`);
    }
    return element;
  }

  const sourceSelect = getElement<HTMLSelectElement>("#source-language");
  const targetSelect = getElement<HTMLSelectElement>("#target-language");
  const startButton = getElement<HTMLButtonElement>("#start");
  const clearButton = getElement<HTMLButtonElement>("#clear");
  const status = getElement<HTMLParagraphElement>("#status");

  function showError(error: unknown): void {
    status.textContent = error instanceof Error ? error.message : String(error);
  }

  async function getActiveTab(): Promise<{ id: number; url: string }> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || typeof tab.id !== "number" || typeof tab.url !== "string") {
      throw new Error("Could not access the current tab.");
    }

    if (!/^https?:\/\//i.test(tab.url)) {
      throw new Error("Open a regular website tab to use the overlay.");
    }

    return { id: tab.id, url: tab.url };
  }

  startButton.addEventListener("click", async () => {
    status.textContent = "Starting overlay...";
    try {
      const tab = await getActiveTab();
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"]
      });
      await chrome.tabs.sendMessage(tab.id, {
        type: "configure",
        sourceLanguage: sourceSelect.value,
        targetLanguage: targetSelect.value
      });
      status.textContent = "Overlay started. Continue on the page.";
    } catch (error) {
      showError(error);
    }
  });

  clearButton.addEventListener("click", async () => {
    status.textContent = "Clearing overlays...";
    try {
      const tab = await getActiveTab();
      await chrome.tabs.sendMessage(tab.id, { type: "clear" });
      status.textContent = "Overlays cleared.";
    } catch (error) {
      showError(error);
    }
  });
})();
