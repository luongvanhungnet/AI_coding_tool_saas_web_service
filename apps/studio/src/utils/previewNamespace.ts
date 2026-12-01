import type { Project } from '@templateforge/core';

// Preview and Store Management use the same sandbox for each revision of the sample data.
export function previewNamespace(project: Pick<Project, 'id' | 'collections'>): string {
  const source = JSON.stringify(project.collections.map(collection => [collection.id, collection.seedData ?? []]));
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }
  return `tf_preview_${project.id}_${(hash >>> 0).toString(36)}`;
}
