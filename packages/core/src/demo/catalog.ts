import { z } from 'zod';

export const PresentationSchema = z.enum(['cinematic', 'editorial', 'minimal']);
export const DemoPackIdSchema = z.enum(['outdoor', 'books', 'workspace']);
export type DemoPackId = z.infer<typeof DemoPackIdSchema>;

export const DemoProductsSchema = z.array(z.object({
  id: z.string().min(1), sku: z.string().min(1), name: z.string().min(1),
  price: z.number().positive(), stock: z.number().int().nonnegative(), description: z.string(),
})).min(1);

export const DemoPackSchema = z.object({
  id: DemoPackIdSchema, name: z.string(), description: z.string(),
  headline: z.string(), subtitle: z.string(), products: DemoProductsSchema,
});
export type DemoPack = z.infer<typeof DemoPackSchema>;

export const DEMO_PACKS: Record<DemoPackId, DemoPack> = {
  outdoor: {
    id: 'outdoor', name: 'Trail Supply',
    description: 'Camping, outdoor adventures, hiking and equipment stores.',
    headline: 'Make the outdoors yours.',
    subtitle: 'Trail-tested essentials for weekends under an open sky.',
    products: [
      { id: 'trail_tent', sku: 'OUT-101', name: 'Trailhead Tent', price: 149, stock: 17, description: 'A freestanding two-person shelter with a compact carry bag.' },
      { id: 'trail_bag', sku: 'OUT-102', name: 'Summit Sleeping Bag', price: 79, stock: 28, description: 'A lightweight synthetic sleeping bag for three-season camping.' },
      { id: 'trail_stove', sku: 'OUT-103', name: 'Basecamp Stove', price: 45, stock: 32, description: 'A compact folding stove for simple meals on the trail.' },
    ],
  },
  books: {
    id: 'books', name: 'Folio & Field',
    description: 'Bookstores, reading clubs, publishing and gifts for readers.',
    headline: 'Find your next good read.',
    subtitle: 'A small collection of stories and books to return to.',
    products: [
      { id: 'folio_stories', sku: 'BKS-101', name: 'The Quiet Coast', price: 19, stock: 22, description: 'A collection of fictional short stories set beside the sea.' },
      { id: 'folio_journal', sku: 'BKS-102', name: 'Field Notes for Readers', price: 14, stock: 38, description: 'A ruled reading journal with room for quotes and reflections.' },
      { id: 'folio_essay', sku: 'BKS-103', name: 'Between the Shelves', price: 22, stock: 15, description: 'Illustrated essays on libraries and the people who keep them.' },
    ],
  },
  workspace: {
    id: 'workspace', name: 'Form & Function',
    description: 'Desk accessories, electronics, home office and studio equipment.',
    headline: 'A better place to work.',
    subtitle: 'Useful objects for a quieter, more organized desk.',
    products: [
      { id: 'desk_light', sku: 'WRK-101', name: 'Pivot Desk Light', price: 89, stock: 14, description: 'A dimmable task lamp with an adjustable aluminum arm.' },
      { id: 'desk_mat', sku: 'WRK-102', name: 'Felt Desk Mat', price: 39, stock: 32, description: 'A soft recycled-felt surface with a non-slip backing.' },
      { id: 'desk_stand', sku: 'WRK-103', name: 'Oak Laptop Stand', price: 62, stock: 18, description: 'A solid oak riser with room for cable routing.' },
    ],
  },
};
