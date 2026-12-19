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
      .heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 { margin: 0; font-size: 17px; }
      .languages, #status, .note {
        margin: 8px 0;
        color: #555;
        font-size: 12px;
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
      #read { border-color: #176b3a; background: #176b3a; color: #fff; }
      #read:hover:not(:disabled) { background: #10572e; }
      #close {
        min-width: 32px;
        min-height: 32px;
        padding: 0;
        border: 0;
        font-size: 20px;
      }
      .ocr-region {
        position: fixed;
        max-height: 35vh;
        overflow: hidden;
        padding: 2px 4px;
        transform: translate(-50%, -50%);
        border-radius: 3px;
        background: #171717eF;
        color: #fff;
        box-shadow: 0 1px 5px #0008;
        font: 600 14px/1.35 system-ui, sans-serif;
        text-align: center;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        pointer-events: none;
      }
      #selection-border {
        position: fixed;
        display: none;
        border: 2px dashed #35c879;
        border-radius: 4px;
        pointer-events: none;
      }
    </style>
    <section id="panel" aria-label="Manga translation preview">
      <div class="heading">
        <h2>Manga Translator</h2>
        <button id="close" type="button" aria-label="Close panel">×</button>
      </div>
      <p class="languages" id="languages"></p>
      <p id="status" role="status" aria-live="polite"></p>
      <button id="choose" type="button" aria-pressed="false">Choose image</button>
      <div class="actions">
        <button id="read" type="button" disabled>OCR + translate locally</button>
        <button id="clear" type="button">Clear translation overlays</button>
      </div>
      <p class="note">OCR and translation run on this PC. Model files download from Hugging Face the first time each language is used; page images and recognized text stay local.</p>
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
  const readButton = getElement<HTMLButtonElement>("#read");
  const clearButton = getElement<HTMLButtonElement>("#clear");
  const closeButton = getElement<HTMLButtonElement>("#close");
  const selectionBorder = getElement<HTMLDivElement>("#selection-border");

  type OcrRegion = {
    text: string;
    translation: string;
    confidence: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  type Overlay = {
    image: HTMLImageElement;
    element: HTMLDivElement;
    region: OcrRegion;
  };
  type OcrReply =
    | { ok: true; result: { lines: OcrRegion[] } }
    | { ok: false; error: string };

  const overlays: Overlay[] = [];
  let selectedImage: HTMLImageElement | null = null;
  let selectingImage = false;
  let sourceLanguage = "spa";
  let targetLanguage = "eng";

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
  }

  function isOcrRegion(value: unknown): value is OcrRegion {
    if (!isRecord(value)) {
      return false;
    }
    return typeof value.text === "string" &&
      typeof value.translation === "string" &&
      typeof value.confidence === "number" &&
      typeof value.x === "number" &&
      typeof value.y === "number" &&
      typeof value.width === "number" &&
      typeof value.height === "number" &&
      [value.confidence, value.x, value.y, value.width, value.height].every(Number.isFinite) &&
      value.x >= 0 && value.y >= 0 && value.width > 0 && value.height > 0;
  }

  function isOcrReply(value: unknown): value is OcrReply {
    if (!isRecord(value) || typeof value.ok !== "boolean") {
      return false;
    }
    if (value.ok === false) {
      return typeof value.error === "string";
    }
    return isRecord(value.result) &&
      Array.isArray(value.result.lines) &&
      value.result.lines.every(isOcrRegion);
  }

  function languageName(code: string): string {
    const names: Record<string, string> = {
      eng: "English",
      jpn_vert: "Japanese",
      kor: "Korean",
      chi_sim: "Chinese",
      spa: "Spanish",
      ita: "Italian"
    };
    return names[code] || code;
  }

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
      const scaleX = rect.width / overlay.image.naturalWidth;
      const scaleY = rect.height / overlay.image.naturalHeight;
      overlay.element.style.left =
        `${rect.left + (overlay.region.x + overlay.region.width / 2) * scaleX}px`;
      overlay.element.style.top =
        `${rect.top + (overlay.region.y + overlay.region.height / 2) * scaleY}px`;
      overlay.element.style.maxWidth =
        `${Math.max(80, overlay.region.width * scaleX)}px`;
      overlay.element.style.fontSize =
        `${Math.max(11, Math.min(20, overlay.region.height * scaleY * 0.75))}px`;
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
    readButton.disabled = true;
    setStatus(`${visibleImageCount()} page image(s) visible. Choose an image to run local OCR and translation.`);
  }

  function displayOcrRegions(image: HTMLImageElement, regions: OcrRegion[]): void {
    for (const overlay of overlays) {
      overlay.element.remove();
    }
    overlays.length = 0;

    for (const region of regions) {
      if (region.x >= image.naturalWidth || region.y >= image.naturalHeight) {
        continue;
      }
      const element = document.createElement("div");
      element.className = "ocr-region";
      element.setAttribute("role", "note");
      element.textContent = region.translation;
      element.title = `OCR source: ${region.text}`;
      const overlay: Overlay = { image, element, region };
      shadow.append(element);
      overlays.push(overlay);
    }
    updateOverlayPositions();
    setStatus(regions.length === 0
      ? "No text was recognized. Try another source language or image."
      : `Translated ${regions.length} text region(s) locally. Hover over a region to see the OCR source.`);
  }

  async function readSelectedImage(): Promise<void> {
    if (!selectedImage?.isConnected) {
      setStatus("Choose a page image first.");
      return;
    }

    const image = selectedImage;
    const imageUrl = image.currentSrc || image.src;
    chooseButton.disabled = true;
    readButton.disabled = true;
    setStatus("Running OCR and translation locally. First use may download model files...");

    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: "ocr-image",
        imageUrl,
        sourceLanguage,
        targetLanguage
      });
      if (!isOcrReply(response)) {
        throw new Error("The local OCR service returned an unexpected response.");
      }
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (!host.isConnected || !image.isConnected) {
        return;
      }

      selectedImage = null;
      selectionBorder.style.display = "none";
      displayOcrRegions(image, response.result.lines);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      chooseButton.disabled = false;
      readButton.disabled = !selectedImage;
    }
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
    readButton.disabled = false;
    updateSelectionBorder();
    setStatus(`Image selected (${image.naturalWidth} × ${image.naturalHeight}). Run local OCR and translation when ready.`);
  }

  function configure(source: string, target: string): void {
    sourceLanguage = source;
    targetLanguage = target;
    languages.textContent =
      `OCR: ${languageName(sourceLanguage)} → ${languageName(targetLanguage)} translation`;
    setStatus(`${visibleImageCount()} page image(s) visible. Choose an image to run local OCR and translation.`);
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
    if (!isRecord(message) || !("type" in message)) {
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
    readButton.disabled = true;
    selectionBorder.style.display = "none";
    chooseButton.setAttribute("aria-pressed", String(selectingImage));
    chooseButton.textContent = selectingImage ? "Cancel image selection" : "Choose image";
    setStatus(selectingImage ? "Click a page image to select it." : "Image selection cancelled.");
  });
  readButton.addEventListener("click", () => void readSelectedImage());
  clearButton.addEventListener("click", clearOverlays);
  closeButton.addEventListener("click", closePanel);
  document.addEventListener("click", onPageClick, true);
  window.addEventListener("scroll", updateOverlayPositions, true);
  window.addEventListener("resize", updateOverlayPositions);
  chrome.runtime.onMessage.addListener(handleMessage);

  configure(sourceLanguage, targetLanguage);
})();
