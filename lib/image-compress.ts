/** Shrinks a photo before it is stored/uploaded: longest side 1600px, JPEG ~0.8 (typically 200-400KB). */
export async function compressImage(file: File, maxSide = 1600, quality = 0.8): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
    if (!blob) throw new Error("toBlob failed");
    return blob;
  } catch (e) {
    // Fall back to the original when the browser cannot decode it, as long as it is small enough.
    if (file.size <= 3.5 * 1024 * 1024 && file.type.startsWith("image/")) return file;
    throw e;
  }
}
