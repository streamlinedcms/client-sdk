/**
 * Replaced image starts empty (visitor path)
 *
 * The loader swaps a saved image in as a new <img>. If the new element is
 * given the page's src first, the browser keeps showing the page's image
 * until the saved one loads, so visitors see the original flash before the
 * replacement. Runs the loader only, without the editor, so the editor
 * can't mask the loader.
 *
 * Regression test for: https://github.com/streamlinedcms/client-sdk/issues/189
 */

import { test, expect, beforeAll, afterAll } from "vitest";
import { setContent } from "~/@browser-support/test-helpers.js";
import { runLoader, setupTestHelpers, generateTestAppId } from "~/@browser-support/sdk-helpers.js";

// Every src attribute set on an <img> that isn't in the document yet
const detachedSrcs: string[] = [];
const originalSetAttribute = Element.prototype.setAttribute;
let pageImg: HTMLImageElement;

beforeAll(async () => {
    setupTestHelpers();
    const appId = generateTestAppId();

    await setContent(
        appId,
        "saved-attr-image",
        JSON.stringify({ type: "image", src: "https://example.com/saved.png" }),
    );

    pageImg = document.querySelector('[data-scms-image="saved-attr-image"]') as HTMLImageElement;
    Element.prototype.setAttribute = function (name: string, value: string) {
        if (this instanceof HTMLImageElement && !this.isConnected && name === "src") {
            detachedSrcs.push(value);
        }
        return originalSetAttribute.call(this, name, value);
    };

    await runLoader(appId);
});

afterAll(() => {
    Element.prototype.setAttribute = originalSetAttribute;
});

test("the replacement <img> is never given the page's image", () => {
    const img = document.querySelector('[data-scms-image="saved-attr-image"]') as HTMLImageElement;
    // A new element, or setting src on the page's own would pass unseen
    expect(img).not.toBe(pageImg);
    expect(img.getAttribute("src")).toBe("https://example.com/saved.png");
    expect(detachedSrcs).not.toContain("https://example.com/original.png");
});

test("the replacement <img> keeps the page's other attributes", () => {
    const img = document.querySelector('[data-scms-image="saved-attr-image"]') as HTMLImageElement;
    expect(img.getAttribute("alt")).toBe("Fallback alt");
});
