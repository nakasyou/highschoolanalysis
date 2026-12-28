import { getDocument } from "pdfjs-dist";

export type WorkerRequest =
  | {
      id: string;
      type: "resize-image";
      file: File;
      maxBytes: number;
    }
  | {
      id: string;
      type: "rasterize-pdf";
      file: File;
      maxBytesPerPage: number;
    };

export type WorkerResponse =
  | {
      id: string;
      type: "progress";
      currentPage: number;
      totalPages: number;
    }
  | {
      id: string;
      type: "result-image";
      blob: Blob;
      fileName: string;
    }
  | {
      id: string;
      type: "result-pdf";
      pages: Array<{ blob: Blob; fileName: string }>;
    }
  | {
      id: string;
      type: "error";
      message: string;
    };

function replaceExtension(fileName: string, newExt: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  return `${base}.${newExt}`;
}

async function compressBitmapToLimit(bitmap: ImageBitmap, maxBytes: number): Promise<Blob> {
  const maxDimensions = [3200, 2560, 1920, 1440, 1080, 800];
  const qualities = [0.85, 0.72, 0.58, 0.45];

  let lastBlob: Blob | null = null;

  for (const maxDim of maxDimensions) {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("OffscreenCanvas の 2D コンテキストを取得できませんでした");
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    for (const quality of qualities) {
      const blob = await canvas.convertToBlob({
        type: "image/jpeg",
        quality,
      });
      lastBlob = blob;
      if (blob.size <= maxBytes) {
        return blob;
      }
    }
  }

  if (!lastBlob) {
    throw new Error("画像の圧縮に失敗しました");
  }
  return lastBlob;
}

async function handleResizeImage(
  file: File,
  maxBytes: number,
): Promise<{
  blob: Blob;
  fileName: string;
}> {
  const bitmap = await createImageBitmap(file);
  try {
    const blob = await compressBitmapToLimit(bitmap, maxBytes);
    return {
      blob,
      fileName: replaceExtension(file.name, "jpg"),
    };
  } finally {
    bitmap.close();
  }
}

async function handleRasterizePdf(
  id: string,
  file: File,
  maxBytesPerPage: number,
): Promise<Array<{ blob: Blob; fileName: string }>> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = getDocument({
    data,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const dotIdx = file.name.lastIndexOf(".");
  const baseName = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
  const pages: Array<{ blob: Blob; fileName: string }> = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(viewport.width)),
      Math.max(1, Math.round(viewport.height)),
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("PDF レンダリング用 Canvas を初期化できませんでした");
    }
    const renderParams = {
      canvas: null,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport,
    };
    await page.render(renderParams).promise;

    let blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    if (blob.size > maxBytesPerPage) {
      const bitmap = await createImageBitmap(blob);
      try {
        blob = await compressBitmapToLimit(bitmap, maxBytesPerPage);
      } finally {
        bitmap.close();
      }
    }

    const pageStr = String(pageNum).padStart(3, "0");
    pages.push({
      blob,
      fileName: `${baseName}_p${pageStr}.jpg`,
    });

    const progressMsg: WorkerResponse = {
      id,
      type: "progress",
      currentPage: pageNum,
      totalPages,
    };
    self.postMessage(progressMsg);
  }

  await loadingTask.destroy();
  return pages;
}

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      if (req.type === "resize-image") {
        const result = await handleResizeImage(req.file, req.maxBytes);
        const res: WorkerResponse = {
          id: req.id,
          type: "result-image",
          blob: result.blob,
          fileName: result.fileName,
        };
        self.postMessage(res);
      } else if (req.type === "rasterize-pdf") {
        const pages = await handleRasterizePdf(req.id, req.file, req.maxBytesPerPage);
        const res: WorkerResponse = {
          id: req.id,
          type: "result-pdf",
          pages,
        };
        self.postMessage(res);
      }
    } catch (error) {
      const res: WorkerResponse = {
        id: req.id,
        type: "error",
        message: error instanceof Error ? error.message : "ファイル処理中にエラーが発生しました",
      };
      self.postMessage(res);
    }
  })();
});
