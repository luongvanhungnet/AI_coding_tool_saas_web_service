import { AUTH_COMPANION_FILE, AUTH_COMPANION_TEMPLATES } from '../auth/companion.js';
import type { DemoPackId } from './catalog.js';
import type { Project } from '../schema/project.js';

export const CINEMATIC_FONT_FILES = [
  'cinematic-display.ttf', 'cinematic-accent.ttf',
  'cinematic-display-OFL.txt', 'cinematic-accent-OFL.txt',
] as const;

export const CINEMATIC_IMAGE_VIEWS = ['story', 'scene-1', 'scene-2', 'scene-3'] as const;

export function demoMediaFiles(project: Pick<Project, 'demoPack' | 'presentation'> & Partial<Pick<Project, 'pages'>>): string[] {
  const files: string[] = [];
  if (project.pages?.some(page => Object.values(page.components).some(component =>
    AUTH_COMPANION_TEMPLATES.some(template => component.templateId === template)))) {
    files.push(AUTH_COMPANION_FILE);
  }
  if (project.presentation === 'cinematic') {
    const pack = project.demoPack ?? 'workspace';
    files.push(pack + '.jpg', ...CINEMATIC_IMAGE_VIEWS.map(view => pack + '-' + view + '.jpg'),
      ...(project.demoPack ? [pack + '.mp4'] : []), ...CINEMATIC_FONT_FILES);
  } else if (project.presentation === 'editorial' && project.demoPack) {
    files.push(project.demoPack + '.jpg');
  }
  return files;
}

export function mediaPath(base: string, pack: DemoPackId, extension: 'jpg' | 'mp4'): string {
  return base + 'demo-media/' + pack + '.' + extension;
}

export interface StorefrontStory {
  title: string;
  description: string;
  highlights: Array<{ title: string; description: string }>;
}

export const STOREFRONT_STORIES: Record<DemoPackId | 'default', StorefrontStory> = {
  books: {
    title: 'Make time for a good book.',
    description: 'Build a reading stack you will look forward to opening. Start with short fiction, collect the lines you want to remember in a reading journal, or lose track of time in an illustrated essay.',
    highlights: [
      { title: 'Fiction for a quiet evening', description: 'Dip into short stories set beside the sea.' },
      { title: 'Keep the lines that stay with you', description: 'Use a journal to record quotes, reflections, and what you want to read next.' },
      { title: 'Explore the world behind the shelves', description: 'Read illustrated essays on libraries and the people who keep them.' },
    ],
  },
  outdoor: {
    title: 'Take the weekend outside.',
    description: 'Start with shelter, a warm place to sleep, and something hot to eat. Explore practical gear for an overnight trip.',
    highlights: [
      { title: 'Pitch your shelter', description: 'Compare compact gear for carrying and setting up camp.' },
      { title: 'Sleep under the stars', description: 'Browse sleep gear for cool nights and early mornings.' },
      { title: 'Cook at camp', description: 'Pack simple equipment for a hot meal at the end of the trail.' },
    ],
  },
  workspace: {
    title: 'Make your desk work for you.',
    description: 'A few practical changes can make a desk feel more comfortable. Browse lighting, surface accessories, and stands for your daily setup.',
    highlights: [
      { title: 'Light the work in front of you', description: 'Find adjustable lighting for reading or focused work.' },
      { title: 'Give everyday objects a place', description: 'Use a desk mat to define your working area.' },
      { title: 'Bring your screen up', description: 'Explore stands that raise a laptop and leave room for cables.' },
    ],
  },
  default: {
    title: 'Find something that fits.',
    description: 'Explore the current collection, compare prices and availability, and open any product to see its details.',
    highlights: [
      { title: 'Find what you need', description: 'Search by product name or narrow the collection by category.' },
      { title: 'Compare before you decide', description: 'Open a product to review its price, description, and stock.' },
      { title: 'Review your cart', description: 'Check quantities and available payment methods before placing an order.' },
    ],
  },
};

export const CINEMATIC_BURST_KEYFRAMES: Keyframe[] = [
  { filter: 'brightness(1.62) saturate(1.45)', boxShadow: '0 0 7px 2px #fff3b0, 0 0 19px 5px #ec99ff' },
  { offset: .32, filter: 'brightness(1.27) saturate(1.25)', boxShadow: '0 0 16px 5px #f7a5ffc0, 0 0 36px 12px #87ddff80' },
  { filter: 'brightness(1) saturate(1)', boxShadow: '0 0 22px 12px #db9bff00, 0 0 45px 17px #87ddff00' },
];

export const CINEMATIC_PRESS_VARIANTS: Record<string, Keyframe[]> = {
  hero: [
    { filter: 'brightness(1.54)', boxShadow: '0 0 20px 4px #a4c9ffcc, 0 0 38px 8px #af90ff85' },
    { filter: 'brightness(1)', boxShadow: '0 0 28px 10px #a4c9ff00, 0 0 54px 14px #af90ff00' },
  ],
  buy: [
    { filter: 'brightness(1.45) saturate(1.5)', scale: '1.05 1.08', boxShadow: '0 0 15px 5px #ffbc689c' },
    { offset: .46, scale: '1.075 1', boxShadow: '0 0 24px 8px #ef7b9880' },
    { filter: 'brightness(1)', scale: '1', boxShadow: '0 0 30px 13px #ef7b9800' },
  ],
  discover: [
    { boxShadow: '0 0 0 0 #b4ffc6e0, 0 0 0 0 #72cebf8c' },
    { offset: .38, boxShadow: '0 0 0 4px #b4ffc6aa, 0 0 0 8px #72cebf60' },
    { boxShadow: '0 0 0 9px #b4ffc600, 0 0 0 17px #72cebf00' },
  ],
  'reel-prev': [{ translate: '-7px 1px', filter: 'brightness(1.3)' }, { translate: '0 0', filter: 'brightness(1)' }],
  'reel-next': [{ translate: '7px 1px', filter: 'brightness(1.3)' }, { translate: '0 0', filter: 'brightness(1)' }],
};

export function animateCinematicPress(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const control = target.closest('button:not(:disabled), summary');
  if (!control || typeof control.animate !== 'function') return;
  control.getAnimations().find(animation => animation.id === 'tf-button-burst')?.cancel();
  if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  const role = control.getAttribute('data-cinematic-role') ?? '';
  if (role === 'nav' || role === 'details') return;
  const burst = control.animate(CINEMATIC_PRESS_VARIANTS[role] ?? CINEMATIC_BURST_KEYFRAMES, { duration: 430, easing: 'ease-out' });
  burst.id = 'tf-button-burst';
}

export const STOREFRONT_PRESENTATION_CSS = `
.tf-brand-cinematic { position: relative; isolation: isolate; background: #101722 !important; }
.tf-site-backdrop { position: absolute; inset: 0; z-index: -1; overflow: clip; pointer-events: none; }
.tf-site-viewport { position: sticky; top: 0; height: 100dvh; overflow: clip; background: #101722; }
.tf-site-viewport img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; object-position: center; }
.tf-broadcast-middle { opacity: 0; object-position: 60% 50% !important; }
.tf-broadcast-finale { opacity: 0; object-position: 40% 55% !important; }
.tf-site-viewport::before {
  content: ""; position: absolute; z-index: 1; inset: 0; opacity: 0; pointer-events: none;
  background: linear-gradient(104deg, transparent 46%, #98e9fe24 49%, #d6f8ff 50%, #f7b9ff45 51%, transparent 54%);
}

.tf-site-viewport::after { content: ""; position: absolute; inset: 0; background: linear-gradient(155deg, #0a1422a6 0%, #0a14225c 43%, #101722d9 100%); }
.tf-brand-cinematic .tf-store-navbar,
.tf-home-surface .tf-product-card { background: #111b29e8 !important; border-color: #d2e3ff36; color: #f4efe8 !important; }
.tf-brand-cinematic .tf-store-navbar nav button:not([style]) { color: inherit; }
.tf-brand-cinematic .tf-store-navbar nav button:hover { background: #b4d4ff20; }
.tf-home-surface { color: #f9f5ec; }
.tf-home-surface .tf-product-card span.font-bold { color: #d0e5ff !important; }
.tf-home-surface input[type=search], .tf-home-surface select { background: #111b29e8; border-color: #d2e3ff60; color: #f4efe8; }
.tf-home-surface .tf-landing-footer, .tf-home-surface .tf-faq { background: #101925c9; }
.tf-home-surface .tf-faq { padding-inline: 1rem; border-radius: .8rem; }
.tf-brand-cinematic .tf-inner-surface { border-radius: 1rem; }
@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-broadcast-middle { animation: tf-broadcast-wipe linear both; animation-timeline: scroll(nearest block); }
    .tf-broadcast-finale { animation: tf-broadcast-split linear both; animation-timeline: scroll(nearest block); }
    .tf-site-viewport::before { animation: tf-broadcast-seam linear both; animation-timeline: scroll(nearest block); }
  }
}
@keyframes tf-broadcast-wipe {
  0%, 5% { opacity: 0; clip-path: polygon(0 0, 0 0, 0 100%, 0 100%); }
  6% { opacity: 1; clip-path: polygon(0 0, 0 0, 0 100%, 0 100%); }
  26% { opacity: 1; clip-path: polygon(0 0, 65% 0, 37% 100%, 0 100%); }
  48%, 100% { opacity: 1; clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); }
}
@keyframes tf-broadcast-split {
  0%, 52% { opacity: 0; clip-path: inset(0 0 0 100%); }
  53% { opacity: 1; clip-path: inset(0 0 0 100%); }
  77%, 85% { opacity: 1; clip-path: inset(0 0 0 50%); }
  87%, 100% { opacity: 1; clip-path: inset(0); }
}
@keyframes tf-broadcast-seam {
  0%, 3% { opacity: 0; transform: translateX(-56%); }
  10% { opacity: .65; transform: translateX(-46%); }
  41% { opacity: .65; transform: translateX(41%); }
  49%, 52% { opacity: 0; transform: translateX(56%); }
  55% { opacity: .52; transform: translateX(50%); }
  77%, 84% { opacity: .44; transform: translateX(0); }
  87%, 100% { opacity: 0; transform: translateX(-3%); }
}
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-brand-cinematic .tf-landing-story { animation: tf-broadcast-story-in linear both; animation-timeline: view(); animation-range: entry 0% entry 82%; }
    .tf-reel { animation: tf-broadcast-reel-in linear both; animation-timeline: view(); animation-range: entry 0% entry 78%; }
  }
}
@keyframes tf-broadcast-story-in {
  from { clip-path: polygon(0 0, 26% 0, 0 100%, 0 100%); opacity: .55; }
  to { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); opacity: 1; }
}
@keyframes tf-broadcast-reel-in {
  from { clip-path: inset(14% 0 30%); opacity: .65; }
  to { clip-path: inset(0); opacity: 1; }
}
.tf-store-hero { position: relative; isolation: isolate; overflow: hidden; }
.tf-store-content { position: relative; z-index: 1; display: grid; gap: .9rem; }
.tf-store-content > h1 { margin: 0; text-wrap: balance; }
.tf-store-media { overflow: hidden; }
.tf-store-media > img, .tf-store-media > video { width: 100%; height: 100%; object-fit: cover; display: block; }
.tf-cinematic { min-height: clamp(25rem, 51vw, 39rem); display: flex; justify-content: end; padding: clamp(1.75rem, 6vw, 5rem); }
.tf-cinematic > .tf-store-media { position: absolute; inset: 0; z-index: -2; }
.tf-cinematic > .tf-store-media > video { position: absolute; inset: 0; }
.tf-cinematic::before { content: ""; position: absolute; z-index: -1; inset: 0; background: linear-gradient(20deg, #071019f5 0%, #0710198c 52%, #07101925 95%); pointer-events: none; }
.tf-cinematic .tf-store-content { max-width: 47rem; }
.tf-cinematic h1 { font-size: clamp(2.6rem, 7vw, 6rem); line-height: .98; letter-spacing: -.055em; }
.tf-cinematic p, .tf-editorial p { font-size: clamp(.95rem, 1.5vw, 1.15rem); }
.tf-editorial { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); min-height: 26rem; padding: 0; background: #f4eee4 !important; color: #272522; }
.tf-editorial:not(:has(> .tf-store-media)) { grid-template-columns: 1fr; }
.tf-editorial > .tf-store-media { grid-column: 2; grid-row: 1; min-height: 100%; }
.tf-editorial .tf-store-content { grid-column: 1; grid-row: 1; padding: clamp(1.5rem, 4vw, 4rem); align-content: center; }
.tf-editorial h1 { font-family: Georgia, serif; font-size: clamp(2.3rem, 5vw, 5rem); font-weight: 400; line-height: 1.02; letter-spacing: -.04em; }
.tf-editorial p, .tf-minimal p { color: inherit; opacity: .85; }
.tf-editorial button, .tf-minimal button { border: 1px solid currentColor; }
.tf-minimal { background: transparent !important; color: inherit; border: 1px solid #8884; box-shadow: none; border-radius: .5rem; padding: clamp(1rem, 3vw, 2.25rem); }
.tf-minimal .tf-store-badge, .tf-minimal .tf-store-promo { display: none; }
.tf-brand-minimal .tf-product-card { box-shadow: none; border-radius: .4rem; }
.tf-brand-editorial .tf-product-card { border-color: #c6ad8d80; border-radius: .35rem; }
.tf-brand-editorial .tf-product-card h3 { font-family: Georgia, serif; font-size: 1.3rem; }
.tf-brand-cinematic .tf-product-card { border-radius: 1rem; }
@media (prefers-reduced-motion: no-preference) {
  .tf-brand-cinematic .tf-product-card { transition: transform .2s ease, box-shadow .2s ease; }
  .tf-brand-cinematic .tf-product-card:hover { transform: translateY(-4px); box-shadow: 0 9px 22px #18202f24; }
}
.tf-product-rail { --tf-card-width: min(62%, 32rem); --tf-card-gap: 1rem; position: relative; display: flex; gap: var(--tf-card-gap); overflow-x: auto; overflow-y: hidden; padding: .6rem 0 1rem; scroll-snap-type: x mandatory; overscroll-behavior-inline: contain; scrollbar-width: none; }
.tf-product-rail::-webkit-scrollbar { display: none; }
.tf-product-rail::after { content: ""; flex: 0 0 max(0px, calc(100% - var(--tf-card-width) - var(--tf-card-gap))); }
.tf-product-rail > .tf-product-card { flex: 0 0 var(--tf-card-width); min-width: 0; min-height: 13.5rem; padding: clamp(1rem, 2.5vw, 2rem); scroll-snap-align: start; scroll-snap-stop: always; }
.tf-product-rail h3 { font-size: clamp(1.3rem, 3vw, 2.1rem); letter-spacing: -.035em; }
.tf-rail-controls { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.tf-rail-console {
  flex: 1 1 30rem; min-width: 0; max-width: 36rem; padding: .22rem clamp(.6rem,3vw,1.4rem) .15rem;
  border: 1px solid transparent; border-radius: 1.3rem;
  background: linear-gradient(135deg,#2c2047,#111b31 50%,#1d3c4b) padding-box,
              linear-gradient(115deg,#ffbd9b,#e89bff 42%,#a7aaff 68%,#77eadb) border-box;
  box-shadow: 0 0 1.55rem #c779ff3a, inset 0 1px #fbf2ff30;
}
.tf-rail-scrubber { position: relative; isolation: isolate; display: grid; align-items: center; height: 2.6rem; }
.tf-rail-scrubber::before {
  content: ""; position: absolute; z-index: -1; inset: 50% .7rem auto; height: .42rem;
  transform: translateY(-50%); border-radius: 999px;
  background:
    linear-gradient(90deg,#ffb28f,#eea5ff 38%,#8cbfff 70%,#83f6df) 0 / var(--tf-rail-progress) 100% no-repeat,
    linear-gradient(90deg,#94549980,#5667bfab,#349c9c9e);
  box-shadow: 0 0 .75rem #dcb4ff73, inset 0 1px #fbf2ff50;
}
.tf-rail-range {
  appearance: none; display: block; width: 100%; height: 2.55rem; padding: 0;
  margin: 0; cursor: ew-resize; background: transparent; touch-action: pan-y;
}
.tf-rail-range::-webkit-slider-runnable-track { background: transparent; }
.tf-rail-range::-moz-range-track { background: transparent; }
.tf-rail-range::-webkit-slider-thumb {
  appearance: none; width: 1.4rem; height: 1.4rem; border: 2px solid #fcf3ff; border-radius: 50%;
  background: radial-gradient(circle at 32% 27%,#fffadb 0%,#ffc2fb 31%,#9f89ff 58%,#5de3ea 100%);
  box-shadow: 0 0 .4rem 2px #efd4ff99, 0 0 1rem #f0a4ff, 0 0 1.7rem #69dcffb8;
}
.tf-rail-range::-moz-range-thumb {
  width: 1.2rem; height: 1.2rem; border: 2px solid #fcf3ff; border-radius: 50%;
  background: radial-gradient(circle at 32% 27%,#fffadb,#ffc2fb 31%,#9f89ff 58%,#5de3ea);
  box-shadow: 0 0 .4rem 2px #efd4ff99, 0 0 1rem #f0a4ff, 0 0 1.7rem #69dcffb8;
}
.tf-rail-range:focus-visible { outline: 2px solid #f9d1ff; outline-offset: 1px; border-radius: .55rem; }
.tf-rail-console .tf-rail-points { justify-content: safe center; max-width: none; }
.tf-rail-console .tf-rail-point { height: 1.8rem; }
.tf-rail-console .tf-rail-point::before { background: linear-gradient(135deg,#efabf5,#8ebeff); }
.tf-rail-console .tf-rail-point[aria-pressed=true]::before { box-shadow: 0 0 .8rem #eea7ff; }
@media (prefers-reduced-motion: no-preference) {
  .tf-rail-console { transition: box-shadow .22s ease; }
  .tf-rail-console:is(:hover,:focus-within) { box-shadow: 0 0 1.65rem #e593ff70, 0 .3rem 2.2rem #77c9f647, inset 0 1px #fbf2ff40; }
  .tf-rail-range:active::-webkit-slider-thumb { transform: scale(1.19); filter: brightness(1.23); }
  .tf-rail-range:active::-moz-range-thumb { transform: scale(1.19); filter: brightness(1.23); }
}
.tf-rail-arrow { border: 1px solid #8886; border-radius: 50%; width: 2.75rem; height: 2.75rem; font-size: 1.35rem; }
.tf-rail-arrow:disabled { opacity: .35; }
.tf-rail-points { display: flex; gap: .25rem; max-width: 68%; overflow-x: auto; }
.tf-rail-point { display: grid; place-items: center; width: 1.5rem; min-width: 1.5rem; height: 2.75rem; }
.tf-rail-point::before { content: ""; width: .46rem; height: .46rem; border-radius: 99px; background: currentColor; opacity: .35; }
.tf-rail-point[aria-pressed=true]::before { width: 1.15rem; opacity: 1; }
.tf-rail-arrow:focus-visible, .tf-rail-point:focus-visible, .tf-product-rail:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.tf-cinematic::after { content: ""; position: absolute; inset: 0; z-index: 0; pointer-events: none; background: radial-gradient(circle at var(--tf-spot-x, 75%) var(--tf-spot-y, 26%), #f3d1a41f, transparent 34%); }
@media (max-width: 700px) { .tf-product-rail { --tf-card-width: 86%; } }
@media (prefers-reduced-motion: no-preference) {
  .tf-product-rail { scroll-behavior: smooth; }
  .tf-rail-point::before { transition: width .24s ease, opacity .24s ease; }
  
  .tf-cinematic .tf-store-content > h1 { animation: tf-hero-enter .85s .12s both; }
  .tf-cinematic .tf-store-content > p { animation: tf-hero-enter .8s .25s both; }
  .tf-cinematic .tf-store-content > div { animation: tf-hero-enter .72s .33s both; }
}
@supports (animation-timeline: view(inline)) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-product-rail > .tf-product-card { animation: tf-swipe-reveal linear both; animation-timeline: view(inline); animation-range: entry 0% entry 90%; }
  }
}
@keyframes tf-swipe-reveal { from { opacity: .5; scale: .96; } to { opacity: 1; scale: 1; } }
.tf-landing { display: grid; gap: clamp(2.75rem, 7vw, 6rem); margin-top: clamp(1.5rem, 5vw, 4rem); padding-bottom: clamp(2rem, 6vw, 5rem); }
.tf-landing h2 { font-size: clamp(1.9rem, 5vw, 4rem); line-height: 1; letter-spacing: -.05em; text-wrap: balance; }
.tf-landing p { line-height: 1.65; }
.tf-reel { min-width: 0; display: grid; gap: 1rem; }
.tf-reel-track { position: relative; display: flex; width: 100%; overflow: auto hidden; scrollbar-width: thin; scroll-snap-type: x mandatory; overscroll-behavior-inline: contain; border-radius: 1.55rem; }
.tf-reel-scene {
  --tf-scene-glow: #d06ab3a6;
  position: relative; isolation: isolate; overflow: hidden; flex: 0 0 100%; min-width: 0;
  min-height: clamp(24rem, 54vw, 42rem); display: flex; align-items: end;
  scroll-snap-align: start; scroll-snap-stop: always;
  background: #18213c; view-timeline-name: --tf-film-scene; view-timeline-axis: inline;
}
.tf-reel-scene:nth-child(2) { --tf-scene-glow: #866cf6a6; background: #201637; }
.tf-reel-scene:nth-child(3) { --tf-scene-glow: #1ac1baa0; background: #142e38; }
.tf-reel-media { position: absolute; inset: 0; z-index: -2; transform: scale(1.1); }
.tf-reel-media > :is(img, video) { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.tf-reel-scene:first-child img { object-position: 25% 50%; filter: sepia(.16) saturate(1.25); }
.tf-reel-scene:last-child img { object-position: 77% 50%; filter: hue-rotate(22deg) saturate(1.38); }
.tf-reel-scene::after { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; background: linear-gradient(8deg,#0a101bf7,#11162680 48%,transparent 80%), radial-gradient(ellipse at 79% 18%,var(--tf-scene-glow),transparent 62%); }
.tf-reel-copy { display: grid; gap: 1rem; padding: clamp(1.55rem, 6vw, 5rem); max-width: 53rem; }
.tf-reel-copy h3 { font-family: "Cinematic Accent",Georgia,serif; font-style: italic; font-weight: 730; font-size: clamp(2.8rem,7.4vw,6.6rem); line-height: 1.02; letter-spacing: -.04em; text-wrap: balance; color: #ffe0ef; }
.tf-reel-copy p { color: #faf6ff; font-size: clamp(.95rem,2vw,1.17rem); max-width: 32rem; }
.tf-reel-controls { display: flex; align-items: center; justify-content: center; gap: 1rem; }
.tf-reel-seek { display: flex; gap: .38rem; }
.tf-reel-seek button { width: clamp(2.1rem, 7vw, 4rem); height: 2.75rem; display: grid; place-items: center; }
.tf-reel-seek button::before { content: ""; display: block; width: 100%; height: 3px; border-radius: 99px; background: #c8cde463; }
.tf-reel-seek button[aria-current=true]::before { background: linear-gradient(90deg,#ffbcaa,#edbfff,#99f1e4); box-shadow: 0 0 1rem #f5bded90; }
.tf-reel-track:focus-visible { outline: 2px solid #dec8ff; outline-offset: 3px; }
@supports (background-clip: text) {
  .tf-reel-copy h3 { background: var(--tf-title-spectrum); background-clip: text; color: transparent; filter: drop-shadow(0 .08em .2em #120f21a0); }
}
@media (prefers-reduced-motion: no-preference) {
  .tf-reel-track { scroll-behavior: smooth; }
  .tf-reel-seek button::before { transition: box-shadow .24s ease; }
}
@supports (animation-timeline: view(inline)) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-reel-media { animation: tf-reel-pan linear both; animation-timeline: --tf-film-scene; animation-range: cover 0% cover 100%; }
    .tf-reel-copy { animation: tf-reel-caption linear both; animation-timeline: --tf-film-scene; animation-range: cover 0% cover 100%; }
    .tf-reel-scene::before {
      content: ""; position: absolute; z-index: 2; inset: 0; pointer-events: none;
      background: linear-gradient(103deg, transparent 39%, #a5d9ff22 47%, #fbd9ffbd 50%, #adf4fd18 54%, transparent 62%);
      animation: tf-broadcast-horizontal-sweep linear both; animation-timeline: --tf-film-scene;
      animation-range: cover 0% cover 100%;
    }
    .tf-reel-scene:nth-child(2)::before {
      background: linear-gradient(90deg, #7dbdd839 0 49.75%, #c3f3ffe6 49.75% 50.25%, #d0a6fc2e 50.25% 100%);
      animation-name: tf-broadcast-horizontal-split;
    }

  }
}
@keyframes tf-reel-pan { 0% { transform: translateX(-6%) scale(1.2); } 50% { transform: translateX(0) scale(1.12); } 100% { transform: translateX(6%) scale(1.2); } }
@keyframes tf-broadcast-horizontal-sweep {
  0% { transform: translateX(-55%); opacity: 0; }
  14% { opacity: .56; }
  34%, 66% { opacity: 0; }
  50% { transform: translateX(55%); }
  67% { transform: translateX(-55%); }
  84% { opacity: .38; }
  100% { transform: translateX(55%); opacity: 0; }
}
@keyframes tf-broadcast-horizontal-split {
  0% { clip-path: inset(0 100% 0 0); opacity: 0; }
  18% { clip-path: inset(0 35% 0 0); opacity: .7; }
  38%, 62% { clip-path: inset(0); opacity: 0; }
  82% { clip-path: inset(0 0 0 40%); opacity: .62; }
  100% { clip-path: inset(0 0 0 100%); opacity: 0; }
}
@keyframes tf-reel-caption {
  0% { transform: translateX(7.5%) translateY(9px); opacity: .25; }
  40%, 60% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(-6.5%) translateY(-5px); opacity: .3; }
}
@media (max-width: 600px) { .tf-reel-scene { min-height: min(67svh,33rem); } }
.tf-landing-story { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); min-height: 26rem; border-radius: 1.4rem; overflow: hidden; background: #111c28; color: #f6f3ed; }
.tf-landing-story:not(:has(img)) { grid-template-columns: 1fr; }
.tf-landing-story img { width: 100%; height: 100%; min-height: 15rem; object-fit: cover; }
.tf-landing-story-body { display: grid; align-content: center; justify-items: start; gap: 1.1rem; padding: clamp(1.5rem, 5vw, 4.5rem); }
.tf-landing-story-body p, .tf-faq p { opacity: .86; }
.tf-faq { margin-top: 1.5rem; border-top: 1px solid #8885; }
.tf-faq details { border-bottom: 1px solid #8885; }
.tf-faq summary { display: flex; justify-content: space-between; align-items: center; gap: 1rem; cursor: pointer; list-style: none; padding: 1rem .25rem; font-weight: 650; }
.tf-faq summary::after { content: "+"; font-size: 1.3rem; }
.tf-faq details[open] summary::after { content: "?"; }
.tf-faq p { padding: .15rem .25rem 1rem; }
.tf-landing-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1.5rem; padding: clamp(1.25rem, 4vw, 3rem); border-radius: 1.35rem; background: #8882; }
.tf-landing-actions { display: flex; flex-wrap: wrap; gap: .6rem; }
.tf-landing-action { padding: .65rem 1rem; border: 1px solid currentColor; border-radius: .65rem; font-weight: 650; }
.tf-catalog-heading { scroll-margin-top: 1rem; }
.tf-brand-cinematic button:focus-visible, .tf-brand-cinematic summary:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .tf-brand-cinematic { scroll-behavior: smooth; }
  .tf-brand-cinematic button, .tf-brand-cinematic summary { transition: translate .18s ease, scale .15s ease, filter .18s ease, box-shadow .18s ease; }
  .tf-brand-cinematic button:not(:disabled):hover, .tf-brand-cinematic summary:hover { translate: 0 -2px; filter: brightness(1.09); }
  .tf-brand-cinematic button:not(:disabled):active, .tf-brand-cinematic summary:active { translate: 0 4px; scale: 1.05; }
  .tf-faq details[open] p { animation: tf-hero-enter .25s ease-out both; }
}
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-landing-reveal { animation: tf-hero-enter linear both; animation-timeline: view(); animation-range: entry 0% entry 75%; }
  }
}
@media (max-width: 720px) {
  .tf-landing-story { grid-template-columns: 1fr; }
  .tf-landing-story img { max-height: 17rem; }
}
.tf-minimal h1 { font-size: clamp(1.5rem, 3vw, 2.4rem); }
@media (prefers-reduced-motion: no-preference) {
  .tf-cinematic .tf-store-content { animation: tf-hero-enter .7s ease-out both; }
  .tf-cinematic > .tf-store-media > img { animation: tf-hero-pan 8s ease-out both; }
  .tf-editorial button { transition: transform .18s ease; }
  .tf-editorial button:hover { transform: translateY(-3px); }
}
@keyframes tf-hero-enter { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
@keyframes tf-hero-pan { from { transform: scale(1.08); } to { transform: scale(1); } }
@media (max-width: 640px) {
  .tf-editorial { grid-template-columns: 1fr; }
  .tf-editorial > .tf-store-media { grid-column: 1; grid-row: 1; max-height: 15rem; }
  .tf-editorial > .tf-store-content { grid-column: 1; grid-row: 2; }
}
`;


export const CINEMATIC_TYPOGRAPHY_CSS = `
@font-face { font-family: "Cinematic Display"; src: url('/demo-media/cinematic-display.ttf') format('truetype'); font-style: normal; font-weight: 200 800; font-display: swap; }
@font-face { font-family: "Cinematic Accent"; src: url('/demo-media/cinematic-accent.ttf') format('truetype'); font-style: italic; font-weight: 400 900; font-display: swap; }
.tf-brand-cinematic {
  --tf-title-spectrum: linear-gradient(117deg,#fff1ab 1%,#ffc3aa 29%,#f9b9f2 53%,#b7c9ff 74%,#9bf1e7 100%);
  --tf-accent-spectrum: linear-gradient(105deg,#f9c5fa 0%,#ced0ff 35%,#9ceee7 70%,#fff0b7 100%);
  font-family: "Cinematic Display", sans-serif;
  font-optical-sizing: auto;
}
.tf-brand-cinematic .tf-cinematic h1 {
  max-width: 14ch; font-weight: 800; font-size: clamp(2.75rem, 8vw, 7.15rem); letter-spacing: -.062em; line-height: 1.05;
}
.tf-brand-cinematic .tf-landing-story h2 {
  font-family: "Cinematic Accent", Georgia, serif; font-style: italic; font-weight: 690; line-height: 1.12;
}
.tf-brand-cinematic .tf-landing h2, .tf-brand-cinematic .tf-catalog-heading { font-weight: 780; }
.tf-brand-cinematic .tf-catalog-heading { font-size: clamp(1.5rem, 3.4vw, 2.9rem); letter-spacing: -.035em; }
.tf-brand-cinematic .tf-product-card h3 { font-weight: 750; color: #ffe3ba; }
.tf-brand-cinematic .tf-landing-action, .tf-brand-cinematic .tf-cinematic button {
  box-shadow: inset 0 0 0 1px #d0c2ff7a, 0 .42rem 1.1rem #080f1b45;
}
.tf-brand-cinematic .tf-landing-action { border-color: #eac8fc95; }
.tf-brand-cinematic :is(button, summary) { -webkit-tap-highlight-color: transparent; }
.tf-brand-cinematic ::selection { color: #161529; background: #f3bdfb; }
@supports (background-clip: text) {
  .tf-brand-cinematic .tf-cinematic h1,
  .tf-brand-cinematic .tf-landing-story h2 { background: var(--tf-title-spectrum); background-clip: text; color: transparent; filter: drop-shadow(0 .09em .13em #0b0c1c72); }
  .tf-brand-cinematic .tf-home-surface :is(.tf-catalog-heading, .tf-landing h2):not(.tf-landing-story h2) {
    background: var(--tf-accent-spectrum); background-clip: text; color: transparent;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .tf-brand-cinematic .tf-landing-action:hover, .tf-brand-cinematic .tf-cinematic button:hover {
    box-shadow: inset 0 0 0 1px #ffd5f3b0, 0 .42rem 1.3rem #bfb1fd42;
  }
}

.tf-brand-cinematic {
  --tf-button-rim: linear-gradient(125deg,#ffac8c,#f3aaf9 36%,#a4a5ff 65%,#8cf5e4);
  --tf-button-base: linear-gradient(145deg,#3d224d,#19243e 57%,#173648);
  --tf-button-primary: linear-gradient(116deg,#f9a87e,#efafff 42%,#a7afff 70%,#8ff5de);
}
.tf-brand-cinematic button:not(.tf-rail-point, .tf-reel-seek button) {
  position: relative; isolation: isolate; overflow: clip; border: 1px solid transparent !important;
  background: var(--tf-button-base) padding-box, var(--tf-button-rim) border-box !important;
  color: #fff7fb !important; text-shadow: 0 1px 2px #101525;
  box-shadow: 0 .3rem .75rem #1c123b65, inset 0 1px #ffffff24;
}
.tf-brand-cinematic button[data-cinematic-primary]:not(.tf-rail-point, .tf-reel-seek button),
.tf-brand-cinematic .tf-store-navbar button[aria-current=page] {
  background: var(--tf-button-primary) padding-box,var(--tf-button-rim) border-box !important;
  color: #20162f !important; text-shadow: none; font-weight: 800;
}
.tf-brand-cinematic button:not(.tf-rail-point, .tf-reel-seek button)::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(106deg,transparent 30%,#fff2 43%,#fff9 49%,#fff2 55%,transparent 70%);
  transform: translateX(-115%);
}
.tf-brand-cinematic .tf-rail-point[aria-pressed=true]::before {
  background: var(--tf-button-rim); box-shadow: 0 0 .72rem #f0a4ffb0;
}
.tf-brand-cinematic summary { border-radius: .55rem; }
.tf-brand-cinematic summary::after { color: #f9b5ff; text-shadow: 0 0 .65rem #f1a3ff; }
.tf-brand-cinematic :is(button,summary):focus-visible {
  outline-color: #f7c8ff; box-shadow: 0 0 .9rem #acb9fdb0;
}
@media (prefers-reduced-motion: no-preference) {
  .tf-brand-cinematic button:not(:disabled,.tf-rail-point,.tf-reel-seek button):hover,
  .tf-brand-cinematic summary:hover {
    box-shadow: 0 0 .95rem #ca8dff85, 0 .45rem 1.25rem #65c9fe58, inset 0 1px #fff5;
  }
  .tf-brand-cinematic button:not(:disabled,.tf-rail-point,.tf-reel-seek button):hover::after,
  .tf-brand-cinematic button:not(:disabled,.tf-rail-point,.tf-reel-seek button):focus-visible::after {
    animation: tf-button-sheen .62s cubic-bezier(.15,.65,.32,1) both;
  }
  .tf-brand-cinematic :is(button:not(:disabled),summary):active {
    filter: brightness(1.29) saturate(1.23);
    box-shadow: 0 0 1.4rem #f3b4ffab, 0 0 2.1rem #80ddff80;
  }
}
@keyframes tf-button-sheen { from { transform: translateX(-115%); } to { transform: translateX(115%); } }

/* Each control role uses its own silhouette and color instead of one repeated button. */
.tf-brand-cinematic .tf-cinematic button[data-cinematic-primary] {
  --tf-button-primary: linear-gradient(105deg,#e8f5ff,#a6d8ff 40%,#c3b9ff 80%,#f5c8fc);
  border-radius: .65rem 2rem 2rem .65rem; padding: .7rem 1.45rem .7rem 1.05rem;
}
.tf-brand-cinematic .tf-product-card button[data-cinematic-primary] {
  --tf-button-primary: linear-gradient(110deg,#ffcf86,#ffad77 55%,#f185a6);
  --tf-button-rim: linear-gradient(120deg,#fff0b4,#eb8a79);
  border-radius: .6rem .6rem 1.2rem .6rem;
}
.tf-brand-cinematic .tf-product-card button:not([data-cinematic-primary]) {
  --tf-button-base: linear-gradient(155deg,#271d41,#1c2233);
  --tf-button-rim: linear-gradient(130deg,#9779bd,#675ea9);
  border-radius: .45rem;
}
.tf-brand-cinematic .tf-landing-story button {
  --tf-button-base: linear-gradient(145deg,#1e282b,#172e2b);
  --tf-button-rim: linear-gradient(120deg,#c3eebc,#65a998);
  border-radius: 1.7rem; padding-inline: 1.25rem;
}
.tf-brand-cinematic .tf-landing-footer button[data-cinematic-primary] {
  --tf-button-primary: linear-gradient(115deg,#ef8ec4,#f5b2e8 72%,#f6c9b6);
  --tf-button-rim: linear-gradient(120deg,#ffd1e4,#e9a3f4);
  border-radius: .45rem 1.4rem .45rem 1.4rem; padding-inline: 1.35rem;
}
.tf-brand-cinematic .tf-landing-footer button:not([data-cinematic-primary]) {
  --tf-button-base: linear-gradient(140deg,#152b38,#102129);
  --tf-button-rim: linear-gradient(115deg,#61d2c6,#b7f2dd);
  border-radius: .45rem;
}
.tf-brand-cinematic .tf-reel-controls .tf-rail-arrow {
  --tf-button-base: linear-gradient(145deg,#123344,#1a284e);
  --tf-button-rim: linear-gradient(135deg,#72dfdc,#8eafff);
  border-radius: .75rem .75rem 1.2rem .75rem;
}
.tf-brand-cinematic .tf-rail-controls .tf-rail-arrow {
  --tf-button-base: linear-gradient(145deg,#38203d,#272445);
  --tf-button-rim: linear-gradient(135deg,#ffc48f,#d57df7);
  border-radius: 50%;
}
.tf-brand-cinematic .tf-store-navbar nav button:not([aria-current]) {
  background: transparent !important; border-color: transparent !important; box-shadow: none;
}
.tf-brand-cinematic .tf-store-navbar nav button:not([aria-current])::after {
  inset: auto .45rem 2px; height: 2px; border-radius: 99px;
  background: linear-gradient(90deg,#efb5fb,#76e7d9); transform: scaleX(.25); opacity: 0;
  animation: none !important;
}
.tf-brand-cinematic .tf-store-navbar nav button:not([aria-current]):is(:hover,:focus-visible)::after {
  transform: scaleX(1); opacity: 1;
}
.tf-brand-cinematic .tf-store-navbar nav button[aria-current=page] {
  --tf-button-primary: linear-gradient(115deg,#f4e7b6,#beeac9);
  border-radius: .65rem;
}
.tf-brand-cinematic .tf-nav-disclosure { display: none; }
.tf-brand-cinematic .tf-inner-surface { background: #101925e8 !important; color: #f4efe8; }
.tf-brand-cinematic .tf-commerce-panel { background: #172332 !important; color: #f4efe8; border-color: #d2e3ff36; }
.tf-brand-cinematic .tf-commerce-panel select { background: #172332; }
.tf-book-cover {
  display: grid;
  align-items: end;
  width: min(100%, 19rem);
  aspect-ratio: 4 / 3;
  margin-block: .6rem .75rem;
  padding: 1rem 1.25rem 1.25rem 1.5rem;
  background: linear-gradient(150deg, #243c4b, #101c2a 75%);
  border-radius: .2rem .55rem .55rem .2rem;
  border: 1px solid #d7c29385;
  border-left: .45rem solid #c8aa7b;
  color: #fff0cd;
  box-shadow: .35rem .4rem 0 #0005;
  font-family: Georgia, serif;
  font-weight: 600;
  font-size: clamp(1.2rem, 3vw, 1.8rem);
}
.tf-product-card:nth-child(3n + 2) .tf-book-cover { background: linear-gradient(150deg, #5e333a, #28151b 80%); }
.tf-product-card:nth-child(3n + 3) .tf-book-cover { background: linear-gradient(150deg, #345043, #15251f 80%); }
@media (max-width: 640px) {
  .tf-brand-cinematic .tf-store-navbar { position: relative; padding: .65rem 1rem; }
  .tf-brand-cinematic .tf-nav-desktop { display: none !important; }
  .tf-brand-cinematic .tf-user-badge { display: none !important; }
  .tf-brand-cinematic .tf-nav-disclosure { display: block; position: relative; }
  .tf-brand-cinematic .tf-nav-disclosure summary {
    list-style: none;
    cursor: pointer;
    user-select: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: .35rem .55rem;
    border-radius: .5rem;
    border: 1px solid #d2e3ff36;
    background: #18243880;
    font-size: .85rem;
  }
  .tf-brand-cinematic .tf-nav-disclosure summary::-webkit-details-marker {
    display: none;
  }
  .tf-brand-cinematic .tf-nav-disclosure[open] summary {
    background: #23354f;
    border-color: #8cbfff60;
  }
  .tf-brand-cinematic .tf-nav-disclosure .tf-nav-menu {
    position: absolute;
    top: calc(100% + .5rem);
    right: 0;
    z-index: 50;
    min-width: 12rem;
    display: flex;
    flex-direction: column;
    gap: .25rem;
    padding: .65rem;
    background: #111b29fa;
    border: 1px solid #d2e3ff36;
    border-radius: .75rem;
    box-shadow: 0 12px 32px #0000008c;
    backdrop-filter: blur(12px);
  }
  .tf-brand-cinematic .tf-nav-disclosure .tf-nav-menu button {
    text-align: left;
    width: 100%;
    padding: .5rem .75rem;
    border-radius: .45rem;
  }
}
.tf-reel-scene:nth-child(2) .tf-reel-copy { margin-inline-start: auto; text-align: end; justify-items: end; }
.tf-reel-scene:nth-child(3) { align-items: center; justify-content: center; }
.tf-reel-scene:nth-child(3) .tf-reel-copy { text-align: center; justify-items: center; }
.tf-reel-scene:nth-child(3)::after {
  background: radial-gradient(ellipse at center,#091a22da,#102c4080 72%,#4e748936);
}
@media (min-width: 721px) {
  .tf-landing-story { grid-template-columns: 1.1fr .9fr; }
  .tf-landing-story img { grid-column: 2; grid-row: 1; }
  .tf-landing-story-body { grid-column: 1; grid-row: 1; }
}
@media (prefers-reduced-motion: no-preference) {
  .tf-brand-cinematic .tf-store-navbar nav button:not([aria-current])::after { transition: transform .24s ease, opacity .2s ease; }
}

@supports (animation-timeline: view(inline)) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-reel-scene:nth-child(2) .tf-reel-copy { animation-name: tf-reel-caption-right; }
    .tf-reel-scene:nth-child(3) .tf-reel-copy { animation-name: tf-reel-caption-focus; }
  }
}
@keyframes tf-reel-caption-right {
  0% { transform: translateX(-6%); opacity: .3; }
  40%, 60% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(7.5%); opacity: .25; }
}
@keyframes tf-reel-caption-focus {
  0%, 100% { transform: scale(.94); opacity: .25; }
  40%, 60% { transform: scale(1); opacity: 1; }
}

/* Silhouettes and motion follow the content role. */
.tf-brand-cinematic [data-cinematic-role=hero] {
  display: inline-flex; align-items: center; gap: .85rem;
  border-radius: 9px 999px 999px 9px !important; padding: .32rem .36rem .32rem 1.05rem !important;
}
.tf-brand-cinematic [data-cinematic-role=hero] .tf-control-icon {
  display: grid; place-items: center; width: 2rem; height: 2rem;
  border-radius: 50%; background: #233159; color: #fff1fc; font-size: 1.15rem;
}
.tf-brand-cinematic [data-cinematic-role=buy] {
  display: flex; align-items: center; justify-content: space-between; gap: .5rem;
  padding: .42rem .45rem .42rem .8rem;
  border-radius: .35rem .35rem 1.25rem .35rem !important; text-align: start;
}
.tf-brand-cinematic [data-cinematic-role=buy] .tf-control-icon {
  display: grid; place-items: center; width: 1.8rem; height: 1.65rem;
  border-inline-start: 1px dashed #6b344677; font-size: 1.2rem;
}
.tf-brand-cinematic button[data-cinematic-role=details]:not(.tf-rail-point, .tf-reel-seek button) {
  background: transparent !important; border: 0 !important; border-radius: 0;
  box-shadow: none !important; color: #f6d6ff !important; text-decoration: underline; text-underline-offset: .28em;
}
.tf-brand-cinematic button[data-cinematic-role=details]::after { display: none; }
.tf-brand-cinematic button[data-cinematic-role=details]:hover { text-decoration-thickness: 2px; }
.tf-brand-cinematic [data-cinematic-role=discover] {
  display: inline-flex; align-items: center; gap: .65rem;
  padding: .3rem .36rem .3rem .95rem !important; border-radius: 999px !important;
}
.tf-brand-cinematic [data-cinematic-role=discover] .tf-control-icon {
  display: grid; place-items: center; width: 1.9rem; height: 1.9rem;
  border: 1px solid #b7efd2a0; border-radius: 50%; color: #d4ffea;
}
.tf-brand-cinematic .tf-reel-controls :is([data-cinematic-role=reel-prev],[data-cinematic-role=reel-next]) {
  border-radius: 0 !important; clip-path: polygon(0 20%,20% 0,80% 0,100% 20%,100% 80%,80% 100%,20% 100%,0 80%);
}
.tf-brand-cinematic .tf-reel-controls .tf-rail-arrow:focus-visible { outline-offset: -4px; }
.tf-brand-cinematic .tf-reel-controls .tf-rail-arrow::after { background: linear-gradient(90deg,transparent,#86fbf34f,transparent); }
.tf-landing-story { view-timeline-name: --tf-story-image; view-timeline-axis: block; }
.tf-landing-story img {
  box-sizing: border-box; width: calc(100% - 2rem); height: calc(100% - 2rem);
  align-self: center; justify-self: center;
  border-radius: 50% 50% 1.1rem 1.1rem / 34% 34% 1.1rem 1.1rem;
  outline: 1px solid #e8c4e580; outline-offset: .28rem;
}
.tf-reel-scene:nth-child(2) .tf-reel-media {
  inset: 9% 7% 16%; clip-path: inset(0 round .65rem .65rem 2rem .65rem);
}
.tf-reel-scene:nth-child(2) .tf-reel-copy {
  margin: 0 1.25rem 1.25rem auto; padding: clamp(1rem,3vw,2.1rem); border-radius: .75rem 1.6rem .75rem 1.6rem;
  background: linear-gradient(135deg,#22182ce8,#18182bd1);
}
.tf-reel-scene:nth-child(3) .tf-reel-media {
  inset: 5% 10%; clip-path: polygon(12% 0,80% 0,100% 24%,100% 80%,84% 100%,20% 100%,0 76%,0 27%);
}
@media (max-width: 720px) {
  .tf-landing-story img { margin-top: 1rem; }
  .tf-reel-scene:nth-child(2) .tf-reel-copy { margin-right: .75rem; margin-bottom: .75rem; }
}
@media (prefers-reduced-motion: no-preference) {
  .tf-control-icon { transition: translate .22s ease, rotate .24s ease, scale .22s ease; }
  .tf-brand-cinematic [data-cinematic-role=hero]:hover .tf-control-icon { translate: .17rem 0; }
  .tf-brand-cinematic [data-cinematic-role=buy]:active .tf-control-icon { rotate: 90deg; scale: 1.17; }
  .tf-brand-cinematic [data-cinematic-role=discover]:hover .tf-control-icon { rotate: 18deg; scale: 1.08; }
  .tf-brand-cinematic button[data-cinematic-role=details]:is(:hover,:active),
  .tf-brand-cinematic button[data-cinematic-role=nav]:hover { translate: none; scale: none; filter: none; }
}
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    .tf-landing-story img { animation: tf-arch-photo linear both; animation-timeline: --tf-story-image; animation-range: entry 0% cover 65%; }
  }
}
@keyframes tf-arch-photo { from { transform: translateY(14px) scale(.96); } to { transform: translateY(-7px) scale(1); } }
`;
