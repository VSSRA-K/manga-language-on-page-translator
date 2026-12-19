(() => {
  const ROOT_ID = "manga-translator-extension-root";
  if (document.getElementById(ROOT_ID)?.shadowRoot) {
    return;
  }

  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  document.documentElement.append(host);

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; }
      #panel {
        position: fixed;
        right: 18px;
        bottom: 18px;
        width: min(340px, calc(100vw - 36px));
        padding: 16px;
        border: 1px solid #d5d5d5;
        border-radius: 12px;
        background: #fff;
        color: #222;
        box-shadow: 0 8px 32px #0004;
        font: 14px/1.45 system-ui, sans-serif;
        pointer-events: auto;
      }
      .heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      h2 { margin: 0; font-size: 17px; }
      .languages, #status { margin: 8px 0; color: #555; font-size: 12px; }
      label { display: block; margin: 10px 0 5px; font-weight: 600; }
      textarea {
        display: block;
        width: 100%;
        min-height: 76px;
        resize: vertical;
        padding: 8px;
        border: 1px solid #aaa;
        border-radius: 6px;
        color: #222;
        background: #fff;
        font: inherit;
      }
      button {
        min-height: 34px;
        padding: 6px 10px;
        border: 1px solid #aaa;
        border-radius: 6px;
        background: #fff;
        color: #222;
        font: inherit;
        cursor: pointer;
      }
      button:hover { background: #f2f2f2; }
      button:disabled { cursor: not-allowed; opacity: .55; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
      #place { border-color: #176b3a; background: #176b3a; color: #fff; }
      #place:hover:not(:disabled) { background: #10572e; }
      #close { min-width: 32px; min-height: 32px; padding: 0; border: 0; font-size: 20px; }
      .translation {
        position: fixed;
        display: flex;
        align-items: flex-start;
        gap: 8px;
        max-height: 50vh;
        overflow: auto;
        padding: 10px 12px;
        transform: translate(-50%, -50%);
        border: 1px solid #fff8;
        border-radius: 8px;
        background: #171717eF;
        color: #fff;
        box-shadow: 0 2px 12px #0008;
        font: 600 16px/1.4 system-ui, sans-serif;
        text-align: center;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        pointer-events: auto;
      }
      .remove {
        flex: 0 0 auto;
        min-width: 22px;
        min-height: 22px;
        padding: 0 4px;
        border: 0;
        background: transparent;
        color: #fff;
        font-size: 18px;
        line-height: 1;
      }
      .remove:hover { background: #ffffff30; }
      #selection-border {
        position: fixed;
        display: none;
        border: 2px dashed #35c879;
        border-radius: 4px;
        pointer-events: none;
      }
    </style>
    <section id="panel" aria-label="Manga translation overlay">
      <div class="heading">
        <h2>Manga Translator</h2>
        <button id="close" type="button" aria-label="Close panel">×</button>
      </div>
      <p class="languages" id="languages"></p>
      <p id="status" role="status" aria-live="polite"></p>
      <button id="choose" type="button" aria-pressed="false">Choose image</button>
      <label for="translation">Translation (manual preview)</label>
      <textarea id="translation" placeholder="Type translated text here"></textarea>
      <div class="actions">
        <button id="place" type="button" disabled>Place translation</button>
        <button id="clear" type="button">Clear overlays</button>
      </div>
    </section>
    <div id="selection-border" aria-hidden="true"></div>
  `;

  function getElement<T extends HTMLElement>(selector: string): T {
    const element = shadow.querySelector<T>(selector);
    if (!element) {
      throw new Error(`Missing extension UI element: ${selector}`);
    }
    return element;
  }

  const languages = getElement<HTMLParagraphElement>("#languages");
  const status = getElement<HTMLParagraphElement>("#status");
  const chooseButton = getElement<HTMLButtonElement>("#choose");
  const translationInput = getElement<HTMLTextAreaElement>("#translation");
  const placeButton = getElement<HTMLButtonElement>("#place");
  const clearButton = getElement<HTMLButtonElement>("#clear");
  const closeButton = getElement<HTMLButtonElement>("#close");
  const selectionBorder = getElement<HTMLDivElement>("#selection-border");

  type Overlay = { image: HTMLImageElement; element: HTMLDivElement };

  const overlays: Overlay[] = [];
  let selectedImage: HTMLImageElement | null = null;
  let selectingImage = false;
  let sourceLanguage = "Auto detect";
  let targetLanguage = "English";

  function isEligibleImage(image: HTMLImageElement): boolean {
    return image.naturalWidth >= 80 && image.naturalHeight >= 80;
  }

  function visibleImageCount(): number {
    return Array.from(document.images).filter((image) => {
      if (!isEligibleImage(image)) {
        return false;
      }
      const rect = image.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 &&
        rect.bottom > 0 && rect.right > 0 &&
        rect.top < window.innerHeight && rect.left < window.innerWidth;
    }).length;
  }

  function setStatus(message: string): void {
    status.textContent = message;
  }

  function updateSelectionBorder(): void {
    if (!selectedImage?.isConnected) {
      selectionBorder.style.display = "none";
      return;
    }
    const rect = selectedImage.getBoundingClientRect();
    selectionBorder.style.display = "block";
    selectionBorder.style.left = `${rect.left}px`;
    selectionBorder.style.top = `${rect.top}px`;
    selectionBorder.style.width = `${rect.width}px`;
    selectionBorder.style.height = `${rect.height}px`;
  }

  function updateOverlayPositions(): void {
    for (let index = overlays.length - 1; index >= 0; index -= 1) {
      const overlay = overlays[index];
      if (!overlay.image.isConnected) {
        overlay.element.remove();
        overlays.splice(index, 1);
        continue;
      }
      const rect = overlay.image.getBoundingClientRect();
      overlay.element.style.left = `${rect.left + rect.width / 2}px`;
      overlay.element.style.top = `${rect.top + rect.height / 2}px`;
      overlay.element.style.maxWidth =
        `${Math.max(120, Math.min(rect.width * 0.84, window.innerWidth - 32))}px`;
    }
    updateSelectionBorder();
  }

  function clearOverlays(): void {
    for (const overlay of overlays) {
      overlay.element.remove();
    }
    overlays.length = 0;
    selectedImage = null;
    selectionBorder.style.display = "none";
    setStatus(`${visibleImageCount()} page image(s) visible. Choose an image to preview a translation.`);
  }

  function removeOverlay(overlay: Overlay): void {
    overlay.element.remove();
    const index = overlays.indexOf(overlay);
    if (index >= 0) {
      overlays.splice(index, 1);
    }
  }

  function placeTranslation(): void {
    const text = translationInput.value.trim();
    if (!selectedImage || !selectedImage.isConnected || !text) {
      setStatus("Choose a page image and enter a translation first.");
      return;
    }

    const element = document.createElement("div");
    element.className = "translation";
    element.setAttribute("role", "note");

    const textElement = document.createElement("span");
    textElement.textContent = text;

    const removeButton = document.createElement("button");
    removeButton.className = "remove";
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.setAttribute("aria-label", "Remove this translation");

    const overlay: Overlay = { image: selectedImage, element };
    removeButton.addEventListener("click", () => removeOverlay(overlay));
    element.append(textElement, removeButton);
    shadow.append(element);
    overlays.push(overlay);

    selectedImage = null;
    selectionBorder.style.display = "none";
    translationInput.value = "";
    placeButton.disabled = true;
    updateOverlayPositions();
    setStatus(`Overlay placed in ${targetLanguage}.`);
  }

  function onPageClick(event: MouseEvent): void {
    if (!selectingImage || event.composedPath().includes(host)) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const image = target.closest("img");
    if (!(image instanceof HTMLImageElement) || !isEligibleImage(image)) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    selectedImage = image;
    selectingImage = false;
    chooseButton.setAttribute("aria-pressed", "false");
    chooseButton.textContent = "Choose image";
    placeButton.disabled = translationInput.value.trim().length === 0;
    updateSelectionBorder();
    setStatus(`Image selected (${image.naturalWidth} × ${image.naturalHeight}). Enter a translation.`);
    translationInput.focus();
  }

  function configure(source: string, target: string): void {
    sourceLanguage = source;
    targetLanguage = target;
    languages.textContent = `${sourceLanguage} → ${targetLanguage}`;
    setStatus(`${visibleImageCount()} page image(s) visible. Choose an image to preview a translation.`);
  }

  function closePanel(): void {
    document.removeEventListener("click", onPageClick, true);
    window.removeEventListener("scroll", updateOverlayPositions, true);
    window.removeEventListener("resize", updateOverlayPositions);
    chrome.runtime.onMessage.removeListener(handleMessage);
    host.remove();
  }

  function handleMessage(
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ): void {
    if (!message || typeof message !== "object" || !("type" in message)) {
      return;
    }
    if (message.type === "configure" &&
        "sourceLanguage" in message &&
        typeof message.sourceLanguage === "string" &&
        "targetLanguage" in message &&
        typeof message.targetLanguage === "string") {
      configure(message.sourceLanguage, message.targetLanguage);
      sendResponse({ ok: true });
    } else if (message.type === "clear") {
      clearOverlays();
      sendResponse({ ok: true });
    }
  }

  chooseButton.addEventListener("click", () => {
    selectingImage = !selectingImage;
    selectedImage = null;
    placeButton.disabled = true;
    selectionBorder.style.display = "none";
    chooseButton.setAttribute("aria-pressed", String(selectingImage));
    chooseButton.textContent = selectingImage ? "Cancel image selection" : "Choose image";
    setStatus(selectingImage ? "Click a page image to select it." : "Image selection cancelled.");
  });
  translationInput.addEventListener("input", () => {
    placeButton.disabled = !selectedImage || translationInput.value.trim().length === 0;
  });
  placeButton.addEventListener("click", placeTranslation);
  clearButton.addEventListener("click", clearOverlays);
  closeButton.addEventListener("click", closePanel);
  document.addEventListener("click", onPageClick, true);
  window.addEventListener("scroll", updateOverlayPositions, true);
  window.addEventListener("resize", updateOverlayPositions);
  chrome.runtime.onMessage.addListener(handleMessage);

  configure(sourceLanguage, targetLanguage);
})();
