# Native editing reference

For installation, screenshots, and a quick start, see the [README](../README.md).

Native, editable UML diagrams built with React Flow and synchronized with PlantUML text files. The extension is independently implemented under MIT. It uses no PlantUML renderer, Java runtime, generated diagram images, or remote rendering service.

**Status: 0.7.0 preview. All 33 diagram families in the gallery have native editors.** Each family supports the constructs described below; this is not complete compatibility with every PlantUML language feature. Unsupported constructs keep their source and display a diagnostic.

## Use in VS Code

1. Install the VSIX with **Extensions → Install from VSIX…**.
2. Open a `.puml`, `.plantuml`, `.pu`, or `.iuml` file, or run **Aliot UML: New Diagram**.
3. Double-click a name or member compartment to edit it. Drag shapes from the shape library onto the canvas, select a tool with Enter, or right-click a location to add there. A drop on a compatible owner adds a child. Drag a handle to an endpoint or choose **Connect elements** and select From and To. The [compatibility matrix](graphical-compatibility.md) lists each family’s placements and connections. Select with a click, Shift/Ctrl-click, a marquee or Ctrl/Cmd+A, and press Delete to remove the selection.
4. Use the source editor to edit PlantUML inside the canvas. **Source file** also opens the text document alongside the diagram. Text edits update the diagram immediately; diagram edits use VS Code's dirty-state handling and save with Ctrl/Cmd+S.
5. Move elements freely. Manual placements are saved automatically in a layout file next to the diagram.

The single toolbar contains diagram selection and creation, Select/Hand tools, an icon-only **Re-layout** button, undo/redo, zoom, fit, outline, minimap, and source actions. Use **Re-layout** after changes to recalculate placement and fit the current diagram. Hover an icon for its name and shortcut. Its source draft is applied with Ctrl+Enter or Apply; conflicting external edits preserve the draft. Naming and creation forms stay inside the diagram and never use VS Code's input box.

## Portable Aliot documents

The PlantUML file stays plain PlantUML: other tools, teammates without the extension, and existing projects see exactly the source you wrote. When you move or resize an element, its position goes to a small companion file named after the diagram, for example `order.puml.layout.json`. The file is only created once something is placed manually, and is removed again when **Re-layout** clears every placement. Delete it, ignore it, or leave it out of version control and the diagram falls back to automatic layout. The format is described in [`docs/layout-file-format.md`](layout-file-format.md), with an example in `examples/order-model.puml.layout.json`.

A placement that completes a source edit, such as an element added at a point, a paste beside hand-placed originals or a move into a package, is one step together with that edit. Placement and source edits share one undo/redo history in the diagram: the toolbar buttons and Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z step back through moves, resizes, renames and source edits in the order they were made, including edits typed in a text editor beside the diagram. Undo from a text editor or the **Edit** menu undoes source only. Pan, zoom and fit are personal view state: they are kept in the VS Code workspace and never written to the layout file.

Renaming, moving or deleting a diagram in VS Code does the same to its layout file. Outside VS Code (a terminal, git), move both files together. When the layout file changes on disk, for example after a checkout, open diagrams reload it and start a new placement history. An invalid layout file is reported and left untouched until the next manual placement replaces it. Untitled diagrams keep their placement in memory until they are saved.

In the browser preview, **Open PlantUML file** loads a local file as an independent browser document and **Download PlantUML** saves its source. Use the extension or the `--model` preview for direct disk editing.

## Native diagram families

| Family | Native rendering and editing | Scope notes |
| --- | --- | --- |
| Class | Classes, interfaces, enums, members, generic labels, stereotypes, nested packages/namespaces, relationships | Custom preprocessing and full style semantics are outside the native subset |
| Object | Instances, value compartments, aliases, links, nested groups | Map-specific syntax is not implemented |
| Sequence | Participants, ordered/self/return messages, combined fragments, notes, dividers, delays, activations, destruction, numbering | Participant boxes and advanced activation/creation directives are not fully projected |
| Use case | Actors, use cases, relationships, nested system boundaries | Uses native theme and layout |
| Component | Components, interfaces, databases, dependencies, nested boundaries | Dedicated port notation is not implemented |
| Deployment | Nodes, artifacts, clouds, storage, stacks, agents, folders, other deployment shapes, nested structures | Custom sprites are not evaluated |
| State | States, descriptions, initial/final symbols, transitions, composite and concurrent regions | Advanced history and entry/exit pseudostates are outside the subset |
| Activity | Modern actions, decisions, loops, switch, fork/join, partitions, swimlanes; legacy arrows, actions and synchronization bars | Modern control connections derive from source structure; ambiguous legacy rewrites are rejected |
| Entity relationship | Entities, fields, keys, crow-foot connections, groups | Chen has its own editor below |
| Mind map, WBS | Hierarchy nodes, parent/child creation, rename, move, removal | Single-line nodes; arbitrary cross-links and multiline nodes are outside the subset |
| SDL | Input/output signals, procedures, tasks, save/load, continuous actions, decisions and control flow | Shares structured activity editing |
| Timing | Robust, concise, binary, analog, clock and rectangle signals, waveforms, states, constraints and messages | Edit events in the element's compartment; lanes move vertically |
| Gantt | Dated task bars, milestones, progress, resources, dependencies and closed weekdays | Drag changes task dates; advanced holiday/resource calendars and print styles remain source annotations |
| Chronology | Dated events and timeline | Drag changes event dates; names and timestamps edit in place |
| JSON, YAML | Nested objects, arrays, keys and values; YAML aliases and block/flow values | Structural edits preserve comments and surrounding source where applicable |
| Salt | Native wireframe controls, grids, labels, fields, buttons, choices and separators | Supported Salt layout constructs use native controls |
| EBNF, Regex | Native railroad paths, alternatives, sequences and repetition | Expressions edit in place; unsupported grammar constructs report diagnostics |
| Math, LaTeX | Editable formulas rendered as MathML using KaTeX | KaTeX's supported math language; no external TeX engine |
| Chart | Native axes, series, plots and value editing | Supported numeric series; custom plotting features remain source annotations or diagnostics |
| Files | Directory/file hierarchy and notes | Relationships follow the file tree |
| C4 | People, systems, containers, components, databases, boundaries and relationships | Known C4 macros interpreted locally; external libraries are not executed |
| ArchiMate | Architecture elements, categories and relationships | Known macros and native symbols; custom libraries are not executed |
| Network | Networks, device nodes, groups, addresses and bus connections | Connections derive from network membership |
| Chen ER | Entities, relationship diamonds, attribute ellipses, keys and cardinalities | Native source edits and relationship creation |
| DOT | Directed/undirected graphs, nodes, edges, attributes and clusters | Native layout; no Graphviz engine |
| Ditaa | ASCII boxes, labels and connectors projected as editable native shapes | Source geometry determines connections; no Ditaa renderer |
| Board | Board columns, nested cards and hierarchy | Structure derives from source indentation |
| Git | Commits, branches and history | History links derive from source order and branching |
| JCCKit | Numeric data series, chart axes and plots | Native chart rendering; no JCCKit renderer |

The file `examples/all-native.puml` contains all **33** original starter diagrams. Use **Current diagram** in the toolbar to switch types. **New diagram** opens the full gallery. Existing files with several diagram blocks use the same selector.

Basic formatted labels and selected stock icon names render natively. Simple local procedures with literal arguments can project declarations and edit their invocation parameters. Arbitrary preprocessor evaluation, loops/conditions inside procedures, custom sprites, external includes and remote resources are not executed. Known C4/ArchiMate includes select local native notation. Source styles are preserved, but full PlantUML styling is not reproduced. Engine utilities such as `listopeniconic`, `listsprite` and `stdlib` remain source-only.

## Starting from an empty diagram

**New diagram** opens the gallery with two ways to start: **Example** inserts the family's sample, **Blank** inserts only its `@start…` / `@end…` markers (plus the library include for C4 and ArchiMate). Families that are edited inside their sample, such as JSON, YAML, Salt or charts, always start from their example.

The nine UML families share `@startuml` and are told apart by content, so an empty block does not say what it is. The canvas asks, and that choice selects the palette, the notation and the syntax of what you add. It applies only while the source leaves the question open: once the block contains something that belongs to one family (a `participant`, a `state`, an activity action, a class), the source decides, exactly as it does for PlantUML. While it is open, **Diagram type** in the outline changes it. The choice is editor state; it is not written to the `.puml` file.

New elements use their name as the alias where it is an identifier (`class Invoice`), and a readable alias derived from it otherwise (`class "Line item" as LineItem`).

State machines add their initial and final symbols to the selected state with **initial** / **final** in the palette, or from the state's context menu. Activity diagrams add **start** and **stop** from the palette.

## Copying, connecting and reshaping

Copy, cut, paste and duplicate (Ctrl/Cmd+C, X, V, D) work on the selection in class, object, use case, component, deployment, state and entity diagrams. A selection is its elements, everything inside selected containers, and the relationships whose two ends are both selected. A copy keeps its display name and gets a free alias (`class Order` becomes `class "Order" as Order2`); a paste is one source edit at the end of the diagram. The clipboard belongs to one editor tab and pastes into any diagram of the same type in that file. Families whose meaning depends on source order, such as sequence and activity diagrams, do not offer it.

Dragging a connection onto empty canvas offers the element kinds that can be added and connected in one step, then asks for a name. Releasing on an element's body connects to it. A selected relationship shows a grip at each end: drag one to another element to re-attach that end. Only the endpoint token changes in the source, and the edit is refused when it would create or drop an element as a side effect. Structure-derived and macro-based families (activity, C4, ArchiMate, DOT) do not offer re-attaching.

In the freely arranged families a selected relationship also shows a grip in the middle of each segment. Drag it to add a bend, drag a bend to move it, double-click a bend to remove it. Bends are placement, not source: they are saved in the layout file, undone like moves, and removed by **Re-layout**. Bending a relationship pins both of its ends where they are shown. Bends move along when both ends are dragged together and stay put when only one end moves. When the relationships between two elements change (one is deleted, re-attached, or an end is renamed), the bends between those two elements are dropped instead of passing to a neighbouring relationship. This follows edits made on the canvas; after editing parallel relationships in the text, check their bends or use **Re-layout**.

**Properties…** in an element's context menu sets or clears its stereotype and background colour on the declaration line.

## Moving between containers

Membership is where a declaration is written. Dropping an element on a different package, rectangle, node or composite state writes its declaration, with its body and the comments above it, into that container. While you drag, the target is outlined and a hint says what releasing will do. A container still follows a child that is dragged inside it; once the child is clearly outside, the container lets go and releasing moves the declaration to the top level, above its former container so that nothing refers to a later declaration. **Move to…** in the context menu lists the same targets. PlantUML creates an element where it is first mentioned, so a move that would write the declaration below a relationship or member line naming it is refused: move that line below the container first, or edit the source. Elements that exist only as the end of a relationship, namespaces, and states inside concurrent regions cannot be moved this way.

## Export

**Export image** in the toolbar, and the commands **Aliot UML: Export Diagram as SVG…** / **PNG…**, save the whole current diagram at natural size with a margin, without selection or editing handles, on the theme background, a fixed light background, or transparent. PNG is drawn at twice the size. The SVG references nothing outside itself; it holds HTML in a `foreignObject`, which web browsers display and most vector editors and office suites do not, so use PNG there. Fonts are not embedded: a reader without the editor's font sees their system's sans-serif.

## Deleting

Delete removes everything selected in one edit, with the relationships and member statements that referred to it. A container goes with its contents. In activity and SDL diagrams a decision, loop or fork is removed with its branches, from any of its symbols; one `elseif` alternative is removed alone. Flow lines there follow the structure and go with the elements they join. Deleting a sequence frame dissolves the frame and keeps its messages. Elements the editor only generates, such as a schedule axis, are skipped.

## Navigation and placement

| Action | Gesture |
| --- | --- |
| Rename | Double-click the name, or select and press F2 |
| Edit members or diagram-specific properties | Double-click the compartment or shape content |
| Add element | Use the outline palette, or right-click empty canvas to place it there |
| Select several | Shift/Ctrl/Cmd-click, drag a marquee, or Ctrl/Cmd+A; Escape clears |
| Delete | Delete or Backspace, the toolbar button, or the context menu; a whole selection is one undo step |
| Align / distribute | Select two or more elements; use the arrange buttons that appear in the toolbar |
| Snap | Dragged elements snap to others' edges and centres; hold Alt to place freely once, or switch **Snap while dragging** off in the toolbar |
| Find | Ctrl/Cmd+F filters the outline; Enter selects the first match |
| Shortcut reference | `?` or the keyboard button in the toolbar |
| Add child | Right-click a container, tree node or data collection |
| Connect elements | Drag between connection handles |
| Edit relationship | Double-click connector or label |
| Move | Drag an element or a selection; sequence participants move horizontally |
| Reorder a sequence message | Drag its line or label vertically, or use Up/Down on its focused label |
| Move / resize a sequence divider | Drag its label; select it and drag the left/right resize handle |
| Select-mode pan | Wheel, Shift+wheel horizontally, or middle-button drag |
| Select-mode zoom | Ctrl/Cmd+wheel |
| Hand tool | H; drag pans, wheel zooms |
| Temporary Hand / Select / Fit | Hold Space / V / F |

Connections in structured activities, trees, networks and other derived diagrams follow source structure. The editor disables arbitrary connections for these families. Containers move with their children. Gantt and chronology dragging changes source dates. Other manual positions are saved in the diagram's layout file. Only what you move is pinned; everything else stays with the automatic layout and is kept clear of the pinned elements. A container is always drawn around its contents. In a diagram that is mostly arranged by hand, an element added from the palette takes a free place beside the arrangement.

Sequence connections use row-specific lifeline handles and insert source at the chosen row. Message and divider vertical drags reorder source events, retaining directly attached activation directives. Else dividers remain inside their fragment. Divider horizontal positions and widths are saved in the layout file and take part in the shared undo/redo history.

Activity layout follows the control flow: centered action chains, balanced branches and merges, parallel fork lanes and outer loop paths. Node dimensions follow their labels. Pan, zoom and fit preserve automatic layout; only deliberate placement and dragging create manual overrides. **Re-layout** clears those overrides and arranges the current source again, including files positioned with an older extension version.

Graph layouts follow source directions, inheritance and relationships inside nested groups. A relationship that spans several ranks is routed through its own lane beside the boxes in between, also when it enters or leaves a package; the bends are dropped as soon as one of its ends is moved by hand. Each rank is ordered to minimise crossings before positions are assigned. Cycles are cut at their feedback edge, relationships from outside a container decide which of its children face that side, and independent groups wrap into rows. Mind maps honor left/right branches, WBS uses compact branch stacks, and sequence columns adapt to participant names and messages. JSON/YAML objects and arrays use editable tables; Gantt schedules use compact rows on a shared calendar grid.

Ordinary connectors use straight lines by default. Set `skinparam linetype ortho` for sharp right-angle routes, `polyline` for straight segments, or `spline`/`splines` for curves. Activity branches, loops and schedule dependencies retain their structured tracks, with sharp corners unless curves are requested; sequence messages stay horizontal. Inline dashed, dotted, plain and bold arrow settings are applied. Only directives in the current source are interpreted; included files and arbitrary preprocessing are not evaluated. Existing manual placements remain until **Re-layout** is used.

## Development and previews

```sh
npm ci
npm run check
npm run preview
```

Press F5 to launch the extension development host. The default browser preview at `http://127.0.0.1:4173` displays the 33-diagram showcase and keeps edits in memory. Use `?example=sequence` to show a single template, or `?empty=1` for the gallery.

For an actual file-backed browser preview:

```sh
npm run preview -- --model examples/all-native.puml
# Or a diagram with saved placements (order-model.puml.layout.json):
npm run preview -- --model examples/order-model.puml
```

With `--model`, external file changes update the canvas, diagram edits are written to the specified file, and placements to its layout file. It preserves unrelated blocks, rejects stale edits, and appends new diagrams. Source and placement share one undo history, which is cleared when an external editor changes either file. The VS Code extension combines its placement history with native text-document undo and saves the source only through VS Code.

```sh
npx playwright install chromium
npm run test:web
npm run test:native
npm run test:native:gestures
npm run test:corpus
npm run test:corpus -- --examples /path/to/plantuml-examples/doc
node scripts/compare-layouts.mjs --examples /path/to/plantuml-examples/doc --phase updated
npm run package
```

The gesture test opens the Order example through the VS Code Explorer in a disposable workspace. It checks palette placement, movement, a handle-to-body link, rejection of an invalid drop, undo, redo, save and reopen. It downloads VS Code 1.104.3 by default. Set `VSCODE_EXECUTABLE_PATH` to reuse that binary and `UML_SCREENSHOTS` to choose the capture folder. On headless Linux, run it under Xvfb.

Corpus checks report native syntax coverage; they do not invoke an external renderer. The supplied examples currently contain 37 diagram-bearing files that parse natively, three engine utility listings and one shared style file. The report lists each input and its diagnostics. Browser tests create, rename, move, add and remove elements for every starter family, with separate real-file synchronization tests. These checks do not establish exhaustive PlantUML grammar compatibility.

The visual comparison command builds a local gallery from the example repository's reference PNGs and actual native editor screenshots. The file-by-file review and remaining visual differences are in `docs/plantuml-layout-comparison.md`; the generated gallery is `.cache/layout-comparison/index.html`.

See `CONTRIBUTING.md` for architecture and `THIRD_PARTY_NOTICES.md` for dependency licensing. No SWAML source or private Aliot packages are used. Desktop and remote VS Code hosts are supported; a browser extension bundle for vscode.dev is not yet provided.
