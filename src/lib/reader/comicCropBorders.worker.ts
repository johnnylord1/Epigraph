import { findUniformBorderCrop } from "./comicCropDetection";

type CropRequest = { id: number; bitmap: ImageBitmap };
type CropReply = { id: number; blob: Blob | null };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<CropRequest>) => void) | null;
  postMessage: (reply: CropReply) => void;
};

workerScope.onmessage = async (event: MessageEvent<CropRequest>) => {
  const { id, bitmap } = event.data;
  let result: Blob | null = null;
  try {
    const sampleScale = Math.min(1, 160 / Math.max(bitmap.width, bitmap.height));
    const sampleWidth = Math.max(8, Math.round(bitmap.width * sampleScale));
    const sampleHeight = Math.max(8, Math.round(bitmap.height * sampleScale));
    const sampleCanvas = new OffscreenCanvas(sampleWidth, sampleHeight);
    const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (!sampleContext) throw new Error("Image pixels are unavailable.");
    sampleContext.drawImage(bitmap, 0, 0, sampleWidth, sampleHeight);
    const crop = findUniformBorderCrop(sampleContext.getImageData(0, 0, sampleWidth, sampleHeight));
    if (crop) {
      const x = Math.round((crop.left / sampleWidth) * bitmap.width);
      const y = Math.round((crop.top / sampleHeight) * bitmap.height);
      const right = Math.round((crop.right / sampleWidth) * bitmap.width);
      const bottom = Math.round((crop.bottom / sampleHeight) * bitmap.height);
      const width = Math.max(1, bitmap.width - x - right);
      const height = Math.max(1, bitmap.height - y - bottom);
      const croppedBitmap = await createImageBitmap(bitmap, x, y, width, height);
      const outputCanvas = new OffscreenCanvas(width, height);
      const outputContext = outputCanvas.getContext("2d");
      if (!outputContext) throw new Error("Cropped image could not be drawn.");
      outputContext.drawImage(croppedBitmap, 0, 0);
      croppedBitmap.close();
      result = await outputCanvas.convertToBlob({ type: "image/png" });
    }
  } catch {
    result = null;
  } finally {
    bitmap.close();
  }
  const reply: CropReply = { id, blob: result };
  workerScope.postMessage(reply);
};
