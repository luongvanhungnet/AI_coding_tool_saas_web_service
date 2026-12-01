import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyCommands, createEmptyProject, parseCommandScript } from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import { generateFullStackBundle } from '../src/index.js';

describe('Vietnamese ecommerce example', () => {
  it('compiles a cinematic VND storefront with matching demo reviews and no demo login', () => {
    const source = readFileSync(new URL('../../../examples/ecommerce-advanced.dsl.md', import.meta.url), 'utf8');
    const parsed = parseCommandScript(source);
    expect(parsed.errors).toEqual([]);
    const result = applyCommands(createEmptyProject(), parsed.commands, defaultRegistry);
    expect(result.errors).toEqual([]);
    const project = result.project;
    expect(project.theme).toMatchObject({ currency: 'VND', locale: 'vi-VN' });
    expect(project.presentation).toBe('cinematic');
    expect(project.demoPack).toBe('books');

    const products = project.collections.find(collection => collection.id === 'products')?.seedData ?? [];
    const reviews = project.collections.find(collection => collection.id === 'reviews')?.seedData ?? [];
    expect(products).toHaveLength(3);
    expect(products.every(product => Number.isInteger(product.price) && Number(product.price) >= 1000)).toBe(true);
    expect(reviews.length).toBeGreaterThan(0);
    expect(reviews.every(review => products.some(product => product.id === review.productId))).toBe(true);
    const bundle = generateFullStackBundle(project);
    expect(Object.values(bundle).join('\n')).not.toContain(['Admin', '1234!'].join(''));
  });
});
