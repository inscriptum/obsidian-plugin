/**
 * Headless schema-artifact generation for the export-node kit
 * (issue export-node-release): produces the same schema.json the running
 * plugin writes, without Obsidian — so insum CI can build the kit on a
 * clean machine.
 *
 * Same lazy pattern as nodeRenderer.ts: the editor extension graph runs
 * browser-oriented module code (lit-html) at import time, so it loads only
 * after the jsdom globals are installed. The artifact's sha256Hex reads
 * window.crypto.subtle, which jsdom does not provide — Node's WebCrypto is
 * exposed through the window for the generation.
 */

import { JSDOM } from "jsdom";
import { webcrypto } from "node:crypto";
import { installBrowserGlobals } from "./browserGlobals";
export { SCHEMA_VERSION as schemaArtifactVersion } from "../../texto/schemaArtifact";
import {
  UM_SCHEMA_PLAIN,
  UM_SCHEMA_TITLE,
  UM_SCHEMA_VERSION_PLAIN,
  UM_SCHEMA_VERSION_TITLE,
} from "../../storage/um/umTypes";

/** Maximum page-family versions understood by the editor in this build. */
export const supportedPageSchemaVersions: Readonly<Record<string, number>> = {
  [UM_SCHEMA_TITLE]: UM_SCHEMA_VERSION_TITLE,
  [UM_SCHEMA_PLAIN]: UM_SCHEMA_VERSION_PLAIN,
};

export async function generateSchemaArtifact(
  pluginVersion: string,
): Promise<unknown> {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://inscriptum.invalid/schema",
  });
  const restore = installBrowserGlobals(dom.window);
  try {
    // sha256Hex resolves window.crypto.subtle — jsdom ships no WebCrypto,
    // so the window gets Node's implementation for the generation.
    Object.defineProperty(dom.window, "crypto", {
      configurable: true,
      get: () => webcrypto,
    });

    const [{ getProfileSchema }, { buildSchemaArtifact }] = await Promise.all([
      import("../../texto/editorSchemas"),
      import("../../texto/schemaArtifact"),
    ]);

    return await buildSchemaArtifact({
      pluginVersion,
      profiles: {
        note: {
          family: null,
          schemaVersion: null,
          schema: getProfileSchema("note"),
        },
        title: {
          family: UM_SCHEMA_TITLE,
          schemaVersion: UM_SCHEMA_VERSION_TITLE,
          schema: getProfileSchema("title"),
        },
        plain: {
          family: UM_SCHEMA_PLAIN,
          schemaVersion: UM_SCHEMA_VERSION_PLAIN,
          schema: getProfileSchema("plain"),
        },
      },
    });
  } finally {
    restore();
  }
}
