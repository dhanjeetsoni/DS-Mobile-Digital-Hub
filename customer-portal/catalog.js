"use strict";
const endpoint =
  "https://vjimgnmbgghtsfafamye.supabase.co/functions/v1/customer-share";
const by = (id) => document.getElementById(id),
  controls = ["search", "category", "sort", "refresh"],
  size = 36;
let items = [],
  page = 1,
  limited = false,
  seq = 0;
const elem = (tag, text, klass) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = String(text);
  if (klass) e.className = klass;
  return e;
};
const selected = new Set();
let expiryTimer,
  expires = 0;
const displayPrice = (p) =>
  p.price == null
    ? "Contact for price"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(p.price);
function compare() {
  by("compare").hidden = selected.size === 0;
  by("compare-title").textContent =
    "Compare products (" + selected.size + "/3)";
  by("choices").replaceChildren();
  for (const product of selected) {
    const box = elem("div", undefined, "choice"),
      remove = elem("button", "Remove");
    remove.setAttribute("aria-label", "Remove " + product.name);
    remove.addEventListener("click", () => {
      selected.delete(product);
      show();
    });
    box.append(
      elem("strong", product.name),
      elem(
        "p",
        [product.brand, product.category].filter(Boolean).join(" · "),
        "meta",
      ),
      elem("p", displayPrice(product), "price"),
      remove,
    );
    by("choices").append(box);
  }
}
function clearCatalog() {
  items = [];
  selected.clear();
  compare();
  page = 1;
  limited = false;
  clearTimeout(expiryTimer);
  expires = 0;
  by("category").replaceChildren(new Option("All categories", ""));
  by("shop").textContent = "Discover our store";
  by("page").textContent = "";
  controls.forEach((x) => (by(x).disabled = true));
  by("prev").disabled = by("next").disabled = true;
  by("grid").replaceChildren();
}
function checkExpiry() {
  clearTimeout(expiryTimer);
  if (!expires) return false;
  const left = expires - Date.now();
  if (left > 0) {
    expiryTimer = setTimeout(checkExpiry, Math.min(left, 2147483647));
    return false;
  }
  clearCatalog();
  by("status").textContent = "This catalog link has expired or is unavailable.";
  by("refresh").disabled = false;
  return true;
}
by("clear").addEventListener("click", () => {
  selected.clear();
  show();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkExpiry();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) load();
});
window.addEventListener("pagehide", () => {
  seq++;
  clearCatalog();
});
function show() {
  if (checkExpiry()) return;
  compare();
  const q = by("search").value.trim().toLowerCase(),
    cat = by("category").value,
    sort = by("sort").value;
  let filtered = items.filter(
    (x) =>
      (!cat || x.category === cat) &&
      (!q || [x.name, x.brand, x.category].join(" ").toLowerCase().includes(q)),
  );
  filtered.sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : a.price == null && b.price == null
        ? a.name.localeCompare(b.name)
        : a.price == null
          ? 1
          : b.price == null
            ? -1
            : sort === "low"
              ? a.price - b.price
              : b.price - a.price,
  );
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  page = Math.max(1, Math.min(page, pages));
  const grid = by("grid");
  grid.replaceChildren();
  for (const p of filtered.slice((page - 1) * size, page * size)) {
    const card = elem("article"),
      photo = elem("div", "Product photo unavailable", "photo");
    if (p.photo) {
      try {
        const u = new URL(p.photo);
        if (
          u.origin === "https://vjimgnmbgghtsfafamye.supabase.co" &&
          u.pathname.startsWith("/functions/v1/r2-storage/product/")
        ) {
          const img = elem("img");
          img.alt = p.name;
          img.loading = "lazy";
          img.referrerPolicy = "no-referrer";
          img.addEventListener("error", () => {
            photo.replaceChildren(
              document.createTextNode("Product photo unavailable"),
            );
          });
          img.src = u.href;
          photo.replaceChildren(img);
        }
      } catch {}
    }
    const body = elem("div", undefined, "body");
    body.append(
      elem("div", [p.category, p.brand].filter(Boolean).join(" · "), "meta"),
      elem("h2", p.name),
      elem("div", displayPrice(p), "price"),
    );
    const pick = elem(
      "button",
      selected.has(p) ? "Selected" : "Compare",
      "pick",
    );
    pick.setAttribute("aria-pressed", String(selected.has(p)));
    pick.setAttribute("aria-label", "Compare " + p.name);
    pick.disabled = selected.size === 3 && !selected.has(p);
    pick.addEventListener("click", () => {
      if (selected.has(p)) selected.delete(p);
      else if (selected.size < 3) selected.add(p);
      const index = [...grid.querySelectorAll(".pick")].indexOf(pick);
      show();
      grid.querySelectorAll(".pick")[index]?.focus({ preventScroll: true });
    });
    body.append(pick);
    card.append(photo, body);
    grid.append(card);
  }
  by("status").textContent =
    filtered.length +
    " matching products" +
    (limited ? " · catalog limited to 500 items" : "") +
    (filtered.length === 0 ? " · no matching products" : "");
  by("page").textContent = page + " / " + pages;
  by("prev").disabled = page === 1;
  by("next").disabled = page === pages;
}
async function load() {
  const n = ++seq,
    token = location.hash.slice(1);
  clearCatalog();
  if (load.lastToken !== token) {
    by("search").value = "";
    by("sort").value = "name";
  }
  load.lastToken = token;
  by("status").textContent = "Loading catalog…";
  try {
    if (!/^[a-f0-9]{64}$/.test(token))
      throw Error("This catalog link is incomplete or invalid.");
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read_catalog", token }),
      cache: "no-store",
      referrerPolicy: "no-referrer",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
    });
    if (n !== seq) return;
    if (!res.ok)
      throw Error(
        res.status === 404 || res.status === 410
          ? "This catalog link has expired or is unavailable."
          : "Catalog unavailable. Please try again.",
      );
    const d = await res.json();
    if (n !== seq) return;
    if (!d || !Array.isArray(d.items) || d.items.length > 500)
      throw Error("Catalog unavailable. Please try again.");
    if (d.expiresAt != null) {
      expires = Date.parse(d.expiresAt);
      if (!Number.isFinite(expires) || expires <= 0)
        throw Error("Cannot verify catalog expiry.");
      if (checkExpiry()) return;
    }
    items = d.items
      .filter(
        (x) =>
          x &&
          typeof x.name === "string" &&
          typeof x.category === "string" &&
          typeof x.brand === "string" &&
          (x.price === null ||
            (typeof x.price === "number" &&
              Number.isFinite(x.price) &&
              x.price >= 0)),
      )
      .map((x) => ({
        name: x.name,
        category: x.category,
        brand: x.brand,
        price: d.prices === true ? x.price : null,
        photo: typeof x.photo === "string" ? x.photo : null,
      }));
    limited = d.limited === true;
    by("shop").textContent = String(d.shop || "Store catalog");
    const category = by("category");
    category.replaceChildren(elem("option", "All categories"));
    category.firstChild.value = "";
    for (const c of [
      ...new Set(items.map((x) => x.category).filter(Boolean)),
    ].sort()) {
      const op = elem("option", c);
      op.value = c;
      category.append(op);
    }
    page = 1;
    controls.forEach((x) => (by(x).disabled = false));
    if (d.prices !== true) {
      by("sort").value = "name";
      by("sort").disabled = true;
    }
    show();
  } catch (e) {
    if (n !== seq) return;
    items = [];
    by("status").textContent =
      e instanceof Error ? e.message : "Catalog unavailable.";
    by("refresh").disabled = false;
  }
}
["search", "category", "sort"].forEach((id) =>
  by(id).addEventListener(id === "search" ? "input" : "change", () => {
    page = 1;
    show();
  }),
);
by("prev").addEventListener("click", () => {
  page--;
  show();
});
by("next").addEventListener("click", () => {
  page++;
  show();
});
by("refresh").addEventListener("click", load);
window.addEventListener("hashchange", load);
load();
