export function stockGtin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.trim();
  if (!/^(?:\d{8}|\d{12,14})$/.test(digits)) return null;
  const sum = [...digits.slice(0, -1)].reverse().reduce((total, digit, index) =>
    total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - sum % 10) % 10 === Number(digits.at(-1)) ? digits.padStart(14, "0") : null;
}

export function sameStockBarcode(left?: string | null, right?: string | null) {
  if (!left?.trim() || !right?.trim()) return false;
  if (left.trim() === right.trim()) return true;
  const gtin = stockGtin(left);
  return gtin !== null && gtin === stockGtin(right);
}

export interface BarcodeCatalogProduct {
  name: string;
  brand: string;
  priceInr: number | null;
  photos: string[];
}

export function exactBarcodeRecord(value: unknown, gtin: string): BarcodeCatalogProduct | null {
  const body = value as {items?: unknown};
  if (!Array.isArray(body?.items)) return null;
  for (const row of body.items) {
    if (![row?.ean, row?.upc, row?.gtin].some(code => stockGtin(code) === gtin)) continue;
    const name = typeof row.title === "string" ? row.title.trim().slice(0, 160) : "";
    if (!name) continue;
    const brand = typeof row.brand === "string" ? row.brand.trim().slice(0, 100) : "";
    const photos = Array.isArray(row.images) ? [...new Set<string>(
      row.images.filter((url: unknown): url is string => {
        if (typeof url !== "string" || url.length > 1024) return false;
        try {
          const parsed = new URL(url);
          return parsed.protocol === "https:" && !parsed.username && !parsed.password;
        } catch { return false; }
      }),
    )].slice(0, 2) : [];
    const offers: {currency?: string; price?: number}[] = Array.isArray(row.offers) ? row.offers : [];
    const prices = offers.filter(offer => typeof offer?.currency === "string" && offer.currency.trim().toUpperCase() === "INR")
      .map(offer => offer.price)
      .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0 && price <= 100_000_000);
    return {name, brand, priceInr: prices.length ? Math.round(Math.min(...prices) * 100) / 100 : null, photos};
  }
  return null;
}
