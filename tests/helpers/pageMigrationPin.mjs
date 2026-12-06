import { createHash } from "node:crypto";

/** JSON with object keys sorted at every level: the same document always
 *  serializes the same, whatever key order a host produced it with. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 of a page document's canonical JSON — the portable form of "this
 *  exact document", compared across the plugin, the kit bundle and the
 *  pinned expectations. */
export function documentPin(document) {
  return `sha256:${createHash("sha256").update(canonicalJson(document)).digest("hex")}`;
}
