import { matchCreation, remapPlacements } from '../src/webview/creation';
import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/core/parser';
import { applyDiagramEdit } from '../src/core/edits';
import { nativeTemplates } from '../src/core/templates';
import { placementOwner, linkProblem } from '../src/core/authoring';

describe('graphical authoring vocabulary', () => {
  for (const template of nativeTemplates) it(`${template.kind} tools keep the document editable`, () => {
    const block = parseDocument(template.source).diagrams[0];
    for (const kind of template.palette) {
      const participant = block.elements.find(e => e.kind === 'participant');
      const owner = ['activate', 'deactivate', 'destroy'].includes(kind) ? participant?.id : undefined;
      if (kind === 'start' && block.elements.some(e => e.kind === 'start')) continue;
      let source = template.source;
      if (kind === 'deactivate') source = applyDiagramEdit(source, block.id, { type: 'addElement', kind: 'activate', name: 'activate', parentId: owner });
      const next = applyDiagramEdit(source, block.id, { type: 'addElement', kind, name: 'PaletteExample', parentId: owner }, { kind: block.kind });
      const result = parseDocument(next, { kinds: { [block.id]: block.kind } }).diagrams[0];
      expect(next, kind).not.toEqual(source);
      expect(result.graphical, `${kind}: ${result.warnings.join(', ')}`).toBe(true);
      expect(result.kind, kind).toBe(block.kind);
    }
  });

  it('keeps the original duplicate label and its saved position under the correct parent', () => {
    const before = parseDocument('@startmindmap\n* Root\n** First\n** Second\n*** Same\n@endmindmap').diagrams[0];
    const original = before.elements.find(item => item.name === 'Same')!;
    const parent = before.elements.find(item => item.name === 'First')!;
    const source = applyDiagramEdit(before.source, before.id, { type: 'addElement', kind: 'idea', name: 'Same', parentId: parent.id });
    const after = parseDocument(source).diagrams[0];
    const { ids, additions } = matchCreation(before, after);
    expect(additions).toHaveLength(1);
    expect(additions[0].parentId).toBe(parent.id);
    const saved = { [original.id]: { x: 370, y: 191 } };
    expect(remapPlacements(ids, saved)).toBe(true);
    expect(saved[additions[0].id]).toBeUndefined();
    expect(saved[ids.get(original.id)!]).toEqual({ x: 370, y: 191 });
  });

  it('creates a child within the targeted concurrent state region', () => {
    const before = parseDocument('@startuml\nstate Main {\n  state A\n  --\n  state B\n}\n@enduml').diagrams[0];
    for (const owner of before.elements.filter(item => item.kind === 'state-region')) {
      expect(placementOwner(before, 'state', owner).parentId).toBe(owner.id);
      const source = applyDiagramEdit(before.source, before.id, { type: 'addElement', kind: 'state', name: 'Added', parentId: owner.id });
      expect(parseDocument(source).diagrams[0].elements.find(item => item.name === 'Added')?.parentId).toBe(owner.id);
    }
  });

  it('places a note over the targeted participant at the indicated event row', () => {
    const source = '@startuml\r\nparticipant User\r\nparticipant API\r\nUser -> API : first\r\nAPI --> User : second\r\n@enduml\r\n';
    const result = applyDiagramEdit(source, 'diagram-1', { type: 'addElement', kind: 'note', name: 'Cache', parentId: 'API', position: { x: 20, y: 189 } });
    expect(result).toBe(source.replace('API --> User', 'note over API : Cache\r\nAPI --> User'));
  });

  it('rejects an unrelated class as an owner, and a final symbol as a source', () => {
    const classBlock = parseDocument('@startuml\nclass A {\n+x\n}\n@enduml').diagrams[0];
    expect(placementOwner(classBlock, 'class', classBlock.elements[0]).problem).toBeTruthy();
    const block = parseDocument('@startuml\nstate Ready\nReady --> [*]\n@enduml').diagrams[0];
    expect(linkProblem(block, block.elements.find(e => e.kind === 'end'), block.elements[0])).toBeTruthy();
  });
});
