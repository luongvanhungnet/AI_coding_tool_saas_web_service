import type { Project } from '../schema/project.js';
import { deepClone } from '../security/validators.js';

export const DEFAULT_HISTORY_MAX_ENTRIES = 50;

export interface HistoryState<T = Project> {
  past: T[];
  present: T;
  future: T[];
  maxEntries: number;
}

export interface HistoryManagerOptions<T = Project> {
  maxEntries?: number;
  serialize?: (value: T) => string;
  clone?: (value: T) => T;
}

export interface ProjectSnapshot {
  id: string;
  projectId: string;
  label: string;
  createdAt: string;
  project: Project;
}

interface HistoryFrame<T> {
  snapshot: T;
  serialized: string;
}

function normalizeMaxEntries(maxEntries?: number): number {
  if (typeof maxEntries !== 'number' || !Number.isFinite(maxEntries)) {
    return DEFAULT_HISTORY_MAX_ENTRIES;
  }
  return Math.max(0, Math.floor(maxEntries));
}

export function canonicalSerialize(value: unknown): string {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'boolean' || type === 'string') {
    return JSON.stringify(value);
  }
  if (type === 'number') {
    return Number.isFinite(value as number) ? JSON.stringify(value) : 'null';
  }
  if (type === 'undefined' || type === 'function' || type === 'symbol') {
    return 'undefined';
  }

  const maybeToJson = value as { toJSON?: () => unknown };
  if (typeof maybeToJson.toJSON === 'function') {
    return canonicalSerialize(maybeToJson.toJSON());
  }

  if (Array.isArray(value)) {
    const items = value.map((entry) => {
      const entryType = typeof entry;
      if (entry === undefined || entryType === 'function' || entryType === 'symbol') {
        return 'null';
      }
      return canonicalSerialize(entry);
    });
    return `[${items.join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const pairs: string[] = [];
  for (const key of keys) {
    const fieldValue = record[key];
    const fieldType = typeof fieldValue;
    if (fieldValue === undefined || fieldType === 'function' || fieldType === 'symbol') {
      continue;
    }
    pairs.push(`${JSON.stringify(key)}:${canonicalSerialize(fieldValue)}`);
  }
  return `{${pairs.join(',')}}`;
}

/**
 * Fixed-capacity circular buffer supporting O(1) push with oldest-entry eviction
 * and O(1) LIFO pop while keeping memory strictly bounded.
 */
class BoundedRingStack<T> {
  private readonly capacity: number;
  private readonly buffer: Array<T | undefined>;
  private head = 0;
  private count = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.buffer = new Array<T | undefined>(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(item: T): void {
    if (this.capacity === 0) return;
    if (this.count < this.capacity) {
      this.buffer[(this.head + this.count) % this.capacity] = item;
      this.count += 1;
    } else {
      this.buffer[this.head] = item;
      this.head = (this.head + 1) % this.capacity;
    }
  }

  pop(): T | undefined {
    if (this.count === 0) return undefined;
    this.count -= 1;
    const tailIndex = (this.head + this.count) % this.capacity;
    const item = this.buffer[tailIndex];
    this.buffer[tailIndex] = undefined;
    return item;
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.head = 0;
    this.count = 0;
  }

  toArray(): T[] {
    const result: T[] = [];
    for (let i = 0; i < this.count; i += 1) {
      const item = this.buffer[(this.head + i) % this.capacity];
      if (item !== undefined) {
        result.push(item);
      }
    }
    return result;
  }
}

export class HistoryManager<T = Project> {
  private readonly _maxEntries: number;
  private readonly serialize: (value: T) => string;
  private readonly clone: (value: T) => T;
  private readonly past: BoundedRingStack<HistoryFrame<T>>;
  private readonly future: HistoryFrame<T>[] = [];
  private _present: T;
  private _presentSerialized: string;

  constructor(initial: T, maxEntriesOrOptions?: number | HistoryManagerOptions<T>) {
    const opts: HistoryManagerOptions<T> =
      typeof maxEntriesOrOptions === 'number'
        ? { maxEntries: maxEntriesOrOptions }
        : (maxEntriesOrOptions ?? {});

    this._maxEntries = normalizeMaxEntries(opts.maxEntries);
    this.serialize = opts.serialize ?? canonicalSerialize;
    this.clone = opts.clone ?? deepClone;
    this.past = new BoundedRingStack<HistoryFrame<T>>(this._maxEntries);
    this._present = this.clone(initial);
    this._presentSerialized = this.serialize(this._present);
  }

  get maxEntries(): number {
    return this._maxEntries;
  }

  get canUndo(): boolean {
    return this.past.size > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoCount(): number {
    return this.past.size;
  }

  get redoCount(): number {
    return this.future.length;
  }

  get present(): T {
    return this.clone(this._present);
  }

  getPresent(): T {
    return this.clone(this._present);
  }

  push(next: T): boolean {
    const nextSerialized = this.serialize(next);
    if (nextSerialized === this._presentSerialized) {
      return false;
    }

    this.past.push({
      snapshot: this._present,
      serialized: this._presentSerialized,
    });
    this._present = this.clone(next);
    this._presentSerialized = nextSerialized;
    this.future.length = 0;
    return true;
  }

  undo(): T | null {
    const previous = this.past.pop();
    if (!previous) return null;

    this.future.push({
      snapshot: this._present,
      serialized: this._presentSerialized,
    });
    this._present = previous.snapshot;
    this._presentSerialized = previous.serialized;
    return this.clone(this._present);
  }

  redo(): T | null {
    const next = this.future.pop();
    if (!next) return null;

    this.past.push({
      snapshot: this._present,
      serialized: this._presentSerialized,
    });
    this._present = next.snapshot;
    this._presentSerialized = next.serialized;
    return this.clone(this._present);
  }

  clear(nextPresent?: T): void {
    this.past.clear();
    this.future.length = 0;
    if (nextPresent !== undefined) {
      this._present = this.clone(nextPresent);
      this._presentSerialized = this.serialize(this._present);
    }
  }

  toState(): HistoryState<T> {
    const pastEntries = this.past.toArray().map((frame) => this.clone(frame.snapshot));
    const futureEntries: T[] = [];
    for (let i = this.future.length - 1; i >= 0; i -= 1) {
      futureEntries.push(this.clone(this.future[i].snapshot));
    }
    return {
      past: pastEntries,
      present: this.clone(this._present),
      future: futureEntries,
      maxEntries: this._maxEntries,
    };
  }

  static fromState<T = Project>(
    state: HistoryState<T>,
    options?: Omit<HistoryManagerOptions<T>, 'maxEntries'>,
  ): HistoryManager<T> {
    const manager = new HistoryManager<T>(state.present, {
      ...options,
      maxEntries: state.maxEntries,
    });

    const cap = manager.maxEntries;
    const pastSlice = cap === 0 ? [] : state.past.slice(-cap);
    for (const entry of pastSlice) {
      const cloned = manager.clone(entry);
      manager.past.push({
        snapshot: cloned,
        serialized: manager.serialize(cloned),
      });
    }

    for (let i = state.future.length - 1; i >= 0; i -= 1) {
      const cloned = manager.clone(state.future[i]);
      manager.future.push({
        snapshot: cloned,
        serialized: manager.serialize(cloned),
      });
    }

    return manager;
  }
}

export function createHistoryState<T = Project>(
  initial: T,
  maxEntries = DEFAULT_HISTORY_MAX_ENTRIES,
): HistoryState<T> {
  return {
    past: [],
    present: deepClone(initial),
    future: [],
    maxEntries: normalizeMaxEntries(maxEntries),
  };
}

export function canUndoHistory<T = Project>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedoHistory<T = Project>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

function appendBoundedPast<T>(past: T[], entry: T, maxEntries: number): T[] {
  if (maxEntries <= 0) return [];
  const clonedEntry = deepClone(entry);
  if (maxEntries === 1) return [clonedEntry];
  return [...past.slice(-(maxEntries - 1)), clonedEntry];
}

export function pushHistory<T = Project>(state: HistoryState<T>, next: T): HistoryState<T> {
  const maxEntries = normalizeMaxEntries(state.maxEntries);
  if (canonicalSerialize(next) === canonicalSerialize(state.present)) {
    return state;
  }

  return {
    ...state,
    maxEntries,
    past: appendBoundedPast(state.past, state.present, maxEntries),
    present: deepClone(next),
    future: [],
  };
}

export function undoHistory<T = Project>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    ...state,
    past: state.past.slice(0, -1),
    present: deepClone(previous),
    future: [deepClone(state.present), ...state.future],
  };
}

export function redoHistory<T = Project>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const maxEntries = normalizeMaxEntries(state.maxEntries);
  const next = state.future[0];

  return {
    ...state,
    maxEntries,
    past: appendBoundedPast(state.past, state.present, maxEntries),
    present: deepClone(next),
    future: state.future.slice(1),
  };
}

export function clearHistory<T = Project>(state: HistoryState<T>, nextPresent?: T): HistoryState<T> {
  return {
    ...state,
    maxEntries: normalizeMaxEntries(state.maxEntries),
    past: [],
    present: deepClone(nextPresent !== undefined ? nextPresent : state.present),
    future: [],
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
