# Open vault files from Mermaid diagrams

In a note or notebook, click or tap a linked element to open an existing file. Use its full path from the vault root, including the extension. Encode spaces as `%20`, slashes as `%2F` and literal plus signs as `%2B`. Omit the vault name to use the local copy. To restrict a link to one vault, use `obsidian://open?vault=Moonbase&file=Guide.md`.

Missing files, hidden paths, other vaults and other Obsidian commands are ignored. Links do not create files. These examples apply to the editor. HTML export uses the original Mermaid source.

## Kanban

Click the ticket number. Use letters A–Z, digits, dots, underscores and hyphens in ticket IDs. A number in the card text alone is plain text.

```mermaid
---
config:
  kanban:
    ticketBaseUrl: 'obsidian://open?file=Projects%2FMoonbase%2FTasks%2F#TICKET#.um'
---
kanban
  todo[Todo]
    c1[Build a greenhouse]@{ ticket: 'MOON-21', priority: 'High' }
  done[Done]
    c2[Map the landing site]@{ ticket: 'MOON-32' }
```

## Flowchart

Assign links by node ID, even when labels match.

```mermaid
flowchart TD
  A[Same] --> B[Same]
  click A "obsidian://open?file=My%20Folder%2Fa.md"
  click B "obsidian://open?file=My%20Folder%2Fb.um"
```

## Class and state diagrams

```mermaid
classDiagram
  class A
  link A "obsidian://open?file=Guide.md"
```

```mermaid
stateDiagram-v2
  A --> B
  click A href "obsidian://open?file=Guide.md"
```

## Gantt

Use a simple task ID and a separate click line. Both the bar and its text open the file.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  Work :a, 2026-01-01, 1d
  click a href "obsidian://open?file=Guide.md"
```

## Sequence diagrams

Tap the link below the diagram. Each entry shows the participant ID and link label.

```mermaid
sequenceDiagram
  A->>B: Hi
  link A: View @ obsidian://open?file=Guide.md
```

Other diagram types without native element links have no automatic label matching. JavaScript callbacks are disabled.

## Kanban progress

Add `inscriptum` alongside `config` in the YAML header. Use column IDs, so changing the displayed names doesn't change the calculation.

```mermaid
---
inscriptum:
  progress:
    done: [shipped]
    exclude: [paused]
---
kanban
  todo[Todo]
    a[First]
  paused[On hold]
  shipped[Done]
    b[Second]
```

This board shows 1/2 · 50%. Every card counts, including cards without tickets. List one or more completed columns in `done`. Omit `exclude` to count every column. Empty totals show 0/0. Unknown IDs, overlapping lists or invalid settings replace the bar with a warning.

## Kanban colors

Use quoted hex colors under `inscriptum` in the diagram's YAML header. Keep any existing `config` at the same level as `inscriptum`.

```yaml
inscriptum:
  progress:
    done: [col5]
    color: "#22C55E"
  kanban:
    columns:
      col2:
        bg: "#64748B"
      col3:
        bg: "#3B82F6"
      col4:
        bg: "#F59E0B"
      col5:
        bg: "#22C55E"
```

Each column ID maps to its own settings. Set its background with `bg`. Earlier boards that put a hex string directly under the ID still work. A six-digit color gives the background a 14% tint in either theme. To set opacity explicitly, use eight digits, for example `"#3B82F633"` for 20%. Cards and text remain opaque. Column colors work without progress. Omit `color` to keep the accent color for the bar. Missing or invalid colors leave the corresponding defaults in place.
