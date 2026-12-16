import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { JSONContent } from "../../src/texto/core/@types";
import { UmDocument } from "../../src/storage/um/umDocument";
import {
  currentSchemaVersion,
  interpretSchema,
  migrateNoteDoc,
  registerMigration,
} from "../../src/storage/um/umSchemas";
import {
  UM_SCHEMA_PLAIN,
  UM_SCHEMA_VERSION_PLAIN,
  UM_SCHEMA_VERSION_TITLE,
} from "../../src/storage/um/umTypes";
import { getProfileSchema } from "../../src/texto/editorSchemas";
import { normalizeCellColorAttrsJSON } from "../../src/texto/extensions/table/helpers/cellColorAttrs";
import {
  PAGE_MIGRATIONS_INPUT_CONTRACT,
  PAGE_MIGRATIONS_OUTPUT_CONTRACT,
  migratePageDocument,
  type PageMigrationInput,
  type PageMigrationSuccess,
} from "../../src/export/adapters/nodePageMigrations";
import { documentPin } from "../helpers/pageMigrationPin.mjs";
import titleV1 from "../fixtures/legacy-pages/title-v1.json";
import titleV2 from "../fixtures/legacy-pages/title-v2.json";
import titleV4 from "../fixtures/legacy-pages/title-v4.json";
import plainV1 from "../fixtures/legacy-pages/plain-v1.json";
import plainV2 from "../fixtures/legacy-pages/plain-v2.json";
import plainV3 from "../fixtures/legacy-pages/plain-v3.json";

interface PageFixture {
  order: number;
  schema: string;
  schemaVersion: number;
  document: JSONContent;
}

const fixture = (value: unknown): PageFixture =>
  structuredClone(value) as PageFixture;
/** Pages written by older plugin builds: each needs a migration run. */
const LEGACY: Record<string, PageFixture> = {
  "title-v1": fixture(titleV1),
  "title-v2": fixture(titleV2),
  "plain-v1": fixture(plainV1),
  "plain-v2": fixture(plainV2),
};
/** Pages already at the current version of their family. */
const CURRENT: Record<string, PageFixture> = {
  "title-v4": fixture(titleV4),
  "plain-v3": fixture(plainV3),
};
const ALL = { ...LEGACY, ...CURRENT };

const PINS_PATH = join(
  process.cwd(),
  "tests",
  "fixtures",
  "legacy-pages",
  "expected.json",
);

function migration(
  page: PageFixture,
  overrides: Partial<PageMigrationInput> = {},
): PageMigrationInput {
  return {
    contract: PAGE_MIGRATIONS_INPUT_CONTRACT,
    order: page.order,
    schema: page.schema,
    schemaVersion: page.schemaVersion,
    document: structuredClone(page.document),
    ...overrides,
  };
}

/** The plugin's own chain, called the way UmNotepad calls it on load. */
function pluginMigration(page: PageFixture) {
  const state = interpretSchema(page);
  if (state.kind !== "openable") throw new Error("fixture must be openable");
  const current = currentSchemaVersion(state.family) ?? state.version;
  const expectedRoot = state.family === "title" ? "titleDoc" : "plainDoc";
  if (page.document.type !== "noteDoc" && page.document.type !== expectedRoot) {
    throw new Error("fixture root conflicts with its profile");
  }
  if (state.version >= current) {
    const converted = page.document.type === "noteDoc"
      ? { ...page.document, type: expectedRoot }
      : page.document;
    return {
      family: state.family,
      fromVersion: state.version,
      toVersion: current,
      migrated: converted !== page.document,
      document: converted,
    };
  }
  const result = migrateNoteDoc(state.family, state.version, page.document);
  if (!result.ok) throw new Error("fixture must migrate");
  return {
    family: state.family,
    fromVersion: state.version,
    toVersion: result.toVersion,
    migrated: true,
    document: result.doc.type === "noteDoc"
      ? { ...result.doc, type: expectedRoot }
      : result.doc,
  };
}

/** The page as the plugin holds it after opening a container with it. */
function pluginOpenedPage(page: PageFixture): JSONContent | undefined {
  const path = "notes/page.json";
  const encode = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value));
  const bytes = zipSync({
    "manifest.json": encode({
      format: "um",
      version: 1,
      type: "notepad",
      notes: [
        {
          id: "page",
          path,
          order: page.order,
          schema: page.schema,
          schemaVersion: page.schemaVersion,
        },
      ],
    }),
    [path]: encode(page.document),
  });
  return UmDocument.fromBytes(bytes).noteContent("page");
}

function opensUnderCurrentProfile(family: string, doc: JSONContent): boolean {
  try {
    getProfileSchema(family as "title" | "plain")
      .nodeFromJSON(doc as never)
      .check();
    return true;
  } catch {
    return false;
  }
}

/** The one read-time repair these pages need — the editor's table-cell
 *  color fix, applied the way UmNotepad applies it after the migrations.
 *  It is not a migration: the kit never runs it. */
function withEditorReadTimeRepairs(doc: JSONContent): JSONContent {
  const copy = structuredClone(doc);
  normalizeCellColorAttrsJSON(copy as never);
  return copy;
}

function success(input: PageMigrationInput): PageMigrationSuccess {
  const result = migratePageDocument(input);
  if (!result.ok) throw new Error(result.message);
  return result;
}

function successOf(page: PageFixture): PageMigrationSuccess {
  return success(migration(page));
}

describe("page migrations contract", () => {
  it("rejects a wrong input contract before doing any work", () => {
    expect(() =>
      migratePageDocument(
        migration(CURRENT["title-v4"], {
          contract: "inscriptum.page-migrations/input@9",
        }),
      ),
    ).toThrow(/contract mismatch/i);
  });

  it.each<[string, Record<string, unknown>]>([
    ["order", { order: Number.NaN }],
    ["order", { order: "0" }],
    ["schema", { schema: 3 }],
    ["schemaVersion", { schemaVersion: 0 }],
    ["schemaVersion", { schemaVersion: 1.5 }],
    ["schemaVersion", { schemaVersion: "2" }],
    ["document", { document: null }],
    ["document", { document: [] }],
  ])("treats a malformed %s field as a caller error", (_field, overrides) => {
    expect(() =>
      migratePageDocument(
        migration(
          CURRENT["title-v4"],
          overrides as Partial<PageMigrationInput>,
        ),
      ),
    ).toThrow(TypeError);
  });
});

describe("legacy pages that need a migration", () => {
  it.each(Object.keys(LEGACY))(
    "%s reaches the current version of its family",
    (name) => {
      const page = LEGACY[name];
      const result = successOf(page);
      expect(result.contract).toBe(PAGE_MIGRATIONS_OUTPUT_CONTRACT);
      expect(result).toMatchObject({
        family: page.schema,
        fromVersion: page.schemaVersion,
        toVersion:
          page.schema === "title"
            ? UM_SCHEMA_VERSION_TITLE
            : UM_SCHEMA_VERSION_PLAIN,
        migrated: true,
      });
      expect(opensUnderCurrentProfile(result.family, result.document)).toBe(
        true,
      );
    },
  );

  it.each(Object.keys(LEGACY))(
    "%s comes out exactly as the plugin's own migration leaves it",
    (name) => {
      const page = LEGACY[name];
      const plugin = pluginMigration(page);
      const result = successOf(page);
      expect(result).toMatchObject({
        family: plugin.family,
        fromVersion: plugin.fromVersion,
        toVersion: plugin.toVersion,
        migrated: plugin.migrated,
      });
      expect(result.document).toEqual(plugin.document);
    },
  );

  it.each(Object.keys(LEGACY))(
    "%s equals the page the plugin holds after opening, apart from the editor's read-time repairs",
    (name) => {
      const kit = successOf(LEGACY[name]).document;
      expect(withEditorReadTimeRepairs(kit)).toEqual(
        pluginOpenedPage(LEGACY[name]),
      );
    },
  );

  it.each(Object.keys(LEGACY))("%s is never modified in place", (name) => {
    const input = migration(LEGACY[name]);
    const before = structuredClone(input.document);
    migratePageDocument(input);
    expect(input.document).toEqual(before);
  });

  it("turns the summary line into the description property and keeps the body", () => {
    const page = LEGACY["title-v2"];
    const result = successOf(page);
    const content = result.document.content ?? [];
    expect(content.map((node) => node.type)).toEqual([
      "noteTitle",
      "noteProperty",
      ...(page.document.content ?? []).slice(2).map((node) => node.type),
    ]);
    expect(content[0]).toEqual(page.document.content?.[0]);
    expect(content[1]).toEqual({
      type: "noteProperty",
      attrs: { type: "text" },
      content: [
        {
          type: "notePropertyName",
          content: [{ type: "text", text: "description" }],
        },
        // The summary's inline content moves verbatim, marks included.
        {
          type: "notePropertyValue",
          content: page.document.content?.[1]?.content,
        },
      ],
    });
    expect(content.slice(2)).toEqual(page.document.content?.slice(2));
  });

  it.each([["plain-v1"], ["plain-v2"]])(
    "%s keeps its content while changing to the profile root",
    (name) => {
      const page = LEGACY[name];
      const result = successOf(page).document;
      expect({ ...result, type: page.document.type }).toEqual(page.document);
      expect(result.type).toBe("plainDoc");
    },
  );
});

describe("pages at the previous version", () => {
  it.each(Object.keys(CURRENT))("%s migrates its legacy root", (name) => {
    const input = migration(CURRENT[name]);
    const result = success(input);
    expect(result).toMatchObject({
      ok: true,
      family: input.schema,
      fromVersion: input.schemaVersion,
      toVersion: input.schema === "title" ? UM_SCHEMA_VERSION_TITLE : UM_SCHEMA_VERSION_PLAIN,
      migrated: true,
    });
    expect(result.document.type).toBe(input.schema === "title" ? "titleDoc" : "plainDoc");
  });
});

describe("pages the kit refuses", () => {
  it.each([
    ["title", UM_SCHEMA_VERSION_TITLE + 1, UM_SCHEMA_VERSION_TITLE],
    ["plain", UM_SCHEMA_VERSION_PLAIN + 1, UM_SCHEMA_VERSION_PLAIN],
  ])(
    "reports %s v%s as newer than this build knows",
    (schema, schemaVersion, supportedVersion) => {
      const result = migratePageDocument(
        migration(CURRENT["title-v4"], { schema, schemaVersion }),
      );
      expect(result).toEqual({
        contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
        ok: false,
        reason: "unsupported-version",
        family: schema,
        version: schemaVersion,
        supportedVersion,
        message: expect.stringContaining(`${schemaVersion}`),
      });
    },
  );

  it("reports a family this build does not know", () => {
    const result = migratePageDocument(
      migration(CURRENT["title-v4"], { schema: "mindmap", schemaVersion: 1 }),
    );
    expect(result).toMatchObject({
      ok: false,
      reason: "unknown-family",
      family: "mindmap",
      version: 1,
      supportedVersion: null,
    });
  });

  it("reports a failed migration chain", () => {
    registerMigration(UM_SCHEMA_PLAIN, 1, () => {
      throw new Error("boom");
    });
    try {
      const result = migratePageDocument(migration(LEGACY["plain-v1"]));
      expect(result).toEqual({
        contract: PAGE_MIGRATIONS_OUTPUT_CONTRACT,
        ok: false,
        reason: "migration-failed",
        family: "plain",
        version: 1,
        supportedVersion: UM_SCHEMA_VERSION_PLAIN,
        message: expect.stringContaining("failed"),
      });
    } finally {
      registerMigration(UM_SCHEMA_PLAIN, 1, (doc) => doc);
    }
  });
});

describe("pages without schema metadata", () => {
  it("infers the family from the page order and assumes the current version", () => {
    const cover = migration(CURRENT["title-v4"], {
      schema: null,
      schemaVersion: null,
    });
    expect(migratePageDocument(cover)).toMatchObject({
      ok: true,
      family: "title",
      fromVersion: UM_SCHEMA_VERSION_TITLE,
      toVersion: UM_SCHEMA_VERSION_TITLE,
      migrated: CURRENT["title-v4"].document.type === "noteDoc",
    });
    const regular = migration(CURRENT["plain-v3"], {
      schema: undefined,
      schemaVersion: undefined,
    });
    const result = migratePageDocument(regular);
    expect(result).toMatchObject({
      ok: true,
      family: "plain",
      fromVersion: UM_SCHEMA_VERSION_PLAIN,
      toVersion: UM_SCHEMA_VERSION_PLAIN,
      migrated: CURRENT["plain-v3"].document.type === "noteDoc",
    });
  });

  it("converts the legacy noteDoc root using the inferred profile and refuses conflicting roots", () => {
    const legacyTitle = migration(CURRENT["title-v4"], { schema: null, schemaVersion: null, order: 0 });
    const title = migratePageDocument(legacyTitle);
    expect(title).toMatchObject({ ok: true, family: "title", migrated: true });
    if (title.ok) expect(title.document.type).toBe("titleDoc");

    const legacyPlain = migration(CURRENT["plain-v3"], { schema: null, schemaVersion: null, order: 1 });
    const plain = migratePageDocument(legacyPlain);
    expect(plain).toMatchObject({ ok: true, family: "plain", migrated: true });
    if (plain.ok) expect(plain.document.type).toBe("plainDoc");

    const conflict = migratePageDocument({ ...legacyTitle, document: { type: "plainDoc" } as JSONContent });
    expect(conflict).toMatchObject({ ok: false, reason: "invalid-document" });
  });

  it("migrates from the version a page still carries when only the family is missing", () => {
    const result = migratePageDocument(
      migration(LEGACY["title-v2"], { schema: null }),
    );
    expect(result).toMatchObject({
      ok: true,
      family: "title",
      fromVersion: 2,
      migrated: true,
    });
  });

  it("leaves a summary line on a page stamped current alone — repairing it is the editor's job on open", () => {
    const stamped = migration(LEGACY["title-v2"], {
      schema: null,
      schemaVersion: null,
    });
    const result = success(stamped);
    expect(result).toMatchObject({ ok: true, migrated: true });
    expect(result.document.type).toBe("titleDoc");
  });
});

describe("what the kit leaves to the editor", () => {
  it("does not repeat the read-time repairs the editor applies on open", () => {
    const kit = successOf(LEGACY["plain-v2"]).document;
    const opened = pluginOpenedPage(LEGACY["plain-v2"]);
    // The demo document the fixtures carry really has the table-clipboard
    // quirk (`dataColor: []`); only the editor's repair nulls it.
    expect(kit).not.toEqual(opened);
    expect(withEditorReadTimeRepairs(kit)).toEqual(opened);
  });

  it("leaves a cover without content blocks without one: the editor appends the paragraph", () => {
    const cover: PageFixture = {
      order: 0,
      schema: "title",
      schemaVersion: 2,
      document: {
        type: "noteDoc",
        content: LEGACY["title-v2"].document.content?.slice(0, 2),
      },
    };
    const kit = successOf(cover).document;
    expect(kit).toEqual(pluginMigration(cover).document);
    expect(kit.content?.map((node) => node.type)).toEqual([
      "noteTitle",
      "noteProperty",
    ]);
    expect(pluginOpenedPage(cover)?.content?.map((node) => node.type)).toEqual([
      "noteTitle",
      "noteProperty",
      "paragraph",
    ]);
  });
});

describe("document content stays data", () => {
  it("carries code-like text through the migration verbatim, without running it", () => {
    const payload = "globalThis.__inscriptumExecuted = true;";
    const page: PageFixture = {
      order: 0,
      schema: "title",
      schemaVersion: 2,
      document: JSON.parse(`{
        "type": "noteDoc",
        "content": [
          { "type": "noteTitle", "content": [{ "type": "text", "text": "Cover" }] },
          { "type": "noteSummary", "content": [
            { "type": "text", "text": ${JSON.stringify(payload)} },
            { "type": "text", "marks": [{ "type": "link", "attrs": { "href": "javascript:alert(1)" } }], "text": "</script><script>${payload}</script>" }
          ] },
          { "type": "paragraph", "attrs": { "__proto__": { "polluted": true } }, "content": [{ "type": "text", "text": "${payload}" }] }
        ]
      }`),
    };
    const result = successOf(page);
    const summary = result.document.content?.[1];
    expect(summary?.type).toBe("noteProperty");
    expect(summary?.content?.[1]).toEqual({
      type: "notePropertyValue",
      content: page.document.content?.[1]?.content,
    });
    expect(result.document.content?.[2]).toEqual(page.document.content?.[2]);
    expect(
      (globalThis as Record<string, unknown>).__inscriptumExecuted,
    ).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("pinned expectations", () => {
  function pluginPins(): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(ALL).map(([name, page]) => {
        const plugin = pluginMigration(page);
        return [
          name,
          {
            family: plugin.family,
            fromVersion: plugin.fromVersion,
            toVersion: plugin.toVersion,
            migrated: plugin.migrated,
            document: documentPin(plugin.document),
          },
        ];
      }),
    );
  }

  it("pin every fixture to the plugin\'s own migration", () => {
    const pins = pluginPins();
    // UPDATE_MIGRATION_PINS=1 rewrites the pins after a deliberate change to
    // the plugin's migrations.
    if (process.env.UPDATE_MIGRATION_PINS === "1") {
      writeFileSync(PINS_PATH, `${JSON.stringify(pins, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(PINS_PATH, "utf8"))).toEqual(pins);
  });

  it.each(Object.keys(ALL))(
    "the kit returns the pinned document for %s",
    (name) => {
      const pins = JSON.parse(readFileSync(PINS_PATH, "utf8")) as Record<
        string,
        { document: string }
      >;
      expect(documentPin(successOf(ALL[name]).document)).toBe(
        pins[name].document,
      );
    },
  );
});
