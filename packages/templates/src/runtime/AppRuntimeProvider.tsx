import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthUser,
  CommerceEngine,
  ComponentInstance,
  DataEngine,
  EventType,
  executeActionSteps,
  LocalAuthEngine,
  Project,
  RuntimeActionDispatcher,
  StorageAdapter,
  WebStorageAdapter,
} from '@templateforge/core';

export interface ToastNotification {
  id: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'error';
}

interface AppRuntimeContextValue {
  runtime: RuntimeActionDispatcher;
  notifications: ToastNotification[];
  dismissNotification: (id: string) => void;
  resetPreviewData: () => void;
  version: number;
}

const AppRuntimeContext = createContext<AppRuntimeContextValue | null>(null);

export function useAppRuntime(): AppRuntimeContextValue {
  const ctx = useContext(AppRuntimeContext);
  if (!ctx) {
    throw new Error('useAppRuntime must be used inside <AppRuntimeProvider>');
  }
  return ctx;
}

export interface AppRuntimeProviderProps {
  project: Project;
  namespace: string;
  activePageId?: string;
  onActivePageChange?: (pageId: string) => void;
  isDesignMode?: boolean;
  storage?: StorageAdapter;
  children: React.ReactNode;
}

export const AppRuntimeProvider: React.FC<AppRuntimeProviderProps> = ({
  project,
  namespace,
  activePageId: controlledPageId,
  onActivePageChange,
  isDesignMode = false,
  storage,
  children,
}) => {
  const [internalPageId, setInternalPageId] = useState<string>(project.pages[0]?.id || 'page_1');
  const activePageId = controlledPageId ?? internalPageId;

  const [version, setVersion] = useState(0);
  const [openModals, setOpenModals] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<ToastNotification[]>([]);
  const [variables, setVariables] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const [k, def] of Object.entries(project.variables)) {
      init[k] = def.defaultValue;
    }
    return init;
  });
  const [searchQueries, setSearchQueries] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<Record<string, { field: string; value: string } | null>>({});
  const [sorts, setSorts] = useState<Record<string, { field: string; dir: 'asc' | 'desc' } | null>>({});
  const [pageIndices, setPageIndices] = useState<Record<string, number>>({});
  const [formStates, setFormStates] = useState<Record<string, Record<string, unknown>>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  const engineRef = useRef<DataEngine | null>(null);
  const authRef = useRef<LocalAuthEngine | null>(null);
  const commerceRef = useRef<CommerceEngine | null>(null);
  const namespaceRef = useRef<string>(namespace);

  if (!engineRef.current || !authRef.current || !commerceRef.current || namespaceRef.current !== namespace) {
    namespaceRef.current = namespace;
    const adapter = storage ?? new WebStorageAdapter();
    engineRef.current = new DataEngine({
      collections: project.collections,
      namespace,
      storage: adapter,
    });
    authRef.current = new LocalAuthEngine({
      namespace,
      storage: adapter,
    });
    commerceRef.current = new CommerceEngine({
      dataEngine: engineRef.current,
      namespace,
      storage: adapter,
    });
  }

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() =>
    authRef.current?.getCurrentUser() ?? null,
  );

  useEffect(() => {
    setCurrentUser(authRef.current?.getCurrentUser() ?? null);
  }, [namespace]);

  useEffect(() => {
    setVariables((prev) => ({
      ...prev,
      isAuthenticated: Boolean(currentUser),
      currentUserEmail: currentUser?.email ?? '',
      currentUserName: currentUser?.name ?? '',
      currentUserRole: currentUser?.role ?? '',
    }));
  }, [currentUser]);

  useEffect(() => {
    engineRef.current?.syncSchema(project.collections);
    setVersion((v) => v + 1);
  }, [project.collections]);

  useEffect(() => {
    if (!project.pages.some((p) => p.id === activePageId) && project.pages[0]) {
      setInternalPageId(project.pages[0].id);
    }
  }, [project.pages, activePageId]);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const showNotification = useCallback(
    (message: string, variant: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setNotifications((prev) => [...prev.slice(-3), { id, message, variant }]);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          setNotifications((prev) => prev.filter((n) => n.id !== id));
        }, 3800);
      }
    },
    [],
  );

  const resetPreviewData = useCallback(() => {
    engineRef.current?.resetToSeed();
    authRef.current?.reset();
    commerceRef.current?.reset();
    setSelectedProductId(null);
    setCurrentUser(null);
    setSearchQueries({});
    setFilters({});
    setSorts({});
    setPageIndices({});
    setFormStates({});
    bump();
    showNotification('Preview data reset to sample records.', 'info');
  }, [bump, showNotification]);

  const navigate = useCallback(
    (pageIdOrName: string) => {
      const target = project.pages.find(
        (p) =>
          p.id === pageIdOrName ||
          p.name.toLowerCase() === pageIdOrName.toLowerCase() ||
          p.slug === pageIdOrName.toLowerCase(),
      );
      if (target) {
        setInternalPageId(target.id);
        onActivePageChange?.(target.id);
      }
    },
    [project.pages, onActivePageChange],
  );

  const runtime: RuntimeActionDispatcher = useMemo(() => {
    const engine = engineRef.current!;
    const api: RuntimeActionDispatcher = {
      navigate,
      openModal: (id) => setOpenModals((prev) => (prev.includes(id) ? prev : [...prev, id])),
      closeModal: (id) =>
        setOpenModals((prev) => (id ? prev.filter((m) => m !== id) : prev.slice(0, -1))),
      createRecord: (collectionId, record) => {
        const res = engine.createRecord(collectionId, record);
        if (res.ok) bump();
        return res;
      },
      updateRecord: (collectionId, id, patch) => {
        const res = engine.updateRecord(collectionId, id, patch);
        if (res.ok) bump();
        return res;
      },
      deleteRecord: (collectionId, id) => {
        const ok = engine.deleteRecord(collectionId, id);
        if (ok) bump();
        return ok;
      },
      getRecords: (collectionId) => {
        const q = searchQueries[collectionId];
        const f = filters[collectionId];
        const s = sorts[collectionId];
        return engine.listRecords(collectionId, {
          search: q,
          filters: f && f.value !== '' ? [{ field: f.field, operator: 'eq', value: f.value }] : undefined,
          sortBy: s?.field,
          sortDir: s?.dir,
        });
      },
      aggregate: (collectionId, field, op) => engine.aggregate(collectionId, field, op),
      groupAggregate: (collectionId, groupField, valueField, op = 'sum') =>
        engine.groupAggregate(collectionId, groupField, valueField, op),
      showNotification,
      getVariable: (name) => variables[name],
      setVariable: (name, value) => setVariables((prev) => ({ ...prev, [name]: value })),
      exportCsv: (collectionId) => engine.exportCsv(collectionId),
      importCsv: (collectionId, csvText) => {
        const res = engine.importCsv(collectionId, csvText);
        if (res.imported > 0) bump();
        return res;
      },
      exportBackup: () => engine.exportBackupJson(),
      restoreBackup: (jsonText) => {
        const res = engine.restoreBackupJson(jsonText);
        if (res.ok) bump();
        return res;
      },
      getSearchQuery: (colId) => searchQueries[colId] ?? '',
      setSearchQuery: (colId, query) => {
        setSearchQueries((prev) => ({ ...prev, [colId]: query }));
        setPageIndices((prev) => ({ ...prev, [colId]: 1 }));
      },
      getFilter: (colId) => filters[colId] ?? null,
      setFilter: (colId, filter) => {
        setFilters((prev) => ({ ...prev, [colId]: filter }));
        setPageIndices((prev) => ({ ...prev, [colId]: 1 }));
      },
      getSort: (colId) => sorts[colId] ?? null,
      setSort: (colId, sort) => setSorts((prev) => ({ ...prev, [colId]: sort })),
      getPageIndex: (colId) => pageIndices[colId] ?? 1,
      setPageIndex: (colId, p) => setPageIndices((prev) => ({ ...prev, [colId]: p })),
      getFormState: (formId) => formStates[formId] ?? {},
      setFormField: (formId, field, val) =>
        setFormStates((prev) => ({
          ...prev,
          [formId]: { ...(prev[formId] || {}), [field]: val },
        })),
      resetForm: (formId) => setFormStates((prev) => ({ ...prev, [formId]: {} })),
      triggerEvent: (component: ComponentInstance, event: EventType, payload?: Record<string, unknown>) => {
        if (isDesignMode) return;
        const binding = component.events.find((e) => e.event === event);
        if (binding && binding.actions.length > 0) {
          executeActionSteps(binding.actions, api, payload, component.id);
        }
      },
      executeActionStep: (type, params, payload) => {
        if (isDesignMode) return;
        executeActionSteps(
          [{ id: `inline_${Date.now()}`, type: type as any, params }],
          api,
          payload,
        );
      },
      isModalOpen: (id) => openModals.includes(id),
      currentUser,
      login: async (email, password) => {
        const res = await authRef.current!.login(email, password);
        if (res.ok && res.user) {
          setCurrentUser(res.user);
          bump();
        }
        return res;
      },
      register: async (input) => {
        const res = await authRef.current!.register(input);
        if (res.ok && res.user) {
          setCurrentUser(res.user);
          bump();
        }
        return res;
      },
      logout: () => {
        authRef.current?.logout();
        setCurrentUser(null);
        bump();
      },
      ensureDemoUser: async (demo) => {
        await authRef.current?.ensureDemoUser(demo);
        bump();
      },
      listAuthUsers: () => authRef.current?.listUsers() ?? [],
      cart: commerceRef.current!.getCart(),
      wishlist: commerceRef.current!.getWishlist(),
      appliedCoupon: commerceRef.current!.getAppliedCoupon(),
      selectedProductId,
      selectProduct: (id) => setSelectedProductId(id),
      addToCart: (productId, quantity = 1) => {
        const res = commerceRef.current!.addToCart(productId, quantity);
        if (res.ok) bump();
        return res;
      },
      updateCartQuantity: (productId, quantity) => {
        commerceRef.current!.updateCartQuantity(productId, quantity);
        bump();
      },
      removeFromCart: (productId) => {
        commerceRef.current!.removeFromCart(productId);
        bump();
      },
      clearCart: () => {
        commerceRef.current!.clearCart();
        bump();
      },
      toggleWishlist: (productId) => {
        const added = commerceRef.current!.toggleWishlist(productId);
        bump();
        return added;
      },
      applyCoupon: (code) => {
        const res = commerceRef.current!.applyCoupon(code);
        if (res.ok) bump();
        return res;
      },
      removeCoupon: () => {
        commerceRef.current!.removeCoupon();
        bump();
      },
      getCartTotals: (opts) => commerceRef.current!.getCartTotals(opts),
      placeOrder: (input) => {
        const res = commerceRef.current!.placeOrder(input);
        if (res.ok) bump();
        return res;
      },
      updateOrderStatus: (orderId, status) => {
        const res = commerceRef.current!.updateOrderStatus(orderId, status);
        if (res.ok) bump();
        return res;
      },
      activePageId,
      project,
      isDesignMode,
    };
    return api;
  }, [
    navigate,
    bump,
    currentUser,
    selectedProductId,
    searchQueries,
    filters,
    sorts,
    pageIndices,
    formStates,
    variables,
    openModals,
    activePageId,
    project,
    isDesignMode,
    showNotification,
    version,
  ]);

  const contextValue = useMemo(
    () => ({ runtime, notifications, dismissNotification, resetPreviewData, version }),
    [runtime, notifications, dismissNotification, resetPreviewData, version],
  );

  return (
    <AppRuntimeContext.Provider value={contextValue}>
      {children}
      {notifications.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`pointer-events-auto rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg border flex items-center justify-between gap-3 ${
                n.variant === 'error'
                  ? 'bg-red-600 text-white border-red-700'
                  : n.variant === 'warning'
                    ? 'bg-amber-500 text-slate-950 border-amber-600'
                    : n.variant === 'success'
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-slate-900 text-white border-slate-700'
              }`}
            >
              <span>{n.message}</span>
              <button
                type="button"
                onClick={() => dismissNotification(n.id)}
                className="opacity-80 hover:opacity-100 text-xs"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </AppRuntimeContext.Provider>
  );
};
