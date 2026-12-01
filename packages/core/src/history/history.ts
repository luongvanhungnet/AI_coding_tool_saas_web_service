import type { Project } from '../schema/project.js';
import { deepClone } from '../security/validators.js';

export interface HistoryState {
  past: Project[];
  present: Project;
  future: Project[];
  maxEntries: number;
}

export interface ProjectSnapshot {
  id: string;
  projectId: string;
  label: string;
  createdAt: string;
  project: Project;
}

export function createHistoryState(initial: Project, maxEntries = 50): HistoryState {
  return {
    past: [],
    present: deepClone(initial),
    future: [],
    maxEntries,
  };
}

export function pushHistory(state: HistoryState, next: Project): HistoryState {
  const past = [...state.past, deepClone(state.present)];
  if (past.length > state.maxEntries) {
    past.shift();
  }
  return {
    ...state,
    past,
    present: deepClone(next),
    future: [],
  };
}

export function undoHistory(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    ...state,
    past: state.past.slice(0, -1),
    present: deepClone(previous),
    future: [deepClone(state.present), ...state.future],
  };
}

export function redoHistory(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    ...state,
    past: [...state.past, deepClone(state.present)],
    present: deepClone(next),
    future: state.future.slice(1),
  };
}

export function createSnapshot(project: Project, label: string): ProjectSnapshot {
  return {
    id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: project.id,
    label,
    createdAt: new Date().toISOString(),
    project: deepClone(project),
  };
}
