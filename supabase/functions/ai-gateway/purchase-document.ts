export const purchaseFileTypes = "image/jpeg,image/png,image/webp,application/pdf";
export const purchaseFileLimit = 4 * 1024 * 1024;

export function purchaseDocumentMime(bytes: Uint8Array): string | null {
  const prefix = String.fromCharCode(...bytes.subarray(0, 12));
  if (/^%PDF-(?:1\.[0-7]|2\.0)/.test(prefix)) return "application/pdf";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if ([137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) return "image/png";
  if (prefix.startsWith("RIFF") && prefix.slice(8) === "WEBP") return "image/webp";
  return null;
}

export function decodePurchaseDocument(input: unknown) {
  if (typeof input !== "string" || input.length > Math.ceil(purchaseFileLimit / 3) * 4 + 64) return null;
  const separator = input.indexOf(";base64,");
  if (!input.startsWith("data:") || separator < 0) return null;
  const mimeType = input.slice(5, separator);
  const base64Data = input.slice(separator + 8);
  if (!base64Data || base64Data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Data)) return null;
  const padding = base64Data.endsWith("==") ? 2 : base64Data.endsWith("=") ? 1 : 0;
  if (base64Data.length / 4 * 3 - padding > purchaseFileLimit) return null;
  const prefix = Uint8Array.from(atob(base64Data.slice(0, 16)), ch => ch.charCodeAt(0));
  return purchaseDocumentMime(prefix) === mimeType ? { mimeType, base64Data } : null;
}
