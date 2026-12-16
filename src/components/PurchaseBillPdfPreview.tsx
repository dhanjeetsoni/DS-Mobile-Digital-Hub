import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { openPurchasePdf } from "../utils/localPurchaseInvoiceOcr";

export default function PurchaseBillPdfPreview({ source }: { source: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [pageNumber, setPageNumber] = useState(1);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let loading: Awaited<ReturnType<typeof openPurchasePdf>> | undefined;
    void (async () => {
      try {
        const file = await (await fetch(source)).blob();
        if (cancelled) return;
        loading = await openPurchasePdf(file);
        if (cancelled) { await loading.destroy(); return; }
        const pdf = await loading.promise;
        if (!cancelled) setDocument(pdf);
      } catch {
        if (!cancelled) setError("Preview could not open this PDF. Use Download original to review it.");
      }
    })();
    return () => {
      cancelled = true;
      void loading?.destroy().catch(() => {});
    };
  }, [source]);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    let render: RenderTask | undefined;
    setRendering(true);
    setError("");
    void (async () => {
      try {
        const page = await document.getPage(pageNumber);
        const target = canvas.current;
        if (cancelled || !target) return;
        const base = page.getViewport({scale:1});
        const viewport = page.getViewport({scale:Math.min(2,1600/Math.max(base.width,base.height))});
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        render = page.render({canvas:target,viewport,background:"white"});
        await render.promise;
        if (!cancelled) setRendering(false);
      } catch {
        if (!cancelled) setError("This page could not be displayed. Use Download original to review it.");
      }
    })();
    return () => { cancelled = true; render?.cancel(); };
  }, [document, pageNumber]);

  return <div>
    {error ? <p role="status">{error}</p> : rendering && <p role="status">Opening PDF page…</p>}
    <canvas className="jam-source-image" style={{width:"100%",height:"auto"}} hidden={!!error || rendering}
      ref={canvas} aria-label={`Original supplier bill, page ${pageNumber}`} role="img" />
    {document && document.numPages > 1 && <div className="jam-field-pair">
      <button type="button" className="btn sm" disabled={pageNumber===1} onClick={() => setPageNumber(pageNumber-1)}>Previous page</button>
      <span>Page {pageNumber} of {document.numPages}</span>
      <button type="button" className="btn sm" disabled={pageNumber===document.numPages} onClick={() => setPageNumber(pageNumber+1)}>Next page</button>
    </div>}
  </div>;
}
