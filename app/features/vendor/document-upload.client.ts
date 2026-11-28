import { documentMime, PHONE_DOCUMENT_MAX_BYTES } from "./documents";

export class DocumentPreparationError extends Error {}

/** Convert and resize BEFORE upload; keeps even 48MP phone photos inside the storage limit. */
export async function prepareVendorDocument(file: File, maxMb: number): Promise<File> {
  if (!file.size) throw new DocumentPreparationError("no_file");
  if (file.size > PHONE_DOCUMENT_MAX_BYTES) throw new DocumentPreparationError("too_large");
  const mime = documentMime(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  if (!mime) throw new DocumentPreparationError("bad_mime");
  const limit = maxMb * 1024 * 1024;
  if (mime === "application/pdf") {
    if (file.size > limit) throw new DocumentPreparationError("too_large");
    return new File([file], file.name, { type: mime });
  }
  let source: Blob = new Blob([file], { type: mime });
  try {
    if (mime === "image/heic") {
      const { heicTo } = await import("heic-to/csp");
      source = await heicTo({ blob: source, type: "image/jpeg", quality: 0.94 });
    }
    const url = URL.createObjectURL(source);
    const img = new Image();
    try {
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = reject; img.src = url; });
      const canvas = document.createElement("canvas");
      let side = 2560;
      for (let pass = 0; pass < 6; pass++) {
        const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("canvas");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", Math.max(0.6, 0.9 - pass * 0.06)));
        if (blob && blob.size <= limit) return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
        side = Math.round(side * 0.75);
      }
      throw new DocumentPreparationError("too_large");
    } finally { URL.revokeObjectURL(url); }
  } catch (error) {
    if (error instanceof DocumentPreparationError) throw error;
    throw new DocumentPreparationError("bad_image");
  }
}
