import { openDB, type IDBPDatabase } from 'idb';
import type { Project, ProjectSnapshot } from '@templateforge/core';

const DB_NAME = 'templateforge_studio_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_SNAPSHOTS = 'snapshots';
const LAST_PROJECT_KEY = 'tf_studio_last_project_id';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          const snapStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
          snapStore.createIndex('projectId', 'projectId', { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

export async function listStoredProjects(): Promise<Project[]> {
  const db = await getDb();
  const all = (await db.getAll(STORE_PROJECTS)) as Project[];
  return all.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function loadStoredProject(id: string): Promise<Project | undefined> {
  const db = await getDb();
  return (await db.get(STORE_PROJECTS, id)) as Project | undefined;
}

export async function saveStoredProject(project: Project): Promise<void> {
  const db = await getDb();
  await db.put(STORE_PROJECTS, project);
  try {
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
  } catch {
    // ignore
  }
}

export async function deleteStoredProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_PROJECTS, id);
  const snaps = await listStoredSnapshots(id);
  for (const s of snaps) {
    await db.delete(STORE_SNAPSHOTS, s.id);
  }
}

export async function saveStoredSnapshot(snapshot: ProjectSnapshot): Promise<void> {
  const db = await getDb();
  await db.put(STORE_SNAPSHOTS, snapshot);
}

export async function listStoredSnapshots(projectId: string): Promise<ProjectSnapshot[]> {
  const db = await getDb();
  const index = db.transaction(STORE_SNAPSHOTS).store.index('projectId');
  const items = (await index.getAll(projectId)) as ProjectSnapshot[];
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getLastProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}
