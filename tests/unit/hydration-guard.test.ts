// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  EXTENSION_ARTIFACT_ATTRIBUTES,
  EXTENSION_ARTIFACT_PREFIXES,
  HYDRATION_GUARD_SCRIPT,
  isExtensionArtifactAttribute,
} from "@/lib/hydration-guard";

function runGuard(): void {
  // The inline `<script>` in RootLayout is plain browser JavaScript; execute it
  // in the jsdom window exactly as the browser would after the nonce check.
  new Function(HYDRATION_GUARD_SCRIPT)();
}

async function settleMutations(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}

beforeEach(() => {
  document.documentElement.innerHTML = "<head></head><body class=\"antialiased\"></body>";
});

describe("extension artifact detection", () => {
  it("recognises exact markers, prefixes and Bitdefender UUID stamps", () => {
    for (const attribute of EXTENSION_ARTIFACT_ATTRIBUTES) {
      expect(isExtensionArtifactAttribute(attribute), attribute).toBe(true);
      expect(isExtensionArtifactAttribute(attribute.toUpperCase()), attribute).toBe(true);
    }
    for (const prefix of EXTENSION_ARTIFACT_PREFIXES) {
      expect(isExtensionArtifactAttribute(`${prefix}custom`), prefix).toBe(true);
    }
    expect(isExtensionArtifactAttribute("__processed_82abcc39-aad2-4a1b-a8d7-22426ba4ea37__")).toBe(true);
    expect(isExtensionArtifactAttribute("__PROCESSED_ABC__")).toBe(true);
  });

  it("never matches application attributes", () => {
    for (const attribute of [
      "class",
      "id",
      "href",
      "src",
      "style",
      "nonce",
      "lang",
      "data-testid",
      "data-test",
      "aria-label",
      "bis",
      "__processed_",
      "__processed_x",
      "__processed___",
    ]) {
      expect(isExtensionArtifactAttribute(attribute), attribute).toBe(false);
    }
  });
});

describe("hydration guard script", () => {
  it("strips pre-existing extension attributes without touching app markup", () => {
    document.body.setAttribute("__processed_82abcc39-aad2-4a1b-a8d7-22426ba4ea37__", "true");
    document.body.setAttribute("bis_register", "W3sibWFzdGVyIjp0cnVl");
    document.body.innerHTML =
      '<header class="fixed" bis_skin_checked="1"><a href="/menu" data-lt-installed="true">Menu</a></header>';
    const header = document.querySelector("header") as HTMLElement;
    const link = document.querySelector("a") as HTMLElement;

    runGuard();

    expect(document.body.hasAttribute("bis_register")).toBe(false);
    expect(Array.from(document.body.attributes).some((attr) => attr.name.startsWith("__processed_"))).toBe(false);
    expect(header.hasAttribute("bis_skin_checked")).toBe(false);
    expect(header.getAttribute("class")).toBe("fixed");
    expect(link.hasAttribute("data-lt-installed")).toBe(false);
    expect(link.getAttribute("href")).toBe("/menu");
    expect(link.textContent).toBe("Menu");
  });

  it("removes attributes injected dynamically before hydration settles", async () => {
    runGuard();
    const header = document.createElement("header");
    header.setAttribute("class", "fixed");
    header.setAttribute("bis_skin_checked", "1");
    header.setAttribute("data-gr-ext-installed", "");
    document.body.appendChild(header);

    await settleMutations();

    expect(header.hasAttribute("bis_skin_checked")).toBe(false);
    expect(header.hasAttribute("data-gr-ext-installed")).toBe(false);
    expect(header.getAttribute("class")).toBe("fixed");
  });

  it("strips UUID stamped attributes added to html and body after boot", async () => {
    runGuard();
    document.documentElement.setAttribute("__processed_30163e22-48b1-4abc-8833-f3f29147ad19__", "true");
    document.body.setAttribute("__processed_028502d1-69f1-41d0-8527-e2cbdb865a6d__", "false");

    await settleMutations();

    expect(
      Array.from(document.documentElement.attributes).some((attr) => attr.name.startsWith("__processed_")),
    ).toBe(false);
    expect(
      Array.from(document.body.attributes).some((attr) => attr.name.startsWith("__processed_")),
    ).toBe(false);
  });

  it("strips late attributes before window load", () => {
    runGuard();
    document.body.setAttribute("cz-shortcut-listen", "true");
    document.body.setAttribute("data-lpignore", "true");
    window.dispatchEvent(new Event("load"));

    expect(document.body.hasAttribute("cz-shortcut-listen")).toBe(false);
    expect(document.body.hasAttribute("data-lpignore")).toBe(false);
  });

  it("serialises the marker lists into the inline script", () => {
    const serialised = JSON.stringify(EXTENSION_ARTIFACT_ATTRIBUTES);
    expect(HYDRATION_GUARD_SCRIPT).toContain(serialised);
    expect(HYDRATION_GUARD_SCRIPT).toContain('"bis_"');
    expect(HYDRATION_GUARD_SCRIPT).toContain("MutationObserver");
  });
});
