import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, List, Plus, Search, X } from "lucide-react";
import type { Product } from "../types";
import { inr } from "../utils/indianCurrency";
import { formatStockQuantity, isMeteredStock } from "../utils/stockUnits";
import { ProductThumb } from "./ProductThumb";

type Props = {
  label: string;
  clearLabel: string;
  query: string;
  onQuery: (query: string) => void;
  results: readonly Product[];
  onSelect: (product: Product) => void;
  mode: "sell" | "inventory";
  autoFocus?: boolean;
};

export function CatalogSearchBar({label,clearLabel,query,onQuery,results,onSelect,mode,autoFocus}:Props) {
  const [expanded,setExpanded] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const quickButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false);
  const available = Boolean(query.trim() && results.length);
  const isOpen = available && expanded;
  const resultButtons = () => Array.from(list.current?.querySelectorAll("button:not(:disabled)") ?? []) as HTMLButtonElement[];

  useLayoutEffect(() => {
    if (isOpen && focusFirst.current) {
      focusFirst.current = false;
      list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    }
  }, [isOpen]);

  function onKeyDown(event:KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && (isOpen || query)) {
      event.preventDefault();
      event.stopPropagation();
      if (isOpen) setExpanded(false);
      else onQuery("");
      input.current?.focus();
    }
    if (!available || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    if (!isOpen) {
      if (event.target !== input.current || event.key !== "ArrowDown") return;
      event.preventDefault();
      focusFirst.current = true;
      setExpanded(true);
      return;
    }
    const buttons = resultButtons();
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0 && event.target !== input.current) return;
    event.preventDefault();
    const next = current + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) input.current?.focus();
    else buttons[Math.min(next,buttons.length - 1)]?.focus();
  }

  return <div className="catalog-search" role="search" aria-label={mode==="sell" ? "Billing product lookup" : "Inventory product lookup"} onKeyDown={onKeyDown}
    onBlur={event=>{if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);}}>
    <div className="catalog-search-field">
      <Search size={20} aria-hidden="true"/>
      <input ref={input} aria-label={label} placeholder="Name, model, size or code" value={query}
        autoFocus={autoFocus} autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={160}
        enterKeyHint="search" onChange={event=>{setExpanded(false);onQuery(event.target.value);}}/>
      <div className="catalog-search-actions">
        {query && <button type="button" aria-label={clearLabel} title={clearLabel} onClick={()=>{
          setExpanded(false);onQuery("");input.current?.focus();
        }}><X size={18}/></button>}
        {available && <button ref={quickButton} type="button" aria-label="Quick product results" title="Quick product results"
          aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} onClick={()=>setExpanded(!expanded)}>
          <List size={19}/>
        </button>}
      </div>
    </div>
    {isOpen && <div ref={list} id={listId} className="catalog-search-quick" role="group" aria-label="Quick product results">
      {results.slice(0, 5).map(product=>{
        const canSelect = mode !== "sell" || product.stock > 0;
        return <button key={product.id} type="button" disabled={!canSelect}
          aria-label={mode === "sell" ? "Add "+product.name+" to bill" : "Open "+product.name} onClick={()=>{
          setExpanded(false);
          quickButton.current?.focus();
          onSelect(product);
        }}>
          <ProductThumb name={product.name} photo={product.photo} photos={product.photos} size={38} zoom={false}/>
          <span className="catalog-search-product"><strong>{product.name}</strong><small>{[product.brand,product.sku].filter(Boolean).join(" · ")}</small></span>
          <span className="catalog-search-availability"><strong>{inr(product.sellingPrice)}{isMeteredStock(product.stockUnit)?"/m":""}</strong>
            <small>{product.stock > 0 ? formatStockQuantity(product.stock,product.stockUnit)+" in stock" : "Out of stock"}</small></span>
          {mode === "sell" ? <Plus size={17} aria-hidden="true"/> : <ArrowRight size={17} aria-hidden="true"/>}
        </button>;
      })}
    </div>}
  </div>;
}
