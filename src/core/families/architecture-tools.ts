import type { DiagramKind } from '../../shared/protocol';

/** An unquoted alias that an architecture relationship macro can resolve. */
export function isArchitectureAlias(value: string) {
  return /^\w+(?:\.\w+)*$/.test(value);
}

// Palette keys already saved by older callers keep their original macro.
export const c4Declarations: Record<string, string> = {
  person: 'Person', system: 'System', container: 'Container', component: 'Component',
  database: 'ContainerDb', boundary: 'System_Boundary',
  Person_Ext: 'Person_Ext', System_Ext: 'System_Ext', SystemDb: 'SystemDb', SystemDb_Ext: 'SystemDb_Ext',
  SystemQueue: 'SystemQueue', SystemQueue_Ext: 'SystemQueue_Ext', Container_Ext: 'Container_Ext',
  ContainerDb_Ext: 'ContainerDb_Ext', ContainerQueue: 'ContainerQueue', ContainerQueue_Ext: 'ContainerQueue_Ext',
  Component_Ext: 'Component_Ext', ComponentDb: 'ComponentDb', ComponentDb_Ext: 'ComponentDb_Ext',
  ComponentQueue: 'ComponentQueue', ComponentQueue_Ext: 'ComponentQueue_Ext', Boundary: 'Boundary',
  Enterprise_Boundary: 'Enterprise_Boundary', Container_Boundary: 'Container_Boundary', Deployment_Node: 'Deployment_Node',
};

const archimateLayers = {
  Business: ['Actor', 'Role', 'Collaboration', 'Interface', 'Process', 'Function', 'Interaction', 'Event', 'Service', 'Object', 'Contract', 'Representation', 'Product', 'Location'],
  Application: ['Component', 'Collaboration', 'Interface', 'Function', 'Interaction', 'Process', 'Event', 'Service', 'DataObject'],
  Technology: ['Node', 'Device', 'SystemSoftware', 'Collaboration', 'Interface', 'Path', 'CommunicationNetwork', 'Function', 'Process', 'Interaction', 'Event', 'Service', 'Artifact'],
  Strategy: ['Resource', 'Capability', 'CourseOfAction', 'ValueStream'],
  Physical: ['Equipment', 'Facility', 'DistributionNetwork', 'Material'],
  Motivation: ['Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Constraint', 'Meaning', 'Value'],
  Implementation: ['WorkPackage', 'Deliverable', 'Event', 'Plateau', 'Gap'],
  Other: ['Location', 'Grouping'],
  Junction: ['Or', 'And'],
};
export const archimateDeclarations = [...Object.entries(archimateLayers).flatMap(([layer, elements]) => elements.map(element => `${layer}_${element}`)), 'boundary', 'Group'];
export const dotShapes = ['box', 'ellipse', 'diamond', 'oval', 'circle', 'doublecircle', 'cylinder', 'note'];

export const architectureRelations: Partial<Record<DiagramKind, [string, string][]>> = {
  c4: [['Rel', 'Directed relationship'], ['BiRel', 'Bidirectional relationship'], ['Rel_Back', 'Reverse relationship'],
    ['Rel_Neighbor', 'Neighbour'], ['BiRel_Neighbor', 'Bidirectional neighbour'], ['Rel_Back_Neighbor', 'Reverse neighbour'],
    ...['Up', 'Down', 'Left', 'Right'].flatMap(direction => [
      [`Rel_${direction}`, `Directed · ${direction}`], [`BiRel_${direction}`, `Bidirectional · ${direction}`],
    ] as [string, string][])],
  archimate: [
    ['Rel_Association', 'Association'], ['Rel_Association_dir', 'Directed association'], ['Rel_Composition', 'Composition'],
    ['Rel_Aggregation', 'Aggregation'], ['Rel_Assignment', 'Assignment'], ['Rel_Specialization', 'Specialization'],
    ['Rel_Serving', 'Serving'], ['Rel_Flow', 'Flow'], ['Rel_Realization', 'Realization'], ['Rel_Triggering', 'Triggering'],
    ['Rel_Access', 'Access'], ['Rel_Access_r', 'Read access'], ['Rel_Access_w', 'Write access'],
    ['Rel_Access_rw', 'Read/write access'], ['Rel_Influence', 'Influence'],
  ],
};

const archimateArrows: Record<string, string> = {
  Rel_Association: '--', Rel_Association_dir: '-->', Rel_Composition: '*--', Rel_Aggregation: 'o--',
  Rel_Assignment: '@-->>', Rel_Specialization: '--|>', Rel_Serving: '-->', Rel_Flow: '..>>',
  Rel_Realization: '..|>', Rel_Triggering: '-->>', Rel_Access: '..', Rel_Access_r: '<..',
  Rel_Access_w: '..>', Rel_Access_rw: '<..>', Rel_Influence: '..>',
};
export function architectureArrow(kind: DiagramKind, macro: string): string {
  if (kind === 'archimate') {
    const base = macro.replace(/_(Up|Down|Left|Right)$/i, '');
    return Object.hasOwn(archimateArrows, base) ? archimateArrows[base] : '-->';
  }
  const arrow = /^BiRel/.test(macro) ? '<-->' : /^Rel_Back/.test(macro) ? '<--' : '-->';
  const direction = macro.match(/_(Up|Down|Left|Right|U|D|L|R)$/i)?.[1].toLowerCase();
  return direction ? arrow.replace('--', `-${direction}-`) : arrow;
}
