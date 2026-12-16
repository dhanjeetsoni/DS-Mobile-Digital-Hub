import {useEffect,useRef,useState,type FC} from "react";
import {createPortal} from "react-dom";
import {ScanBarcode} from "lucide-react";
import type {Product} from "../types";
import {lookupStockBarcode} from "../utils/aiOcr";
import {sameStockBarcode,stockGtin,type BarcodeCatalogProduct} from "../../supabase/functions/_shared/stockBarcode";
import {CameraScannerModal} from "./CameraScannerModal";

type Props = {
  products: Product[];
  barcode: string;
  onBarcode: (barcode: string) => void;
  onCatalog: (product: BarcodeCatalogProduct) => void;
  onStockInward?: (product: Product) => void;
  disabled?: boolean;
};

export const StockBarcodeLookup: FC<Props> = ({products,barcode,onBarcode,onCatalog,onStockInward,disabled}) => {
  const [scanner,setScanner] = useState(false);
  const [loading,setLoading] = useState(false);
  const [status,setStatus] = useState("");
  const request = useRef<AbortController|null>(null);
  const match = products.find(product=>sameStockBarcode(product.barcode,barcode));
  useEffect(()=>()=>request.current?.abort(),[]);

  const lookup = async (value: string) => {
    const code = value.replace(/\s/g,"").slice(0,64);
    const known = products.find(product=>sameStockBarcode(product.barcode,code));
    const job = new AbortController();
    request.current?.abort();
    request.current = job;
    onBarcode(code);
    setLoading(false);
    if (known) {
      setStatus(known.reviewStatus==="pending_review"?"This item is in Stock Review Queue.":"Found in your shop catalog.");
      return;
    }
    if (!stockGtin(code)) {
      setStatus("Barcode saved. Online lookup needs a valid GTIN.");
      return;
    }
    if (!navigator.onLine) {
      setStatus("Barcode saved. Add details from the package while offline.");
      return;
    }
    setLoading(true);setStatus("Looking up barcode…");
    try {
      const data = await lookupStockBarcode(code,job.signal);
      if (job.signal.aborted || request.current!==job) return;
      if (data) onCatalog(data);
      setStatus(data?"Catalog details filled. Check the selling price and photos before saving.":"No exact catalog match. Add details from the package.");
    } catch (error) {
      if (!job.signal.aborted) setStatus(error instanceof Error?error.message:"Barcode lookup unavailable.");
    } finally {
      if (request.current===job) setLoading(false);
    }
  };

  return <div className="field full">
    <label htmlFor="add-stock-barcode">Box barcode</label>
    <div className="jam-stock-shortcuts">
      <input id="add-stock-barcode" value={barcode} onChange={event=>{
        request.current?.abort();setLoading(false);setStatus("");onBarcode(event.target.value.replace(/\s/g,"").slice(0,64));
      }} placeholder="Scan or enter barcode" inputMode="numeric" disabled={disabled}/>
      <button type="button" className="btn sm" disabled={disabled} onClick={()=>setScanner(true)}><ScanBarcode size={16}/> Scan box barcode</button>
      <button type="button" className="btn sm" disabled={disabled||loading||!barcode.trim()} onClick={()=>void lookup(barcode)}>Look up</button>
    </div>
    {match && <div className="card">
      {match.photo && <img className="jam-fast-photo" src={match.photo} alt={match.name}/>}
      <strong>{match.name}</strong>
      <p className="hint">Selling price ₹{match.sellingPrice}</p>
      {onStockInward && match.reviewStatus!=="pending_review" &&
        <button type="button" className="btn primary sm" disabled={disabled} onClick={()=>onStockInward(match)}>Add stock to this product</button>}
    </div>}
    {status&&<p className="hint" role="status">{status}</p>}
    {scanner&&createPortal(<CameraScannerModal isOpen title="Scan product box barcode" onScan={value=>void lookup(value)} onClose={()=>setScanner(false)}/>,document.body)}
  </div>;
};
