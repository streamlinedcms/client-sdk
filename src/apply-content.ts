/**
 * Apply saved content to an editable element.
 *
 * Shared by the loader (what visitors see) and the editor's ContentManager,
 * so an element shows the same thing in both by construction.
 */

import { applyAttributesToElement } from "./types.js";
import type { EditableType, ElementAttributes } from "./types.js";

export interface ApplyContentOptions {
    /**
     * Set an element's HTML. The editor passes a Tiptap-aware setter;
     * defaults to innerHTML.
     */
    setHTML?: (element: HTMLElement, html: string) => void;
    /**
     * Swap an <img> for a fresh copy with the new src instead of changing
     * src in place, so the original image doesn't flash before the new one
     * loads. The loader uses this; the editor can't, since it holds
     * references to the element.
     */
    replaceImage?: boolean;
}

/**
 * Set text content with \n converted to <br> elements.
 * Uses DOM APIs (createTextNode + createElement) to avoid XSS from innerHTML.
 *
 * A <br> at the very end of an element doesn't render a line, so text ending
 * in \n gets one more <br> as a placeholder that makes the trailing empty line
 * visible. This matches what Chrome inserts when Enter is pressed at the end.
 */
export function setTextWithBreaks(element: HTMLElement, text: string): void {
    element.textContent = "";
    const parts = text.split("\n");
    for (let i = 0; i < parts.length; i++) {
        if (i > 0) element.appendChild(document.createElement("br"));
        if (parts[i]) element.appendChild(document.createTextNode(parts[i]));
    }
    if (text.endsWith("\n")) element.appendChild(document.createElement("br"));
}

/**
 * Read the saved attributes from a content string, or null if it has none.
 */
export function parseContentAttributes(content: string): ElementAttributes | null {
    try {
        const data = JSON.parse(content) as { attributes?: ElementAttributes };
        if (data.attributes && Object.keys(data.attributes).length > 0) {
            return data.attributes;
        }
    } catch {
        // Not JSON - no attributes
    }
    return null;
}

/**
 * Return a content string with its attributes replaced. Attributes go last,
 * matching the order the editor serializes content in, so the result
 * compares equal to the editor's own output for the same content.
 */
export function withContentAttributes(content: string, attributes: ElementAttributes): string {
    try {
        const data = JSON.parse(content) as Record<string, unknown>;
        delete data.attributes;
        return JSON.stringify({ ...data, attributes });
    } catch {
        return content;
    }
}

/**
 * Browsers show an image from srcset, or from a <source> in its <picture>,
 * over src. Those list the page's own image, so they must go once src is a
 * different one.
 */
function dropResponsiveSources(img: HTMLImageElement): void {
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    const parent = img.parentElement;
    if (parent instanceof HTMLPictureElement) {
        parent.querySelectorAll(":scope > source").forEach((source) => source.remove());
    }
}

/**
 * Whether src names a different image than the element shows. Compared as
 * resolved URLs, since the editor saves the resolved one.
 */
function isDifferentImage(img: HTMLImageElement, src: string): boolean {
    // The editor saves an empty src for an image with no src of its own (its
    // picture comes from srcset or a <source>), which names no new image
    if (!src) {
        return false;
    }
    try {
        return new URL(src, document.baseURI).href !== img.src;
    } catch {
        return src !== img.getAttribute("src");
    }
}

function setImageSrc(img: HTMLImageElement, src: string, replace: boolean): HTMLElement {
    if (!replace) {
        img.src = src;
        return img;
    }
    const newImg = document.createElement("img");
    for (let i = 0; i < img.attributes.length; i++) {
        const attr = img.attributes[i];
        // Not src: the new <img> would start on the page's image, which the
        // browser keeps showing until the saved one loads
        if (attr.name === "src") continue;
        newImg.setAttribute(attr.name, attr.value);
    }
    newImg.src = src;
    img.replaceWith(newImg);
    return newImg;
}

/**
 * Apply a saved content string to an element, attributes included.
 * Content with a `type` field is applied by that type; content without one
 * is applied by the element's declared type.
 * Returns the element, which is a new element if an image was replaced.
 */
export function applyContentToElement(
    element: HTMLElement,
    type: EditableType,
    content: string,
    options: ApplyContentOptions = {},
): HTMLElement {
    const setHTML =
        options.setHTML ??
        ((el: HTMLElement, html: string) => {
            el.innerHTML = html;
        });
    const replaceImage = options.replaceImage ?? false;

    try {
        const data = JSON.parse(content) as {
            type?: string;
            value?: string;
            src?: string;
            href?: string;
            target?: string;
            attributes?: ElementAttributes;
        };

        // A different image drops the page's responsive sources, while one saved
        // for its attributes alone keeps them. Before the attributes, so a srcset
        // saved for the new image stays.
        const isImage = data.type ? data.type === "image" : type === "image";
        if (
            isImage &&
            element instanceof HTMLImageElement &&
            typeof data.src === "string" &&
            isDifferentImage(element, data.src)
        ) {
            dropResponsiveSources(element);
        }

        // Before the content, so an image replacement copies them and the
        // content's own href/src wins over a same-named attribute
        if (data.attributes) {
            applyAttributesToElement(element, data.attributes);
        }

        if (data.type) {
            if (data.type === "text") {
                setTextWithBreaks(element, data.value as string);
            } else if (data.type === "html") {
                setHTML(element, data.value as string);
            } else if (data.type === "image" && element instanceof HTMLImageElement) {
                return setImageSrc(element, data.src as string, replaceImage);
            } else if (data.type === "link" && element instanceof HTMLAnchorElement) {
                element.href = data.href as string;
                element.target = data.target as string;
                setHTML(element, data.value as string);
            } else if (data.type === "href" && element instanceof HTMLAnchorElement) {
                element.href = data.href as string;
                element.target = data.target as string;
            }
            // Unknown type with type field - don't process
            return element;
        }

        // No type field in JSON - use element's declared type
        if (type === "link" && element instanceof HTMLAnchorElement) {
            if (data.href !== undefined) {
                element.href = data.href;
                element.target = data.target || "";
                setHTML(element, data.value || "");
            }
        } else if (type === "href" && element instanceof HTMLAnchorElement) {
            if (data.href !== undefined) {
                element.href = data.href;
                element.target = data.target || "";
            }
        } else if (type === "image" && element instanceof HTMLImageElement) {
            if (data.src !== undefined) {
                return setImageSrc(element, data.src, replaceImage);
            }
        } else if (type === "text") {
            if (data.value !== undefined) {
                setTextWithBreaks(element, data.value);
            }
        } else if (type === "html") {
            if (data.value !== undefined) {
                setHTML(element, data.value);
            }
        }
        return element;
    } catch {
        // Not JSON or malformed - ignore, content should always be valid JSON
        return element;
    }
}
