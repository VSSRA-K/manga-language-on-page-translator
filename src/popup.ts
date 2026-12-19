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

  let pendingPermissionRequest: { tab: { id: number; url: string }; origins: string[] } | null = null;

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

  async function checkLocalBackend(): Promise<void> {
    let response: Response;
    try {
      response = await fetch("http://127.0.0.1:8765/health");
    } catch {
      throw new Error("Start the local OCR and translation service first with `npm run backend`.");
    }
    if (!response.ok) {
      throw new Error("The local OCR and translation service is not ready. Restart it with `npm run backend`.");
    }
  }

  async function getImageHostPatterns(tab: { id: number; url: string }): Promise<string[]> {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const origins = new Set<string>();
        for (const image of Array.from(document.images)) {
          if (image.naturalWidth < 80 || image.naturalHeight < 80) {
            continue;
          }
          const imageUrl = new URL(image.currentSrc || image.src, document.baseURI);
          if (imageUrl.protocol === "http:" || imageUrl.protocol === "https:") {
            origins.add(imageUrl.origin);
          }
        }
        return Array.from(origins);
      }
    });

    const imageOrigins = results[0]?.result;
    if (!Array.isArray(imageOrigins) ||
        !imageOrigins.every((origin): origin is string => typeof origin === "string")) {
      throw new Error("Could not identify the page image hosts.");
    }

    const pageOrigin = new URL(tab.url).origin;
    const origins = new Set([pageOrigin, ...imageOrigins]);
    const hostPatterns = Array.from(new Set(Array.from(origins).map((origin) => {
      const url = new URL(origin);
      return `${url.protocol}//${url.hostname}/*`;
    })));
    if (hostPatterns.length > 20) {
      throw new Error("This page uses too many image hosts. Try a chapter with fewer image CDNs.");
    }

    return hostPatterns;
  }

  async function activateOverlay(tab: { id: number; url: string }): Promise<void> {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    await chrome.tabs.sendMessage(tab.id, {
      type: "configure",
      sourceLanguage: sourceSelect.value,
      targetLanguage: targetSelect.value
    });
  }

  startButton.addEventListener("click", async () => {
    if (pendingPermissionRequest) {
      const request = pendingPermissionRequest;
      pendingPermissionRequest = null;
      status.textContent = "Requesting image-host access...";
      try {
        const granted = await chrome.permissions.request({ origins: request.origins });
        if (!granted) {
          throw new Error("Image-host access is needed to read page images locally.");
        }
        await activateOverlay(request.tab);
        status.textContent = "Ready. Choose an image on the page to run local OCR and translation.";
      } catch (error) {
        showError(error);
      } finally {
        startButton.textContent = "Start overlay";
      }
      return;
    }

    status.textContent = "Starting overlay...";
    try {
      const tab = await getActiveTab();
      await checkLocalBackend();
      const origins = await getImageHostPatterns(tab);
      const alreadyGranted = await chrome.permissions.contains({ origins });
      if (!alreadyGranted) {
        pendingPermissionRequest = { tab, origins };
        startButton.textContent = "Grant image access";
        status.textContent = "Click again to grant access to this page's image hosts.";
        return;
      }
      await activateOverlay(tab);
      status.textContent = "Ready. Choose an image on the page to run local OCR and translation.";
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
