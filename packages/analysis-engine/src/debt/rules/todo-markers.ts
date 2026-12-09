import type { FileRule } from '../types';
import { PARSED } from './shared';

/** Markers that say something is wrong now, as opposed to something left for later. */
const DEFECT_MARKERS = new Set(['FIXME', 'HACK', 'XXX']);

export const todoMarkers: FileRule = {
  id: 'maintainability/todo-marker',
  version: 1,
  name: 'TODO, FIXME and HACK markers',
  description: 'A comment marks unfinished work or a known shortcut. Markers are debt the authors recorded themselves.',
  category: 'MAINTAINABILITY',
  languages: PARSED,
  detection: 'COMMENT',
  certainty: 'DEFINITE',
  defaultSeverity: 'INFO',
  maxSeverity: 'LOW',
  effortWeight: 0.5,
  thresholds: {},
  remediation: [
    'Do the work the marker describes, or delete the marker if it is no longer true.',
    'If it has to wait, move it to the issue tracker and reference the ticket in the comment.',
  ],
  documentation: 'maintainabilitytodo-marker',
  scope: 'file',
  detect(file) {
    return file.facts.markers.map((marker) => {
      const defect = DEFECT_MARKERS.has(marker.kind);
      return {
        filePath: file.path,
        startLine: marker.line,
        endLine: marker.line,
        symbol: null,
        scopeLine: null,
        title: `${marker.kind} comment`,
        description: `A comment on this line contains the marker ${marker.kind}: “${marker.text}”. The marker is found in comments only, written in capitals as a whole word.`,
        evidence: { metric: 'marker', marker: marker.kind, text: marker.text },
        severity: defect ? ('LOW' as const) : ('INFO' as const),
        aggravating: 0,
        // FIXME, HACK and XXX state a problem outright; TODO may only be a note.
        strength: defect ? 1 : 0.5,
        identity: `${marker.kind}:${marker.text}`,
      };
    });
  },
};
