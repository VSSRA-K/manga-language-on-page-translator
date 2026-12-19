import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { createWorker } from "tesseract.js";

const HOST = "127.0.0.1";
const PORT = Number(process.env.OCR_PORT || 8765);
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MODEL_CACHE = join(
  process.env.LOCALAPPDATA || homedir(),
  "manga-language-on-page-translator",
  "tesseract-cache"
);
const MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/bmp"]);
const LANGUAGES = new Set(["eng", "jpn_vert", "kor", "chi_sim", "spa", "ita"]);

let worker;
let workerLanguage;
let queuedRecognition = Promise.resolve();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isChromeExtensionOrigin(origin) {
  return /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}

function applyCors(request, response) {
  const origin = request.headers.origin;
  if (typeof origin === "string" && !isChromeExtensionOrigin(origin)) {
    return false;
  }
  if (origin) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (request.headers["access-control-request-private-network"] === "true") {
      response.setHeader("Access-Control-Allow-Private-Network", "true");
    }
  }
  return true;
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_IMAGE_BYTES) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(new HttpError(413, "Images must be smaller than 12 MB."));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });
    request.on("error", reject);
  });
}

async function recognize(language, image) {
  const task = queuedRecognition.then(async () => {
    if (!worker || workerLanguage !== language) {
      if (worker) {
        await worker.terminate();
        worker = undefined;
        workerLanguage = undefined;
      }
      await mkdir(MODEL_CACHE, { recursive: true });
      worker = await createWorker(language, undefined, { cachePath: MODEL_CACHE });
      workerLanguage = language;
    }

    const { data } = await worker.recognize(image, {}, { blocks: true });
    const lines = (data.blocks || []).flatMap((block) =>
      (block.paragraphs || []).flatMap((paragraph) => paragraph.lines || [])
    );
    return lines
      .map((line) => ({
        text: line.text.trim(),
        confidence: line.confidence,
        x: line.bbox.x0,
        y: line.bbox.y0,
        width: line.bbox.x1 - line.bbox.x0,
        height: line.bbox.y1 - line.bbox.y0
      }))
      .filter((line) => line.text.length > 0 &&
        [line.confidence, line.x, line.y, line.width, line.height].every(Number.isFinite) &&
        line.width > 0 && line.height > 0);
  });
  queuedRecognition = task.then(() => undefined, () => undefined);
  return task;
}

const server = createServer(async (request, response) => {
  if (!applyCors(request, response)) {
    sendJson(response, 403, { error: "Only browser extension requests are allowed." });
    return;
  }

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  const requestUrl = new URL(request.url || "/", `http://${HOST}:${PORT}`);
  if (request.method === "GET" && requestUrl.pathname === "/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method !== "POST" || requestUrl.pathname !== "/api/ocr") {
    sendJson(response, 404, { error: "Endpoint not found." });
    return;
  }

  const language = requestUrl.searchParams.get("language");
  if (!language || !LANGUAGES.has(language)) {
    sendJson(response, 400, { error: "Choose a supported source language." });
    return;
  }

  const contentType = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (!contentType || !MIME_TYPES.has(contentType)) {
    sendJson(response, 415, { error: "Use a JPEG, PNG, WebP, or BMP image." });
    return;
  }

  try {
    const image = await readRequestBody(request);
    if (image.length === 0) {
      throw new HttpError(400, "The image request was empty.");
    }
    const lines = await recognize(language, image);
    sendJson(response, 200, { lines });
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error("Local OCR request failed:", error);
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : "The local OCR request failed."
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Local OCR service listening on http://${HOST}:${PORT}`);
  console.log("The OCR model is downloaded on first use; page images remain on this PC.");
});

async function shutDown() {
  server.close();
  if (worker) {
    await worker.terminate();
  }
  process.exit(0);
}

process.once("SIGINT", shutDown);
process.once("SIGTERM", shutDown);
