export const AUTH_COMPANION_TSX = String.raw`import React, { useEffect, useId, useRef, useState } from 'react';

type Mood = 'welcome' | 'excited' | 'sad' | 'bored' | 'shy' | 'angry';
interface AuthNode { templateId: string; childIds: string[] }

const resultEvent = 'tf-auth-companion-result';
type AuthInputField = 'name' | 'email' | 'password' | 'confirm';
type AuthErrorField = AuthInputField | 'form';

function resolveField(message: string): AuthErrorField {
  if (/^(invalid credentials\.?|invalid email or password\.?)$/i.test(message)) return 'password';
  if (/confirm|do not match/i.test(message)) return 'confirm';
  if (/email address|\bemail\b/i.test(message)) return 'email';
  if (/\bname\b/i.test(message)) return 'name';
  if (/service|network|try again later|session|expired|revoked|signed in|unauthorized/i.test(message)) return 'form';
  return 'password';
}

function invalidMessage(input: HTMLInputElement, field: AuthInputField): string {
  if (field === 'email') return input.validity.valueMissing ? 'Enter your email address.' : 'Enter a valid email address.';
  if (field === 'name') return 'Enter your full name.';
  if (field === 'confirm') return 'Enter your password again.';
  if (input.validity.tooShort && input.minLength > 0) return 'Use at least ' + input.minLength + ' characters.';
  return 'Enter your password.';
}

export function useAuthFieldErrors() {
  const id = useId();
  const [error, setError] = useState<{ field: AuthErrorField; message: string } | null>(null);
  const invalidInProgress = useRef(false);
  const setField = (message: string, field: AuthErrorField = resolveField(message)) => {
    setError({ field, message: /^(invalid credentials\.?|invalid email or password\.?)$/i.test(message)
      ? 'Invalid credentials. Check your email and password.' : message });
  };
  return {
    clear: () => setError(null),
    setField,
    input: (field: AuthInputField) => ({
      'data-auth-field': field,
      'aria-invalid': error?.field === field || undefined,
      'aria-describedby': error?.field === field ? id + '-' + field : undefined,
    }),
    notice: (field: AuthErrorField) => error?.field === field
      ? <p className="tf-auth-field-error" id={id + '-' + field} role="alert">{error.message}</p>
      : null,
    clearField: (field: AuthInputField) => {
      setError(current => current?.field === field || current?.field === 'form' ? null : current);
    },
    onInvalid: (event: React.FormEvent<HTMLFormElement>) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.dataset.authField) return;
      event.preventDefault();
      if (invalidInProgress.current) return;
      invalidInProgress.current = true;
      const field = input.dataset.authField as AuthInputField;
      const companion = authCompanionTarget(event.currentTarget);
      requestAnimationFrame(() => {
        invalidInProgress.current = false;
        input.focus();
        setField(invalidMessage(input, field), field);
        reportAuthResult(companion, 'invalid field', false);
      });
    },
  };
}

export function authRootRange<Node extends AuthNode>(ids: string[], components: Record<string, Node>): [number, number] | null {
  const containsAuth = (id: string): boolean => {
    const node = components[id];
    return Boolean(node && (
      node.templateId === 'auth.login_form' || node.templateId === 'auth.register_form' || node.childIds.some(containsAuth)
    ));
  };
  const indexes = ids.flatMap((id, index) => containsAuth(id) ? [index] : []);
  return indexes.length ? [indexes[0], indexes[indexes.length - 1]] : null;
}

export function authCompanionTarget(form: EventTarget & HTMLFormElement): Element | null {
  return form.closest('[data-auth-companion-layout]');
}

export function reportAuthResult(target: Element | null, error: string | null, countFailure = true): void {
  target?.dispatchEvent(new CustomEvent(resultEvent, { detail: { failed: error !== null, countFailure } }));
}

export function AuthCompanion({ scope, asset, children }: { scope: string; asset: string; children: React.ReactNode }) {
  const [mood, setMood] = useState<Mood>('welcome');
  const layout = useRef<HTMLDivElement>(null);
  const avatar = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>();
  const attempts = useRef(0);
  const storageKey = 'tf_auth_helper_attempts_' + scope;

  const postponeIdle = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMood('bored'), 18000);
  };

  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    try { attempts.current = Number(sessionStorage.getItem(storageKey)) || 0; } catch {}
    postponeIdle();
    const onResult = (event: Event) => {
      const { failed, countFailure } = (event as CustomEvent<{ failed: boolean; countFailure: boolean }>).detail;
      if (!failed) attempts.current = 0;
      else if (countFailure) attempts.current += 1;
      try { sessionStorage.setItem(storageKey, String(attempts.current)); } catch {}
      setMood(failed ? countFailure && attempts.current >= 5 ? 'angry' : 'sad' : 'excited');
      postponeIdle();
    };
    element.addEventListener(resultEvent, onResult);
    return () => {
      element.removeEventListener(resultEvent, onResult);
      window.clearTimeout(timer.current);
    };
  }, [storageKey]);

  const onField = (target: EventTarget | null) => {
    if (!(target instanceof HTMLInputElement) || !target.form?.hasAttribute('data-auth-mode')) return;
    setMood('excited');
    postponeIdle();
  };

  const shy = () => {
    setMood('shy');
    postponeIdle();
  };

  return (
    <div ref={layout} className="tf-auth-assist" data-auth-companion-layout
      onFocusCapture={event => onField(event.target)}
      onChange={event => onField(event.target)}
      onPointerMove={event => {
        const button = avatar.current;
        if (!button || event.pointerType === 'touch' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const rect = button.getBoundingClientRect();
        const limit = (value: number) => Math.max(-11, Math.min(11, value));
        button.style.setProperty('--tf-auth-y', limit((event.clientX - rect.left - rect.width / 2) / 18) + 'deg');
        button.style.setProperty('--tf-auth-x', limit((rect.top + rect.height / 2 - event.clientY) / 20) + 'deg');
      }}
      onPointerLeave={() => {
        avatar.current?.style.removeProperty('--tf-auth-y');
        avatar.current?.style.removeProperty('--tf-auth-x');
      }}>
      <div className="tf-auth-assist-content">{children}</div>
      <aside className="tf-auth-pet" aria-label="Account companion" data-mood={mood}>
        <button ref={avatar} type="button" className="tf-auth-pet-avatar" aria-label="Interact with the account companion"
          onPointerEnter={shy} onClick={shy}>
          <span className="tf-auth-pet-motion" aria-hidden="true">
            <span className="tf-auth-pet-sprite" style={{ backgroundImage: 'url("' + asset + '")' }} />
          </span>
        </button>
      </aside>
    </div>
  );
}
`;
