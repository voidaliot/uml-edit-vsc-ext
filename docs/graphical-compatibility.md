# Graphical editing compatibility

The palette creates PlantUML constructs. A class has an independent position, a sequence message has a row and two lifelines, and a JSON property has an owner. The table describes the source construct created by each family’s tools, what determines its placement, and which relationships have a source writer. In the **Existing source** column, some constructs have an inline editor and others require the source panel.

Manual positions use the companion layout file. Moving a shape visually does not, by itself, reorder source statements or change ownership. The existing **Move to…** command and container drag in declaration diagrams can move a declaration into another block. They check namespace, region, cycle and first-reference constraints. See [native editing](native-editing.md) and the [layout file format](layout-file-format.md).

## UML and hierarchical diagrams

| Family | Creation and placement | Connections | Existing source |
| --- | --- | --- | --- |
| Class | Class, abstract class, interface, enum, annotation, package, note. Classifiers have attribute and operation compartments. A package opens a brace block for nested declarations. | Associations, directions, generalization, realization, dependency, composition and aggregation. Multiplicities belong to the relationship ends. | Generic labels, stereotypes, colors, member visibility and separate member statements, packages and namespaces. A procedure projection can edit literal invocation arguments. |
| Object | Object instance with value compartment, note. Instances can belong to an existing group. | Association/link, directed link, composition and aggregation. | Aliases, values, stereotypes, nested declarations and links. |
| Sequence | Participant, actor, boundary, control, entity, database, collections, queue. Lifelines have a horizontal position. Notes attach to participants. Named alt, loop, opt and divider entries create sequence events. | Message, reply, asynchronous message and asynchronous reply, including self-messages. A lifeline handle identifies the source row. Vertical message moves change source order. | Par, break, critical, group and ref frames, else divisions, delays, note sides/spans, activation bars, destruction and numbering. Source retains participant boxes and advanced directives. |
| Use case | Actor, use case, rectangle, note. Ovals and actors can be grouped inside a boundary. | Directed and undirected associations, generalization and dashed dependencies. Include/extend semantics need their labels. | Shorthand actors and use cases, named boundaries and aliases. |
| Component | Component, interface, database, package, note. Component interfaces may use a lollipop symbol. | Connection, uses and dependency. | Shorthand components, component groups and nested boundaries. Dedicated port syntax requires source. |
| Deployment | Node, artifact, database, cloud, component, queue, folder, file, storage, stack, agent, person, process, hexagon, circle, note. | Link, directed connection and dependency. | Nested structural nodes, containers, stereotypes and deployment declarations. |
| State | State and note. Initial and final are transitions attached to a state. Their symbols belong to the containing region. | State transition, optional label or guard. The initial symbol starts a transition and the final symbol ends one. | State descriptions, composite states, scoped pseudostates and concurrent region separators. Edit region structure in source. |
| Activity, modern | Action, decision, while, repeat, fork, partition, start and stop. A control tool inserts a balanced structure, including its branch, join or merge as appropriate. | Source order and branch structure generate the flow. A freehand edge would not specify an if branch, loop exit or join. | Elseif, switch/case, split, backward actions, partitions/groups, swimlanes, notes, kill, detach and break. |
| Activity, legacy | Action, decision, synchronization bar (fork/join), attached note. The source uses legacy arrow-chain syntax. | Directional and labeled arrows between referenceable actions, bars and endpoints. Generated decisions and notes have no stable endpoint reference. A start has outgoing links and an end has incoming links. | Aliased and repeated actions, explicit arrows, decisions, labels, start/end symbols and bar references. Ambiguous branch rewrites require source. |
| SDL | Input, output, procedure, task, save, load, continuous action and decision. Each SDL action uses its stereotype and control shape. | Structured activity flow. | Modern activity constructs and SDL action terminators/stereotypes. |
| Entity relationship | Entity with field/key compartment, note. | Crow’s-foot one-to-many, many-to-one, one-to-one and many-to-many, plus plain links. | Key markers, fields, groups, aliases, end multiplicities and relationship labels. |
| Mind map | Idea. The first idea is a root. Add a child to its parent, or use the default root. | Parent/child edges follow hierarchy depth. | Single-line nodes with star or signed depth markers and side information. |
| Work breakdown | Task, added as a root or a child of a task. | Parent/child edges follow hierarchy depth. | Single-line task hierarchies. Arbitrary cross-links and multiline nodes have no graphical writer. |

The common declaration lexer also reads the grouping and presentation keywords `namespace`, `frame`, `card` and `label`, and the `action` declaration. The lexer accepts several UML declaration keywords in more than one family. The active family comes from block syntax and content. Arbitrarily inserting a keyword from another family can change the meaning of the whole block.

Plain relationship lines can carry direction hints, colors, routing styles, multiplicities and labels. The generic writer recognizes the tokens below. The graphical controls offer the subset relevant to the active family. A styled source token can carry more information than any preset.

```text
Directed and undirected    -->   ->   <--   <-   --   <->   <-->
Dependency and dotted      ..    ..>  <..
Generalization             <|--  --|>
Realization                <|..  ..|>
Composition, aggregation   *--   --*  o--  --o
Sequence                   ->>   -->>
Crow's foot                ||--o{   }o--||   ||--||   }o--o{
```

## Time, structured data and expressions

| Family | Creation and placement | Connections | Existing source |
| --- | --- | --- | --- |
| Timing | Robust, concise, binary, analog, clock and rectangle signals. A signal can change lanes vertically. Its horizontal coordinates come from time. | Timestamped messages and constraints use source. | Axis, ticks, signal states, transitions, period and event properties. Waveforms and message overlay are generated. |
| Gantt | Task or milestone. A new item receives a schedule date. Dragging an existing bar horizontally edits its date. | Finish-to-start scheduling dependency between different items, with an optional signed offset in days. Reject cycles and a second scheduling predecessor. | Dependencies, milestones, duration, completion, resources, closed weekdays and calendar annotations. |
| Chronology | Event on a dated timeline. Horizontal movement changes the timestamp. | Timeline order follows dates. | Event dates, times and generated axis. |
| JSON | Value, object or array beneath an object or array. Object insertion needs a unique key, array insertion appends an item. Scalar rows stay in their parent table. | Nesting supplies the links. | Strings, numbers, booleans, null, keys, arrays and objects. Edit scalar values in their compartments. |
| YAML | Value, mapping or sequence inside a mapping or sequence. Scalar rows stay in their parent table. | Nesting and aliases come from source. | Block and flow collections, aliases, scalar types and multiline values. |
| Salt | Label, button, input, select, checkbox, radio button and separator. Inserting a control adds a row to a panel. | Panel and row structure determine the grid. | Nested panels, adjacent cells, control values and choice state. |
| EBNF | Named rule with an editable expression. The name must be a unique identifier. | Railroad paths follow the expression. | Rule references, terminals, alternatives, sequences, grouping, optional/repeated terms. |
| Regular expression | Literal token appended to the current expression. Metacharacters in a literal are escaped. | Railroad paths follow the expression. | Character classes, choices, groups and quantifiers. Edit the expression to change syntax. |
| AsciiMath | Expression in a formula. Adding to an existing formula appends a term with a plus sign. | Mathematical structure follows the expression. | Native rendering of the supported AsciiMath translation through KaTeX. |
| LaTeX | Expression in a formula. Adding to an existing formula appends a term with a plus sign. | Mathematical structure follows the expression. | KaTeX-supported TeX math rendered as MathML. |
| Chart | Bar, line, area or scatter series. A series has its own value editor and supplies data to the common plot. | Coordinates, axes and series values determine the drawing. | Axis ranges/categories, colors, labels, legends and plot annotations. |
| Files | File or folder at a relative path inside the directory tree. A new path may introduce ancestor directories. | Directory membership supplies the edges. | File/folder paths and attached notes. Root and path segment rules apply. |

## Architecture and other native families

| Family | Creation and placement | Connections | Existing source |
| --- | --- | --- | --- |
| C4 | Person, system, container, component, database and system boundary. A boundary can own declarations in its brace block. | A C4 relationship macro carries aliases and a description. | C4 person/system/container/component variants, external and database/queue notation, deployment nodes, nested boundaries, directional and bidirectional relationship macros. |
| ArchiMate | Business actor, business process, application service, technology node and grouping. | An association uses an ArchiMate relationship macro. Existing specialized relationship macros keep their type. | Business, application, technology, physical, motivation, strategy and implementation elements, junctions, groups and direct ArchiMate declarations. |
| Network | Network bus and devices, including a database. A device needs a network block for its declaration. | A bus/device connection adds network membership with an optional address. A device/device link uses the peer operator. | Addresses, groups, device descriptions, shapes and devices shared across buses. |
| Chen ER | Entity rectangle, relationship diamond and attribute ellipse. An attribute belongs to an entity or relationship with an attribute body. | Entity/relationship cardinalities such as 1, N or (0,N). Attribute ownership is written inside its owner. | Nested attributes, keys and other attribute stereotypes, and cardinality lines. |
| DOT | Box, ellipse or diamond node. Graph and subgraph scope are part of the source. | Directed graph uses an arrow, undirected graph a line. Individual segments of a source chain require splitting the chain before editing. | Explicit/implicit nodes, attributes/defaults, clusters, edge chains and port-qualified endpoints. |
| Ditaa | Box, document or database. Insertion writes an ASCII box. Its source geometry determines adjacency. | ASCII connector paths generate links. | Box corners, markers, labels and ASCII connectors. A rename must fit the source box. |
| Board | Column or card. Cards have a column or card parent. A default column can start an empty board. | Plus-sign depth defines nesting. | Ordered columns, cards and nested cards. |
| Git history | Commit with a unique hash and a subject, inserted at the head of the source history. | ASCII history lanes supply parent links. | Commit subjects, refs, branching and merging history. |
| JCCKit | Curve in the chart’s indexed series list, with x/y samples. A curve shares the existing plot. | Coordinates produce plotted lines. | Axis labels, title and named series data. |

For an element with no independent geometry, use its owner, source row, time or expression to control its meaning. Rendering a format or recognizing a source token does not imply a reversible graphical edit for every part of it. The source panel provides access to annotations and structures without a dedicated creation operation.
