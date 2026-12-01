import React, { useEffect, useState } from 'react';
import { authCompanionTarget, reportAuthResult, useAuthFieldErrors } from '../runtime/AuthCompanion.js';
import type { TemplateDefinition } from '@templateforge/core';
import { computeInlineStyle, isVisible, renderLucideIcon } from '../runtime/helpers.js';

export const authTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'auth.login_form',
      name: 'Login Form',
      category: 'Auth',
      description: 'Email & password sign-in card with local hashed accounts, optional Sign Up switch, and configurable demo/test credentials.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['ui.login', 'form.login', 'business.login', 'customer.login'],
      tags: ['login', 'auth', 'signin', 'account', 'password', 'demo', 'test'],
      dependencies: ['react', 'lucide-react'],
      supportedEvents: ['onSubmit'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Sign In' },
        subtitle: { type: 'string', label: 'Subtitle', default: 'Access your workspace locally' },
        submitLabel: { type: 'string', label: 'Submit Button Label', default: 'Sign In' },
        redirectPage: { type: 'page', label: 'Redirect Page After Login', default: '' },
        allowRegisterToggle: { type: 'boolean', label: 'Allow Sign Up Switch', default: true },
        enableDemoAccount: { type: 'boolean', label: 'Enable Local Demo/Test Account', default: true },
        demoName: { type: 'string', label: 'Demo User Name', default: 'Demo User' },
        demoEmail: { type: 'string', label: 'Demo Account Email', default: 'demo@example.com' },
        demoPassword: { type: 'string', label: 'Demo Account Password', default: 'Demo1234!' },
        demoRole: { type: 'select', label: 'Demo Account Role', default: 'user', options: ['user', 'admin', 'staff'] },
      },
    },
    render: ({ instance, runtime }) => {
      const [mode, setMode] = useState<'login' | 'register'>('login');
      const [name, setName] = useState('');
      const [email, setEmail] = useState('');
      const [password, setPassword] = useState('');
      const [showPw, setShowPw] = useState(false);

      const errors = useAuthFieldErrors();
      const [busy, setBusy] = useState(false);

      const enableDemo = instance.props.enableDemoAccount !== false;
      const demoEmail = String(instance.props.demoEmail || 'demo@example.com');
      const demoPassword = String(instance.props.demoPassword || 'Demo1234!');
      const demoName = String(instance.props.demoName || 'Demo User');
      const demoRole = String(instance.props.demoRole || 'user');
      const allowReg = instance.props.allowRegisterToggle !== false;
      const redirectPage = String(instance.props.redirectPage || '');

      useEffect(() => {
        if (!runtime.isDesignMode && enableDemo) {
          void runtime.ensureDemoUser({
            name: demoName,
            email: demoEmail,
            password: demoPassword,
            role: demoRole,
          });
        }
      }, [runtime.isDesignMode, enableDemo, demoName, demoEmail, demoPassword, demoRole]);

      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';

      if (!runtime.isDesignMode && runtime.currentUser) {
        return (
          <div
            style={computeInlineStyle(instance, {
              backgroundColor: runtime.project.theme.surfaceColor,
              borderRadius: `${runtime.project.theme.borderRadius}px`,
            })}
            className={`border rounded-xl p-5 shadow-sm max-w-md w-full mx-auto flex flex-col gap-3 ${
              isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2 text-emerald-600 font-semibold text-sm">
              {renderLucideIcon('CheckCircle2', 18)}
              <span>Signed in as {runtime.currentUser.name}</span>
            </div>
            <div className="text-xs opacity-75">
              {runtime.currentUser.email} · Role: {runtime.currentUser.role}
            </div>
            <div className="flex gap-2 pt-1">
              {redirectPage && (
                <button
                  type="button"
                  onClick={() => runtime.navigate(redirectPage)}
                  style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold"
                >
                  Continue
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  runtime.logout();
                  runtime.showNotification('Signed out.', 'info');
                }}
                className="px-4 py-2 rounded-lg border text-xs font-medium hover:bg-slate-500/10"
              >
                Sign Out
              </button>
            </div>
          </div>
        );
      }

      const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (runtime.isDesignMode || busy) return;
        const companion = authCompanionTarget(e.currentTarget);
        errors.clear();
        setBusy(true);
        try {
          const res =
            mode === 'register'
              ? await runtime.register({ name, email, password })
              : await runtime.login(email, password);
          if (!res.ok) {
            const error = res.error || 'Authentication failed.';
            errors.setField(error);
            reportAuthResult(companion, error);
            return;
          }
          reportAuthResult(companion, null);
          runtime.showNotification(
            mode === 'register' ? 'Account created and signed in!' : `Welcome back, ${res.user?.name}!`,
            'success',
          );
          runtime.triggerEvent(instance, 'onSubmit', res.user ? { ...res.user } : undefined);
          if (redirectPage) runtime.navigate(redirectPage);
        } catch {
          const error = 'Could not reach the account service. Please try again.';
          errors.setField(error, 'form');
          reportAuthResult(companion, error, false);
        } finally {
          setBusy(false);
        }
      };

      return (
        <form
          onSubmit={handleSubmit}
          data-auth-mode={mode}
          onInvalidCapture={errors.onInvalid}
         
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-5 shadow-sm max-w-md w-full mx-auto flex flex-col gap-3.5 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: runtime.project.theme.primaryColor }}
            >
              {renderLucideIcon('Lock', 17)}
            </span>
            <div>
              <h3 className="font-bold text-base leading-tight">
                {mode === 'register' ? 'Create Account' : String(instance.props.title || 'Sign In')}
              </h3>
              {Boolean(instance.props.subtitle) && (
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {String(instance.props.subtitle)}
                </p>
              )}
            </div>
          </div>


          {mode === 'register' && (
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium opacity-80">Full Name</span>
              <input {...errors.input('name')}
                type="text"
                required
                placeholder="Jane Doe"
                value={name}
                onChange={(e) => { setName(e.target.value); errors.clearField('name'); }}
                className={`px-3 py-2 rounded-lg border text-sm outline-none ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                }`}
              />{errors.notice('name')}
            </label>
          )}

          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium opacity-80">Email Address</span>
            <input {...errors.input('email')}
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => { setEmail(e.target.value); errors.clearField('email'); }}
              className={`px-3 py-2 rounded-lg border text-sm outline-none ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />{errors.notice('email')}
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium opacity-80">Password</span>
            <div className="flex items-center gap-1.5">
              <input {...errors.input('password')}
                type={showPw ? 'text' : 'password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                placeholder="Min 6 characters"
                value={password}
                onChange={(e) => { setPassword(e.target.value); errors.clearField('password'); }}
                className={`flex-1 px-3 py-2 rounded-lg border text-sm outline-none ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="px-2.5 py-2 rounded-lg border text-xs opacity-75 hover:opacity-100"
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
            {errors.notice('password')}
          </label>

          {errors.notice('form')}
          <button
            type="submit"
            disabled={busy}
            style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#ffffff' }}
            className="w-full py-2.5 rounded-lg text-sm font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {mode === 'register' ? 'Create Account' : String(instance.props.submitLabel || 'Sign In')}
          </button>

          {enableDemo && mode === 'login' && (
            <div className={`rounded-lg border p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              isDark ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'
            }`}>
              <div className="min-w-0">
                <div className="font-semibold">Local Test Account</div>
                <div className="opacity-75 truncate font-mono text-[11px]">
                  {demoEmail} / {demoPassword}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEmail(demoEmail);
                  setPassword(demoPassword);
                }}
                className="px-2.5 py-1 rounded border text-[11px] font-medium hover:bg-slate-500/10"
              >
                Fill Demo
              </button>
            </div>
          )}

          {allowReg && (
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                errors.clear();
              }}
              className="text-xs text-center opacity-75 hover:opacity-100 underline"
            >
              {mode === 'login' ? 'Need an account? Create one locally' : 'Already have an account? Sign in'}
            </button>
          )}
        </form>
      );
    },
  },
  {
    manifest: {
      id: 'auth.register_form',
      name: 'Register Form',
      category: 'Auth',
      description: 'Account registration form creating salted PBKDF2-hashed local user accounts.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['form.register', 'auth.signup', 'customer.register'],
      tags: ['register', 'signup', 'account', 'auth'],
      dependencies: ['react', 'lucide-react'],
      supportedEvents: ['onSubmit'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Create Account' },
        submitLabel: { type: 'string', label: 'Button Label', default: 'Register' },
        redirectPage: { type: 'page', label: 'Redirect Page After Register', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      const [name, setName] = useState('');
      const [email, setEmail] = useState('');
      const [password, setPassword] = useState('');
      const [confirm, setConfirm] = useState('');

      const errors = useAuthFieldErrors();
      const [busy, setBusy] = useState(false);
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';

      const handleRegister = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (runtime.isDesignMode || busy) return;
        const companion = authCompanionTarget(e.currentTarget);
        errors.clear();
        if (password !== confirm) {
          const error = 'Passwords do not match.';
          errors.setField(error);
          reportAuthResult(companion, error);
          return;
        }
        setBusy(true);
        try {
          const result = await runtime.register({ name, email, password });
          if (!result.ok) {
            const error = result.error || 'Registration failed.';
            errors.setField(error);
            reportAuthResult(companion, error);
            return;
          }
          reportAuthResult(companion, null);
          setName('');
          setEmail('');
          setPassword('');
          setConfirm('');
          runtime.showNotification('Account registered!', 'success');
          runtime.triggerEvent(instance, 'onSubmit', result.user ? { ...result.user } : undefined);
          if (instance.props.redirectPage) runtime.navigate(String(instance.props.redirectPage));
        } catch {
          const error = 'Could not reach the account service. Please try again.';
          errors.setField(error, 'form');
          reportAuthResult(companion, error, false);
        } finally {
          setBusy(false);
        }
      };

      return (
        <form
          onSubmit={handleRegister}
          data-auth-mode="register"
          onInvalidCapture={errors.onInvalid}
         
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-5 shadow-sm max-w-md w-full mx-auto flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <h3 className="font-bold text-base">{String(instance.props.title || 'Create Account')}</h3>
          <input {...errors.input('name')}
            type="text"
            required
            placeholder="Full name"
            value={name}
            onChange={(e) => { setName(e.target.value); errors.clearField('name'); }}
            className="px-3 py-2 rounded-lg border text-sm bg-transparent"
          />{errors.notice('name')}
          <input {...errors.input('email')}
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => { setEmail(e.target.value); errors.clearField('email'); }}
            className="px-3 py-2 rounded-lg border text-sm bg-transparent"
          />{errors.notice('email')}
          <input {...errors.input('password')}
            type="password"
            required
            minLength={6}
            placeholder="Password (min 6 chars)"
            value={password}
            onChange={(e) => { setPassword(e.target.value); errors.clearField('password'); }}
            className="px-3 py-2 rounded-lg border text-sm bg-transparent"
          />{errors.notice('password')}
          <input {...errors.input('confirm')}
            type="password"
            required
            minLength={6}
            placeholder="Confirm password"
            value={confirm}
            onChange={(e) => { setConfirm(e.target.value); errors.clearField('confirm'); }}
            className="px-3 py-2 rounded-lg border text-sm bg-transparent"
          />{errors.notice('confirm')}
          {errors.notice('form')}
          <button
            type="submit"
            disabled={busy}
            style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
            className="w-full py-2 rounded-lg text-sm font-semibold"
          >
            {String(instance.props.submitLabel || 'Register')}
          </button>
        </form>
      );
    },
  },
  {
    manifest: {
      id: 'auth.profile_bar',
      name: 'User Session Bar',
      category: 'Auth',
      description: 'Displays current signed-in user badge and Sign Out / Sign In action.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['auth.user_bar', 'auth.session', 'customer.profile', 'customer.addresses'],
      tags: ['auth', 'user', 'profile', 'logout', 'session'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        loginPage: { type: 'page', label: 'Login Page', default: '' },
        signedOutText: { type: 'string', label: 'Signed Out Label', default: 'Guest session (not signed in)' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      const user = runtime.currentUser;
      const loginPage = String(instance.props.loginPage || '');

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`tf-auth-profile-bar border rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {renderLucideIcon('UserCheck', 16)}
            {user ? (
              <span>
                <strong>{user.name}</strong> ({user.email}) · <span className="opacity-70">{user.role}</span>
              </span>
            ) : (
              <span className="opacity-75">
                {String(instance.props.signedOutText || 'Guest session (not signed in)')}
              </span>
            )}
          </div>
          {user ? (
            <button
              type="button"
              onClick={() => {
                if (!runtime.isDesignMode) {
                  runtime.logout();
                  runtime.showNotification('Signed out.', 'info');
                }
              }}
              className="px-3 py-1 rounded-lg border font-medium hover:bg-slate-500/10"
            >
              Sign Out
            </button>
          ) : (
            loginPage && (
              <button
                type="button"
                onClick={() => runtime.navigate(loginPage)}
                style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                className="px-3 py-1 rounded-lg font-medium"
              >
                Sign In
              </button>
            )
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'auth.protected_section',
      name: 'Protected Content Gate',
      category: 'Auth',
      description: 'Container that reveals its child components only to authenticated users.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      aliases: ['auth.gate', 'auth.guard'],
      tags: ['auth', 'protect', 'guard', 'login', 'role'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        requiredRole: { type: 'select', label: 'Required Role', default: 'any', options: ['any', 'admin', 'staff', 'user'] },
        lockedTitle: { type: 'string', label: 'Locked Title', default: 'Sign in required' },
        lockedMessage: { type: 'string', label: 'Locked Message', default: 'Please sign in to access this section.' },
        loginPage: { type: 'page', label: 'Login Page', default: '' },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const reqRole = String(instance.props.requiredRole || 'any');
      const user = runtime.currentUser;
      const allowed =
        runtime.isDesignMode ||
        (Boolean(user) && (reqRole === 'any' || user?.role === reqRole));

      if (!allowed) {
        const isDark = runtime.project.theme.mode === 'dark';
        const loginPage = String(instance.props.loginPage || '');
        return (
          <div
            style={computeInlineStyle(instance)}
            className={`border border-dashed rounded-xl p-6 text-center flex flex-col items-center gap-2 ${
              isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
            }`}
          >
            {renderLucideIcon('ShieldAlert', 24)}
            <div className="font-semibold text-sm">{String(instance.props.lockedTitle || 'Sign in required')}</div>
            <div className="text-xs opacity-75">{String(instance.props.lockedMessage || '')}</div>
            {loginPage && (
              <button
                type="button"
                onClick={() => runtime.navigate(loginPage)}
                style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                className="mt-1 px-4 py-1.5 rounded-lg text-xs font-semibold"
              >
                Go to Login
              </button>
            )}
          </div>
        );
      }

      return <div style={computeInlineStyle(instance)} className="flex flex-col gap-3 w-full">{children}</div>;
    },
  },
];
