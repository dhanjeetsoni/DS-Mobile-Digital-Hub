import "./pdfPromiseCompatibility";
// @ts-expect-error PDF.js worker does not publish a TypeScript declaration
export {WorkerMessageHandler} from "pdfjs-dist/legacy/build/pdf.worker.mjs";
