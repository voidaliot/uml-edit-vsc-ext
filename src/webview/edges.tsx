import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BaseEdge, EdgeLabelRenderer, useReactFlow, useStore, type Edge, type EdgeProps } from '@xyflow/react';
import type { DiagramRelation, LineType, Point } from '../shared/protocol';
import { RichText } from './RichText';
import { connectorStroke, routeConnector, type ActivityRoute } from './routing';
import { snapBend } from './connections';

export type UmlEdge = Edge<{
  relation: DiagramRelation;
  lineType?: LineType;
  sequenceIndex?: number;
  /** Where along the connector its label sits; parallel links stagger theirs. */
  labelAt?: number;
  /** Which side of the line a parallel link's label hangs on. */
  labelSide?: -1 | 0 | 1;
  version?: number;
  diagramId?: string;
  onMoveSequence?: (relation: DiagramRelation, row: number, version: number, diagramId: string) => Promise<boolean>;
  onEdit: (relation: DiagramRelation) => void;
  /** Clicking a label picks its connector, like clicking the line. */
  onSelect?: (id: string, extend: boolean) => void;
  /** Its ends can be dragged to another element. */
  reconnectable?: boolean;
  /** Hand-placed bend points; they replace the automatic route. */
  bends?: Point[];
  /** Present where bends can be shaped by hand; an empty list removes them. */
  onBends?: (relationId: string, points: Point[]) => void;
}, 'uml'>;

/** React Flow centres each reconnect anchor this far outside the end it moves; the grips sit on those anchors. */
export const reconnectRadius = 10;
const gripCenter = (x: number, y: number, side: string): Point => ({ x: x + (side === 'right' ? reconnectRadius : side === 'left' ? -reconnectRadius : 0), y: y + (side === 'bottom' ? reconnectRadius : side === 'top' ? -reconnectRadius : 0) });

/**
 * Grips for shaping a selected relationship: drag a bend to move it, drag the grip in the middle of a
 * segment to add one there, double-click a bend to remove it. The drag previews through `onDraft`.
 */
function BendGrips({ id, start, end, bends, onDraft, onBends }: { id: string; start: Point; end: Point; bends: Point[]; onDraft: (points: Point[] | undefined) => void; onBends: (relationId: string, points: Point[]) => void }) {
  const flow = useReactFlow();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  const route = [start, ...bends, end];
  const drag = (event: ReactPointerEvent, index: number, added?: Point) => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    cancel.current?.();
    const initial = added ? [...bends.slice(0, index), added, ...bends.slice(index)] : bends;
    const from = { x: event.clientX, y: event.clientY }, zoom = flow.getZoom();
    let current: Point[] | undefined;
    const move = (next: PointerEvent) => {
      if (!current && Math.hypot(next.clientX - from.x, next.clientY - from.y) < 3) return;
      const neighbours = [index ? initial[index - 1] : start, index < initial.length - 1 ? initial[index + 1] : end];
      current = initial.map((point, at) => at === index ? snapBend(flow.screenToFlowPosition({ x: next.clientX, y: next.clientY }), neighbours, 6 / zoom) : point);
      onDraft(current);
    };
    const cleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', stop); cancel.current = undefined; };
    const stop = () => { cleanup(); onDraft(undefined); };
    const finish = () => { cleanup(); onDraft(undefined); if (current) onBends(id, current); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', stop);
    cancel.current = stop;
  };
  const place = (point: Point) => ({ transform: `translate(-50%, -50%) translate(${point.x}px,${point.y}px)` });
  return <EdgeLabelRenderer>
    {route.slice(1).map((point, index) => {
      const middle = { x: (route[index].x + point.x) / 2, y: (route[index].y + point.y) / 2 };
      return <div key={`add-${index}`} className="bend-grip add nodrag nopan" style={place(middle)} title="Drag to add a bend" aria-label="Add a bend" onPointerDown={event => drag(event, index, middle)} />;
    })}
    {bends.map((point, index) => <div key={`bend-${index}`} className="bend-grip nodrag nopan" style={place(point)} title="Drag to move this bend; double-click to remove it" aria-label="Bend" onPointerDown={event => drag(event, index)} onDoubleClick={event => { event.stopPropagation(); onBends(id, bends.filter((_, at) => at !== index)); }} />)}
  </EdgeLabelRenderer>;
}

function marker(arrow: string, side: 'start' | 'end'): string | undefined {
  const part = side === 'start' ? arrow.split(/[-.]/)[0] : arrow.split(/[-.]/).at(-1)!;
  if (/[{}]/.test(part)) return part.includes('o') ? 'url(#uml-many-optional)' : 'url(#uml-many)';
  if (part.includes('|') && /[<>]/.test(part)) return 'url(#uml-inheritance)';
  if (part.includes('|')) return 'url(#uml-one)';
  if (part.includes('@')) return 'url(#uml-dot)';
  if (part.includes('>>')) return 'url(#uml-filled-arrow)';
  if (part.includes('*')) return 'url(#uml-composition)';
  if (part.includes('o')) return 'url(#uml-aggregation)';
  if (part.includes('<') || part.includes('>')) return 'url(#uml-arrow)';
  return undefined;
}

export function UmlEdgeView({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, data }: EdgeProps<UmlEdge>) {
  const relation = data!.relation;
  const flow = useReactFlow();
  const interactive = useStore(state => state.nodesDraggable);
  // Layout bends are dropped the moment either endpoint is dragged away from them.
  const anchored = useStore(state => {
    const anchor = relation.meta?.routeAnchor as { source: Point; target: Point } | undefined;
    if (!anchor) return false;
    const near = (id: string, point: Point) => { const at = state.nodeLookup.get(id)?.internals.positionAbsolute; return !!at && Math.abs(at.x - point.x) < .5 && Math.abs(at.y - point.y) < .5; };
    return near(source, anchor.source) && near(target, anchor.target);
  });
  const [dragOffset, setDragOffset] = useState(0);
  const [bendDraft, setBendDraft] = useState<Point[]>();
  const bends = bendDraft ?? data?.bends;
  const cancelDrag = useRef<(() => void) | undefined>(undefined);
  const dragged = useRef(false);
  useEffect(() => () => cancelDrag.current?.(), []);
  useEffect(() => { cancelDrag.current?.(); setDragOffset(0); }, [sourceY, data?.sequenceIndex]);
  const startDrag = (event: ReactPointerEvent) => {
    if (!data?.onMoveSequence || data.sequenceIndex === undefined || !interactive || event.button !== 0) return;
    event.stopPropagation();
    cancelDrag.current?.();
    const startY = event.clientY, zoom = flow.getZoom(), row = data.sequenceIndex;
    const version = data.version!, diagramId = data.diagramId!;
    let delta = 0;
    const move = (next: PointerEvent) => {
      delta = (next.clientY - startY) / zoom;
      if (Math.abs(delta) >= 4) { next.preventDefault(); setDragOffset(delta); }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
      cancelDrag.current = undefined;
    };
    const cancel = () => { cleanup(); setDragOffset(0); };
    const finish = () => {
      cleanup(); setDragOffset(0);
      if (Math.abs(delta) < 4) return;
      dragged.current = true;
      const target = Math.max(0, Math.min(20000, Math.round(row + delta / 52)));
      void data.onMoveSequence!(relation, target, version, diagramId);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    cancelDrag.current = cancel;
  };
  const arrow = relation.arrow.replace(/\[[^\]]*\]/g, '');
  const activity = relation.meta?.activityRoute as ActivityRoute | undefined;
  const schedule = relation.meta?.ganttDependency === true;
  const lineType = schedule && data?.lineType === 'straight' ? 'ortho' : data?.lineType;
  const structuredRoute = (relation.meta?.treeLayout === 'wbs' || schedule) && lineType !== 'polyline' && lineType !== 'spline' ? { kind: 'flow' as const } : undefined;
  let path: string;
  let labelX: number;
  let labelY: number;
  if (data?.sequenceIndex !== undefined) {
    const y = sourceY + dragOffset;
    labelX = (sourceX + targetX) / 2;
    labelY = y - 13;
    if (source === target) { path = `M ${sourceX} ${y} h 60 v ${targetY - sourceY} h -60`; labelX = sourceX + 65; labelY = y + 15; }
    else path = `M ${sourceX} ${y} L ${targetX} ${y}`;
  } else ({ path, labelX, labelY } = routeConnector({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }, lineType, activity ?? structuredRoute, source === target, bends?.length ? bends : anchored ? relation.meta?.route as Point[] : [], data?.labelAt));
  // Parallel links hang their labels on opposite sides instead of on one midpoint.
  const upright = Math.abs(targetY - sourceY) >= Math.abs(targetX - sourceX), side = data?.labelSide ?? 0;
  const labelAnchor = !side ? 'translate(-50%, -50%)' : upright ? `translate(${side < 0 ? 'calc(-100% - 5px)' : '5px'}, -50%)` : `translate(-50%, ${side < 0 ? 'calc(-100% - 3px)' : '3px'})`;
  const stroke = connectorStroke(relation.arrow, data?.sequenceIndex !== undefined);
  const sourceCardinality = { x: sourceX + (sourcePosition === 'left' ? -24 : 9), y: sourceY + (sourcePosition === 'bottom' ? 9 : -20) };
  const targetCardinality = { x: targetX + (targetPosition === 'left' ? -24 : 9), y: targetY + (targetPosition === 'bottom' ? 9 : -20) };
  return <>
    <g className={data?.onMoveSequence ? 'sequence-message-drag nodrag nopan' : undefined} onPointerDown={startDrag}><BaseEdge id={id} path={path} markerStart={marker(arrow, 'start')} markerEnd={data?.sequenceIndex !== undefined && arrow.endsWith('>') ? (/^->$/.test(arrow) ? 'url(#uml-filled-arrow)' : 'url(#uml-arrow)') : schedule ? 'url(#uml-schedule-arrow)' : activity ? 'url(#uml-flow-arrow)' : marker(arrow, 'end')} style={{ stroke: selected ? 'var(--accent)' : 'var(--diagram-line)', strokeWidth: stroke.bold ? 3 : selected ? 2 : activity || schedule ? 1.2 : 1.5, strokeDasharray: stroke.strokeDasharray }} interactionWidth={18} /></g>
    <EdgeLabelRenderer><button className={`edge-label nodrag nopan ${data?.onMoveSequence ? 'sequence-message-label' : ''} ${activity ? 'activity-edge-label' : ''} ${selected ? 'selected' : ''} ${!relation.label ? 'empty-label' : ''}`} style={{ transform: `${labelAnchor} translate(${labelX}px,${labelY}px)` }} onPointerDown={startDrag} onKeyDown={event => { if (data?.onMoveSequence && ['ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); void data.onMoveSequence(relation, Math.max(0, data.sequenceIndex! + (event.key === 'ArrowUp' ? -1 : 1)), data.version!, data.diagramId!); } }} onDoubleClick={event => { event.stopPropagation(); data?.onEdit(relation); }} onClick={event => { if (dragged.current) { dragged.current = false; return; } if (event.detail === 1 && !relation.label && selected) data?.onEdit(relation); else if (event.detail === 1) data?.onSelect?.(id, event.shiftKey || event.ctrlKey || event.metaKey); }} aria-label={`Edit relationship${relation.label ? ` ${relation.label}` : ` from ${source} to ${target}`}`} title={data?.onMoveSequence ? 'Drag up or down to reorder; double-click to edit message' : 'Double-click to edit relationship'}>{relation.meta?.number !== undefined && <b>{String(relation.meta.number)}. </b>}<RichText text={relation.label || (selected ? '+ label' : '')} /></button></EdgeLabelRenderer>
    {selected && data?.onBends && data.sequenceIndex === undefined && !activity && !schedule && source !== target && <BendGrips id={id} start={{ x: sourceX, y: sourceY }} end={{ x: targetX, y: targetY }} bends={bends ?? []} onDraft={setBendDraft} onBends={data.onBends} />}
    {selected && data?.reconnectable && [gripCenter(sourceX, sourceY, sourcePosition), gripCenter(targetX, targetY, targetPosition)].map((point, index) => <circle key={index} className="edge-grip" cx={point.x} cy={point.y} r={4.5} />)}
    {(relation.sourceMultiplicity || relation.targetMultiplicity) && <EdgeLabelRenderer>{relation.sourceMultiplicity && <span className="multiplicity" style={{ transform: `translate(${sourceCardinality.x}px,${sourceCardinality.y}px)` }}>{relation.sourceMultiplicity}</span>}{relation.targetMultiplicity && <span className="multiplicity" style={{ transform: `translate(${targetCardinality.x}px,${targetCardinality.y}px)` }}>{relation.targetMultiplicity}</span>}</EdgeLabelRenderer>}
  </>;
}

export function EdgeMarkers() {
  return <svg className="marker-definitions" aria-hidden="true"><defs>
    <marker id="uml-dot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><circle cx="5" cy="5" r="4" fill="var(--diagram-line)" /></marker>
    <marker id="uml-filled-arrow" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M1 1L11 6L1 11Z" fill="var(--diagram-line)" /></marker>
    <marker id="uml-schedule-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0 L6 3 L0 6 Z" fill="var(--diagram-line)" /></marker>
    <marker id="uml-flow-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 L2 4 Z" fill="var(--diagram-line)" /></marker>
    <marker id="uml-arrow" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1 1 L11 6 L1 11" fill="none" stroke="var(--diagram-line)" strokeWidth="1.5" /></marker>
    <marker id="uml-inheritance" viewBox="0 0 14 12" refX="13" refY="6" markerWidth="14" markerHeight="12" orient="auto-start-reverse"><path d="M1 1 L13 6 L1 11 Z" fill="var(--canvas)" stroke="var(--diagram-line)" strokeWidth="1.2" /></marker>
    <marker id="uml-composition" viewBox="0 0 18 12" refX="17" refY="6" markerWidth="18" markerHeight="12" orient="auto-start-reverse"><path d="M1 6 L9 1 L17 6 L9 11 Z" fill="var(--diagram-line)" stroke="var(--diagram-line)" /></marker>
    <marker id="uml-aggregation" viewBox="0 0 18 12" refX="17" refY="6" markerWidth="18" markerHeight="12" orient="auto-start-reverse"><path d="M1 6 L9 1 L17 6 L9 11 Z" fill="var(--canvas)" stroke="var(--diagram-line)" strokeWidth="1.2" /></marker>
    <marker id="uml-one" viewBox="0 0 18 14" refX="17" refY="7" markerWidth="18" markerHeight="14" orient="auto-start-reverse"><path d="M9 2V12 M14 2V12" fill="none" stroke="var(--diagram-line)" strokeWidth="1.3" /></marker>
    <marker id="uml-many" viewBox="0 0 20 14" refX="19" refY="7" markerWidth="20" markerHeight="14" orient="auto-start-reverse"><path d="M5 7L19 1 M5 7L19 13 M5 7H19" fill="none" stroke="var(--diagram-line)" strokeWidth="1.3" /></marker>
    <marker id="uml-many-optional" viewBox="0 0 25 14" refX="24" refY="7" markerWidth="25" markerHeight="14" orient="auto-start-reverse"><circle cx="5" cy="7" r="3.5" fill="var(--canvas)" stroke="var(--diagram-line)" strokeWidth="1.2" /><path d="M12 7L24 1 M12 7L24 13 M12 7H24" fill="none" stroke="var(--diagram-line)" strokeWidth="1.3" /></marker>
  </defs></svg>;
}
