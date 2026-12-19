import { describe, expect, it } from "vitest";
import { cacheFor, isApk, keyFor } from "../src/web.js";

describe("site paths", () => {
  it("serves SPA routes as index.html and files by key", () => {
    expect(keyFor("/")).toBe("index.html");
    expect(keyFor("/drive")).toBe("index.html");
    expect(keyFor("/download/latest.json")).toBe("download/latest.json");
    expect(keyFor("/download/../config.json")).toBe("download/config.json");
  });
  it("redirects only APKs in download/", () => {
    expect(isApk("download/fogmitra-1.0.0-b1.apk")).toBe(true);
    expect(isApk("download/latest.json")).toBe(false);
    expect(isApk("fogmitra.apk")).toBe(false);
    expect(isApk("download/sub/x.apk")).toBe(false);
  });
  it("never caches the version file", () => {
    expect(cacheFor("download/latest.json")).toBe("no-cache");
    expect(cacheFor("download/fogmitra-1.0.0-b1.apk")).toContain("immutable");
  });
});
