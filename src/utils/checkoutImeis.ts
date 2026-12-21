import type { CartItem, Database, IMEIUnit, Product } from "../types";
import { getAvailableStock, uid } from "./fifoEngine";
import { validateDeviceIdentifiers } from "./retailIntegrity";

export function isPhoneProduct(item: Pick<CartItem, "category" | "isMobilePhone">) {
  return Boolean(item.isMobilePhone || item.category === "New Mobile" || item.category === "Second-Hand Mobile");
}

export type CheckoutCartLine = CartItem & { imeiOmitted?: true };

function productUnits(db: Database, product: Product) {
  return [...(product.units || []), ...(db.imeiRegistry || []).filter(unit => unit.productId === product.id)];
}

export function hasCheckoutImei(db: Database, productId: string, imei: string) {
  const product = db.products.find(item => item.id === productId);
  return !!product && productUnits(db, product).some(unit => unit.imei1 === imei || unit.imei2 === imei);
}

export function needsCheckoutImeiSync(state: Database, items: CartItem[]) {
  let needsSync = false;
  for (const item of items) {
    const product = state.products.find(candidate => candidate.id === item.productId);
    if (item.isService || !(isPhoneProduct(item) || product && isPhoneProduct(product))) continue;
    for (const imei of item.selectedImeis ?? []) {
      const existing = product ? productUnits(state, product).filter(unit => unit.imei1 === imei) : [];
      if (existing.some(unit => unit.status !== "In Stock")) {
        throw Error(`${item.name}: this IMEI is unavailable in synced stock. Match IMEI 1 with the phone.`);
      }
      if (!product?.units?.some(unit => unit.imei1 === imei && unit.status === "In Stock")) needsSync = true;
    }
  }
  return needsSync;
}

export function prepareCheckoutImeis(
  db: Database,
  cart: CartItem[],
  options: { owner: boolean; linkNew: boolean; cloudStock: (product: Product) => number },
) {
  const products = new Map(db.products.map(product => [product.id, product]));
  const additions = new Map<string, IMEIUnit[]>();
  const newRegistry: IMEIUnit[] = [];
  const claimed = new Set<string>();
  const items = cart.map((item): CheckoutCartLine => {
    const product = products.get(item.productId);
    if (item.isService || !product || !(isPhoneProduct(item) || isPhoneProduct(product))) return item;
    const { imeiDraft, ...line } = item;
    const entered = (imeiDraft ?? item.selectedImeis ?? []).map(value => value.trim()).filter(Boolean);
    if (!entered.length) return { ...line, selectedImeis: [], imeiOmitted: true };
    if (entered.length !== item.qty || entered.some(imei => !/^\d{15}$/.test(imei))) {
      throw Error(`${item.name}: enter one 15-digit IMEI 1 per phone, or clear the field to continue.`);
    }
    const units = productUnits(db, product);
    const links = additions.get(product.id) ?? [];
    const selectedImeis = entered.map(imei => {
      const matches = units.filter(unit => unit.imei1 === imei || unit.imei2 === imei);
      const registered = matches[0];
      if (registered && matches.some(unit => unit.status !== "In Stock" || unit.imei1 !== registered.imei1)) {
        throw Error(`${item.name}: this IMEI is sold or unavailable. Check the phone and enter its IMEI 1.`);
      }
      const primary = registered?.imei1 ?? imei;
      if (!/^\d{15}$/.test(primary) || claimed.has(primary)) {
        throw Error(`${item.name}: use a different IMEI 1 for each phone.`);
      }
      claimed.add(primary);

      // Staff provide the physical IMEI without loading the private stock
      // registry. The server checks the product, device and active reservation.
      if (!options.owner) return primary;
      if (registered) {
        if (!product.units?.some(unit => unit.imei1 === primary && unit.status === "In Stock")) links.push(registered);
        return primary;
      }
      const known = [...(db.imeiRegistry || []), ...db.products.flatMap(other => other.units || []), ...newRegistry];
      const error = validateDeviceIdentifiers(imei, "", known);
      if (error) throw Error(`${item.name}: ${error}`);
      if (!options.linkNew) throw Error(`${item.name}: verify the IMEI and confirm the link to existing stock.`);
      const tracked = new Set(units.filter(unit => unit.status === "In Stock").map(unit => unit.id)).size;
      const added = newRegistry.filter(unit => unit.productId === product.id).length;
      const counted = Math.min(options.cloudStock(product), getAvailableStock(db, product.id));
      if (counted < tracked + added + 1) throw Error(`${item.name}: all counted phones already have an IMEI. Use the IMEI 1 of an available phone.`);
      const unit: IMEIUnit = {
        id: uid("imei"), productId: product.id, imei1: imei, status: "In Stock",
        isSecondHand: product.category === "Second-Hand Mobile",
      };
      links.push(unit);
      newRegistry.push(unit);
      return imei;
    });
    if (links.length) additions.set(product.id, links);
    return { ...line, selectedImeis };
  });

  const all = items.flatMap(item => item.selectedImeis || []);
  if (new Set(all).size !== all.length) throw Error("Use a different IMEI for each device in the bill.");
  const updated = additions.size ? {
    ...db,
    products: db.products.map(product => {
      const links = additions.get(product.id);
      return links ? { ...product, units: [...(product.units || []), ...links] } : product;
    }),
    imeiRegistry: [...(db.imeiRegistry || []), ...newRegistry],
  } : db;
  return { items, updated };
}
