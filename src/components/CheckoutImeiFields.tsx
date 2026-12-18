import type { CartItem, Product } from "../types";
import { isPhoneProduct } from "../utils/checkoutImeis";

export function CheckoutImeiFields({ cart, products, editable, confirmed, needsLink, onChange, onConfirm }: {
  cart: CartItem[];
  products: Product[];
  editable: boolean;
  confirmed: boolean;
  needsLink: boolean;
  onChange: (line: number, values: string[]) => void;
  onConfirm: (value: boolean) => void;
}) {
  const phones = cart.map((item, index) => ({ item, index })).filter(({ item }) => {
    const product = products.find(candidate => candidate.id === item.productId);
    return !item.isService && (isPhoneProduct(item) || !!product && isPhoneProduct(product));
  });
  if (!phones.length) return null;
  return <fieldset className="jam-checkout-imeis" disabled={!editable}>
    <legend>Phone IMEI (optional)</legend>
    <p className="hint">Leave blank to sell by quantity. Enter IMEI 1 for each phone to record its device ID.</p>
    {phones.map(({ item, index }) => {
      const values = item.imeiDraft ?? item.selectedImeis ?? [];
      return <label className="field" key={index}>
        <span>{item.name} · IMEI 1</span>
        {item.qty === 1
          ? <input aria-label={`${item.name} IMEI 1`} inputMode="numeric" maxLength={15}
              value={values[0] ?? ""} placeholder="15 digits or leave blank"
              onChange={event => onChange(index, [event.target.value.replace(/[^0-9]/g, "")])}/>
          : <textarea aria-label={`${item.name} IMEI 1 list`} value={values.join("\n")}
              rows={Math.min(item.qty, 5)} placeholder={`Optional, one IMEI per line for ${item.qty} phones`}
              onChange={event => onChange(index, event.target.value.split("\n").map(value => value.trim()))}/>}
      </label>;
    })}
    {needsLink && <label className="jam-check">
      <input type="checkbox" checked={confirmed} onChange={event => onConfirm(event.target.checked)}/>
      I verified the IMEI. Link it to the phone already counted in stock.
    </label>}
  </fieldset>;
}
