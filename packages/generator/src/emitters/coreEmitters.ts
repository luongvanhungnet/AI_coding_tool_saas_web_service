// Individual template code snippets keyed by canonical templateId.
// Only snippets for templates actually referenced by the project are emitted into generated source!

export const COMPONENT_SNIPPETS: Record<string, string> = {
  'layout.page': `({ node, children }) => (
    <section style={{ gap: \`\${Number(node.props.gap ?? 16)}px\`, ...node.style }} className="flex flex-col w-full">
      {Boolean(node.props.title) && <h2 className="text-lg font-semibold">{String(node.props.title)}</h2>}
      {children}
    </section>
  )`,
  'layout.container': `({ node, children }) => (
    <div style={{ padding: \`\${Number(node.props.padding ?? 16)}px\`, ...node.style }} className={\`w-full mx-auto flex flex-col gap-4 \${String(node.props.maxWidth || 'max-w-5xl')}\`}>
      {children}
    </div>
  )`,
  'layout.row': `({ node, children }) => {
    const justifyMap: Record<string, string> = { start: 'justify-start', center: 'justify-center', between: 'justify-between', end: 'justify-end' };
    const alignMap: Record<string, string> = { stretch: 'items-stretch', start: 'items-start', center: 'items-center', end: 'items-end' };
    return (
      <div style={{ gap: \`\${Number(node.props.gap ?? 12)}px\`, ...node.style }} className={\`flex flex-wrap w-full \${justifyMap[String(node.props.justify || 'start')] || 'justify-start'} \${alignMap[String(node.props.align || 'stretch')] || 'items-stretch'}\`}>
        {children}
      </div>
    );
  }`,
  'layout.column': `({ node, children }) => (
    <div style={{ gap: \`\${Number(node.props.gap ?? 12)}px\`, ...node.style }} className="flex flex-col flex-1 min-w-0">
      {children}
    </div>
  )`,
  'layout.grid': `({ node, children }) => {
    const cols = Math.max(1, Math.min(6, Number(node.props.columns ?? 3)));
    const colClasses: Record<number, string> = {
      1: 'grid-cols-1',
      2: 'grid-cols-1 md:grid-cols-2',
      3: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
      4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
      5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
      6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
    };
    return <div style={{ gap: \`\${Number(node.props.gap ?? 16)}px\`, ...node.style }} className={\`grid w-full \${colClasses[cols] || 'grid-cols-1 md:grid-cols-3'}\`}>{children}</div>;
  }`,
  'layout.card': `({ node, runtime, children }) => (
    <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3">
      {(Boolean(node.props.title) || Boolean(node.props.subtitle)) && (
        <div className="flex flex-col gap-0.5">
          {Boolean(node.props.title) && <h3 className="text-base font-semibold">{String(node.props.title)}</h3>}
          {Boolean(node.props.subtitle) && <p className="text-xs opacity-65">{String(node.props.subtitle)}</p>}
        </div>
      )}
      {children}
    </div>
  )`,
  'layout.header': `({ node, runtime }) => {
    const { theme, pages } = runtime.project;
    const title = String(node.props.title || runtime.project.name);
    return (
      <header style={{ backgroundColor: theme.surfaceColor, borderRadius: \`\${theme.borderRadius}px\`, ...node.style }} className="w-full border border-slate-200/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-sm" style={{ backgroundColor: theme.primaryColor }}>
            {title.charAt(0).toUpperCase()}
          </span>
          <div>
            <div className="font-semibold text-base leading-tight">{title}</div>
            {Boolean(node.props.subtitle) && <div className="text-xs opacity-65">{String(node.props.subtitle)}</div>}
          </div>
        </div>
        {node.props.showPages !== false && pages.length > 1 && (
          <nav className="flex flex-wrap items-center gap-1.5">
            {pages.map((p) => {
              const active = p.id === runtime.activePageId;
              return (
                <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} style={active ? { backgroundColor: theme.primaryColor, color: '#fff' } : undefined} className={\`px-3 py-1.5 rounded-lg text-xs font-medium transition \${active ? '' : 'opacity-75 hover:opacity-100'}\`}>
                  {p.name}
                </button>
              );
            })}
          </nav>
        )}
      </header>
    );
  }`,
  'layout.sidebar': `({ node, runtime }) => (
    <aside style={{ backgroundColor: runtime.project.theme.surfaceColor, ...node.style }} className="border border-slate-200/70 rounded-xl p-3 flex flex-col gap-1.5">
      <div className="text-xs font-semibold uppercase tracking-wider opacity-60 px-2">{String(node.props.title || 'Navigation')}</div>
      <div className="flex flex-wrap sm:flex-col gap-1">
        {runtime.project.pages.map((p) => (
          <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} style={p.id === runtime.activePageId ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' } : undefined} className="px-3 py-2 rounded-lg text-sm font-medium text-left">
            {p.name}
          </button>
        ))}
      </div>
    </aside>
  )`,
  'layout.bottom_nav': `({ node, runtime }) => (
    <nav style={{ backgroundColor: runtime.project.theme.surfaceColor, ...node.style }} className="w-full border border-slate-200/70 rounded-xl px-2 py-2 flex items-center justify-around">
      {runtime.project.pages.slice(0, Number(node.props.maxItems ?? 5)).map((p) => (
        <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} style={p.id === runtime.activePageId ? { color: runtime.project.theme.primaryColor } : undefined} className="text-xs font-medium px-3 py-1">
          {p.name}
        </button>
      ))}
    </nav>
  )`,
  'layout.tabs': `({ node, runtime }) => {
    const variant = String(node.props.variant || 'underline');
    return (
      <div style={node.style} className={\`flex flex-wrap gap-1 \${variant === 'underline' ? 'border-b border-slate-200/50' : ''}\`}>
        {runtime.project.pages.map((p) => {
          const active = p.id === runtime.activePageId;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => runtime.navigate(p.id)}
              style={
                active
                  ? variant === 'pills'
                    ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                    : { borderBottom: \`2px solid \${runtime.project.theme.primaryColor}\`, color: runtime.project.theme.primaryColor }
                  : undefined
              }
              className={\`px-3 py-1.5 text-sm font-medium \${variant === 'pills' ? 'rounded-lg' : '-mb-px'}\`}
            >
              {p.name}
            </button>
          );
        })}
      </div>
    );
  }`,
  'layout.modal': `({ node, runtime, children }) => {
    if (!runtime.isModalOpen(node.id)) return null;
    return (
      <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4">
        <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border rounded-xl p-4 shadow-xl w-full max-w-lg">
          <div className="flex items-center justify-between pb-2 mb-3 border-b">
            <h4 className="font-semibold">{String(node.props.title || 'Dialog')}</h4>
            <button type="button" onClick={() => runtime.closeModal(node.id)} className="text-xs px-2 py-1 rounded border">Close</button>
          </div>
          {children}
        </div>
      </div>
    );
  }`,
  'layout.divider': `({ node }) => (
    <div style={node.style} className="flex items-center gap-3 my-1 w-full">
      <div className="h-px flex-1 bg-slate-300/60" />
      {Boolean(node.props.label) && <span className="text-xs opacity-60">{String(node.props.label)}</span>}
      {Boolean(node.props.label) && <div className="h-px flex-1 bg-slate-300/60" />}
    </div>
  )`,
  'ui.text': `({ node, runtime }) => {
    const vk = String(node.props.variableKey || '');
    const val = vk ? runtime.getVariable(vk) : undefined;
    const muted = Boolean(node.props.muted);
    return <p style={node.style} className={\`text-sm leading-relaxed \${muted ? 'opacity-65' : ''}\`}>{val !== undefined && val !== null ? String(val) : String(node.props.content || '')}</p>;
  }`,
  'ui.heading': `({ node }) => {
    const text = String(node.props.text || 'Heading');
    const level = String(node.props.level || 'h2');
    const cls = level === 'h1' ? 'text-2xl font-bold tracking-tight' : level === 'h3' ? 'text-base font-semibold' : 'text-xl font-bold tracking-tight';
    return (
      <div style={node.style}>
        {level === 'h1' ? <h1 className={cls}>{text}</h1> : level === 'h3' ? <h3 className={cls}>{text}</h3> : <h2 className={cls}>{text}</h2>}
        {Boolean(node.props.subtitle) && <p className="text-xs opacity-65">{String(node.props.subtitle)}</p>}
      </div>
    );
  }`,
  'ui.image': `({ node }) => {
    const src = String(node.props.src || '');
    const h = Number(node.props.height ?? 160);
    const fit = node.props.fit === 'contain' ? 'object-contain' : 'object-cover';
    const safe = /^(https?:\\/\\/|\\/|data:image\\/(png|jpeg|jpg|webp|gif);base64,)/i.test(src);
    if (!src || !safe) {
      return <div style={{ height: \`\${h}px\`, ...node.style }} className="w-full rounded-lg border border-dashed border-slate-400/50 flex items-center justify-center text-xs opacity-60">Image Placeholder</div>;
    }
    return <img src={src} alt={String(node.props.alt || '')} style={{ height: \`\${h}px\`, ...node.style }} className={\`w-full rounded-lg \${fit}\`} />;
  }`,
  'ui.icon': `({ node }) => (
    <span style={{ color: String(node.props.color || '#2563EB'), fontSize: \`\${Number(node.props.size ?? 24)}px\`, ...node.style }} className="inline-flex items-center gap-1.5 font-medium leading-none">
      <span>★</span>
      {Boolean(node.props.label || node.props.name) && <span className="text-sm">{String(node.props.label || node.props.name || '')}</span>}
    </span>
  )`,
  'ui.button': `({ node, runtime }) => {
    const variant = String(node.props.variant || 'primary');
    const color = String(node.props.color || runtime.project.theme.primaryColor);
    const fullWidth = Boolean(node.props.fullWidth);
    const variantStyle: React.CSSProperties | undefined =
      variant === 'primary'
        ? { backgroundColor: color, color: '#fff' }
        : variant === 'outline'
          ? { borderColor: color, color }
          : variant === 'danger'
            ? { backgroundColor: '#DC2626', color: '#fff' }
            : undefined;
    return (
      <button type="button" onClick={() => {
        if (node.events.length > 0) runtime.triggerEvent(node, 'onClick');
        else if (node.props.navigateTo) runtime.navigate(String(node.props.navigateTo));
        else runtime.showNotification(\`\${String(node.props.label || 'Button')} clicked\`, 'info');
      }} style={{ ...variantStyle, ...node.style }} className={\`px-4 py-2 rounded-lg text-sm font-medium shadow-sm hover:opacity-90 \${variant === 'outline' ? 'border bg-transparent' : variant === 'secondary' ? 'bg-slate-200 text-slate-900' : ''} \${fullWidth ? 'w-full' : 'w-fit'}\`}>
        {String(node.props.label || 'Click me')}
      </button>
    );
  }`,
  'ui.text_input': `({ node, runtime }) => {
    const key = String(node.props.variableKey || node.id);
    return (
      <label style={node.style} className="flex flex-col gap-1 text-sm w-full">
        <span className="text-xs font-medium opacity-75">{String(node.props.label || 'Input')}</span>
        <input type="text" placeholder={String(node.props.placeholder || '')} required={Boolean(node.props.required)} value={String(runtime.getVariable(key) ?? '')} onChange={(e) => runtime.setVariable(key, e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />
      </label>
    );
  }`,
  'ui.number_input': `({ node, runtime }) => {
    const key = String(node.props.variableKey || node.id);
    const val = runtime.getVariable(key);
    return (
      <label style={node.style} className="flex flex-col gap-1 text-sm w-full">
        <span className="text-xs font-medium opacity-75">{String(node.props.label || 'Number')}</span>
        <input type="number" min={Number(node.props.min ?? 0)} placeholder={String(node.props.placeholder || '0')} value={val === undefined || val === null ? '' : String(val)} onChange={(e) => runtime.setVariable(key, e.target.value === '' ? '' : Number(e.target.value))} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />
      </label>
    );
  }`,
  'ui.date_picker': `({ node, runtime }) => {
    const key = String(node.props.variableKey || node.id);
    return (
      <label className="flex flex-col gap-1 text-sm w-full">
        <span className="text-xs font-medium opacity-75">{String(node.props.label || 'Date')}</span>
        <input type="date" value={String(runtime.getVariable(key) || new Date().toISOString().slice(0, 10))} onChange={(e) => runtime.setVariable(key, e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />
      </label>
    );
  }`,
  'ui.dropdown': `({ node, runtime }) => {
    const opts = String(node.props.optionsCsv || '').split(',').map((s) => s.trim()).filter(Boolean);
    const key = String(node.props.variableKey || node.id);
    return (
      <label className="flex flex-col gap-1 text-sm w-full">
        <span className="text-xs font-medium opacity-75">{String(node.props.label || 'Select')}</span>
        <select value={String(runtime.getVariable(key) ?? opts[0] ?? '')} onChange={(e) => runtime.setVariable(key, e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-transparent">
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    );
  }`,
  'ui.checkbox': `({ node, runtime }) => {
    const key = String(node.props.variableKey || node.id);
    return (
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={Boolean(runtime.getVariable(key))} onChange={(e) => runtime.setVariable(key, e.target.checked)} className="w-4 h-4 accent-blue-600" />
        <span>{String(node.props.label || 'Check')}</span>
      </label>
    );
  }`,
  'ui.search_bar': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    return (
      <input type="search" value={colId ? runtime.getSearchQuery(colId) : ''} placeholder={String(node.props.placeholder || 'Search...')} onChange={(e) => colId && runtime.setSearchQuery(colId, e.target.value)} className="px-3 py-2 rounded-lg border text-sm w-full bg-transparent" />
    );
  }`,
  'ui.progress_bar': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || '');
    const bf = String(node.props.booleanField || '');
    let pct = Number(node.props.value ?? 50);
    if (colId && bf) {
      const rows = runtime.getRecords(colId);
      pct = rows.length ? Math.round((rows.filter((r) => Boolean(r[bf])).length / rows.length) * 100) : 0;
    }
    return (
      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex justify-between text-xs font-medium"><span>{String(node.props.label || 'Progress')}</span><span>{pct}%</span></div>
        <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full rounded-full" style={{ width: \`\${pct}%\`, backgroundColor: runtime.project.theme.primaryColor }} /></div>
      </div>
    );
  }`,
  'ui.badge': `({ node }) => {
    const tones: Record<string, string> = {
      blue: 'bg-blue-100 text-blue-800',
      green: 'bg-emerald-100 text-emerald-800',
      amber: 'bg-amber-100 text-amber-800',
      red: 'bg-red-100 text-red-800',
      slate: 'bg-slate-200 text-slate-800',
    };
    const cls = tones[String(node.props.tone || 'blue')] || tones.blue;
    return <span style={node.style} className={\`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold w-fit \${cls}\`}>{String(node.props.text || 'Badge')}</span>;
  }`,
  'ui.notification': `({ node }) => {
    const v = String(node.props.variant || 'info');
    const cls = v === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : v === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900';
    return (
      <div style={node.style} className={\`border rounded-xl px-4 py-3 text-sm \${cls}\`}>
        <div className="font-semibold">{String(node.props.title || '')}</div>
        <div className="text-xs">{String(node.props.message || '')}</div>
      </div>
    );
  }`,
  'ui.empty_state': `({ node }) => (
    <div className="border border-dashed rounded-xl p-6 text-center text-sm opacity-75">
      <div className="font-semibold">{String(node.props.title || 'Empty')}</div>
      <div className="text-xs mt-1">{String(node.props.description || '')}</div>
    </div>
  )`,
};
