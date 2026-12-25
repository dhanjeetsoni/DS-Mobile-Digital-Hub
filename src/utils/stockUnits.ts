export const METERED_WIRE_CATEGORY = "Wire (per metre)";

export function isMeteredStock(unit: string | undefined): boolean {
  return unit === "meter";
}

export function stockQuantityStep(unit: string | undefined): number {
  return isMeteredStock(unit) ? 0.01 : 1;
}

export function formatStockQuantity(quantity: number, unit: string | undefined): string {
  return isMeteredStock(unit) ? `${quantity} m` : String(quantity);
}

// Compare and multiply scaled integers to keep centimetres and paise exact.
export function lineAmount(quantity: number, price: number): number {
  return Math.round(Math.round(quantity * 100) * Math.round(price * 100) / 100) / 100;
}

export function lineSubtotal(items: readonly {qty: number; price: number}[]): number {
  const paise = items.reduce((sum, item) => sum + Math.round(lineAmount(item.qty, item.price) * 100), 0);
  return paise / 100;
}

export function refundLineAmount(quantity: number, price: number, returned: number, unit?: string): number {
  if (!isMeteredStock(unit)) return lineAmount(quantity, price);
  const oldCentimetres = Math.round(returned * 100);
  const newCentimetres = oldCentimetres + Math.round(quantity * 100);
  const ratePaise = Math.round(price * 100);
  return (Math.round(newCentimetres * ratePaise / 100) - Math.round(oldCentimetres * ratePaise / 100)) / 100;
}
