/** Trust file signatures, including camera files with an empty/incorrect MIME. */
export function documentMime(bytes: Uint8Array): string | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (ascii(4, 8) === "ftyp") {
    const brands = [ascii(8, 12)];
    for (let i = 16; i + 4 <= Math.min(bytes.length, 64); i += 4) brands.push(ascii(i, i + 4));
    if (brands.some((b) => ["avif", "avis"].includes(b))) return null;
    if (brands.some((b) => ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(b))) return "image/heic";
  }
  return null;
}

export const DOCUMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.heic,.heif,image/jpeg,image/png,image/webp,application/pdf,image/heic,image/heif";
export const PHONE_DOCUMENT_MAX_BYTES = 40 * 1024 * 1024;

export const documentErrorKey = (reason?: string) => ({
  no_file: "vendorDocs.noFile", bad_type: "vendorDocs.badType", bad_mime: "vendorDocs.badType",
  too_large: "vendorDocs.tooLarge", network: "vendorDocs.network", store_suspended: "verify.suspendedAction",
  unauthorized: "vendorDocs.signIn", no_vendor: "vendorDocs.noStore", bad_image: "vendorDocs.badImage",
  infected: "vendorDocs.infected", scan_unavailable: "vendorDocs.unavailable", db_unavailable: "vendorDocs.unavailable",
  not_removable: "vendorDocs.notRemovable", save_failed: "vendorDocs.saveFailed", upload_failed: "vendorDocs.saveFailed",
}[reason ?? ""] ?? "vendorDocs.saveFailed");
