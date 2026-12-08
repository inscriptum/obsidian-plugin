/**
 * The plugin's page migrations (src/storage/um/umSchemas.ts) behind a
 * versioned contract for hosts that read `.um` pages outside Obsidian
 * (issue export-node-page-migrations). JSON→JSON only: no DOM, no editor
 * code, nothing from the document executed.
 */

import type { JSONContent } from "../../texto/core/@types";
import {
  currentSchemaVersion,
  interpretSchema,
  migrateNoteDoc,
} from "../../storage/um/umSchemas";

/** Versioned input contract: one page's manifest fields and document. */
export const PAGE_MIGRATIONS_INPUT_CONTRACT =
  "inscriptum.page-migrations/input@1";
/** Versioned output contract: the migrated page or a refusal. */
export const PAGE_MIGRATIONS_OUTPUT_CONTRACT =
  "inscriptum.page-migrations/output@1";

export interface PageMigrationInput {
  contract: string;
  /** The page's manifest descriptor fields (spec 8.6). Missing or null
   *  fields are legacy metadata: the family is inferred from `order` and the
   *  current version assumed, as the plugin does on load. */
  order: number;
  schema?: string | null;
  schemaVersion?: number | null;
  document: JSONContent;
}

export interface PageMigrationSuccess {
  contract: string;
  ok: true;
  /** Schema family the page resolved to. */
  family: string;
  /** Version the page carried, or the one inferred for legacy metadata. */
  fromVersion: number;
  /** Version of the returned document: the family's current version in
   *  this build. */
  toVersion: number;
  /** False when the page was already current and already used its
   *  profile root: `document` is then the input object itself, untouched. */
  migrated: boolean;
  document: JSONContent;
}

export interface PageMigrationFailure {
  contract: string;
  ok: false;
  /** `unsupported-version`: a known family above the version this build
   *  knows. `unknown-family`: a family this build does not know.
   *  `migration-failed`: an older page whose chain failed, left as it was. */
  reason:
    | "unsupported-version"
    | "unknown-family"
    | "migration-failed"
    | "invalid-document";
  family: string | null;
  /** Version the page carried; null when it carried none. */
  version: number | null;
  /** The family's current version in this build; null for an unknown
   *  family. */
  supportedVersion: number | null;
  message: string;
}

export type PageMigrationResult = PageMigrationSuccess | PageMigrationFailure;

// CONTRACT: malformed descriptor fields are a caller error, not a document
// outcome — the plugin refuses the whole container on them (bad-descriptor).
function assertInput(input: PageMigrationInput): void {
  if (typeof input.order !== "number" || !Number.isFinite(input.order)) {
    throw new TypeError(
      "Page migration input: `order` must be a finite number.",
    );
  }
  if (input.schema != null && typeof input.schema !== "string") {
    throw new TypeError(
      "Page migration input: `schema` must be a string or null.",
    );
  }
  if (
    input.schemaVersion != null &&
    (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)
  ) {
    throw new TypeError(
      "Page migration input: `schemaVersion` must be a positive integer or null.",
    );
  }
  const { document } = input;
  if (
    typeof document !== "object" ||
    document === null ||
    Array.isArray(document)
  ) {
    throw new TypeError(
      "Page migration input: `document` must be a JSON object.",
    );
  }
}

/**
 * Brings one stored page to the current version of its schema family through
 * the plugin's migration chain. Pure: the input document is never modified.
 */
export function migratePageDocument(
  input: PageMigrationInput,
): PageMigrationResult {
  if (input?.contract !== PAGE_MIGRATIONS_INPUT_CONTRACT) {
    throw new Error(
      `Input contract mismatch: expected ${PAGE_MIGRATIONS_INPUT_CONTRACT}, got ${input?.contract ?? "none"}.`,
    );
  }
  assertInput(input);

  const state = interpretSchema({
    order: input.order,
    schema: input.schema ?? undefined,
    schemaVersion: input.schemaVersion ?? undefined,
  });
  const supportedVersion =
    state.family == null ? null : currentSchemaVersion(state.family);

  if (state.kind === "openable") {
    const toVersion = supportedVersion ?? state.version;
    const expectedRoot = state.family === "title" ? "titleDoc" : "plainDoc";
    const isLegacyRoot = input.document.type === "noteDoc";
    if (input.document.type !== expectedRoot && !isLegacyRoot) {
      return {
        contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
        ok: false,
        reason: "invalid-document",
        family: state.family,
        version: state.version,
        supportedVersion: toVersion,
        message: `Page schema "${state.family}" requires root "${expectedRoot}" or legacy root "noteDoc"; found "${String(input.document.type ?? "<missing>")}".`,
      };
    }
    if (state.version >= toVersion) {
      if (isLegacyRoot) {
        return {
          contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
          ok: true,
          family: state.family,
          fromVersion: state.version,
          toVersion,
          migrated: true,
          document: { ...input.document, type: expectedRoot },
        };
      }
      return {
        contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
        ok: true,
        family: state.family,
        fromVersion: state.version,
        toVersion,
        migrated: false,
        document: input.document,
      };
    }
    const migrated = migrateNoteDoc(
      state.family,
      state.version,
      input.document,
    );
    if (migrated.ok) {
      const migratedRoot = migrated.doc.type;
      if (migratedRoot !== expectedRoot && migratedRoot !== "noteDoc") {
        return {
          contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
          ok: false,
          reason: "invalid-document",
          family: state.family,
          version: state.version,
          supportedVersion: toVersion,
          message: `Migration of page schema "${state.family}" produced unexpected root "${String(migratedRoot)}".`,
        };
      }
      return {
        contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
        ok: true,
        family: state.family,
        fromVersion: state.version,
        toVersion: migrated.toVersion,
        migrated: true,
        document:
          migratedRoot === "noteDoc"
            ? { ...migrated.doc, type: expectedRoot }
            : migrated.doc,
      };
    }
    return {
      contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
      ok: false,
      reason: "migration-failed",
      family: state.family,
      version: state.version,
      supportedVersion: toVersion,
      message: `Migration of page schema "${state.family}" from version ${state.version} to ${toVersion} failed.`,
    };
  }

  return {
    contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
    ok: false,
    reason: supportedVersion == null ? "unknown-family" : "unsupported-version",
    family: state.family,
    version: input.schemaVersion ?? null,
    supportedVersion,
    message:
      supportedVersion == null
        ? `Page schema family ${JSON.stringify(state.family)} is not known to this build.`
        : `Page schema "${state.family}" version ${input.schemaVersion} is above the version this build knows (${supportedVersion}).`,
  };
}
