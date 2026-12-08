import { describe, expect, it } from 'vitest';
import { applyDiagramEdit } from '../src/core/edits';
import { parseDocument } from '../src/core/parser';
import { layoutDiagram } from '../src/core/layout';
import { relationHandles } from '../src/webview/connections';
import { parseLayoutFile, serializeLayoutFile } from '../src/core/layout-file';
import { mergeLayoutPositions, validWebviewMessage } from '../src/host/messages';

const wrap = (body: string) => `@startuml\n${body}\n@enduml\n`;
const labels = (source: string) => parseDocument(source).diagrams[0].relations.map(relation => relation.label);

describe('sequence references and event prerequisites', () => {
  const refOf = (s: string) => parseDocument(s).diagrams[0].elements.find(item => item.kind === 'sequence-reference')!;
  it('opens and closes activation bars on the correct quoted lifeline', () => {
    const input = wrap('participant "A B"\nparticipant "A C"\nactivate "A C" #red');
    const add = (source: string, kind: 'activate' | 'deactivate' | 'destroy', parentId: string) =>
      applyDiagramEdit(source, 'diagram-1', { type: 'addElement', kind, name: kind, parentId });
    expect(() => add(input, 'deactivate', 'A B')).toThrow('no open activation');
    const opened = add(input, 'activate', 'A B');
    const closed = add(opened, 'deactivate', 'A B');
    expect(closed).toContain('activate "A B"\ndeactivate "A B"');
    expect(() => add(closed, 'deactivate', 'A B')).toThrow('no open activation');
    const destroyed = add(closed, 'destroy', 'A C');
    const elements = parseDocument(destroyed).diagrams[0].elements;
    expect(elements.find(item => item.id === 'A B')?.meta?.activations).toHaveLength(1);
    expect(elements.find(item => item.kind === 'sequence-destroy')?.meta?.attachTo).toBe('A C');
  });

  it('inserts valid anchored references at the chosen row or across the participant span', () => {
    const source = wrap('participant A\nparticipant B\nA -> B : Hello');
    const insert = (parentId?: string) => applyDiagramEdit(source, 'diagram-1', { type: 'addElement', kind: 'ref', name: 'Lookup', parentId, position: { x: 0, y: 137 } });
    expect(insert('B')).toContain('ref over B : Lookup\nA -> B');
    expect(insert()).toContain('ref over A, B : Lookup\nA -> B');
    expect(refOf(insert()).meta?.participants).toEqual(['A', 'B']);
  });
  it('renames single-line and multiline references without changing anchored participants or following messages', () => {
    const source = wrap('ref over "A:B, C", Bob : Lookup   \' inline comment\nBob -> Alice : Done');
    const result = applyDiagramEdit(source, 'diagram-1', { type: 'rename', elementId: refOf(source).id, name: 'Verify' });
    expect(result).toBe(source.replace('Lookup', 'Verify'));
    const multiline = wrap('participant Alice\nref over Alice\nOld\nsecond line\nend ref\nAlice -> Alice : stays');
    const renamed = applyDiagramEdit(multiline, 'diagram-1', { type: 'rename', elementId: refOf(multiline).id, name: 'New' });
    expect(renamed).toBe(multiline.replace('Old\nsecond line', 'New'));
    const removed = applyDiagramEdit(renamed, 'diagram-1', { type: 'deleteElement', elementId: refOf(renamed).id });
    expect(removed).toBe(wrap('participant Alice\nAlice -> Alice : stays'));
  });
  it('keeps a shared reference when deleting one participant, and removes it with its last participant', () => {
    const source = wrap('participant A\nparticipant B\nref over A, B\nShared label\nend ref');
    const result = applyDiagramEdit(source, 'diagram-1', { type: 'deleteElement', elementId: 'A' });
    expect(result).toBe(wrap('participant B\nref over B\nShared label\nend ref'));
    expect(applyDiagramEdit(source, 'diagram-1', { type: 'deleteElements', elementIds: ['A', 'B'], relationIds: [] })).toBe(wrap('').replace('\n\n', '\n'));
  });
  it('detects reference-only lifelines and rejects unanchored blank sequence events', () => {
    const block = parseDocument(wrap('ref over A,B : Lookup')).diagrams[0];
    expect(block.kind).toBe('sequence'); expect(block.graphical).toBe(true);
    expect(block.elements.filter(item => item.implicit).map(item => item.id)).toEqual(['A', 'B']);
    for (const kind of ['alt', 'loop', 'ref', 'note', 'divider', 'delay', 'destroy']) expect(() => applyDiagramEdit(wrap(''), 'diagram-1', { type: 'addElement', kind, name: 'Test' }, { kind: 'sequence' })).toThrow('participant');
    expect(() => applyDiagramEdit(wrap('participant A'), 'diagram-1', { type: 'addElement', kind: 'destroy', parentId: 'A', name: 'destroy' })).toThrow('after a message');
  });
});

describe('sequence row editing', () => {
  it('moves a message in either direction and keeps identities, comments, CRLF and adjacent diagrams', () => {
    const source = (`' Header\n${wrap('participant A\nparticipant B\nA -> B : One\nB -> A : Two\nA -> B : Three')}\n${wrap('class Other')}`).replace(/\n/g, '\r\n');
    const before = parseDocument(source).diagrams[0], message = before.relations[2];
    const moved = applyDiagramEdit(source, before.id, { type: 'moveSequenceEvent', eventId: message.id, row: 0 });
    expect(labels(moved)).toEqual(['Three', 'One', 'Two']);
    expect(moved).toContain("' Header\r\n");
    expect(moved.endsWith(wrap('class Other').replace(/\n/g, '\r\n'))).toBe(true);
    expect(parseDocument(moved).diagrams[0].relations[0].id).toBe(message.id);
    expect(applyDiagramEdit(moved, before.id, { type: 'moveSequenceEvent', eventId: message.id, row: 2 })).toBe(source);
  });

  it('keeps immediately attached activation directives with a moved message', () => {
    const source = wrap('participant A\nparticipant B\nA -> B : One\nactivate B\nB -> A : Two\nA -> B : Three');
    const block = parseDocument(source).diagrams[0];
    const moved = applyDiagramEdit(source, block.id, { type: 'moveSequenceEvent', eventId: block.relations[0].id, row: 2 });
    expect(labels(moved)).toEqual(['Two', 'Three', 'One']);
    expect(moved).toContain('A -> B : One\nactivate B\n@enduml');
  });

  it('keeps implicit participant order when first appearances change', () => {
    const source = wrap('A -> B : One\nB -> C : Two');
    const block = parseDocument(source).diagrams[0];
    const moved = applyDiagramEdit(source, block.id, { type: 'moveSequenceEvent', eventId: block.relations[1].id, row: 0 });
    expect(labels(moved)).toEqual(['Two', 'One']);
    expect(parseDocument(moved).diagrams[0].elements.map(element => element.id)).toEqual(['A', 'B', 'C']);
    expect(moved).toContain('participant A\nparticipant B\nparticipant C');
  });

  it('moves a divider while retaining its identity and keeps else inside its fragment', () => {
    const source = wrap('participant A\nparticipant B\nA -> B : One\n== Checkpoint ==\nB -> A : Two\nalt Ready\nA -> B : Three\nelse Wait\nB -> A : Four\nend');
    const block = parseDocument(source).diagrams[0], divider = block.elements.find(element => element.name === 'Checkpoint')!;
    const moved = applyDiagramEdit(source, block.id, { type: 'moveSequenceEvent', eventId: divider.id, row: 0 });
    expect(moved.indexOf('== Checkpoint ==')).toBeLessThan(moved.indexOf('A -> B : One'));
    expect(parseDocument(moved).diagrams[0].elements.find(element => element.name === 'Checkpoint')!.id).toBe(divider.id);
    const branch = block.elements.find(element => element.name === 'Wait')!;
    const branchMoved = applyDiagramEdit(source, block.id, { type: 'moveSequenceEvent', eventId: branch.id, row: 20000 });
    expect(branchMoved.indexOf('else Wait')).toBeLessThan(branchMoved.lastIndexOf('\nend\n'));
    expect(parseDocument(branchMoved).diagrams[0].graphical).toBe(true);
  });

  it('inserts a connection at the selected row and exposes handles at the actual endpoints', () => {
    const source = wrap('participant A\nparticipant B\nA -> B : One\n== Phase ==\nB -> A : Two\nA -> A : Self');
    const block = parseDocument(source).diagrams[0], points = layoutDiagram(block);
    const ports = block.elements[0].meta!.sequencePorts as { id: string; offset: number }[];
    for (const relation of block.relations) {
      const handles = relationHandles(relation, block, points);
      expect(ports.find(port => port.id === handles.sourceHandle)!.offset).toBe(78 + Number(relation.meta?.row) * 52);
      if (relation.source === relation.target) expect(ports.find(port => port.id === handles.targetHandle)!.offset).toBe(108 + Number(relation.meta?.row) * 52);
    }
    const inserted = applyDiagramEdit(source, block.id, { type: 'addRelation', source: 'A', target: 'B', label: 'Inserted', arrow: '->', sequenceRow: 1 });
    expect(inserted.indexOf('A -> B : Inserted')).toBeLessThan(inserted.indexOf('== Phase =='));
    expect(labels(inserted)).toEqual(['One', 'Inserted', 'Two', 'Self']);
    expect(() => applyDiagramEdit(source, block.id, { type: 'moveSequenceEvent', eventId: block.relations[0].id, row: NaN })).toThrow();
  });
});

describe('divider dimensions in the layout file', () => {
  it('round trips size changes, drops sizes on reset, and merges against the latest placements', () => {
    const changed = serializeLayoutFile({ 'diagram-1': { positions: { divider: { x: 60, y: 189, width: 480, height: 28 } } } })!;
    expect(parseLayoutFile(changed)['diagram-1'].positions.divider.width).toBe(480);
    const reset = serializeLayoutFile({ 'diagram-1': { positions: { divider: { x: 60, y: 189 } } } })!;
    expect(parseLayoutFile(reset)['diagram-1'].positions.divider).toEqual({ x: 60, y: 189 });
    const merged = mergeLayoutPositions({ positions: { divider: { x: 60, y: 189, width: 300 }, other: { x: 400, y: 10 } } }, { positions: { divider: { x: 60, y: 189, width: 480 } } }, { divider: { x: 60, y: 189, width: 300 } });
    expect(merged.positions).toEqual({ divider: { x: 60, y: 189, width: 480 }, other: { x: 400, y: 10 } });
  });

  it('validates dimensions and sequence edit requests at the host boundary', () => {
    const layout = (width: number) => ({ type: 'layout', diagramId: 'diagram-1', layout: { positions: { divider: { x: 60, y: 70, width } } } });
    expect(validWebviewMessage(layout(300))).toBe(true);
    for (const width of [0, -1, Infinity, NaN, 1e8]) {
      expect(validWebviewMessage(layout(width))).toBe(false);
      expect(() => serializeLayoutFile({ 'diagram-1': { positions: { divider: { x: 60, y: 70, width } } } })).toThrow();
    }
    expect(validWebviewMessage({ type: 'edit', version: 1, diagramId: 'diagram-1', edit: { type: 'moveSequenceEvent', eventId: 'message', row: 2 } })).toBe(true);
    expect(validWebviewMessage({ type: 'edit', version: 1, diagramId: 'diagram-1', edit: { type: 'moveSequenceEvent', eventId: 'message', row: -1 } })).toBe(false);
  });
});
