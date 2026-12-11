import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {describe, expect, it, vi} from "vitest";

const worker = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

function loadWorker(origin: string) {
  const listeners = new Map<string, (event: unknown) => void>();
  const cached = new Response("cached asset");
  const caches = {match: vi.fn().mockResolvedValue(cached)};
  const fetch = vi.fn().mockRejectedValue(new Error("offline"));
  runInNewContext(worker, {
    URL, Response, caches, fetch,
    self: {
      location: new URL(origin),
      addEventListener: (type: string, callback: (event: unknown) => void) => listeners.set(type, callback),
    },
  });
  const request = (url: string) => {
    const respondWith = vi.fn();
    listeners.get("fetch")?.({request: new Request(url), respondWith});
    return respondWith;
  };
  return {cached, fetch, request};
}

describe("embedded and browser offline workers", () => {
  it("lets Tauri serve its own index and scripts after an upgrade", () => {
    const origin = "http://tauri.localhost";
    const {request, fetch} = loadWorker(origin);
    expect(request(origin + "/index.html")).not.toHaveBeenCalled();
    expect(request(origin + "/assets/index.js")).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still serves photos from the embedded app's offline cache", async () => {
    const {request, cached, fetch} = loadWorker("http://tauri.localhost");
    const respond = request("https://shop.example.com/storage/v1/object/public/product-photos/stock.jpg");
    expect(respond).toHaveBeenCalledOnce();
    await expect(respond.mock.calls[0][0]).resolves.toBe(cached);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still falls back to the app shell cache in the browser", async () => {
    const origin = "https://shop.example.com";
    const {request, cached, fetch} = loadWorker(origin);
    const respond = request(origin + "/index.html");
    expect(respond).toHaveBeenCalledOnce();
    await expect(respond.mock.calls[0][0]).resolves.toBe(cached);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
