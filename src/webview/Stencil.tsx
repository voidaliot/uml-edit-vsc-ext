import type { DiagramKind } from '../shared/protocol';

// Silhouettes use the editor foreground so the same stencil works in light and high-contrast themes.
const paths = {
  abstract: 'M3 3h26v20H3z M3 11h26 M8 8l2-4m1 4 2-4m1 4 2-4 M7 15h11 M7 19h7',
  stereotype: 'M3 3h26v20H3z M3 13h26 M8 6l-2 2 2 2m16-4 2 2-2 2 M11 8h10 M7 17h13',
  boundary: 'M5 4v18 M5 13h7 M28 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0z',
  controlSymbol: 'M24 13a8 8 0 1 1-8-8h3 M14 2l5 3-5 3',
  entitySymbol: 'M24 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0z M6 22h20',
  activation: 'M16 1v5m0 14v5 M12 6h8v14h-8z',
  destroy: 'M16 1v10 M10 12l12 12m0-12L10 24',
  classifier: 'M3 3h26v20H3z M3 10h26 M3 16h26 M7 7h9 M7 13h6 M7 19h12',
  object: 'M3 4h26v18H3z M3 12h26 M9 8h14 M9 10h14 M7 17h10',
  actor: 'M19 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M16 8v8 M8 11h16 M16 16l-6 7m6-7 6 7',
  oval: 'M30 13a14 9 0 1 1-28 0 14 9 0 0 1 28 0z',
  component: 'M7 4h22v18H7z M3 8h8v4H3z M3 15h8v4H3z',
  package: 'M2 8V4h11l3 4h14v14H2z M2 8h14',
  note: 'M5 3h15l7 7v13H5z M20 3v7h7',
  cylinder: 'M4 6a12 4 0 1 0 24 0 12 4 0 1 0-24 0 M4 6v13c0 6 24 6 24 0V6',
  cube: 'M3 8l7-5h19v15l-7 5H3z M3 8h19l7-5 M22 8v15',
  lifeline: 'M5 2h22v7H5z M16 9v4m0 2v3m0 2v3',
  frame: 'M2 3h28v20H2z M2 10h10l4-4V3',
  rounded: 'M8 4h16q5 0 5 5v8q0 5-5 5H8q-5 0-5-5V9q0-5 5-5z',
  diamond: 'M16 2l14 11-14 11L2 13z',
  fork: 'M4 11h24v4H4z M16 3v7 M8 16v7m16-7v7',
  end: 'M26 13a10 10 0 1 1-20 0 10 10 0 1 1 20 0z',
  queue: 'M6 4h19c7 0 7 18 0 18H6C0 22 0 4 6 4z M25 4c-6 0-6 18 0 18',
  stack: 'M3 8h21v15H3z M7 5h21v15 M11 2h20v15',
  cloud: 'M8 21a6 6 0 0 1-2-12 7 7 0 0 1 13-4 6 6 0 0 1 9 7 5 5 0 0 1-1 9z',
  tree: 'M3 3h10v6H3z M18 11h11v5H18z M18 19h11v5H18z M8 9v12h10m-10-8h10',
  time: 'M2 20h28 M3 16h6V6h8v10h10V6h3',
  chart: 'M3 3v19h27 M7 17l6-7 6 3 8-9',
  task: 'M2 5h14v5H2z M10 12h14v5H10z M22 19h8v4h-8z',
  text: 'M4 5h24 M16 5v16 M10 21h12',
  box: 'M3 4h26v18H3z',
  control: 'M3 6h26v14H3z M8 13h15',
  check: 'M3 7h12v12H3z M5 12l3 3 5-6 M19 11h10 M19 15h7',
  line: 'M2 13h28',
  grammar: 'M1 13h5q2 0 3-4t4-4h7q4 0 5 4t4 4h2 M6 13q2 0 3 4t4 4h7q4 0 5-4t4-4',
  math: 'M15 4H5l7 9-7 9h10 M21 10l6 7m-1-7-6 7',
  signal: 'M3 4h20l7 9-7 9H3z',
  input: 'M3 4h26l-7 9 7 9H3z',
  hexagon: 'M8 3h16l7 10-7 10H8L1 13z',
  interface: 'M3 13h10 M28 13a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0z',
};
type Shape = keyof typeof paths;
const groups: [Shape, string[]][] = [
  ['classifier',['class','entity']], ['abstract',['abstract class','abstract']], ['stereotype',['interface','enum','enumeration','annotation']],
  ['activation',['activate','deactivate']], ['destroy',['destroy']],
  ['object',['object','data-object','data-array']], ['actor',['actor','person','Business_Actor']],
  ['oval',['usecase','ellipse','circle','attribute','boundary','control']], ['component',['component']],
  ['package',['folder','package','namespace','partition','files-folder','column']],
  ['note',['note','file','files-file','artifact','document']], ['cylinder',['database','storage']],
  ['cube',['node','Technology_Node','device']], ['lifeline',['participant']], ['queue',['queue']],
  ['frame',['alt','opt','loop','group','par','critical','break','ref','rectangle','frame']],
  ['rounded',['state','activity','process','sdl-task','Business_Process','Application_Service','card','agent']],
  ['diamond',['decision','diamond','relationship','milestone','while','repeat','switch']],
  ['fork',['fork','join','split']], ['end',['start','stop','initial','final','end','event','commit']],
  ['stack',['stack','collections']], ['cloud',['cloud']], ['tree',['idea','task','data-value']],
  ['time',['robust','binary','clock','concise','analog']], ['task',['gantt-task']],
  ['text',['salt-label','label']], ['control',['salt-input','salt-button','salt-select','sdl-procedure']],
  ['check',['salt-radio','salt-checkbox']], ['line',['salt-separator','divider','bus','delay']],
  ['grammar',['grammar-rule','grammar-token']], ['math',['math-expression']], ['chart',['chart-bar','chart-line','chart-area','chart-scatter','curve']],
  ['signal',['sdl-output','sdl-save','sdl-load']], ['input',['sdl-input']], ['hexagon',['hexagon','sdl-continuous']],
];
const shapes = new Map(groups.flatMap(([shape, kinds]) => kinds.map(kind => [kind, shape] as const)));
export function Stencil({ kind, family }: { kind: string; family?: DiagramKind }) {
  const name = kind.replace(/_Ext$/, '');
  const semanticShape: Shape | undefined = /(?:Db|cylinder)$/.test(name) ? 'cylinder' : /Queue$/.test(name) ? 'queue'
    : /(?:Person|Actor|Role)$/.test(name) ? 'actor' : /(?:Boundary|Grouping|Group|cluster)$/.test(name) ? 'package'
    : /(?:Node|Device)$/.test(name) ? 'cube' : /Component$/.test(name) ? 'component'
    : /(?:Service|Process|Function)$/.test(name) ? 'rounded' : /(?:Entity|DataObject|Object)$/.test(name) ? 'object'
    : /(?:Or|And)$/.test(name) ? 'end' : undefined;
  const shape = family === 'sequence' && kind === 'boundary' ? 'boundary'
    : family === 'sequence' && kind === 'control' ? 'controlSymbol'
    : family === 'sequence' && kind === 'entity' ? 'entitySymbol'
    : kind === 'task' && family === 'gantt' ? 'task'
    : kind === 'interface' && (family === 'component' || family === 'deployment') ? 'interface'
    : semanticShape ?? shapes.get(kind) ?? shapes.get(kind.replace(/^(?:c4|archimate|chen|dot|network|board|git|gantt|chronology|timing|sequence)-/, '')) ?? 'box';
  return <svg className="stencil" viewBox="0 0 32 26" width="32" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[shape]} />{['start','stop','initial','final','end'].includes(kind) && <circle cx="16" cy="13" r={['start','initial'].includes(kind) ? 10 : 6.5} fill="currentColor" />}
  </svg>;
}
