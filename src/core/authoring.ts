import type { DiagramBlock, DiagramElement } from '../shared/protocol';
import { isArchitectureAlias } from './families/architecture-tools';
import { declarationKinds, sequenceParticipantKinds } from './kinds';

export function supportsLinks(block: DiagramBlock): boolean {
  return declarationKinds.has(block.kind) || ['sequence', 'c4', 'archimate', 'chen', 'dot', 'network', 'gantt'].includes(block.kind) || Boolean(block.meta?.legacy);
}

export function endpoint(block: DiagramBlock, item: DiagramElement) {
  if (!supportsLinks(block) || item.meta?.editable === false || item.kind.startsWith('sequence-')) return false;
  if (item.kind === 'note' && item.id === `note-${item.startLine}`) return false;
  if (block.meta?.legacy) return ['activity', 'start', 'end', 'fork', 'join'].includes(item.kind);
  if (block.kind === 'chen') return item.kind === 'chen-relationship' || item.kind === 'chen-entity';
  if (block.kind === 'c4' || block.kind === 'archimate') return isArchitectureAlias(item.id);
  if (item.meta?.container) return declarationKinds.has(block.kind);
  return true;
}

export function linkProblem(block: DiagramBlock, from?: DiagramElement, to?: DiagramElement): string | undefined {
  if (!from || !to || !endpoint(block, from) || !endpoint(block, to)) return 'Choose two relationship endpoints in this diagram.';
  if (from.kind === 'end' || to.kind === 'start') return 'Start at an initial symbol or finish at a final symbol.';
  if (block.kind === 'state' && (from.kind === 'start' || to.kind === 'end') &&
    (from.kind === 'start' && to.kind === 'end' || from.parentId !== to.parentId)) return 'This transition cannot be written in the right state. Connect the marker to a state in the same region.';
  if (block.kind === 'chen' && from.kind === to.kind) return 'Connect a Chen entity to a relationship diamond.';
  if (block.kind === 'network') {
    if (from.id === to.id || from.kind === 'network-bus' && to.kind === 'network-bus') return 'Connect two devices, or a device and a network bus.';
    if (block.relations.some(r => (r.source === from.id && r.target === to.id || r.source === to.id && r.target === from.id))) return 'These network elements are already connected.';
  }
  if (block.kind === 'gantt' && from.id === to.id) return 'Connect two different tasks or milestones.';
}

export function placementOwner(block: DiagramBlock, kind: string, item?: DiagramElement): { parentId?: string; problem?: string } {
  if (block.kind === 'sequence' && !sequenceParticipantKinds.includes(kind) && !block.elements.some(item => endpoint(block, item))) return { problem: 'Place a participant before adding a sequence event.' };
  const owner = (valid: boolean, hint: string) => valid && item ? { parentId: item.id } : { problem: hint };
  if (kind === 'initial' || kind === 'final') return owner(item?.kind === 'state', 'Select a state first, or drop this marker directly onto a state.');
  if (block.kind === 'sequence' && ['activate','deactivate','destroy'].includes(kind)) return owner(Boolean(item && endpoint(block, item)), 'Drop this tool on a participant.');
  if (!item) return {};
  switch (block.kind) {
    case 'mindmap': case 'wbs': return owner(!item.meta?.standaloneTitle, 'Drop on an idea or task to add a child.');
    case 'json': case 'yaml': return owner(['object', 'array'].includes(String(item.meta?.dataType)), 'Drop on an object or array to add a child.');
    case 'files': return owner(item.kind === 'files-folder', 'Drop on a folder to add a path.');
    case 'salt': return owner(item.kind === 'salt-panel', 'Drop on a panel to add a control.');
    case 'network': if (kind !== 'bus') return owner(item.kind === 'network-bus' || kind !== 'group' && item.kind === 'network-group', 'Drop on a network bus or a compatible group.'); break;
    case 'board': if (kind === 'card') return owner(['board-column','board-card'].includes(item.kind), 'Drop a card on a column or parent card.'); break;
    case 'chen': if (kind === 'attribute') return owner(Boolean(item.meta?.body), 'Drop an attribute on an owner with a body.'); break;
    case 'activity': case 'sdl':
      if (!block.meta?.legacy && (item.kind === 'partition' || kind === 'note' && (item.kind === 'activity' || item.kind.startsWith('sdl-')))) return { parentId: item.id };
      break;
    case 'sequence':
      if (kind === 'ref') return owner(endpoint(block, item), 'Drop on a lifeline or empty canvas to span the participants.');
      if (['alt','opt','loop','par','break','critical','group','delay','divider'].includes(kind)) return {};
      if (kind === 'note') return owner(endpoint(block, item), 'Drop a note on a participant.'); break;
    case 'regex': case 'math': case 'latex': case 'jcckit': case 'chart': case 'chronology': case 'gantt': return {};
  }
  if (block.kind === 'state' && item.kind === 'state-region') return { parentId: item.id };
  if ((declarationKinds.has(block.kind) || ['dot','archimate','c4'].includes(block.kind)) && item.meta?.container && item.meta.editable !== false &&
      !block.elements.some(child => child.kind === 'state-region' && child.parentId === item.id)) return { parentId: item.id };
  return { problem: 'Drop on empty canvas or on a compatible owner.' };
}

export function creationHint(block: DiagramBlock) {
  switch (block.kind) {
    case 'state': return 'Drop markers on a state. Drag a handle to draw a transition.';
    case 'sequence': return 'Place a lifeline first. Drop a reference on a lifeline, or on empty canvas to span the participants. Connect at a message row.';
    case 'gantt': case 'chronology': return 'Drop along the time axis to set the date.';
    case 'timing': return 'Place signals vertically. Timestamps set the horizontal scale.';
    case 'mindmap': case 'wbs': return 'Drop on a parent to create a child. Depth determines the links.';
    case 'json': case 'yaml': return 'Drop on an object or array. Scalar values stay in its table.';
    case 'salt': return 'Drop controls on a panel to add a row.';
    case 'files': return 'Drop on a folder to add a path.';
    case 'board': return 'Drop cards on columns or other cards.';
    case 'chen': return 'Drop attributes on an owner. Connect entities to diamonds.';
    case 'network': return 'Drop devices on a bus. Drag handles for membership or peer links.';
    case 'math': case 'latex': case 'regex': case 'jcckit': return 'Drop or choose a tool to extend the current expression or plot.';
    case 'activity': case 'sdl': return block.meta?.legacy ? 'Drag a handle between actions to add a flow.' : 'Place a step or control. Branches and source order determine the flow.';
    default: return supportsLinks(block) ? 'Drag a shape to place it. Drag a handle to connect.' : 'Drag a shape to place it, or choose it with Enter.';
  }
}
