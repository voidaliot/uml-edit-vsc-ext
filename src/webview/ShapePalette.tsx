import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { DiagramBlock, DiagramElement, Point } from '../shared/protocol';
import { creationHint, placementOwner } from '../core/authoring';
import { Stencil } from './Stencil';
import { paletteLabel } from './panels';

interface Props {
  diagram: DiagramBlock;
  version?: number;
  compact?: boolean;
  onTapPlace?: (kind: string) => void;
  kinds: string[];
  onPlace: (kind: string, screen?: Point, parentId?: string) => void;
  onError: (message: string) => void;
}

// Hit-test at release even when the palette button holds pointer capture. Only the drawing
// surface and its blank-state overlay accept stencils; a source editor or dialog never does.
function hit(point: Point, elements: DiagramElement[]) {
  const target = document.elementFromPoint(point.x, point.y);
  if (!target?.closest('.react-flow__renderer, .empty-state') || target.closest('.nowheel, .kind-chooser, button, input, textarea')) return;
  const id = target.closest<HTMLElement>('.react-flow__node')?.dataset.id;
  return { item: id ? elements.find(element => element.id === id) : undefined };
}

export function ShapePalette({ diagram, version, kinds, onPlace, onError, compact, onTapPlace }: Props) {
  const [filter, setFilter] = useState('');
  const visible = filter ? kinds.filter(kind => paletteLabel(kind).toLowerCase().includes(filter.trim().toLowerCase())) : kinds;
  const pointer = useRef<{ id: number; version?: number; kind: string; start: Point; dragging: boolean } | undefined>(undefined);
  const dragged = useRef(false);
  const [preview, setPreview] = useState<{ kind: string; point: Point; hint: string; valid: boolean }>();
  const cancel = () => { pointer.current = undefined; setPreview(undefined); };
  useEffect(() => {
    if (pointer.current && pointer.current.version !== version) cancel();
  }, [version]);
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const session = pointer.current;
    if (!session || session.id !== event.pointerId || session.version !== version) return;
    const point = { x: event.clientX, y: event.clientY };
    if (!session.dragging && Math.hypot(point.x - session.start.x, point.y - session.start.y) < 5) return;
    session.dragging = dragged.current = true;
    const target = hit(point, diagram.elements);
    const result = target && placementOwner(diagram, session.kind, target.item);
    const hint = !target ? 'Drag onto the canvas' : result?.problem ?? (result?.parentId ? `Add to ${target.item?.name}` : `Place ${paletteLabel(session.kind)}`);
    setPreview({ point, kind: session.kind, hint, valid: Boolean(result && !result.problem) });
  };
  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    const session = pointer.current;
    if (!session || session.id !== event.pointerId || session.version !== version) return;
    cancel();
    if (!session.dragging) return;
    const point = { x: event.clientX, y: event.clientY };
    const target = hit(point, diagram.elements);
    if (!target) return;
    const { parentId, problem } = placementOwner(diagram, session.kind, target.item);
    if (problem) onError(problem);
    else onPlace(session.kind, point, parentId);
  };
  return <>
    <p className="palette-hint">{onTapPlace ? 'Choose a shape, then tap where it belongs.' : creationHint(diagram)}</p>
    {kinds.length > 16 && <input type="search" className="shape-filter" aria-label="Filter shapes" placeholder="Filter shapes…" value={filter} onChange={event => setFilter(event.target.value)} />}
    {!visible.length && <p role="status">No matching shapes.</p>}
    <div className={`palette-list ${kinds.length > 22 ? 'large-library' : ''}`}>{visible.map(kind => <button key={kind} type="button" aria-label={kind}
      title={`Add ${paletteLabel(kind)} · Drag onto the canvas or press Enter`}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        if (compact && event.pointerType === 'touch') { dragged.current = false; return; }
        dragged.current = false;
        pointer.current = { id: event.pointerId, version, kind, start: { x: event.clientX, y: event.clientY }, dragging: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={event => { if (event.key === 'Escape') cancel(); }}
      onClick={event => { if (!dragged.current || event.detail === 0) { if (onTapPlace && event.detail !== 0) onTapPlace(kind); else onPlace(kind); } dragged.current = false; }}>
      <Stencil kind={kind} family={diagram.kind} /><span>{paletteLabel(kind)}</span>
    </button>)}</div>
    {preview && createPortal(<div className={`stencil-preview ${preview.valid ? 'valid' : ''}`} style={{ left: preview.point.x, top: preview.point.y }} aria-hidden="true"><Stencil kind={preview.kind} family={diagram.kind} /><span>{preview.hint}</span></div>, document.body)}
  </>;
}
