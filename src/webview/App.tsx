import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReactFlow, Background, BackgroundVariant, MiniMap, applyNodeChanges, applyEdgeChanges, ConnectionMode, SelectionMode, useReactFlow, useNodesInitialized, type NodeTypes, type EdgeTypes, type Connection, type Viewport, type NodeChange } from '@xyflow/react';
import type { FinalConnectionState } from '@xyflow/react';
import { Magnet, ClipboardPaste, Copy, CopyPlus, Keyboard, Scissors, SlidersHorizontal, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, ArrowLeftRight, Check, Code2, Download, FilePlus2, FolderOpen, Hand, Map as MapIcon, ListTree, Maximize, Minus, MousePointer2, Plus, Redo2, RefreshCw, Shapes, SquareArrowOutUpRight, Trash2, Undo2, X } from 'lucide-react';
import { parseDocument, umlFamilies } from '../core/parser';
import { applyDiagramEdit } from '../core/edits';
import { layoutDiagram } from '../core/layout';
import { nativeTemplates, unsupportedTemplates, getTemplate, supportsBlank, unnamedKinds } from '../core/templates';
import type { DiagramBlock, DiagramEdit, DiagramElement, DiagramKind, DiagramRelation, ElementPlacement, HostMessage, LineType, Point } from '../shared/protocol';
import { send, subscribe, isStandalone, isFilePreview, openLocalFile, downloadSource, loadViewState, saveViewState } from './bridge';
import { UmlNodeView, type UmlNode } from './nodes';
import { EdgeMarkers, UmlEdgeView, type UmlEdge } from './edges';
import { alignBoxes, clearOfPinned, containerBounds, freeformKinds, freeSpot, type Alignment, type Box } from './arrange';
import { ExportMenu } from './ExportMenu';
import { clipboardBlocker, copyFragment, declarationBlocker, pasteInsertionLine } from '../core/clipboard';
import { captureClip, drawnBox, filterOutline, pastePoints, type Clip, type PendingPaste } from './clipboard';
import { PropertiesForm, ShortcutsPopover, paletteLabel } from './panels';
import { keyLabel } from './shortcuts';
import { DragOverlay, MoveToMenu, dropFeedback, followDrag, groupPlacements, menuPlacement, nodeBox, snapDrag, startSession, usePointer, type DragFeedback, type DragSession } from './dragAssist';
import { QuickConnect, connectableKinds, connectionDrop, type QuickAdd } from './QuickConnect';
import { canReconnect, interactiveEdges, prepareGraphPorts, relationHandles } from './connections';
import { relationBendKeys, shiftBends, staleBendKeys } from '../core/layout-file';
import { architectureRelations } from '../core/families/architecture-tools';
import { positionSequenceReferences } from '../core/sequence-layout';
import { matchCreation, remapPlacements } from './creation';
import { ShapePalette } from './ShapePalette';
import { Stencil } from './Stencil';
import { endpoint, linkProblem, placementOwner, supportsLinks } from '../core/authoring';
import { Cable } from 'lucide-react';
import { reconnectRadius } from './edges';

type FlowNode = UmlNode;
type DocumentState = Extract<HostMessage, { type: 'document' }>;
type ContextMenu = { x: number; y: number; point: Point; element?: DiagramElement; relation?: DiagramRelation };
type ElementDraft = { kind: string; name: string; point?: Point; version: number; diagramId: string; parentId?: string };
type RelationDraft = { source: string; target: string; arrow: string; label: string; relationId?: string; version: number; diagramId: string; sequenceRow?: number };
const nodeTypes = { uml: UmlNodeView } satisfies NodeTypes;
const edgeTypes = { uml: UmlEdgeView } satisfies EdgeTypes;
const structuralArrows = [['-->', 'Directed association'], ['--', 'Association'], ['..>', 'Dependency'], ['<|--', 'Inheritance'], ['<|..', 'Realization'], ['*--', 'Composition'], ['o--', 'Aggregation']];
/** Each family offers the connectors that mean something in its notation. */
const arrowTypes: Partial<Record<DiagramKind, string[][]>> = {
  sequence: [['->', 'Message'], ['-->', 'Reply'], ['->>', 'Asynchronous message'], ['-->>', 'Asynchronous reply']],
  state: [['-->', 'Transition'], ['->', 'Transition, same row']],
  usecase: [['-->', 'Association'], ['--', 'Association, undirected'], ['..>', 'Include / extend'], ['<|--', 'Generalization']],
  component: [['-->', 'Uses'], ['--', 'Connection'], ['..>', 'Dependency']],
  deployment: [['-->', 'Connection'], ['--', 'Link'], ['..>', 'Dependency']],
  object: [['-->', 'Link'], ['--', 'Association'], ['*--', 'Composition'], ['o--', 'Aggregation']],
  entity: [['||--o{', 'One to many'], ['}o--||', 'Many to one'], ['||--||', 'One to one'], ['}o--o{', 'Many to many'], ['--', 'Plain link']],
};
function relationTools(block: DiagramBlock, source?: string, target?: string) {
  switch (block.kind) {
    case 'network': return [['--', block.elements.some(e => (e.id === source || e.id === target) && e.kind === 'network-bus') ? 'Bus membership' : 'Peer link']];
    case 'chen': return [['--', 'Cardinality']];
    case 'c4': case 'archimate': return architectureRelations[block.kind]!;
    case 'dot': return block.meta?.dotDirected === false ? [['--', 'Undirected edge']] : [['->', 'Directed edge']];
    case 'gantt': return [['-->', 'Scheduling dependency']];
    case 'activity': return [['-->', 'Flow'], ['-left->', 'Flow left'], ['-right->', 'Flow right'], ['-up->', 'Flow up'], ['-down->', 'Flow down']];
    default: return arrowTypes[block.kind] ?? structuralArrows;
  }
}
const title = (kind: string) => kind.replace(/^sdl-/, '').replace(/(^|[-_\s])(\w)/g, (_, separator: string, letter: string) => `${separator ? ' ' : ''}${letter.toUpperCase()}`);

function ToolButton({ title, label, children, onClick, active, disabled, className = '' }: { title: string; label?: string; children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean; className?: string }) {
  return <button className={`tool-button ${active ? 'active' : ''} ${className}`} title={title} aria-label={label ?? title} aria-pressed={active} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function App() {
  const [documentState, setDocumentState] = useState<DocumentState>();
  const [activeId, setActiveId] = useState('diagram-1');
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [edges, setEdges] = useState<UmlEdge[]>([]);
  const [tool, setTool] = useState<'select' | 'hand'>('select');
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [showOutline, setShowOutline] = useState(true);
  // Size the editor itself, not the physical device. A narrow VS Code split and a phone share this path.
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 640px)').matches);
  const [sheet, setSheet] = useState<'shapes' | 'outline'>();
  const [placement, setPlacement] = useState<{ kind: string; diagramId: string; version: number }>();
  const sheetTrigger = useRef<HTMLButtonElement>(null);
  const sheetShapes = useRef<HTMLButtonElement>(null);
  const closeSheet = () => { setSheet(undefined); sheetTrigger.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    const media = matchMedia('(max-width: 640px)');
    const resize = () => { setCompact(media.matches); setSheet(undefined); setPlacement(undefined); };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  const [showMinimap, setShowMinimap] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [gallerySearch, setGallerySearch] = useState('');
  const [menu, setMenu] = useState<ContextMenu>();
  const [elementDraft, setElementDraft] = useState<ElementDraft>();
  const [linking, setLinking] = useState<string>();
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const [relationDraft, setRelationDraft] = useState<RelationDraft>();
  const [quickAdd, setQuickAdd] = useState<QuickAdd>();
  /** Hand-placed relationship bends per diagram, as the layout last read or as this panel just shaped them. */
  const [bends, setBends] = useState<Record<string, Record<string, Point[]>>>({});
  const [selectedId, setSelectedId] = useState<string>();
  const [kinds, setKinds] = useState<Record<string, DiagramKind>>(() => loadViewState().kinds ?? {});
  const [blankStart, setBlankStart] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceRequested, setSourceRequested] = useState(false);
  const [sourceDraft, setSourceDraft] = useState('');
  const [sourceBase, setSourceBase] = useState('');
  const [sourceVersion, setSourceVersion] = useState(0);
  const [sourceDiagram, setSourceDiagram] = useState('');
  const [error, setError] = useState('');
  const [applyingEdit, setApplyingEdit] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const canvas = useRef<HTMLDivElement>(null);
  const relayoutFit = useRef<DiagramBlock | undefined>(undefined);
  const docRef = useRef(documentState);
  docRef.current = documentState;
  const positions = useRef<Record<string, Record<string, ElementPlacement>>>({});
  const dragStart = useRef<{ diagramId: string; version: number; positions: Record<string, Point> } | undefined>(undefined);
  const keyboardPlacement = useRef<{ diagramId: string; version: number; positions: Record<string, Point> } | undefined>(undefined);
  const dragSession = useRef<DragSession | undefined>(undefined);
  /** Places to save once a container move has produced this source. */
  const followPlacement = useRef<{ diagramId: string; source: string; positions: Record<string, Point> } | undefined>(undefined);
  const [dragFeedback, setDragFeedback] = useState<DragFeedback>();
  const pointer = usePointer();
  // Alt also skips snapping for one drag, but on Windows and Linux a lone Alt can reach the menu bar; the toolbar switch always works.
  const [snap, setSnap] = useState(() => loadViewState().snap !== false);
  const pendingPlacement = useRef<{ diagramId: string; before: DiagramBlock; point?: Point; expectedSource?: string; name?: string } | undefined>(undefined);
  const reveal = useRef<string | undefined>(undefined);
  const reconnecting = useRef<{ id: string; end: 'source' | 'target' } | undefined>(undefined);
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;
  const pendingEdit = useRef<{ expectedSource: string; version: number; resolve: (applied: boolean) => void; timer: number } | undefined>(undefined);
  const lastScene = useRef('');
  const clip = useRef<Clip | undefined>(undefined);
  const pendingPaste = useRef<PendingPaste | undefined>(undefined);
  const pastedIds = useRef<string[] | undefined>(undefined);
  const clipboardKeys = useRef({ at: 0, actions: {} as Record<'copy' | 'cut' | 'paste' | 'duplicate', () => void> });
  const filterInput = useRef<HTMLInputElement>(null);
  const [outlineFilter, setOutlineFilter] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [propertiesDraft, setPropertiesDraft] = useState<{ element: DiagramElement; version: number; diagramId: string }>();
  const flow = useReactFlow<FlowNode, UmlEdge>();
  const nodesInitialized = useNodesInitialized();
  const parsed = useMemo(() => parseDocument(documentState?.source ?? '', { kinds }), [documentState?.source, kinds]);
  const chooseKind = useCallback((diagramId: string, kind: DiagramKind) => setKinds(previous => { const next = { ...previous, [diagramId]: kind }; saveViewState({ kinds: next }); return next; }), []);
  const diagram = parsed.diagrams.find(block => block.id === activeId) ?? parsed.diagrams[0];
  const elementIndex = useMemo(() => new Map(diagram?.elements.map(item => [item.id, item])), [diagram]);
  const native = Boolean(diagram?.graphical);
  const derivedRelations = Boolean(diagram && !supportsLinks(diagram));
  const hand = tool === 'hand' || spaceHeld;
  const shownNodes = useMemo(() => hand ? nodes.map(node => ({ ...node, connectable: false, draggable: false, selectable: false })) : nodes, [nodes, hand]);
  const palette = diagram?.meta?.legacy ? ['activity', 'decision', 'fork', 'join', 'note'] : diagram ? [...getTemplate(diagram.kind)?.palette ?? [], ...(diagram.kind === 'state' ? ['initial', 'final'] : [])] : [];
  // An empty UML block does not say what it is going to be; ask instead of assuming a class diagram.
  const undecided = Boolean(diagram && native && diagram.meta?.openKind && !diagram.elements.length && !kinds[diagram.id]);
  const freeform = Boolean(diagram && freeformKinds.has(diagram.kind));
  const selectedNodes = useMemo(() => nodes.filter(node => node.selected).map(node => node.id), [nodes]);
  const selectedEdges = useMemo(() => edges.filter(edge => edge.selected).map(edge => edge.id), [edges]);
  // React Flow's selection decides what an action applies to. The remembered id only stands in when
  // nothing is selected on the canvas (an outline pick before it renders), or it would bring back an
  // element just deselected with Shift-click.
  const acting = useMemo(() => selectedNodes.length + selectedEdges.length ? [...selectedNodes, ...selectedEdges] : selectedId ? [selectedId] : [], [selectedNodes, selectedEdges, selectedId]);
  const selectionCount = acting.length;

  useEffect(() => {
    const unsubscribe = subscribe(message => {
      if (message.type === 'document') {
        positions.current = Object.fromEntries(Object.entries(message.layouts).map(([id, layout]) => [id, Object.assign(Object.create(null), layout.positions)]));
        setBends(Object.fromEntries(Object.entries(message.layouts).flatMap(([id, layout]) => layout.bends ? [[id, layout.bends]] : [])));
        docRef.current = message;
        if (message.kinds) setKinds(previous => { const next = { ...message.kinds, ...previous }; saveViewState({ kinds: next }); return next; });
        setDocumentState(message); setBusy(null);
        const pending = pendingEdit.current;
        if (pending && message.version > pending.version) {
          const applied = message.source === pending.expectedSource;
          if (!applied) setError('The document changed before this edit was applied. Your draft is preserved.');
          window.clearTimeout(pending.timer); pending.resolve(applied); pendingEdit.current = undefined;
        }
      }
      else if (message.type === 'documentOpened') {
        relayoutFit.current = undefined;
        if (pendingEdit.current) { window.clearTimeout(pendingEdit.current.timer); pendingEdit.current.resolve(false); pendingEdit.current = undefined; }
        lastScene.current = ''; pendingPlacement.current = undefined; dragStart.current = undefined; keyboardPlacement.current = undefined; reveal.current = undefined;
        setKinds({}); saveViewState({ kinds: {} });
        setNodes([]); setEdges([]); setActiveId('diagram-1'); setSelectedId(undefined); setMenu(undefined);
        setElementDraft(undefined); setRelationDraft(undefined); setSourceOpen(false); setSourceRequested(false); setSourceDraft(''); setSourceBase(''); setSourceDiagram('');
        setShowGallery(false); setError(''); setBusy(null); setApplyingEdit(false);
        setQuickAdd(undefined); reconnecting.current = undefined;
      }
      else if (message.type === 'showSource') setSourceRequested(true);
      else if (message.type === 'error') { setError(message.message); setBusy(null); if (pendingEdit.current) { window.clearTimeout(pendingEdit.current.timer); pendingEdit.current.resolve(false); pendingEdit.current = undefined; } }
      else if (message.type === 'connection') setBusy(message.connected ? null : 'Reconnecting to source file…');
    });
    send({ type: 'ready' });
    return unsubscribe;
  }, []);

  const commit = useCallback(async (edit: DiagramEdit, version?: number, diagramId?: string): Promise<boolean> => {
    const current = docRef.current;
    if (!current || !(diagramId ?? diagram?.id)) return false;
    if (pendingEdit.current) { setError('Another edit is still applying. Your draft is preserved; try again when it finishes.'); return false; }
    if (version !== undefined && version !== current.version) { setError('The document changed while you were editing. Your draft is preserved. Cancel and reopen the editor to review the current value.'); return false; }
    try {
      const kind = kindsRef.current[diagramId ?? diagram!.id];
      const expectedSource = applyDiagramEdit(current.source, diagramId ?? diagram!.id, edit, { kind });
      if (expectedSource === current.source) { pendingPlacement.current = undefined; return true; }
      if (pendingPlacement.current && (edit.type === 'addElement' || edit.type === 'addConnectedElement')) {
        pendingPlacement.current.expectedSource = expectedSource;
        pendingPlacement.current.name = edit.name;
      }
      setError(''); setApplyingEdit(true);
      const applied = await new Promise<boolean>(resolve => {
        const timer = window.setTimeout(() => { pendingEdit.current = undefined; setError('The editor has not confirmed this change. Your draft is preserved.'); resolve(false); }, 15000);
        pendingEdit.current = { expectedSource, version: current.version, resolve, timer };
        send({ type: 'edit', version: version ?? current.version, diagramId: diagramId ?? diagram!.id, edit, kind });
      });
      setApplyingEdit(false);
      if (applied) dropStaleBends(diagramId ?? diagram!.id, current.source, expectedSource);
      if (applied && edit.type === 'rename') {
        const id = diagramId ?? diagram!.id;
        const before = parseDocument(current.source, { kinds: kindsRef.current }).diagrams.find(block => block.id === id);
        const after = parseDocument(expectedSource, { kinds: kindsRef.current }).diagrams.find(block => block.id === id);
        const original = before?.elements.find(element => element.id === edit.elementId);
        const replacement = after?.elements.find(element => element.startLine === original?.startLine && element.kind === original.kind && element.name === edit.name);
        if (original && replacement && original.id !== replacement.id) {
          const previousPoints = Object.assign(Object.create(null), positions.current[id] ?? current.layouts[id]?.positions ?? {}) as Record<string, Point>;
          const point = Object.hasOwn(previousPoints, original.id) ? previousPoints[original.id] : undefined;
          if (point && !replacement.meta?.positionLocked && !replacement.meta?.moveEdit) {
            const basePositions = { ...previousPoints };
            previousPoints[replacement.id] = point;
            positions.current[id] = previousPoints;
            setNodes(previous => previous.map(node => node.type === 'uml' && node.data.diagramId === id && node.id === replacement.id ? { ...node, position: point } : node));
            send({ type: 'layout', linked: true, version: docRef.current?.version, basePositions, diagramId: id, layout: { ...current.layouts[id], positions: previousPoints } });
          }
        }
      }
      return applied;
    } catch (error) { setApplyingEdit(false); setError(error instanceof Error ? error.message : String(error)); return false; }
  }, [diagram?.id]);

  const editRelation = useCallback((relation: DiagramRelation) => {
    if (!diagram || !documentState) return;
    if (derivedRelations) {
      setSourceRequested(true); setMenu(undefined); return;
    }
    setRelationDraft({ ...relation, arrow: String(relation.meta?.macro ?? relation.arrow), label: diagram.kind === 'chen' ? relation.sourceMultiplicity ?? relation.label : relation.label, relationId: relation.id, version: documentState.version, diagramId: diagram.id });
    setMenu(undefined);
  }, [diagram?.id, documentState?.version, derivedRelations]);

  const selectEdge = useCallback((id: string, extend: boolean) => {
    setEdges(previous => previous.map(edge => edge.id === id ? { ...edge, selected: extend ? !edge.selected : true } : extend ? edge : { ...edge, selected: false }));
    if (!extend) setNodes(previous => previous.map(node => node.selected ? { ...node, selected: false } : node));
  }, []);

  const bendsRef = useRef(bends);
  bendsRef.current = bends;
  /** After an edit, bends must not pass to a neighbouring relationship that took over their identity. */
  const dropStaleBends = useCallback((id: string, before: string, after: string) => {
    const kept = bendsRef.current[id];
    if (!kept || !Object.keys(kept).length) return;
    const find = (text: string) => { const block = parseDocument(text, { kinds: kindsRef.current }).diagrams.find(item => item.id === id); return block && { source: text, relations: block.relations }; };
    const was = find(before);
    const stale = was ? staleBendKeys(Object.keys(kept), was, find(after)) : [];
    if (!stale.length) return;
    const next = Object.fromEntries(Object.entries(kept).filter(([key]) => !stale.includes(key))), placed = { ...positions.current[id] ?? docRef.current?.layouts[id]?.positions ?? {} };
    setBends(previous => ({ ...previous, [id]: next }));
    send({ type: 'layout', linked: true, version: docRef.current?.version, basePositions: placed, baseBends: kept, diagramId: id, layout: { positions: placed, bends: next } });
  }, []);

  const moveMessage = useCallback((relation: DiagramRelation, row: number, version: number, diagramId: string) => commit({ type: 'moveSequenceEvent', eventId: relation.id, row }, version, diagramId), [commit]);

  const resizeDivider = useCallback((id: string, placement: ElementPlacement, finished: boolean, version: number, diagramId: string) => {
    const current = docRef.current;
    if (!current || current.version !== version || diagram?.id !== diagramId) { setError('The diagram changed during the resize. Try again on the current divider.'); return; }
    setNodes(previous => previous.map(node => node.id === id ? { ...node, position: { x: placement.x, y: placement.y }, data: { ...node.data, element: { ...node.data.element, meta: { ...node.data.element.meta, width: placement.width, height: placement.height ?? 28 } } } } : node));
    if (!finished) return;
    const basePositions = { ...positions.current[diagramId] ?? {} };
    const next = { ...basePositions, [id]: placement };
    positions.current[diagramId] = next;
    send({ type: 'layout', version, basePositions, diagramId, layout: { ...current.layouts[diagramId], positions: next, viewport: flow.getViewport() } });
  }, [diagram?.id, flow]);

  useEffect(() => {
    if (!diagram || !documentState) { setNodes([]); setEdges([]); return; }
    if (!native) { setNodes([]); setEdges([]); return; }
    const automatic = layoutDiagram(diagram);
    const saved: Record<string, ElementPlacement> = Object.assign(Object.create(null), positions.current[diagram.id] ?? documentState.layouts[diagram.id]?.positions ?? {});
    const leaves = diagram.elements.filter(element => !element.meta?.container && element.meta?.editable !== false);
    const pinned = (element: DiagramElement) => !element.meta?.positionLocked && !element.meta?.moveEdit && Object.hasOwn(saved, element.id);
    // In a diagram that is mostly placed by hand, a new element takes a clear spot beside the
    // arrangement; the automatic layout would rank it into positions the others no longer hold.
    const arranged = freeformKinds.has(diagram.kind) && leaves.filter(pinned).length * 2 > leaves.length;
    const sized = (element: DiagramElement, point: Point): Box => ({ ...point, width: Number(element.meta?.width ?? 192), height: Number(element.meta?.height ?? 80) });
    const pending = pendingPlacement.current;
    const confirmed = pending?.diagramId === diagram.id && pending.expectedSource === documentState.source;
    const creation = confirmed ? matchCreation(pending.before, diagram) : undefined;
    const originalPlacements = creation ? { ...saved } : undefined;
    const remapped = creation && remapPlacements(creation.ids, saved);
    const additions = creation?.additions ?? [];
    const added = additions.find(element => element.name === pending?.name) ?? additions[0];
    if (confirmed) pendingPlacement.current = undefined;
    const spot = (element: DiagramElement, taken: Record<string, Point>) => {
      const placed = diagram.elements.filter(other => other.id !== element.id && !other.meta?.container && taken[other.id]).map(other => sized(other, taken[other.id]));
      const siblings = element.parentId ? diagram.elements.filter(other => other.id !== element.id && other.parentId === element.parentId && !other.meta?.container && taken[other.id]).map(other => sized(other, taken[other.id])) : [];
      if (element.parentId && !siblings.length) { const parent = taken[element.parentId]; if (parent) return { x: parent.x + 30, y: parent.y + 70 }; }
      return freeSpot(placed, siblings);
    };
    if (pending && added && originalPlacements) {
      const basePositions = originalPlacements;
      const movable = !added.meta?.positionLocked && !added.meta?.fixedPosition && !added.meta?.moveEdit;
      // A right-click names the place. From the palette an arranged diagram gets a clear spot;
      // an automatic one simply ranks the new element with the rest.
      const point = pending.point ?? (arranged && !added.meta?.container ? spot(added, { ...automatic, ...saved }) : undefined);
      if (movable && point) saved[added.id] = {
        x: added.meta?.lockX ? automatic[added.id]?.x ?? 0 : point.x,
        y: diagram.kind === 'sequence' ? automatic[added.id]?.y ?? 0 : point.y,
      };
      pendingPlacement.current = undefined; reveal.current = added.id;
      if (remapped || movable && point) send({ type: 'layout', linked: true, version: docRef.current?.version, basePositions, diagramId: diagram.id, layout: { ...documentState.layouts[diagram.id], positions: saved } });
    }
    const paste = pendingPaste.current;
    const copies = paste?.diagramId === diagram.id ? diagram.elements.filter(element => !paste.knownIds.has(element.id)) : [];
    if (paste && copies.length) {
      // Copies of hand-placed elements land beside them; the others are ranked with the rest.
      const basePositions = { ...saved };
      const placed = copies.filter(element => Object.hasOwn(paste.points, element.startLine - paste.insertLine) && !element.meta?.positionLocked && !element.meta?.moveEdit);
      for (const element of placed) saved[element.id] = paste.points[element.startLine - paste.insertLine];
      pendingPaste.current = undefined; pastedIds.current = copies.filter(element => element.meta?.editable !== false).map(element => element.id);
      if (placed.length) send({ type: 'layout', linked: true, version: docRef.current?.version, basePositions, diagramId: diagram.id, layout: { ...documentState.layouts[diagram.id], positions: saved } });
    }
    const follow = followPlacement.current;
    if (follow?.diagramId === diagram.id && follow.source === documentState.source) {
      // Saved against the edited source, after the move itself: undo takes the places back first.
      followPlacement.current = undefined;
      const basePositions = { ...saved };
      for (const [id, point] of Object.entries(follow.positions)) saved[id] = { ...saved[id], ...point };
      send({ type: 'layout', linked: true, version: documentState.version, basePositions, diagramId: diagram.id, layout: { ...documentState.layouts[diagram.id], positions: saved } });
    }
    positions.current[diagram.id] = saved;
    const display: Record<string, Point> = Object.create(null);
    for (const element of diagram.elements) {
      const remembered = pinned(element) ? saved[element.id] : undefined;
      if (element.kind === 'sequence-divider' && remembered?.width) element.meta = { ...element.meta, width: remembered.width, height: remembered.height ?? 28 };
      // Copy: saved and automatic points are shared with stored layouts and must not be adjusted in place.
      let point = { ...(remembered ?? (Object.hasOwn(automatic, element.id) ? automatic[element.id] : undefined) ?? { x: 0, y: 0 }) };
      if (element.meta?.tableRow && element.parentId && automatic[element.id] && automatic[element.parentId]) {
        const parent = Object.hasOwn(saved, element.parentId) ? saved[element.parentId] : automatic[element.parentId];
        point = { x: automatic[element.id].x + parent.x - automatic[element.parentId].x, y: automatic[element.id].y + parent.y - automatic[element.parentId].y };
      }
      if (element.meta?.lockX && automatic[element.id]) point.x = automatic[element.id].x;
      if (diagram.kind === 'sequence') point.y = automatic[element.id]?.y ?? 0;
      display[element.id] = point;
    }
    if (diagram.kind === 'sequence') positionSequenceReferences(diagram, display);
    // Elements that arrived without a place (typed in the source, say) must not land on the arrangement.
    if (arranged) {
      const taken: Record<string, Point> = Object.fromEntries(diagram.elements.filter(element => pinned(element) || element.meta?.container).map(element => [element.id, display[element.id]]));
      for (const element of leaves) if (!pinned(element)) taken[element.id] = display[element.id] = spot(element, taken);
    } else if (freeformKinds.has(diagram.kind)) {
      // A re-ranked element must never land on one that was placed by hand.
      const ranked = new Map(leaves.filter(element => !pinned(element)).map(element => [element.id, sized(element, display[element.id])]));
      for (const [id, point] of clearOfPinned(ranked, leaves.filter(pinned).map(element => sized(element, display[element.id])))) display[id] = point;
    }
    if (freeformKinds.has(diagram.kind)) {
      const holdsPinned = (id: string): boolean => diagram.elements.some(child => child.parentId === id && (child.meta?.container ? holdsPinned(child.id) : pinned(child) || arranged));
      for (const [id, bounds] of containerBounds(diagram.elements, id => { const element = diagram.elements.find(item => item.id === id); return element && display[id] ? sized(element, display[id]) : undefined; })) {
        if (!holdsPinned(id)) continue;
        const element = diagram.elements.find(item => item.id === id)!;
        element.meta = { ...element.meta, width: bounds.width, height: bounds.height };
        display[id] = { x: bounds.x, y: bounds.y };
      }
    }
    prepareGraphPorts(diagram, display);
    setNodes(previous => {
      const existing = new Map(previous.map(node => [node.id, node]));
      return diagram.elements.map(element => {
        const old = existing.get(element.id);
        return {
          id: element.id, ariaLabel: `${element.name || element.kind}, ${element.kind}`, type: 'uml', position: display[element.id], selected: reveal.current ? element.id === reveal.current : old?.selected,
          zIndex: element.meta?.container ? 0 : 1, draggable: element.meta?.editable !== false && element.meta?.fixedPosition !== true && element.meta?.positionLocked !== true, connectable: endpoint(diagram, element),
          selectable: element.kind !== 'timing-messages', style: element.kind === 'timing-messages' ? { pointerEvents: 'none' } : undefined,
          data: { element, diagramId: diagram.id, version: documentState.version, editRequest: old?.type === 'uml' ? old.data.editRequest : undefined,
            sequenceHeight: diagram.kind === 'sequence' && !element.kind.startsWith('sequence-') ? Number(diagram.meta?.sequenceHeight ?? 150 + Number(diagram.meta?.sequenceRows ?? diagram.relations.length) * 52) : undefined,
            onResizeDivider: resizeDivider,
            onRename: (id: string, name: string, version: number, diagramId: string) => commit({ type: 'rename', elementId: id, name }, version, diagramId),
            onMembers: (id: string, members: string[], version: number, diagramId: string) => commit({ type: 'members', elementId: id, members }, version, diagramId)
          }
        } satisfies UmlNode;
      });
    });
    // Links between the same two elements would stack their labels at one midpoint.
    const parallel = new Map<string, string[]>();
    for (const relation of diagram.relations) { const key = [relation.source, relation.target].sort().join('\0'); parallel.set(key, [...parallel.get(key) ?? [], relation.id]); }
    const labelSide = (relation: DiagramRelation): -1 | 0 | 1 => { const group = parallel.get([relation.source, relation.target].sort().join('\0'))!, index = group.indexOf(relation.id); return group.length < 2 || diagram.kind === 'sequence' ? 0 : index === 0 ? -1 : index === group.length - 1 ? 1 : 0; };
    setEdges(previous => diagram.relations.filter(relation => !/hidden/i.test(relation.arrow) && !relation.meta?.tableInternal).map((relation, index) => ({ id: relation.id, type: 'uml', source: relation.source, target: relation.target, selected: reveal.current ? false : previous.find(edge => edge.id === relation.id)?.selected, ...relationHandles(relation, diagram, display), data: { relation, lineType: diagram.meta?.lineType as LineType, labelSide: labelSide(relation), sequenceIndex: diagram.kind === 'sequence' ? Number(relation.meta?.row ?? index) : undefined, onEdit: editRelation, onSelect: selectEdge, onMoveSequence: diagram.kind === 'sequence' ? moveMessage : undefined, version: documentState.version, diagramId: diagram.id } }) satisfies UmlEdge));
  }, [diagram, native, documentState, commit, editRelation, moveMessage, resizeDivider, selectEdge]);

  useLayoutEffect(() => {
    if (!diagram || nodes.length === 0 || !nodesInitialized || nodes.some(node => node.data.diagramId !== diagram.id)) return;
    const scene = diagram.id;
    if (lastScene.current === scene) return;
    const stored = documentState?.layouts[diagram.id]?.viewport;
    // Fit as soon as React Flow has measured this scene. A delayed fit can move
    // a label between the two clicks that start an inline edit.
    lastScene.current = scene;
    if (stored && native) void flow.setViewport(stored);
    else void flow.fitView({ padding: 0.2, maxZoom: 1 });
  }, [nodesInitialized, nodes, diagram?.id, native]);

  useEffect(() => {
    const request = relayoutFit.current;
    if (!request) return;
    if (request !== diagram) { relayoutFit.current = undefined; return; }
    if (!nodesInitialized || !nodes.length || nodes.some(node => node.data.diagramId !== request.id)) return;
    // Fit the freshly applied, measured scene; no timer survives a diagram change.
    relayoutFit.current = undefined;
    void flow.fitView({ padding: 0.2, maxZoom: 1.2, duration: 220 });
  }, [nodesInitialized, nodes, diagram, flow]);

  useEffect(() => {
    const id = reveal.current;
    if (!id || !nodesInitialized || !canvas.current) return;
    const node = flow.getNode(id);
    // Deleted again before it was shown: nothing is left to reveal.
    if (!node) { if (!nodes.some(item => item.id === id)) reveal.current = undefined; return; }
    reveal.current = undefined; setSelectedId(id);
    // Bring a new element into view only when it landed outside the window.
    const rect = canvas.current.getBoundingClientRect(), view = flow.getViewport();
    const left = node.position.x * view.zoom + view.x, top = node.position.y * view.zoom + view.y;
    const right = left + (node.measured?.width ?? 192) * view.zoom, bottom = top + (node.measured?.height ?? 80) * view.zoom;
    if (left < 0 || top < 0 || right > rect.width || bottom > rect.height) void flow.fitView({ padding: 0.2, maxZoom: 1, duration: 220 });
  }, [nodesInitialized, nodes, flow]);

  const persistLayout = useCallback((viewport?: Viewport, movedIds: readonly string[] = [], movedBends?: Record<string, Point[]>) => {
    if (!diagram || !native) return;
    const currentNodes = flow.getNodes().filter(node => node.type === 'uml');
    const nextPositions: Record<string, ElementPlacement> = Object.assign(Object.create(null), positions.current[diagram.id] ?? docRef.current?.layouts[diagram.id]?.positions ?? {});
    const basePositions = { ...nextPositions };
    // Pan, zoom, and fit only save the viewport. Automatic coordinates must
    // remain free to reflow when source structure or layout rules change.
    for (const id of movedIds) {
      const node = currentNodes.find(node => node.id === id);
      if (node && !node.data.element.meta?.positionLocked && !node.data.element.meta?.moveEdit) nextPositions[id] = { ...nextPositions[id], ...node.position };
    }
    positions.current[diagram.id] = nextPositions;
    const displayedPositions = Object.fromEntries(currentNodes.map(node => [node.id, node.position]));
    prepareGraphPorts(diagram, displayedPositions);
    setNodes(previous => previous.map(node => ({ ...node, data: { ...node.data } })));
    setEdges(previous => previous.map(edge => ({ ...edge, ...relationHandles(edge.data!.relation, diagram, displayedPositions) })));
    if (movedBends) setBends(previous => ({ ...previous, [diagram.id]: movedBends }));
    // One message, so a drag and the bends it carried along are one undo step.
    send({ type: 'layout', version: docRef.current?.version, basePositions, diagramId: diagram.id, layout: { positions: nextPositions, viewport: viewport ?? flow.getViewport(), ...(movedBends ? { bends: movedBends } : {}) }, ...(movedBends ? { baseBends: bendsRef.current[diagram.id] ?? {} } : {}) });
  }, [diagram, native, flow]);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const onWheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest('input, textarea, select, .nowheel, .react-flow__minimap')) return;
      relayoutFit.current = undefined;
      if (diagram) lastScene.current = diagram.id;
      event.preventDefault(); event.stopPropagation();
      const current = flow.getViewport();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.clientHeight : 1;
      let next: Viewport;
      if (hand || event.ctrlKey || event.metaKey) {
        const z = Math.max(0.2, Math.min(3, current.zoom * Math.exp(-event.deltaY * scale * 0.002)));
        const rect = target.getBoundingClientRect();
        const x = event.clientX - rect.left, y = event.clientY - rect.top;
        next = { zoom: z, x: x - (x - current.x) * z / current.zoom, y: y - (y - current.y) * z / current.zoom };
      } else next = { ...current, x: current.x - (event.shiftKey ? event.deltaY : event.deltaX) * scale, y: current.y - (event.shiftKey ? 0 : event.deltaY) * scale };
      void flow.setViewport(next); setZoom(next.zoom);
    };
    target.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => target.removeEventListener('wheel', onWheel, true);
  }, [hand, flow, diagram?.id]);

  const requestRename = useCallback((id: string) => {
    setNodes(previous => previous.map(node => node.id === id && node.type === 'uml' ? { ...node, data: { ...node.data, editRequest: Date.now() } } : node));
    setMenu(undefined);
  }, []);

  const select = useCallback((ids: readonly string[]) => {
    setNodes(previous => previous.map(node => node.selected === ids.includes(node.id) ? node : { ...node, selected: ids.includes(node.id) }));
    setEdges(previous => previous.map(edge => edge.selected === ids.includes(edge.id) ? edge : { ...edge, selected: ids.includes(edge.id) }));
    setSelectedId(ids.length === 1 ? ids[0] : undefined);
  }, []);

  /** Everything selected goes in one edit, so one undo brings it all back. */
  const deleteSelection = useCallback(() => {
    if (!diagram || !native) return;
    const picked = new Set(acting);
    const elementIds = diagram.elements.filter(element => picked.has(element.id) && element.meta?.editable !== false).map(element => element.id);
    const relationIds = derivedRelations ? [] : diagram.relations.filter(relation => picked.has(relation.id)).map(relation => relation.id);
    setMenu(undefined);
    if (!elementIds.length && !relationIds.length) {
      if (derivedRelations && diagram.relations.some(relation => picked.has(relation.id))) setError('These connections follow the diagram structure. Delete the elements they join, or edit the PlantUML source.');
      return;
    }
    void commit(elementIds.length === 1 && !relationIds.length ? { type: 'deleteElement', elementId: elementIds[0] } : !elementIds.length && relationIds.length === 1 ? { type: 'deleteRelation', relationId: relationIds[0] } : { type: 'deleteElements', elementIds, relationIds });
    select([]);
  }, [diagram, acting, native, derivedRelations, commit, select]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.code === 'Space') { event.preventDefault(); setSpaceHeld(true); }
      if (event.key === 'Escape') { setMenu(undefined); setElementDraft(undefined); setRelationDraft(undefined); setShowGallery(false); select([]); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && native) { event.preventDefault(); select([...nodes.filter(node => node.selectable !== false).map(node => node.id), ...edges.map(edge => edge.id)]); return; }
      if (event.key === 'F2' && selectedId && native) { event.preventDefault(); const relation = diagram?.relations.find(item => item.id === selectedId); if (relation) editRelation(relation); else requestRename(selectedId); }
      // With focus on a button of an open form, Delete belongs to that form, not to the selection behind it.
      if ((event.key === 'Delete' || event.key === 'Backspace') && !(event.target as HTMLElement).closest('[role="dialog"]')) { event.preventDefault(); deleteSelection(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); send({ type: event.shiftKey ? 'redo' : 'undo' }); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); send({ type: 'redo' }); }
      if (!(event.ctrlKey || event.metaKey || event.altKey)) {
        if (event.key.toLowerCase() === 'v') setTool('select');
        if (event.key.toLowerCase() === 'h') setTool('hand');
        if (event.key.toLowerCase() === 'f') void flow.fitView({ padding: 0.2, maxZoom: 1.2, duration: 180 });
      }
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === 'Space') setSpaceHeld(false); };
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur); };
  }, [selectedId, native, deleteSelection, requestRename, diagram, editRelation, flow, select, nodes, edges]);

  const clipboardProblem = diagram && native ? clipboardBlocker(diagram) : 'Open an editable diagram first.';
  /** The selection as source text, with where each copied element is drawn now. */
  const takeClip = (): Clip | undefined => {
    if (!diagram || !documentState) return undefined;
    if (clipboardProblem) { setError(clipboardProblem); return undefined; }
    const ids = acting.filter(id => !selectedEdges.includes(id) && diagram.elements.some(element => element.id === id));
    if (!ids.length) return undefined;
    try { return captureClip(copyFragment(documentState.source, diagram, ids), flow.getNodes().filter(node => node.data.diagramId === diagram.id), positions.current[diagram.id] ?? {}); }
    catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)); return undefined; }
  };
  const pasteClip = async (pasted: Clip | undefined) => {
    setMenu(undefined);
    if (!pasted || !diagram || !documentState) { if (!pasted) setError(`Copy elements first (${keyLabel('Mod+C')}).`); return; }
    if (clipboardProblem) { setError(clipboardProblem); return; }
    // A held key repeats faster than an edit applies; the second must not discard the first one's placement.
    if (pendingEdit.current) { setError('Another edit is still applying. Try again when it finishes.'); return; }
    const taken = flow.getNodes().filter(node => node.data.diagramId === diagram.id).map(drawnBox);
    pendingPaste.current = { diagramId: diagram.id, knownIds: new Set(diagram.elements.map(element => element.id)), insertLine: pasteInsertionLine(diagram), points: pastePoints(pasted, taken) };
    if (!await commit({ type: 'paste', kind: pasted.fragment.kind, source: pasted.fragment.source })) pendingPaste.current = undefined;
  };
  const copySelection = () => { const taken = takeClip(); if (taken) clip.current = taken; setMenu(undefined); return Boolean(taken); };
  clipboardKeys.current.actions = { copy: copySelection, cut: () => { if (copySelection()) deleteSelection(); }, paste: () => void pasteClip(clip.current), duplicate: () => { const taken = takeClip(); if (taken) void pasteClip(taken); } };

  useEffect(() => {
    const typing = (target: EventTarget | null) => target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]');
    const textSelected = () => Boolean(window.getSelection()?.toString());
    const keydown = (event: KeyboardEvent) => {
      if (typing(event.target)) return;
      if (event.key === '?' && !event.ctrlKey && !event.metaKey) { setShowShortcuts(open => !open); return; }
      if (event.key === 'Escape') { setShowShortcuts(false); setPropertiesDraft(undefined); }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === 'f') { event.preventDefault(); if (matchMedia('(max-width: 640px)').matches) { setPlacement(undefined); setSheet('outline'); } else setShowOutline(true); requestAnimationFrame(() => filterInput.current?.select()); return; }
      const action = ({ c: 'copy', x: 'cut', v: 'paste', d: 'duplicate' } as const)[key as 'c'];
      // Selected text anywhere else on the page keeps the browser's own copy.
      if (!action || (action === 'copy' || action === 'cut') && textSelected()) return;
      event.preventDefault();
      clipboardKeys.current.at = Date.now();
      clipboardKeys.current.actions[action]();
    };
    // VS Code runs its own copy, cut and paste commands inside the webview without a key event first.
    const clipboard = (event: ClipboardEvent) => {
      if (typing(event.target) || event.type !== 'paste' && textSelected() || Date.now() - clipboardKeys.current.at < 500) return;
      event.preventDefault();
      clipboardKeys.current.actions[event.type as 'copy' | 'cut' | 'paste']();
    };
    window.addEventListener('keydown', keydown);
    for (const type of ['copy', 'cut', 'paste']) document.addEventListener(type, clipboard as EventListener);
    return () => { window.removeEventListener('keydown', keydown); for (const type of ['copy', 'cut', 'paste']) document.removeEventListener(type, clipboard as EventListener); };
  }, []);

  useEffect(() => {
    const ids = pastedIds.current;
    if (!ids || !nodesInitialized || !canvas.current || !ids.every(id => nodes.some(node => node.id === id))) return;
    pastedIds.current = undefined;
    select([...ids, ...edges.filter(edge => ids.includes(edge.source) && ids.includes(edge.target)).map(edge => edge.id)]);
    const rect = canvas.current.getBoundingClientRect(), view = flow.getViewport();
    const outside = ids.map(id => flow.getNode(id)).some(node => node && (node.position.x * view.zoom + view.x < 0 || node.position.y * view.zoom + view.y < 0 || (node.position.x + (node.measured?.width ?? 192)) * view.zoom + view.x > rect.width || (node.position.y + (node.measured?.height ?? 80)) * view.zoom + view.y > rect.height));
    if (outside) void flow.fitView({ nodes: ids.map(id => ({ id })), padding: 0.3, maxZoom: view.zoom, duration: 220 });
  }, [nodes, edges, nodesInitialized, flow, select]);

  const openSource = () => {
    if (!documentState) return;
    const id = diagram?.id ?? 'document', content = diagram?.source ?? documentState.source;
    if (sourceDraft === sourceBase && (sourceDiagram !== id || !sourceOpen)) { setSourceDraft(content); setSourceBase(content); setSourceVersion(documentState.version); setSourceDiagram(id); }
    setSourceOpen(true); setMenu(undefined);
  };
  useEffect(() => {
    if (sourceRequested && documentState) { openSource(); setSourceRequested(false); }
  }, [sourceRequested, documentState]);

  const reloadSource = () => {
    if (!documentState) return;
    const sourceBlock = parsed.diagrams.find(block => block.id === sourceDiagram);
    const content = sourceDiagram === 'document' ? documentState.source : sourceBlock?.source ?? diagram?.source ?? documentState.source;
    setSourceDraft(content); setSourceBase(content); setSourceVersion(documentState.version); setSourceDiagram(sourceDiagram === 'document' ? 'document' : sourceBlock?.id ?? diagram?.id ?? 'document');
  };

  useEffect(() => {
    if (!sourceOpen || !documentState) return;
    let content = sourceDiagram === 'document' ? documentState.source : parsed.diagrams.find(block => block.id === sourceDiagram)?.source;
    if (content === undefined && sourceDraft === sourceBase) { content = documentState.source; setSourceDiagram('document'); }
    if (content === undefined) return;
    if (content === sourceDraft || sourceDraft === sourceBase) {
      setSourceDraft(content); setSourceBase(content); setSourceVersion(documentState.version);
    }
  }, [documentState?.source, documentState?.version, sourceOpen, sourceDiagram]);

  useEffect(() => {
    if (!sourceOpen || !documentState || sourceDraft !== sourceBase) return;
    const targetId = diagram?.id ?? 'document';
    if (targetId === sourceDiagram) return;
    const content = diagram?.source ?? documentState.source;
    setSourceDraft(content); setSourceBase(content); setSourceVersion(documentState.version); setSourceDiagram(targetId);
  }, [activeId]);

  const openContext = (event: { preventDefault(): void; clientX: number; clientY: number }, element?: DiagramElement, relation?: DiagramRelation) => {
    event.preventDefault();
    const rect = canvas.current!.getBoundingClientRect();
    setMenu({ x: Math.min(event.clientX - rect.left, rect.width - 240), y: Math.min(event.clientY - rect.top, rect.height - 370), point: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), element, relation });
    // A right-click inside a selection acts on all of it; anywhere else it picks that one item.
    const id = element?.id ?? relation?.id;
    if (id && !selectedNodes.includes(id) && !selectedEdges.includes(id)) select([id]);
  };

  const beginElement = (kind: string, point?: Point, parentId?: string) => {
    if (!diagram || !documentState) return;
    setMenu(undefined);
    if (diagram.kind === 'state' && (kind === 'initial' || kind === 'final')) {
      // The initial and final symbols only exist as one end of a transition.
      const state = diagram.elements.find(element => element.id === (parentId ?? (acting.length === 1 ? acting[0] : undefined)) && element.kind === 'state');
      if (!state) { setError(`Select a state first, then add its ${kind} marker.`); return; }
      void commit({ type: 'addRelation', source: kind === 'initial' ? '[*]' : state.id, target: kind === 'initial' ? state.id : '[*]', arrow: '-->', label: '' });
      return;
    }
    if (unnamedKinds.has(kind) || diagram.kind === 'sequence' && ['activate','deactivate','destroy'].includes(kind)) {
      if (pendingEdit.current) { setError('Another edit is still applying. Try again when it finishes.'); return; }
      pendingPlacement.current = { diagramId: diagram.id, before: diagram, point };
      void commit({ type: 'addElement', kind, name: kind, parentId, position: point }).then(applied => { if (!applied) pendingPlacement.current = undefined; });
      return;
    }
    setError('');
    setRelationDraft(undefined); setQuickAdd(undefined);
    setElementDraft({ kind, name: '', parentId, point, version: documentState.version, diagramId: diagram.id });
  };

  const closeToolDialog = () => {
    setElementDraft(undefined); setRelationDraft(undefined);
    const trigger = dialogTrigger.current;
    dialogTrigger.current = null;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };

  const addElement = async () => {
    if (!elementDraft || !diagram || !elementDraft.name.trim()) return;
    if (pendingEdit.current) { setError('Another edit is still applying. Try again when it finishes.'); return; }
    // The form may outlive a switch to another diagram; the new element is looked for where it is added.
    const target = parsed.diagrams.find(block => block.id === elementDraft.diagramId) ?? diagram;
    pendingPlacement.current = { diagramId: target.id, before: target, point: elementDraft.point };
    const applied = await commit({ type: 'addElement', kind: elementDraft.kind, name: elementDraft.name.trim(), parentId: elementDraft.parentId, position: elementDraft.point }, elementDraft.version, elementDraft.diagramId);
    if (applied) closeToolDialog();
    else pendingPlacement.current = undefined;
  };

  const connect = (connection: Connection) => {
    if (!diagram || !documentState || !connection.source || !connection.target) return;
    const problem = linkProblem(diagram, elementIndex.get(connection.source), elementIndex.get(connection.target));
    if (problem) { setError(problem); return; }
    setError('');
    const match = connection.sourceHandle?.match(/^sequence-(\d+)$/);
    const sequenceRow = diagram.kind === 'sequence' ? match ? Number(match[1]) : Number(diagram.meta?.sequenceRows ?? diagram.relations.length) : undefined;
    setRelationDraft({ source: connection.source, target: connection.target, arrow: relationTools(diagram, connection.source, connection.target)[0][0], label: '', version: documentState.version, diagramId: diagram.id, sequenceRow });
  };

  const availableEnds = useMemo(() => diagram ? diagram.elements.filter(item => endpoint(diagram, item)) : [], [diagram]);
  const relationOptions = diagram ? relationTools(diagram, relationDraft?.source, relationDraft?.target) : [];
  const fixedNotation = Boolean(diagram && ['chen', 'network', 'dot', 'gantt'].includes(diagram.kind));
  const labelHeading = diagram?.kind === 'chen' ? 'Cardinality' : diagram?.kind === 'gantt' ? 'Offset in days' : diagram?.kind === 'network' ? 'Address' : 'Label';
  const newRelation = () => {
    if (!documentState || !diagram) return;
    const source = availableEnds.find(item => item.id === selectedId && item.kind !== 'end') ?? availableEnds.find(item => item.kind !== 'end');
    if (!source) { setError('Add an element before creating a relationship.'); return; }
    const target = availableEnds.find(item => item !== source && !linkProblem(diagram, source, item)) ?? source;
    setElementDraft(undefined); setQuickAdd(undefined);
    setRelationDraft({ source: source.id, target: target.id, arrow: relationTools(diagram, source.id, target.id)[0][0], label: '', version: documentState.version, diagramId: diagram.id });
    setMenu(undefined); setError('');
  };
  const chooseEnd = (side: 'source' | 'target', id: string) => {
    if (!relationDraft || !diagram) return;
    const draft = { ...relationDraft, [side]: id };
    if (side === 'source' && linkProblem(diagram, elementIndex.get(id), elementIndex.get(draft.target))) {
      draft.target = availableEnds.find(item => !linkProblem(diagram, elementIndex.get(id), item))?.id ?? draft.target;
    }
    const options = relationTools(diagram, draft.source, draft.target);
    if (!options.some(([arrow]) => arrow === draft.arrow)) draft.arrow = options[0][0];
    setRelationDraft(draft);
  };
  const draftProblem = diagram && relationDraft && !relationDraft.relationId
    ? linkProblem(diagram, elementIndex.get(relationDraft.source), elementIndex.get(relationDraft.target)) : undefined;
  const saveRelation = async () => {
    if (!relationDraft) return;
    if (diagram && !relationDraft.relationId) {
      const problem = linkProblem(diagram, availableEnds.find(item => item.id === relationDraft.source), availableEnds.find(item => item.id === relationDraft.target));
      if (problem) { setError(problem); return; }
    }
    const applied = await commit(relationDraft.relationId ? { type: 'editRelation', relationId: relationDraft.relationId, label: relationDraft.label, arrow: relationDraft.arrow } : { type: 'addRelation', source: relationDraft.source, target: relationDraft.target, arrow: relationDraft.arrow, label: relationDraft.label, sequenceRow: relationDraft.sequenceRow }, relationDraft.version, relationDraft.diagramId);
    if (applied) closeToolDialog();
  };

  /**
   * A connection released on an element's body links to that element, as on one of its handles.
   * Released on empty canvas, it offers a new element there, linked from where the drag began.
   */
  const connectEnd = (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    if (!diagram || !documentState || !native || hand || !state.fromNode) return;
    if (!state.isValid && state.toHandle && !reconnecting.current) {
      const problem = linkProblem(diagram, elementIndex.get(state.fromNode.id), elementIndex.get(state.toHandle.nodeId));
      if (problem) setError(problem);
      return;
    }
    const drop = connectionDrop(event, state), moving = reconnecting.current;
    if (!drop) return;
    if (drop.nodeId !== undefined && flow.getNode(drop.nodeId)?.connectable === false) {
      setError('This element cannot be an endpoint in this diagram.'); return;
    }
    if (moving) {
      const edge = edges.find(item => item.id === moving.id);
      if (edge && drop.nodeId) reconnect(edge, { source: moving.end === 'source' ? drop.nodeId : edge.source, target: moving.end === 'target' ? drop.nodeId : edge.target, sourceHandle: null, targetHandle: null });
      return;
    }
    if (derivedRelations) return;
    if (drop.nodeId !== undefined) {
      if (drop.nodeId) connect({ source: state.fromNode.id, target: drop.nodeId, sourceHandle: state.fromHandle?.id ?? null, targetHandle: null });
      return;
    }
    const match = state.fromHandle?.id?.match(/^sequence-(\d+)$/);
    const sequenceRow = diagram.kind === 'sequence' ? match ? Number(match[1]) : Number(diagram.meta?.sequenceRows ?? diagram.relations.length) : undefined;
    const arrow = relationTools(diagram)[0][0], source = state.fromNode.id;
    const choices = connectableKinds(documentState.source, diagram, palette, source, arrow, sequenceRow, kinds[diagram.id]);
    if (!choices.length) { setError('No element can be added and connected here in one step. Add the element first, then connect it.'); return; }
    const rect = canvas.current!.getBoundingClientRect(), at = flow.screenToFlowPosition(drop.point);
    setMenu(undefined);
    setQuickAdd({ x: Math.min(drop.point.x - rect.left, rect.width - 240), y: Math.min(drop.point.y - rect.top, rect.height - 60 - 32 * choices.length), point: { x: at.x - 96, y: at.y - 40 }, source, arrow, sequenceRow, kinds: choices, kind: choices.length === 1 ? choices[0] : undefined, name: '', version: documentState.version, diagramId: diagram.id });
  };
  const addConnected = async () => {
    const draft = quickAdd;
    if (!draft?.kind || !draft.name.trim() || !diagram) return;
    if (pendingEdit.current) { setError('Another edit is still applying. Try again when it finishes.'); return; }
    const target = parsed.diagrams.find(block => block.id === draft.diagramId) ?? diagram;
    pendingPlacement.current = { diagramId: target.id, before: target, point: draft.point };
    const applied = await commit({ type: 'addConnectedElement', source: draft.source, kind: draft.kind, name: draft.name.trim(), arrow: draft.arrow, label: '', sequenceRow: draft.sequenceRow }, draft.version, draft.diagramId);
    if (applied) setQuickAdd(undefined);
    else pendingPlacement.current = undefined;
  };
  const cancelQuickAdd = useCallback(() => setQuickAdd(undefined), []);
  // Only a selected relationship shows its end grips, so a drag near an unselected end still starts a new connection.
  const relinkable = Boolean(diagram && native && !hand && !derivedRelations && canReconnect(diagram));
  // Bends are layout, like positions: shaped by hand in the free-form graph families, kept in the layout file.
  const bendable = Boolean(diagram && native && !hand && freeformKinds.has(diagram.kind));
  const bendKeys = useMemo(() => relationBendKeys(diagram?.relations ?? []), [diagram]);
  const changeBends = useCallback((relationId: string, points: Point[]) => {
    const key = bendKeys.get(relationId);
    if (!diagram || !key) return;
    const baseBends = bends[diagram.id] ?? {}, next = { ...baseBends };
    if (points.length) next[key] = points; else delete next[key];
    // Bends left behind by relationships that are gone would come back with the next relationship between the same two elements.
    const live = new Set(bendKeys.values());
    for (const stale of Object.keys(next)) if (!live.has(stale)) delete next[stale];
    setBends(previous => ({ ...previous, [diagram.id]: next }));
    const basePositions = { ...positions.current[diagram.id] ?? docRef.current?.layouts[diagram.id]?.positions ?? {} }, placed = { ...basePositions };
    // Bends are absolute points: both ends are pinned where they are shown, or the next automatic
    // re-rank would move the boxes away from the route drawn between them.
    const relation = diagram.relations.find(item => item.id === relationId);
    if (points.length) for (const end of [relation?.source, relation?.target]) {
      const node = end ? flow.getNode(end) : undefined;
      if (node && !Object.hasOwn(placed, node.id) && !node.data.element.meta?.container && !node.data.element.meta?.positionLocked && !node.data.element.meta?.moveEdit) placed[node.id] = { ...node.position };
    }
    positions.current[diagram.id] = placed;
    send({ type: 'layout', version: docRef.current?.version, basePositions, baseBends, diagramId: diagram.id, layout: { positions: placed, viewport: flow.getViewport(), bends: next } });
  }, [diagram, bendKeys, bends, flow]);
  const linkedEdges = useMemo(() => interactiveEdges(edges, nodes, { relinkable, bendable, bends: diagram ? bends[diagram.id] ?? {} : {}, keys: bendKeys, onBends: changeBends }), [edges, nodes, relinkable, bendable, bends, bendKeys, diagram, changeBends]);
  const reconnect = (edge: UmlEdge, connection: Connection) => {
    const moving = reconnecting.current;
    if (!moving || moving.id !== edge.id || !edge.data) return;
    const elementId = moving.end === 'source' ? connection.source : connection.target;
    if (!elementId || elementId === edge[moving.end]) return;
    void commit({ type: 'reconnectRelation', relationId: edge.id, end: moving.end, elementId }, edge.data.version, edge.data.diagramId);
  };

  const autoLayout = () => {
    if (!diagram) return;
    relayoutFit.current = diagram;
    lastScene.current = diagram.id;
    const fresh = layoutDiagram(diagram);
    prepareGraphPorts(diagram, fresh);
    const basePositions = { ...positions.current[diagram.id] ?? docRef.current?.layouts[diagram.id]?.positions ?? {} };
    positions.current[diagram.id] = Object.create(null);
    // Containers that were fitted around dragged contents return to their laid-out size.
    setNodes(previous => previous.map(node => ({ ...node, position: fresh[node.id] ?? node.position, data: { ...node.data, element: diagram.elements.find(element => element.id === node.id) ?? node.data.element } })));
    setEdges(previous => previous.map(edge => ({ ...edge, ...relationHandles(edge.data!.relation, diagram, fresh) })));
    send({ type: 'layout', version: docRef.current?.version, basePositions, diagramId: diagram.id, layout: { positions: {}, bends: {} }, baseBends: bends[diagram.id] ?? {} });
    setBends(previous => ({ ...previous, [diagram.id]: {} }));
  };

  const selectElement = (element: DiagramElement) => {
    select([element.id]);
    if (native) void flow.fitView({ nodes: [{ id: element.id }], padding: 1, maxZoom: 1, duration: 220 });
  };

  const beginDrag = (_event?: unknown, node?: FlowNode | FlowNode[], dragged?: FlowNode[]) => {
    if (diagram && documentState) dragStart.current = { diagramId: diagram.id, version: documentState.version, positions: Object.fromEntries(flow.getNodes().map(node => [node.id, { ...node.position }])) };
    // Only an element dragged on its own can change container; a selection keeps its structure.
    dragSession.current = diagram && documentState && freeform && node && !Array.isArray(node) && dragged?.length === 1 ? startSession(documentState.source, diagram, flow.getNodes(), node.id) : undefined;
  };
  /** Change an element's container; its new places are saved on the edited source, so undo takes them back before the edit. */
  const moveIntoContainer = async (elementId: string, parentId: string | undefined, placements: Record<string, Point>, version: number, diagramId: string) => {
    const edit: DiagramEdit = { type: 'moveToContainer', elementId, ...(parentId ? { parentId } : {}) };
    if (pendingEdit.current) { setError('Another edit is still applying. Try again when it finishes.'); return false; }
    if (Object.keys(placements).length) placements = { ...groupPlacements(flow.getNodes(), [flow.getNode(elementId)?.data.element.parentId, parentId], id => Object.hasOwn(positions.current[diagramId] ?? {}, id)), ...placements };
    try { if (docRef.current && Object.keys(placements).length) followPlacement.current = { diagramId, positions: placements, source: applyDiagramEdit(docRef.current.source, diagramId, edit, { kind: kindsRef.current[diagramId] }) }; } catch { /* commit reports why the move is refused */ }
    const applied = await commit(edit, version, diagramId);
    if (!applied) followPlacement.current = undefined;
    return applied;
  };
  const moveElementTo = (element: DiagramElement, parentId: string | undefined) => {
    setMenu(undefined);
    if (!diagram || !documentState) return;
    // A hand-placed element is placed again inside its new container; an automatic one is laid out there.
    void moveIntoContainer(element.id, parentId, Object.hasOwn(positions.current[diagram.id] ?? {}, element.id) ? menuPlacement(flow.getNodes(), element.id, parentId) : {}, documentState.version, diagram.id);
  };
  /** One element, or a whole selection when React Flow drags its bounding box. */
  const endDrag = async (node?: FlowNode) => {
    const started = dragStart.current;
    dragStart.current = undefined;
    const session = dragSession.current;
    dragSession.current = undefined; setDragFeedback(undefined);
    if (node && session && !session.blocked && session.current !== session.original && started && diagram?.id === started.diagramId && started.version === docRef.current?.version) {
      const placements = Object.fromEntries(flow.getNodes().filter(item => { const before = started.positions[item.id]; return before && (Math.abs(item.position.x - before.x) > .01 || Math.abs(item.position.y - before.y) > .01); }).map(item => [item.id, { ...item.position }]));
      // A refused move puts everything back where the source and saved layout say it is.
      if (!await moveIntoContainer(node.id, session.current, placements, started.version, started.diagramId)) setDocumentState(current => current && { ...current });
      return;
    }
    if (node?.data.element.kind === 'sequence-divider' && started && diagram?.id === started.diagramId) {
      const applied = await commit({ type: 'moveSequenceEvent', eventId: node.id, row: Math.max(0, Math.round((node.position.y - 137) / 52)) }, started.version, started.diagramId);
      const latest = parseDocument(docRef.current?.source ?? '', { kinds: kindsRef.current }).diagrams.find(block => block.id === started.diagramId);
      if (!latest) return;
      const automatic = layoutDiagram(latest)[node.id];
      if (automatic) setNodes(previous => previous.map(item => item.id === node.id ? { ...item, position: { x: applied ? node.position.x : started.positions[node.id].x, y: automatic.y } } : item));
      if (applied && automatic && Math.abs(node.position.x - started.positions[node.id].x) > .01) resizeDivider(node.id, { x: node.position.x, y: automatic.y, width: Number(node.data.element.meta?.width), height: 28 }, true, docRef.current!.version, started.diagramId);
    } else if (node?.data.element.meta?.moveEdit) {
      const applied = await commit({ type: 'move', elementId: node.id, position: node.position }, started?.version, started?.diagramId);
      if (!applied && diagram) setNodes(previous => previous.map(item => item.id === node.id ? { ...item, position: layoutDiagram(diagram)[item.id] ?? item.position } : item));
    } else if (started && diagram && started.diagramId === diagram.id && started.version === docRef.current?.version) {
      const movedIds = flow.getNodes().filter(item => {
        const before = started.positions[item.id];
        return before && (Math.abs(item.position.x - before.x) > 0.01 || Math.abs(item.position.y - before.y) > 0.01);
      }).map(item => item.id);
      const deltas = Object.fromEntries(movedIds.map(id => { const at = flow.getNode(id)!.position; return [id, { x: at.x - started.positions[id].x, y: at.y - started.positions[id].y }]; }));
      if (movedIds.length) persistLayout(undefined, movedIds, shiftBends(bendsRef.current[diagram.id] ?? {}, deltas));
    }
  };
  const sourceTarget = sourceDiagram === 'document' ? documentState?.source : parsed.diagrams.find(block => block.id === sourceDiagram)?.source;
  /** Keep every container drawn around its contents while they are moved. */
  const fitContainers = (next: FlowNode[], moved: ReadonlySet<string>): FlowNode[] => {
    if (!moved.size || !diagram || !freeformKinds.has(diagram.kind)) return next;
    const byId = new Map(next.map(node => [node.id, node]));
    const size = (node: FlowNode): Box => nodeBox(node);
    // While a drag previews another container, the element is fitted into that one; the one it left
    // fits its other contents, or keeps the box it had when nothing else is inside.
    const session = dragSession.current;
    const elements = next.map(node => session && node.id === session.id ? { ...node.data.element, parentId: session.current } : node.data.element);
    const bounds = containerBounds(elements, id => session?.containers.get(id) ?? (byId.has(id) ? size(byId.get(id)!) : undefined));
    const affected = (id: string): boolean => Boolean(session?.touched.has(id)) || elements.some(element => element.parentId === id && (moved.has(element.id) || affected(element.id)));
    return next.map(node => {
      const fitted = bounds.get(node.id);
      if (!fitted || !affected(node.id)) return node;
      const current = size(node);
      if (Math.abs(current.x - fitted.x) < .01 && Math.abs(current.y - fitted.y) < .01 && current.width === fitted.width && current.height === fitted.height) return node;
      return { ...node, position: { x: fitted.x, y: fitted.y }, data: { ...node.data, element: { ...node.data.element, meta: { ...node.data.element.meta, width: fitted.width, height: fitted.height } } } };
    });
  };
  const align = (how: Alignment) => {
    if (!diagram || !documentState || !freeform) return;
    const chosen = nodes.filter(node => node.selected && node.draggable !== false && !node.data.element.meta?.container);
    const moved = alignBoxes(new Map(chosen.map(node => [node.id, { ...node.position, width: node.measured?.width ?? Number(node.data.element.meta?.width ?? 192), height: node.measured?.height ?? Number(node.data.element.meta?.height ?? 80) }])), how);
    if (!moved.size) return;
    // Saved like a keyboard nudge: one placement step, once the nodes have rendered.
    keyboardPlacement.current = { diagramId: diagram.id, version: documentState.version, positions: Object.fromEntries(nodes.map(node => [node.id, { ...node.position }])) };
    setNodes(previous => fitContainers(previous.map(node => moved.has(node.id) ? { ...node, position: moved.get(node.id)! } : node), new Set(moved.keys())));
  };
  const changeNodes = (changes: NodeChange<FlowNode>[]) => {
    // Keyboard nudges finish without a drag-stop event. Capture their baseline
    // before React Flow's changes are applied, then persist after the render.
    if (!dragStart.current && diagram && documentState && changes.some(change => change.type === 'position' && change.position && change.dragging === false)) {
      keyboardPlacement.current = { diagramId: diagram.id, version: documentState.version, positions: Object.fromEntries(nodes.map(node => [node.id, { ...node.position }])) };
    }
    // Snapping and container previews follow a pointer drag, including the release that ends it; Alt places freely.
    const session = dragSession.current, dragging = Boolean(dragStart.current) && changes.some(change => change.type === 'position' && change.position);
    const snapped = dragging && freeform && snap && !pointer.current.alt ? snapDrag(changes, nodes, flow.getViewport().zoom, session?.touched) : undefined;
    if (snapped) changes = snapped.changes;
    const lead = session && changes.find(change => change.type === 'position' && change.id === session.id && change.position);
    const leader = lead && nodes.find(node => node.id === session.id);
    if (session && lead?.type === 'position' && leader) followDrag(session, flow.screenToFlowPosition(pointer.current), { ...nodeBox(leader), ...lead.position! }, flow.getViewport().zoom);
    if (dragging) setDragFeedback({ guides: snapped?.guides ?? [], ...(session ? dropFeedback(session, nodes) : {}) });
    setNodes(previous => {
      const adjusted = changes.map(change => {
        if (change.type !== 'position' || !change.position) return change;
        const node = previous.find(node => node.id === change.id);
        return { ...change, position: { x: node?.data.element.meta?.lockX ? node.position.x : change.position.x, y: diagram?.kind === 'sequence' && node?.data.element.kind !== 'sequence-divider' ? node?.position.y ?? change.position.y : change.position.y } };
      });
      const originals = new Map(previous.map(node => [node.id, node]));
      const moved = new Map(adjusted.flatMap(change => change.type === 'position' && change.position ? [[change.id, change.position] as const] : []));
      const next = applyNodeChanges(adjusted, previous).map(node => {
        // React Flow already moves every selected node. Only inherit a movement
        // for unselected descendants, from their nearest explicitly moved parent.
        if (moved.has(node.id)) return node;
        const visited = new Set([node.id]);
        let parentId = node.data.element.parentId;
        while (parentId && !visited.has(parentId)) {
          visited.add(parentId);
          const parent = originals.get(parentId), point = moved.get(parentId);
          if (!parent) break;
          if (point && parent.data.element.meta?.container && !parent.data.element.kind.startsWith('sequence-')) {
            return { ...node, position: { x: node.position.x + point.x - parent.position.x, y: node.position.y + point.y - parent.position.y } };
          }
          parentId = parent.data.element.parentId;
        }
        return node;
      });
      return fitContainers(next, new Set(moved.keys()));
    });
  };
  useEffect(() => {
    const started = keyboardPlacement.current;
    if (!started) return;
    keyboardPlacement.current = undefined;
    if (started.diagramId !== diagram?.id || started.version !== docRef.current?.version) return;
    const movedIds = nodes.filter(node => {
      const before = started.positions[node.id];
      return before && (Math.abs(node.position.x - before.x) > .01 || Math.abs(node.position.y - before.y) > .01);
    }).map(node => node.id);
    const deltas = Object.fromEntries(movedIds.map(id => { const at = nodes.find(node => node.id === id)!.position; return [id, { x: at.x - started.positions[id].x, y: at.y - started.positions[id].y }]; }));
    if (movedIds.length) persistLayout(undefined, movedIds, shiftBends(bendsRef.current[diagram.id] ?? {}, deltas));
  }, [nodes, diagram?.id, persistLayout]);
  const sourceTargetLabel = sourceDiagram === 'document' ? 'Document' : parsed.diagrams.find(block => block.id === sourceDiagram)?.title ?? sourceDiagram;
  const sourceChanged = documentState && sourceVersion !== documentState.version && sourceDraft !== sourceTarget;
  useEffect(() => { setPlacement(undefined); }, [diagram?.id, documentState?.version]);
  const placing = compact && placement?.diagramId === diagram?.id && placement?.version === documentState?.version ? placement : undefined;
  useEffect(() => {
    if (!sheet && !placing) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation();
      setPlacement(undefined); closeSheet();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [sheet, placing]);
  return <div className="app-shell">
    <header className="editor-toolbar nowheel" role="toolbar" aria-label="Diagram tools">
      <div className="toolbar-group">
        {compact && <button className="sheet-trigger" ref={sheetTrigger} aria-expanded={Boolean(sheet)} aria-controls="editor-library" onClick={() => { setPlacement(undefined); if (sheet) closeSheet(); else { setSheet('shapes'); requestAnimationFrame(() => sheetShapes.current?.focus({ preventScroll: true })); } }}><Shapes size={18} /> Library</button>}
        {!compact && <ToolButton title="Toggle outline" onClick={() => setShowOutline(!showOutline)} active={showOutline}><ListTree size={16} /></ToolButton>}
        <label className="diagram-selector"><select aria-label="Current diagram" title="Current diagram" value={diagram?.id ?? ''} disabled={!parsed.diagrams.length} onChange={event => { setActiveId(event.target.value); select([]); setMenu(undefined); setQuickAdd(undefined); setElementDraft(undefined); setRelationDraft(undefined); }}>{parsed.diagrams.length ? parsed.diagrams.map((block, index) => <option key={block.id} value={block.id}>{`${index + 1}. ${block.meta?.openKind && !block.elements.length && !kinds[block.id] ? 'New diagram' : getTemplate(block.kind)?.label ?? block.kind}${block.title && block.title.toLowerCase() !== `${block.kind} diagram` ? ` — ${block.title}` : ''}`}</option>) : <option value="">Choose a diagram</option>}</select></label>
        <ToolButton title="New diagram" onClick={() => { setShowGallery(true); setGallerySearch(''); }}><FilePlus2 size={16} /></ToolButton>
        {isStandalone && <>
          <ToolButton title="Open PlantUML file" onClick={openLocalFile}><FolderOpen size={16} /></ToolButton>
          <ToolButton title="Download PlantUML" onClick={downloadSource} disabled={!documentState || applyingEdit}><Download size={16} /></ToolButton>
        </>}
      </div>
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ToolButton title="Select tool (V): wheel pans, Ctrl+wheel zooms" onClick={() => setTool('select')} active={!hand}><MousePointer2 size={16} /></ToolButton>
        <ToolButton title="Hand tool (H): drag to pan, wheel zooms. Hold Space temporarily." onClick={() => setTool('hand')} active={hand}><Hand size={16} /></ToolButton>
        <ToolButton title="Snap to other elements while dragging (hold Alt to skip once)" label="Snap while dragging" onClick={() => { setSnap(!snap); saveViewState({ snap: !snap }); }} active={snap} disabled={!freeform}><Magnet size={16} /></ToolButton>
        <ToolButton title="Re-layout diagram after changes; reset manual placements" label="Re-layout diagram" onClick={autoLayout} disabled={!native || applyingEdit}><RefreshCw size={16} /></ToolButton>
      </div>
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ToolButton title="Undo (Ctrl+Z)" onClick={() => send({ type: 'undo' })}><Undo2 size={16} /></ToolButton>
        <ToolButton title="Redo (Ctrl+Shift+Z)" onClick={() => send({ type: 'redo' })}><Redo2 size={16} /></ToolButton>
        <ToolButton title={selectionCount > 1 ? `Delete ${selectionCount} selected items (Delete)` : 'Delete selection (Delete)'} label="Delete selection" onClick={deleteSelection} disabled={!native || !selectionCount || applyingEdit}><Trash2 size={16} /></ToolButton>
      </div>
      {freeform && selectedNodes.length > 1 && <><span className="toolbar-divider" /><div className="toolbar-group" role="group" aria-label="Arrange selection">
        <ToolButton title="Align left edges" onClick={() => align('left')}><AlignStartVertical size={16} /></ToolButton>
        <ToolButton title="Align centers horizontally" onClick={() => align('center')}><AlignCenterVertical size={16} /></ToolButton>
        <ToolButton title="Align right edges" onClick={() => align('right')}><AlignEndVertical size={16} /></ToolButton>
        <ToolButton title="Align top edges" onClick={() => align('top')}><AlignStartHorizontal size={16} /></ToolButton>
        <ToolButton title="Align centers vertically" onClick={() => align('middle')}><AlignCenterHorizontal size={16} /></ToolButton>
        <ToolButton title="Align bottom edges" onClick={() => align('bottom')}><AlignEndHorizontal size={16} /></ToolButton>
        <ToolButton title="Distribute horizontally" onClick={() => align('distribute-x')} disabled={selectedNodes.length < 3}><AlignHorizontalSpaceAround size={16} /></ToolButton>
        <ToolButton title="Distribute vertically" onClick={() => align('distribute-y')} disabled={selectedNodes.length < 3}><AlignVerticalSpaceAround size={16} /></ToolButton>
      </div></>}
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ExportMenu canvas={canvas} fileName={documentState?.fileName} diagram={diagram && { index: parsed.diagrams.indexOf(diagram), title: diagram.title, count: parsed.diagrams.length }} disabled={!native || !nodes.length} onError={setError} />
      </div>
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ToolButton title="Toggle minimap" onClick={() => setShowMinimap(!showMinimap)} active={showMinimap}><MapIcon size={16} /></ToolButton>
      </div>
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ToolButton title="Zoom out" onClick={() => void flow.zoomOut({ duration: 120 })}><Minus size={16} /></ToolButton>
        <button className="zoom-value" onClick={() => void flow.zoomTo(1, { duration: 180 })} title="Reset zoom to 100%" aria-label="Reset zoom to 100%">{Math.round(zoom * 100)}%</button>
        <ToolButton title="Zoom in" onClick={() => void flow.zoomIn({ duration: 120 })}><Plus size={16} /></ToolButton>
        <ToolButton title="Fit diagram (F)" onClick={() => void flow.fitView({ padding: 0.2, maxZoom: 1.2, duration: 180 })}><Maximize size={16} /></ToolButton>
      </div>
      <span className="toolbar-divider" />
      <div className="toolbar-group">
        <ToolButton title="Edit PlantUML source in canvas" onClick={openSource} disabled={!documentState} active={sourceOpen}><Code2 size={16} /></ToolButton>
        <ToolButton title="Keyboard shortcuts (?)" label="Keyboard shortcuts" onClick={() => setShowShortcuts(!showShortcuts)} active={showShortcuts}><Keyboard size={16} /></ToolButton>
        <ToolButton title="Source file" disabled={!documentState || isStandalone && !isFilePreview} onClick={() => isFilePreview ? openSource() : send({ type: 'openSource', line: diagram?.startLine })}><SquareArrowOutUpRight size={16} /></ToolButton>
      </div>
    </header>
    <div className="workspace">
      {compact && sheet && <button tabIndex={-1} aria-label="Dismiss library" className="sheet-backdrop" onClick={closeSheet} />}
      {(compact ? sheet : showOutline) && <aside id="editor-library" className={`outline ${compact ? 'compact-sheet sheet-' + sheet : ''}`} aria-label="Diagram outline">
        {compact && <div className="sheet-heading" role="group" aria-label="Library views">
          <button ref={sheetShapes} aria-pressed={sheet === 'shapes'} onClick={() => setSheet('shapes')}><Shapes size={16} /> Shapes</button>
          <button aria-pressed={sheet === 'outline'} onClick={() => setSheet('outline')}><ListTree size={16} /> Outline</button>
          <button className="sheet-dismiss" aria-label="Close library" onClick={closeSheet}><X size={18} /></button>
        </div>}
        <section className="shape-library" aria-label="Shape library">
          <div className="library-heading"><Shapes size={16} /><h2>Shape library</h2></div>
          {native && diagram?.meta?.openKind === true && <label className="kind-select">Diagram type<select aria-label="Diagram type" value={undecided ? '' : diagram.kind} onChange={event => chooseKind(diagram.id, event.target.value as DiagramKind)}>{undecided && <option value="">Choose…</option>}{umlFamilies.map(kind => <option key={kind} value={kind}>{getTemplate(kind)?.label ?? kind}</option>)}</select></label>}
          {native && diagram && !undecided && <ShapePalette key={diagram.id + diagram.kind} version={documentState?.version} diagram={diagram} kinds={palette} compact={compact} onTapPlace={compact && freeform && documentState ? kind => { setPlacement({ kind, diagramId: diagram.id, version: documentState.version }); closeSheet(); } : undefined} onError={setError} onPlace={(kind, screen, owner) => {
            dialogTrigger.current = compact ? sheetTrigger.current : document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
            const selected = acting.length === 1 ? diagram.elements.find(item => item.id === acting[0]) : undefined;
            const placement = placementOwner(diagram, kind, selected);
            if (!screen && !selected && placement.problem) { setError(placement.problem); return; }
            const parentId = screen ? owner : placement.parentId;
            if (compact) closeSheet();
            if (screen) { lastScene.current = diagram.id; relayoutFit.current = undefined; }
            beginElement(kind, screen ? flow.screenToFlowPosition(screen) : undefined, parentId);
          }} />}
          {native && !undecided && !derivedRelations && <button className="create-link" onClick={event => { dialogTrigger.current = compact ? sheetTrigger.current : event.currentTarget; if (compact) closeSheet(); newRelation(); }} disabled={!availableEnds.length}><Cable size={16} /> Connect elements</button>}
        </section>
        <h2 className="outline-heading">Outline</h2>
        {native && Boolean(diagram?.elements.length) && <input ref={filterInput} className="outline-filter" type="search" aria-label="Find element" placeholder={`Find element (${keyLabel('Mod+F')})`} value={outlineFilter} onChange={event => setOutlineFilter(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setOutlineFilter(''); } if (event.key === 'Enter' && diagram) { const first = filterOutline(diagram.elements, outlineFilter)[0]; if (first) { selectElement(first); if (compact) closeSheet(); } } }} />}
        <div className="outline-list">{native && filterOutline(diagram?.elements ?? [], outlineFilter).map(element => <button key={element.id} className={`outline-item ${selectedId === element.id || selectedNodes.includes(element.id) ? 'selected' : ''}`} onClick={() => { selectElement(element); if (compact) closeSheet(); }} onDoubleClick={() => requestRename(element.id)}><Stencil kind={element.kind} family={diagram?.kind} /><span>{element.name || element.kind.replace(/(^|-|\s)(\w)/g, (_, separator: string, letter: string) => `${separator ? ' ' : ''}${letter.toUpperCase()}`)}</span><small>{element.kind}</small></button>)}
          {native && Boolean(diagram?.elements.length) && !filterOutline(diagram!.elements, outlineFilter).length && <p className="outline-none" role="status">No element matches “{outlineFilter.trim()}”.</p>}
          {(!native || !diagram?.elements.length) && <p className="outline-empty">{diagram ? native ? undecided ? 'Choose a diagram type to begin.' : 'Added elements appear here.' : 'Native support for this syntax is not implemented. The source remains available.' : 'Create a diagram to begin.'}</p>}
        </div>

      </aside>}
      <main ref={canvas} className={`canvas-shell ${linking ? 'drawing-link' : ''} ${hand ? 'hand-tool' : 'select-tool'}`} aria-label="Diagram canvas" onPointerOverCapture={event => {
        if (!linking || !diagram) return;
        const hovered = (event.target as Element).closest<HTMLElement>('.react-flow__node');
        if (hovered) hovered.dataset.legalTarget = String(!linkProblem(diagram, elementIndex.get(linking), elementIndex.get(hovered.dataset.id ?? '')));
      }} onPointerDownCapture={() => { relayoutFit.current = undefined; if (diagram) lastScene.current = diagram.id; }}>
        <ReactFlow<FlowNode, UmlEdge> nodes={native ? shownNodes : []} edges={native ? linkedEdges : []} nodeTypes={nodeTypes} edgeTypes={edgeTypes} proOptions={{ hideAttribution: true }}
          onNodesChange={changeNodes}
          onEdgesChange={changes => setEdges(previous => applyEdgeChanges(changes, previous))}
          onNodeClick={(_, node) => { setSelectedId(node.id); setMenu(undefined); }}
          onEdgeClick={(_, edge) => { setSelectedId(edge.id); setMenu(undefined); }}
          onSelectionChange={({ nodes: chosen, edges: links }) => { if (chosen.length + links.length !== 1) setSelectedId(undefined); else setSelectedId(chosen[0]?.id ?? links[0].id); }}
          onNodeDoubleClick={(_, node) => native && requestRename(node.id)}
          onEdgeDoubleClick={(_, edge) => edge.data && editRelation(edge.data.relation)}
          onNodeContextMenu={(event, node) => openContext(event, node.type === 'uml' ? node.data.element : undefined)}
          onEdgeContextMenu={(event, edge) => openContext(event, undefined, edge.data?.relation)}
          onPaneContextMenu={event => openContext(event)}
          onPaneClick={() => { setMenu(undefined); select([]); }}
          onNodeDragStart={beginDrag} onNodeDragStop={(_, node) => void endDrag(node)}
          onSelectionDragStart={beginDrag} onSelectionDragStop={() => void endDrag()}
          onSelectionContextMenu={event => openContext(event)}
          onMove={(_, viewport) => setZoom(viewport.zoom)}
          onMoveEnd={(_, viewport) => persistLayout(viewport)}
          onConnectStart={(_, start) => setLinking(start.nodeId ?? undefined)}
          isValidConnection={connection => Boolean(diagram && !linkProblem(diagram, elementIndex.get(connection.source), elementIndex.get(connection.target)))} onConnect={connect} connectionMode={ConnectionMode.Loose} connectionRadius={28}
          onConnectEnd={(event, state) => { setLinking(undefined); connectEnd(event, state); }} onReconnect={reconnect} edgesReconnectable={false} reconnectRadius={reconnectRadius}
          onReconnectStart={(_, edge, handleType) => { reconnecting.current = { id: edge.id, end: handleType === 'target' ? 'source' : 'target' }; }} onReconnectEnd={() => { reconnecting.current = undefined; }}
          nodesDraggable={native && !hand} nodesConnectable={native && !hand && !derivedRelations} elementsSelectable={native && !hand}
          selectNodesOnDrag={!hand} selectionOnDrag={native && !hand} selectionMode={SelectionMode.Partial} elevateNodesOnSelect={false} multiSelectionKeyCode={['Meta', 'Control', 'Shift']} selectionKeyCode={null}
          panOnDrag={hand ? [0, 1] : [1]} panOnScroll={false} zoomOnScroll={false} zoomOnPinch={compact} zoomOnDoubleClick={false} panActivationKeyCode={null} zoomActivationKeyCode={null}
          deleteKeyCode={null} minZoom={0.2} maxZoom={3} onlyRenderVisibleElements={false} preventScrolling fitViewOptions={{ maxZoom: 1, padding: 0.2 }}>
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--grid)" />
          {showMinimap && <MiniMap pannable zoomable nodeColor="var(--minimap-node)" maskColor="var(--minimap-mask)" style={{ background: 'var(--panel)' }} />}
          <EdgeMarkers />
          <DragOverlay feedback={dragFeedback} />
        </ReactFlow>
        {placing && diagram && <><button className="placement-surface" aria-label={`Place ${paletteLabel(placing.kind)} on canvas`} onClick={event => {
          // Keyboard activation places at the center. For touch, inspect the node below the overlay.
          const rect = event.currentTarget.getBoundingClientRect();
          const screen = event.detail ? { x: event.clientX, y: event.clientY } : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          const id = document.elementsFromPoint(screen.x, screen.y).map(target => target.closest<HTMLElement>('.react-flow__node')?.dataset.id).find(Boolean);
          const { parentId, problem } = placementOwner(diagram, placing.kind, id ? elementIndex.get(id) : undefined);
          if (problem) { setError(problem); return; }
          setError(''); setPlacement(undefined); lastScene.current = diagram.id; relayoutFit.current = undefined;
          dialogTrigger.current = sheetTrigger.current; beginElement(placing.kind, flow.screenToFlowPosition(screen), parentId);
        }} /><div className="placement-hint"><span role="status">Tap to place {paletteLabel(placing.kind)}</span><button aria-label="Cancel placement" onClick={() => { setPlacement(undefined); closeSheet(); }}><X size={16} /></button></div></>}
        {!diagram && documentState && <div className="empty-state"><div className="empty-symbol"><Shapes size={34} strokeWidth={1} /></div><h1>{documentState.source.trim() ? 'Open the source to continue.' : 'Make your ideas clear.'}</h1><p>{documentState.source.trim() ? 'This file has no complete diagram block. You can edit its PlantUML source right here.' : 'Choose a native diagram type to start drawing.'}</p>{documentState.source.trim() ? <button className="primary" onClick={openSource}><Code2 size={15} /> Edit PlantUML source</button> : <button className="primary" onClick={() => setShowGallery(true)}><Plus size={15} /> Create a diagram</button>}<span>Class · Sequence · Activity · State · and more</span></div>}
        {native && diagram && nodes.length === 0 && (undecided
          ? <div className="empty-state kind-chooser" role="group" aria-label="Choose a diagram type"><h2>What are you drawing?</h2><p>This diagram is empty. Pick its type to get the matching elements.</p><div className="kind-grid">{umlFamilies.map(kind => <button key={kind} onClick={() => chooseKind(diagram.id, kind)}><strong>{getTemplate(kind)?.label ?? kind}</strong><span>{getTemplate(kind)?.description}</span></button>)}</div></div>
          : <div className="empty-state"><h2>Your canvas is ready</h2><p>Drag a shape from the library onto the canvas, or choose a shape below.</p><div className="starter-list">{palette.filter(kind => !['initial', 'final', 'stop'].includes(kind)).slice(0, 4).map((kind, index) => <button key={kind} className={index ? '' : 'primary'} onClick={() => beginElement(kind)}><Stencil kind={kind} family={diagram.kind} /> Add {title(kind).toLowerCase()}</button>)}</div></div>)}
        {diagram && !native && <section className="unsupported-notice" role="status" aria-label="Native diagram not supported"><div className="empty-symbol"><Shapes size={28} strokeWidth={1.3} /></div><h2>Native support is not implemented for this syntax.</h2><p>{getTemplate(diagram.kind)?.label ?? diagram.kind} diagrams with these constructs cannot currently be drawn as editable native elements.</p><ul>{(diagram.warnings.length ? diagram.warnings : ['This diagram type does not have a native React Flow implementation yet.']).map((warning, index) => <li key={index}>{warning}</li>)}</ul><button className="primary" onClick={openSource}><Code2 size={14} /> Edit PlantUML source</button></section>}
        {native && diagram && diagram.warnings.length > 0 && <details className="native-notes nowheel"><summary>{diagram.warnings.length} notation {diagram.warnings.length === 1 ? 'note' : 'notes'}</summary><ul>{diagram.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        {menu && <div className="context-menu nowheel" role="menu" style={{ left: Math.max(8, menu.x), top: Math.max(8, menu.y) }} onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
          <div className="context-heading">{selectionCount > 1 ? `${selectionCount} selected` : menu.element?.name ?? (menu.relation ? 'Relationship' : 'ADD TO DIAGRAM')}</div>
          {menu.element && native && selectionCount <= 1 && menu.element.meta?.editable !== false && <button role="menuitem" onClick={() => requestRename(menu.element!.id)}>Rename <kbd>F2</kbd></button>}
          {menu.relation && selectionCount <= 1 && <button role="menuitem" onClick={() => editRelation(menu.relation!)}>Edit relationship</button>}
          {menu.element && native && selectionCount <= 1 && diagram?.kind === 'state' && menu.element.kind === 'state' && <><button role="menuitem" onClick={() => beginElement('initial', undefined, menu.element!.id)}>Mark as initial state</button><button role="menuitem" onClick={() => beginElement('final', undefined, menu.element!.id)}>Add final transition</button></>}
          {native && !clipboardProblem && acting.some(id => !selectedEdges.includes(id) && Boolean(diagram?.elements.some(element => element.id === id))) && (menu.element || !menu.relation) && <><button role="menuitem" onClick={() => clipboardKeys.current.actions.cut()}><Scissors size={13} /> Cut <kbd>{keyLabel('Mod+X')}</kbd></button><button role="menuitem" onClick={() => clipboardKeys.current.actions.copy()}><Copy size={13} /> Copy <kbd>{keyLabel('Mod+C')}</kbd></button><button role="menuitem" onClick={() => clipboardKeys.current.actions.duplicate()}><CopyPlus size={13} /> Duplicate <kbd>{keyLabel('Mod+D')}</kbd></button></>}
          {native && !clipboardProblem && clip.current && !menu.relation && <button role="menuitem" onClick={() => void pasteClip(clip.current)}><ClipboardPaste size={13} /> Paste <kbd>{keyLabel('Mod+V')}</kbd></button>}
          {menu.element && native && selectionCount <= 1 && diagram && !declarationBlocker(diagram, 'Properties') && menu.element.meta?.editable !== false && !menu.element.implicit && !['start', 'end'].includes(menu.element.kind) && <button role="menuitem" onClick={() => { setPropertiesDraft({ element: menu.element!, version: documentState!.version, diagramId: diagram.id }); setMenu(undefined); }}><SlidersHorizontal size={13} /> Properties…</button>}
          {native && selectionCount > 0 && <><button role="menuitem" onClick={deleteSelection}><Trash2 size={13} /> {selectionCount > 1 ? `Delete ${selectionCount} items` : menu.relation ? 'Delete relationship' : 'Delete element'} <kbd>Del</kbd></button><div className="menu-divider" /></>}
          {!menu.element && !menu.relation && native && !undecided && palette.filter(kind => !['initial', 'final'].includes(kind)).map(kind => <button role="menuitem" key={kind} onClick={() => beginElement(kind, menu.point)}><Plus size={13} /> {paletteLabel(kind)}</button>)}
          {Boolean(selectionCount <= 1 && menu.element && (menu.element.meta?.container || ['mindmap', 'wbs', 'files'].includes(diagram?.kind ?? '') || ['object', 'array'].includes(String(menu.element.meta?.dataType)))) && native && palette.filter(kind => !unnamedKinds.has(kind) && !['initial', 'final'].includes(kind)).map(kind => <button role="menuitem" key={kind} onClick={() => beginElement(kind, undefined, menu.element!.id)}><Plus size={13} /> Add {kind} inside</button>)}
          {menu.element && native && freeform && selectionCount <= 1 && documentState && diagram && <MoveToMenu source={documentState.source} diagram={diagram} elementId={menu.element.id} onMove={parentId => moveElementTo(menu.element!, parentId)} />}
          {native && !menu.element && !menu.relation && nodes.length > 0 && <button role="menuitem" onClick={() => { select([...nodes.filter(node => node.selectable !== false).map(node => node.id), ...edges.map(edge => edge.id)]); setMenu(undefined); }}>Select all <kbd>Ctrl+A</kbd></button>}
          <button role="menuitem" onClick={openSource}><Code2 size={13} /> Edit PlantUML source</button>
          <button role="menuitem" onClick={() => { setMenu(undefined); setShowGallery(true); }}><FilePlus2 size={13} /> New diagram…</button>
        </div>}
        {elementDraft && <div className="floating-form nowheel" role="dialog" aria-label="Add element"><div className="form-heading"><span>Add {elementDraft.kind}</span><ToolButton title="Cancel adding element" onClick={closeToolDialog}><X size={15} /></ToolButton></div><form onSubmit={event => { event.preventDefault(); addElement(); }}><label>Name<input autoFocus aria-label="New element name" placeholder={`Name this ${elementDraft.kind}`} value={elementDraft.name} onChange={event => setElementDraft({ ...elementDraft, name: event.target.value })} onKeyDown={event => { if (event.key === 'Escape') closeToolDialog(); }} /></label><div className="form-actions"><button type="button" onClick={closeToolDialog}>Cancel</button><button className="primary" type="submit" disabled={!elementDraft.name.trim()}><Plus size={14} /> Add element</button></div></form></div>}
        {relationDraft && <div className="floating-form relation-form nowheel" role="dialog" aria-label="Edit relationship"
          onKeyDown={event => { if (event.key === 'Escape') closeToolDialog(); }}>
          <div className="form-heading"><span>{relationDraft.relationId ? 'Edit relationship' : 'Connect elements'}</span>
            <ToolButton title="Cancel relationship" onClick={closeToolDialog}><X size={15} /></ToolButton></div>
          <form onSubmit={event => { event.preventDefault(); void saveRelation(); }}>
            {relationDraft.relationId
              ? <div className="connection-summary"><span>{elementIndex.get(relationDraft.source)?.name}</span><ArrowLeftRight size={14} /><span>{elementIndex.get(relationDraft.target)?.name}</span></div>
              : <div className="endpoint-fields">{(['source', 'target'] as const).map(side =>
                <label key={side}>{side === 'source' ? 'From' : 'To'}
                  <select aria-label={side === 'source' ? 'Source element' : 'Target element'} value={relationDraft[side]} onChange={event => chooseEnd(side, event.target.value)}>
                    {availableEnds.map(item => <option key={item.id} value={item.id} disabled={side === 'source' ? item.kind === 'end' : Boolean(diagram && linkProblem(diagram, elementIndex.get(relationDraft.source), item))}>{item.name || item.kind}</option>)}
                  </select>
                </label>)}</div>}
            <label>Relationship{fixedNotation ? <span className="notation-name">{relationOptions[0]?.[1]}</span>
              : <select aria-label="Relationship type" value={relationDraft.arrow} onChange={event => setRelationDraft({ ...relationDraft, arrow: event.target.value })}>
                {!relationOptions.some(([arrow]) => arrow === relationDraft.arrow) && <option value={relationDraft.arrow}>{relationDraft.arrow}</option>}
                {relationOptions.map(([arrow, name]) => <option key={arrow} value={arrow}>{name} ({arrow})</option>)}
              </select>}</label>
            {!(diagram?.kind === 'network' && relationOptions[0]?.[1] === 'Peer link') && <label>{labelHeading}
              <input aria-label="Relationship label" autoFocus placeholder="Optional label" value={relationDraft.label} onChange={event => setRelationDraft({ ...relationDraft, label: event.target.value })} /></label>}
            {draftProblem && <p role="status">{draftProblem}</p>}
            <div className="form-actions"><button type="button" onClick={closeToolDialog}>Cancel</button>
              <button className="primary" type="submit" disabled={Boolean(draftProblem)}><Check size={14} /> Apply</button></div>
          </form>
        </div>}
        {quickAdd && <QuickConnect draft={quickAdd} sourceName={diagram?.elements.find(element => element.id === quickAdd.source)?.name || quickAdd.source} onChange={setQuickAdd} onSubmit={addConnected} onCancel={cancelQuickAdd} />}
        {sourceOpen && <section className="source-panel nowheel" aria-label="PlantUML source editor"><div className="form-heading"><div><Code2 size={15} /><span>PlantUML source</span><small title={sourceTargetLabel}>{sourceTargetLabel} · {sourceDraft !== sourceBase ? 'Unsaved draft' : 'In sync'}</small></div><ToolButton title="Close source editor" onClick={() => setSourceOpen(false)}><X size={15} /></ToolButton></div>{sourceChanged && <div className="draft-notice">The document changed. Your draft is preserved. Reload the current source before making further changes.<button onClick={reloadSource}>Reload source</button></div>}<textarea aria-label="PlantUML source" spellCheck={false} value={sourceDraft} onChange={event => setSourceDraft(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); commit({ type: 'replaceSource', source: sourceDraft }, sourceVersion, sourceDiagram); } if (event.key === 'Tab') { event.preventDefault(); const target = event.currentTarget, start = target.selectionStart, end = target.selectionEnd; setSourceDraft(sourceDraft.slice(0, start) + '  ' + sourceDraft.slice(end)); requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 2; }); } }} /><div className="source-footer"><span>Ctrl+Enter to apply · Escape leaves your draft</span><button className="primary" onClick={() => commit({ type: 'replaceSource', source: sourceDraft }, sourceVersion, sourceDiagram)} disabled={sourceDraft === sourceBase || Boolean(sourceChanged)}><Check size={13} /> Apply changes</button></div></section>}
        {propertiesDraft && <PropertiesForm key={propertiesDraft.element.id} element={propertiesDraft.element} onCancel={() => setPropertiesDraft(undefined)} onApply={properties => void commit({ type: 'properties', elementId: propertiesDraft.element.id, ...properties }, propertiesDraft.version, propertiesDraft.diagramId).then(applied => { if (applied) setPropertiesDraft(undefined); })} />}
        {showShortcuts && <ShortcutsPopover onClose={() => setShowShortcuts(false)} />}
        {error && <div className="error-toast" role="alert"><span>{error}</span><ToolButton title="Dismiss error" onClick={() => setError('')}><X size={14} /></ToolButton></div>}
        {busy && !error && <div className="connection-notice" role="status">{busy}</div>}
      </main>
    </div>
    {(showGallery || !diagram && documentState && !documentState.source.trim()) && <div className="gallery-backdrop nowheel" role="presentation" onClick={event => { if (event.target === event.currentTarget && diagram) setShowGallery(false); }}>
      <section className="gallery" role="dialog" aria-modal="true" aria-label="Create a new diagram">
        <div className="gallery-heading"><div><span className="eyebrow">ALIOT UML EDITOR</span><h1>Start with a diagram.</h1><p>Choose a diagram type with editable React Flow elements.</p></div>{diagram && <ToolButton title="Close diagram gallery" onClick={() => setShowGallery(false)}><X size={18} /></ToolButton>}</div>
        <div className="gallery-controls"><input className="gallery-search" autoFocus aria-label="Search diagram types" placeholder="Find a diagram type…" value={gallerySearch} onChange={event => setGallerySearch(event.target.value)} /><div className="start-mode" role="radiogroup" aria-label="Start with"><button role="radio" aria-checked={!blankStart} className={blankStart ? '' : 'active'} onClick={() => setBlankStart(false)}>Example</button><button role="radio" aria-checked={blankStart} className={blankStart ? 'active' : ''} onClick={() => setBlankStart(true)}>Blank</button></div></div>
        <div className="gallery-content"><div className="template-grid">{nativeTemplates.filter(template => `${template.label} ${template.description}`.toLowerCase().includes(gallerySearch.toLowerCase())).map(template => <button key={template.kind} className="template-card" onClick={() => {
            const blank = blankStart && supportsBlank(template.kind), id = isFilePreview ? `diagram-${parsed.diagrams.length + 1}` : 'diagram-1';
            send({ type: 'create', kind: template.kind, blank });
            // The extension opens a new editor for a second diagram and tells that editor the family itself.
            if (isStandalone || !documentState?.source.trim()) { const next = { ...(isFilePreview ? kinds : {}), ...(blank ? { [id]: template.kind } : {}) }; setKinds(next); saveViewState({ kinds: next }); }
            setActiveId(id); select([]); setShowGallery(false); setSourceOpen(false); lastScene.current = '';
          }}><span className="template-icon"><Shapes size={20} strokeWidth={1.25} /></span><strong>{template.label}</strong><span>{template.description}</span><small>{blankStart ? supportsBlank(template.kind) ? 'Starts empty' : 'Starts from its example' : 'Starts with an example'}</small></button>)}</div>
          {unsupportedTemplates.length > 0 && <details className="unsupported-types"><summary>Not implemented ({unsupportedTemplates.length} diagram types)</summary><p>These formats are recognized in source, but do not have a native diagram editor yet.</p><div>{unsupportedTemplates.filter(template => `${template.label} ${template.description}`.toLowerCase().includes(gallerySearch.toLowerCase())).map(template => <button key={template.kind} disabled title="Native editor not implemented">{template.label}<small>Not implemented</small></button>)}</div></details>}
        </div><div className="gallery-footer"><span>{nativeTemplates.length} native diagram types</span><span>{isFilePreview ? 'Adds a diagram to this file' : diagram ? 'Creates a new document' : 'Your diagram stays as readable PlantUML'}</span></div>
      </section>
    </div>}
  </div>;
}
