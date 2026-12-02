import type { AuthUser } from '../registry/types.js';

export const AUTH_COMPANION_FILE = 'auth-shadow-companion.png';
export const AUTH_COMPANION_TEMPLATES = ['auth.login_form', 'auth.register_form'] as const;

export const AUTH_COMPANION_SENSITIVE_PROFILE_KEYS = [
  'salt',
  'hash',
  'saltHex',
  'hashHex',
  'password',
  'token',
  'tokenHash',
  'token_hash',
  'secret',
] as const;

export type AuthCompanionErrorField = 'name' | 'email' | 'password' | 'confirm' | 'form';

export function resolveAuthCompanionErrorField(message: string): AuthCompanionErrorField {
  if (/^(invalid credentials\.?|invalid email or password\.?)$/i.test(message)) return 'password';
  if (/confirm|do not match/i.test(message)) return 'confirm';
  if (/email address|\bemail\b/i.test(message)) return 'email';
  if (/\bname\b/i.test(message)) return 'name';
  if (/service|network|try again later|session|expired|revoked|signed in|unauthorized/i.test(message)) return 'form';
  return 'password';
}

export function sanitizeAuthUserProfile(raw: Record<string, unknown>): AuthUser {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    email: String(raw.email ?? ''),
    role: String(raw.role ?? 'user'),
    createdAt: String(raw.createdAt ?? raw.created_at ?? ''),
  };
}

export const AUTH_COMPANION_CSS = `
.tf-auth-assist { display: grid; grid-template-columns: minmax(0, 1fr) minmax(13rem, 19rem); gap: clamp(1rem,4vw,2.5rem); align-items: start; max-width: 58rem; margin-inline: auto; width: 100%; }
.tf-auth-assist-content { display: grid; gap: 1rem; min-width: 0; }
.tf-auth-pet { position: sticky; top: 1rem; padding: clamp(.75rem,2.5vw,1.4rem); border-radius: 1.8rem; border: 1px solid #c3b6e78c; background: radial-gradient(ellipse at 50% 41%,#efdeff,#a5a5dd 64%,#706ea0); box-shadow: 0 .9rem 2.3rem #100f2444; }
.tf-auth-pet .tf-auth-pet-avatar { display: block; position: relative; width: 100%; border: 0; padding: .4rem; background: transparent !important; box-shadow: none; cursor: pointer; border-radius: 1.15rem; }
.tf-brand-cinematic .tf-auth-pet .tf-auth-pet-avatar::after { display: none; }
.tf-auth-pet-avatar:focus-visible { outline: 2px solid #f4edff; outline-offset: 3px; }
.tf-auth-pet-motion { display: block; transform: perspective(520px) rotateY(var(--tf-auth-y,0deg)) rotateX(var(--tf-auth-x,0deg)); }
.tf-auth-pet-sprite {
  display: block; width: 100%; aspect-ratio: 1; background-size: 400% 300%; background-repeat: no-repeat;
  background-position: var(--tf-pose-a,0%) var(--tf-pose-row,0%); transform-origin: 50% 90%;
}
.tf-auth-pet[data-mood=welcome] { --tf-pose-a: 0%; --tf-pose-b: 33.3333%; --tf-pose-row: 0%; --tf-pose-speed: 2.25s; }
.tf-auth-pet[data-mood=excited] { --tf-pose-a: 66.6667%; --tf-pose-b: 100%; --tf-pose-row: 0%; --tf-pose-speed: .86s; }
.tf-auth-pet[data-mood=sad] { --tf-pose-a: 0%; --tf-pose-b: 33.3333%; --tf-pose-row: 50%; --tf-pose-speed: 2.05s; }
.tf-auth-pet[data-mood=bored] { --tf-pose-a: 66.6667%; --tf-pose-b: 100%; --tf-pose-row: 50%; --tf-pose-speed: 3s; }
.tf-auth-pet[data-mood=shy] { --tf-pose-a: 0%; --tf-pose-b: 33.3333%; --tf-pose-row: 100%; --tf-pose-speed: 1.6s; }
.tf-auth-pet[data-mood=angry] { --tf-pose-a: 66.6667%; --tf-pose-b: 100%; --tf-pose-row: 100%; --tf-pose-speed: .95s; }
.tf-auth-pet[data-mood=angry] { border-color: #ffb1b8; background: radial-gradient(ellipse at 50% 43%,#ffe1e3,#c087a5); }
.tf-auth-pet[data-mood=sad] { background: radial-gradient(ellipse at 50% 43%,#dcecff,#8fa7c9); }
.tf-auth-pet[data-mood=excited] { background: radial-gradient(ellipse at 50% 43%,#fff1c0,#baaddf); }
.tf-auth-field-error { color: #a61b39; font-size: .8rem; line-height: 1.4; margin: .15rem 0 0; }
.tf-auth-assist input[aria-invalid=true] { border-color: #ce4b66; }
.tf-brand-cinematic .tf-auth-field-error { color: #ffc0ce; }
.tf-brand-cinematic .tf-auth-assist form input[aria-invalid=true] { border-color: #ff9aaf; }
.tf-brand-cinematic .tf-inner-surface:has(.tf-auth-assist) { background: #141321d4 !important; color: #f6edf9; }
.tf-brand-cinematic .tf-auth-assist form,
.tf-brand-cinematic .tf-auth-profile-bar { background: #251c38e8 !important; border-color: #c9a6f364; color: #f6edf9 !important; }
.tf-brand-cinematic .tf-auth-assist form input { background: #171525 !important; border-color: #dabdf46b; color: #fff3fa; }
.tf-brand-cinematic .tf-auth-assist form input::placeholder { color: #c8bed5; opacity: 1; }
.tf-brand-cinematic .tf-auth-assist form .text-red-600 { color: #ffb6bf; }
.tf-brand-cinematic .tf-auth-assist form input:focus-visible { outline: 2px solid #d7b8fc; outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .tf-auth-pet { transition: border-color .22s ease; }
  .tf-auth-pet-motion { transition: transform .17s ease-out; }
  .tf-auth-pet-sprite { animation: tf-auth-poses var(--tf-pose-speed,2s) steps(1,end) infinite; }
  .tf-auth-pet[data-mood=excited] .tf-auth-pet-sprite { animation-name: tf-auth-poses, tf-auth-hop; animation-timing-function: steps(1,end), ease-in-out; }
  .tf-auth-pet[data-mood=angry] .tf-auth-pet-sprite { animation-name: tf-auth-poses, tf-auth-stomp; animation-timing-function: steps(1,end), ease-out; }
}
@keyframes tf-auth-poses {
  0% { background-position: var(--tf-pose-a) var(--tf-pose-row); }
  49%, 100% { background-position: var(--tf-pose-b) var(--tf-pose-row); }
}
@keyframes tf-auth-hop {
  0%, 100% { transform: translateY(0) scaleY(1); }
  26% { transform: translateY(3%) scaleY(.94); }
  62% { transform: translateY(-5%) scaleY(1.025); }
}
@keyframes tf-auth-stomp {
  0%, 100% { transform: translateX(0); }
  66% { transform: translateX(-3%) rotate(-3deg); }
  82% { transform: translateX(2%) rotate(2deg); }
}
@media (max-width: 700px) {
  .tf-auth-assist { display: flex; flex-direction: column; gap: 1rem; }
  .tf-auth-assist-content { width: 100%; }
  .tf-auth-pet { position: relative; inset: auto; order: -1; width: min(100%,11.5rem); margin-inline:auto; padding: .6rem; }
}
`;
