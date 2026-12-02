export const DOMAIN_SNIPPETS: Record<string, string> = {
  'data.table': `({ node, runtime }) => {
    const col = runtime.project.collections.find((c) => c.id === String(node.dataBinding?.collectionId || node.props.collectionId || '')) ?? runtime.project.collections[0];
    if (!col) return null;
    const allRows = runtime.getRecords(col.id);
    const pageSize = Math.max(1, Number(node.props.pageSize ?? 10));
    const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
    const safePage = Math.min(runtime.getPageIndex(col.id), totalPages);
    const rows = allRows.slice((safePage - 1) * pageSize, safePage * pageSize);
    const fields = col.fields.filter((f) => f.name !== 'id');
    const sort = runtime.getSort(col.id);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl overflow-hidden shadow-sm">
        <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200/50">
          <div className="font-semibold text-sm">{String(node.props.title || col.name)} ({allRows.length})</div>
          {totalPages > 1 && (
            <div className="flex items-center gap-1 text-xs">
              <button type="button" disabled={safePage <= 1} onClick={() => runtime.setPageIndex(col.id, safePage - 1)} className="px-2 py-1 rounded border disabled:opacity-40">Prev</button>
              <span>{safePage}/{totalPages}</span>
              <button type="button" disabled={safePage >= totalPages} onClick={() => runtime.setPageIndex(col.id, safePage + 1)} className="px-2 py-1 rounded border disabled:opacity-40">Next</button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-500/5 text-xs uppercase opacity-75">
              <tr>
                {fields.map((f) => (
                  <th key={f.name} className="px-4 py-2.5 cursor-pointer" onClick={() => runtime.setSort(col.id, { field: f.name, dir: sort?.field === f.name && sort.dir === 'asc' ? 'desc' : 'asc' })}>
                    {f.label}
                  </th>
                ))}
                {node.props.allowDelete !== false && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/40">
              {rows.map((r) => (
                <tr key={String(r.id)}>
                  {fields.map((f) => (
                    <td key={f.name} className="px-4 py-2.5 whitespace-nowrap">
                      {f.type === 'number' && /amount|price|income|cost/i.test(f.name) ? formatCurrency(Number(r[f.name] || 0)) : String(r[f.name] ?? '')}
                    </td>
                  ))}
                  {node.props.allowDelete !== false && (
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" onClick={() => runtime.deleteRecord(col.id, String(r.id))} className="text-xs text-red-500 hover:underline">Delete</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }`,
  'data.list': `({ node, runtime }) => {
    const col = runtime.project.collections.find((c) => c.id === String(node.dataBinding?.collectionId || node.props.collectionId || '')) ?? runtime.project.collections[0];
    if (!col) return null;
    const rows = runtime.getRecords(col.id);
    const tf = String(node.props.titleField || col.fields[1]?.name || 'id');
    const sf = String(node.props.subtitleField || '');
    const vf = String(node.props.valueField || '');
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2">
        <div className="font-semibold text-sm">{String(node.props.title || col.name)}</div>
        {rows.map((r) => (
          <div key={String(r.id)} className="py-1.5 border-b border-slate-200/30 flex items-center justify-between gap-3 text-sm">
            <div className="min-w-0">
              <div className="font-medium truncate">{String(r[tf] ?? r.name ?? r.title ?? r.id)}</div>
              {sf && r[sf] !== undefined && <div className="text-xs opacity-60 truncate">{String(r[sf])}</div>}
            </div>
            {vf && r[vf] !== undefined && (
              <div className="font-semibold whitespace-nowrap">
                {typeof r[vf] === 'number' && /amount|price|income|cost/i.test(vf) ? formatCurrency(Number(r[vf])) : String(r[vf])}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }`,
  'data.crud_form': `({ node, runtime }) => {
    const [vals, setVals] = React.useState<Record<string, unknown>>({});
    const col = runtime.project.collections.find((c) => c.id === String(node.dataBinding?.collectionId || node.props.collectionId || '')) ?? runtime.project.collections[0];
    if (!col) return null;
    const fields = col.fields.filter((f) => f.name !== 'id');
    const onSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const payload: Record<string, unknown> = {};
      for (const f of fields) {
        let v = vals[f.name];
        if ((v === undefined || v === '') && f.type === 'select' && f.options?.length) v = f.options[0];
        if ((v === undefined || v === '') && f.type === 'date') v = new Date().toISOString().slice(0, 10);
        if (f.type === 'boolean' && v === undefined) v = false;
        payload[f.name] = v;
      }
      const res = runtime.createRecord(col.id, payload);
      if (!res.ok) { runtime.showNotification(res.error || 'Validation failed', 'error'); return; }
      setVals({});
      runtime.showNotification(\`\${col.name} record saved!\`, 'success');
    };
    return (
      <form onSubmit={onSubmit} style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-3 shadow-sm">
        <h3 className="font-semibold text-sm">{String(node.props.title || \`Add \${col.name}\`)}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map((f) => (
            <label key={f.name} className="flex flex-col gap-1 text-xs">
              <span className="font-medium opacity-80">{f.label}{f.required ? ' *' : ''}</span>
              {f.type === 'select' ? (
                <select value={String(vals[f.name] ?? f.options?.[0] ?? '')} onChange={(e) => setVals((p) => ({ ...p, [f.name]: e.target.value }))} className="px-3 py-2 rounded-lg border text-sm bg-transparent">
                  {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === 'boolean' ? (
                <input type="checkbox" checked={Boolean(vals[f.name])} onChange={(e) => setVals((p) => ({ ...p, [f.name]: e.target.checked }))} className="w-4 h-4 accent-blue-600" />
              ) : (
                <input type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} step={f.type === 'number' ? 'any' : undefined} required={f.required} value={String(vals[f.name] ?? (f.type === 'date' ? new Date().toISOString().slice(0, 10) : ''))} onChange={(e) => setVals((p) => ({ ...p, [f.name]: e.target.value }))} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />
              )}
            </label>
          ))}
        </div>
        <button type="submit" style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-4 py-2 rounded-lg text-sm font-medium w-fit">
          {String(node.props.submitLabel || 'Save Record')}
        </button>
      </form>
    );
  }`,
  'data.search': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    return <input type="search" value={colId ? runtime.getSearchQuery(colId) : ''} placeholder={String(node.props.placeholder || 'Search...')} onChange={(e) => colId && runtime.setSearchQuery(colId, e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-transparent min-w-[200px]" />;
  }`,
  'data.filter': `({ node, runtime }) => {
    const col = runtime.project.collections.find((c) => c.id === String(node.dataBinding?.collectionId || node.props.collectionId || '')) ?? runtime.project.collections[0];
    if (!col) return null;
    const fieldName = String(node.props.field || 'category');
    const fDef = col.fields.find((f) => f.name === fieldName);
    const opts = fDef?.options?.length ? fDef.options : [];
    const cur = runtime.getFilter(col.id);
    return (
      <select value={cur?.field === fieldName ? cur.value : ''} onChange={(e) => runtime.setFilter(col.id, e.target.value ? { field: fieldName, value: e.target.value } : null)} className="px-3 py-2 rounded-lg border text-sm bg-transparent">
        <option value="">{String(node.props.allLabel || 'All')}</option>
        {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }`,
  'data.sort': `({ node, runtime }) => {
    const col = runtime.project.collections.find((c) => c.id === String(node.dataBinding?.collectionId || node.props.collectionId || '')) ?? runtime.project.collections[0];
    if (!col) return null;
    const cur = runtime.getSort(col.id);
    return (
      <select value={cur ? \`\${cur.field}:\${cur.dir}\` : ''} onChange={(e) => { const [f, d] = e.target.value.split(':'); runtime.setSort(col.id, f ? { field: f, dir: (d as 'asc' | 'desc') || 'asc' } : null); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent">
        <option value="">Default Order</option>
        {col.fields.filter((f) => f.name !== 'id').map((f) => <option key={f.name} value={\`\${f.name}:asc\`}>{f.label} (Asc)</option>)}
      </select>
    );
  }`,
  'data.pagination': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const total = colId ? runtime.getRecords(colId).length : 0;
    const pageSize = Math.max(1, Number(node.props.pageSize ?? 10));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const p = Math.min(runtime.getPageIndex(colId), totalPages);
    return (
      <div style={node.style} className="flex items-center justify-between gap-2 text-xs">
        <span>Page {p} of {totalPages} ({total} records)</span>
        <div className="flex items-center gap-1.5">
          <button type="button" disabled={p <= 1} onClick={() => runtime.setPageIndex(colId, Math.max(1, p - 1))} className="px-2 py-1 rounded border disabled:opacity-40">Prev</button>
          <button type="button" disabled={p >= totalPages} onClick={() => runtime.setPageIndex(colId, Math.min(totalPages, p + 1))} className="px-2 py-1 rounded border disabled:opacity-40">Next</button>
        </div>
      </div>
    );
  }`,
  'data.local_db': `({ node, runtime }) => (
    <div className="border rounded-xl p-3 text-xs flex justify-between">
      <span className="font-semibold">{String(node.props.title || 'Local Database')}</span>
      <span>{runtime.project.collections.length} collection(s)</span>
    </div>
  )`,
  'data.collection': `({ node, runtime }) => {
    const col = runtime.project.collections.find((c) => c.id === String(node.props.collectionId || '')) ?? runtime.project.collections[0];
    return col ? <div className="border rounded-xl p-3 text-xs font-medium">{col.name} ({col.fields.length} fields)</div> : null;
  }`,
  'data.csv_import': `({ node, runtime }) => {
    const ref = React.useRef<HTMLInputElement>(null);
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    return (
      <>
        <input ref={ref} type="file" accept=".csv" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f && colId) { const r = runtime.importCsv(colId, await f.text()); runtime.showNotification(\`Imported \${r.imported} row(s)\`, 'success'); }
        }} />
        <button type="button" onClick={() => ref.current?.click()} className="px-3.5 py-2 rounded-lg border text-sm font-medium">{String(node.props.label || 'Import CSV')}</button>
      </>
    );
  }`,
  'data.csv_export': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    return (
      <button type="button" onClick={() => { if (colId) { triggerDownload(String(node.props.filename || \`\${colId}.csv\`), runtime.exportCsv(colId)); runtime.showNotification('CSV downloaded', 'success'); } }} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">
        {String(node.props.label || 'Export CSV')}
      </button>
    );
  }`,
  'data.backup': `({ node, runtime }) => (
    <button type="button" onClick={() => { triggerDownload(\`\${runtime.project.id}-backup.json\`, runtime.exportBackup(), 'application/json'); runtime.showNotification('Backup downloaded', 'success'); }} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">
      {String(node.props.label || 'Download Backup JSON')}
    </button>
  )`,
  'data.restore': `({ node, runtime }) => {
    const ref = React.useRef<HTMLInputElement>(null);
    return (
      <>
        <input ref={ref} type="file" accept=".json" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) { const r = runtime.restoreBackup(await f.text()); runtime.showNotification(r.ok ? 'Backup restored!' : (r.error || 'Error'), r.ok ? 'success' : 'error'); }
        }} />
        <button type="button" onClick={() => ref.current?.click()} className="px-3.5 py-2 rounded-lg border text-sm font-medium">{String(node.props.label || 'Restore Backup JSON')}</button>
      </>
    );
  }`,
  'business.dashboard': `({ node, children }) => (
    <section style={node.style} className="flex flex-col gap-4 w-full">
      <div>
        <h2 className="text-xl font-bold">{String(node.props.title || 'Overview')}</h2>
        {Boolean(node.props.subtitle) && <p className="text-xs opacity-65">{String(node.props.subtitle)}</p>}
      </div>
      {children}
    </section>
  )`,
  'business.summary_card': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const field = String(node.dataBinding?.field || node.props.field || 'amount');
    const agg = (node.dataBinding?.aggregation || node.props.aggregation || 'sum') as 'sum' | 'avg' | 'count' | 'min' | 'max';
    const val = colId ? runtime.aggregate(colId, field, agg) : 0;
    const fmt = String(node.props.format || 'currency');
    const display = fmt === 'integer' ? String(Math.round(val)) : fmt === 'percent' ? \`\${val.toFixed(1)}%\` : fmt === 'number' ? val.toFixed(2) : formatCurrency(val);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex items-center justify-between">
        <div>
          <div className="text-xs opacity-70 font-medium">{String(node.props.title || 'Summary')}</div>
          <div className="text-2xl font-bold mt-1">{display}</div>
        </div>
        <span className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold" style={{ backgroundColor: String(node.props.accentColor || runtime.project.theme.primaryColor) }}>●</span>
      </div>
    );
  }`,
  'business.expense_tracker': `({ node, runtime }) => {
    const [title, setTitle] = React.useState('');
    const [amount, setAmount] = React.useState('');
    const [category, setCategory] = React.useState('Food');
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || 'expenses');
    const total = runtime.aggregate(colId, 'amount', 'sum');
    const rows = runtime.getRecords(colId);
    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      const res = runtime.createRecord(colId, { title: title.trim(), amount: Number(amount), category, date: new Date().toISOString().slice(0, 10) });
      if (!res.ok) { runtime.showNotification(res.error || 'Invalid expense', 'error'); return; }
      setTitle(''); setAmount(''); runtime.showNotification('Expense added!', 'success');
    };
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\` }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sm">{String(node.props.title || 'Expenses')}</span>
          <span className="text-sm font-bold" style={{ color: runtime.project.theme.primaryColor }}>{formatCurrency(total)}</span>
        </div>
        <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input type="text" placeholder="Expense title" value={title} onChange={(e) => setTitle(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent" />
          <input type="number" step="any" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent">
            {['Food', 'Transport', 'Utilities', 'Office', 'Other'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="submit" style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3 py-1.5 rounded-lg text-sm font-medium">Add Expense</button>
        </form>
        <div className="divide-y divide-slate-200/40 text-xs">
          {rows.slice(0, 5).map((r) => <div key={String(r.id)} className="py-1.5 flex justify-between"><span>{String(r.title)} ({String(r.category)})</span><span className="font-semibold">{formatCurrency(Number(r.amount || 0))}</span></div>)}
        </div>
      </div>
    );
  }`,
  'business.income_tracker': `({ node, runtime }) => {
    const [title, setTitle] = React.useState('');
    const [amount, setAmount] = React.useState('');
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || 'incomes');
    const total = runtime.aggregate(colId, 'amount', 'sum');
    const rows = runtime.getRecords(colId);
    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      const res = runtime.createRecord(colId, { title: title.trim(), amount: Number(amount), category: 'Revenue', date: new Date().toISOString().slice(0, 10) });
      if (!res.ok) { runtime.showNotification(res.error || 'Invalid income', 'error'); return; }
      setTitle(''); setAmount(''); runtime.showNotification('Income recorded!', 'success');
    };
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between"><span className="font-semibold text-sm">{String(node.props.title || 'Income')}</span><span className="font-bold text-emerald-600">{formatCurrency(total)}</span></div>
        <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input type="text" placeholder="Income source" value={title} onChange={(e) => setTitle(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent" />
          <input type="number" step="any" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent" />
          <button type="submit" className="px-3 py-1.5 rounded-lg text-sm font-medium bg-emerald-600 text-white">Add Income</button>
        </form>
        <div className="divide-y divide-slate-200/40 text-xs">{rows.slice(0, 5).map((r) => <div key={String(r.id)} className="py-1.5 flex justify-between"><span>{String(r.title)}</span><span className="text-emerald-600 font-semibold">+{formatCurrency(Number(r.amount || 0))}</span></div>)}</div>
      </div>
    );
  }`,
  'business.inventory_list': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || 'products');
    const threshold = Number(node.props.lowStockThreshold ?? 5);
    const rows = runtime.getRecords(colId);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2">
        <div className="font-semibold text-sm">{String(node.props.title || 'Inventory')}</div>
        {rows.map((item) => {
          const qty = Number(item.quantity ?? item.stock ?? 0);
          const low = qty <= threshold;
          return (
            <div key={String(item.id)} className="py-2 border-b border-slate-200/30 flex items-center justify-between gap-2">
              <div><div className="text-sm font-medium">{String(item.name || item.title)}</div><div className="text-xs opacity-65">{formatCurrency(Number(item.price || 0))}</div></div>
              <div className="flex items-center gap-2">
                {low && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">Low Stock</span>}
                <button type="button" onClick={() => runtime.updateRecord(colId, String(item.id), { quantity: Math.max(0, qty - 1) })} className="w-7 h-7 rounded border">-</button>
                <span className="w-8 text-center font-semibold text-sm">{qty}</span>
                <button type="button" onClick={() => runtime.updateRecord(colId, String(item.id), { quantity: qty + 1 })} className="w-7 h-7 rounded border">+</button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }`,
  'business.product_info': `({ node, runtime }) => (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {runtime.getRecords(String(node.props.collectionId || 'products')).map((p) => (
        <div key={String(p.id)} className="border rounded-xl p-3 text-sm"><div className="font-semibold">{String(p.name)}</div><div>{formatCurrency(Number(p.price || 0))} · Qty {String(p.quantity ?? 0)}</div></div>
      ))}
    </div>
  )`,
  'business.customer_info': `({ node, runtime }) => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {runtime.getRecords(String(node.props.collectionId || 'customers')).map((c) => (
        <div key={String(c.id)} style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-3.5 flex justify-between">
          <div><div className="font-semibold text-sm">{String(c.name)}</div><div className="text-xs opacity-70">{String(c.email)}</div></div>
          <span className="px-2 py-0.5 rounded-full text-xs bg-blue-100 text-blue-800 h-fit">{String(c.status || 'Active')}</span>
        </div>
      ))}
    </div>
  )`,
  'business.task_tracker': `({ node, runtime }) => {
    const colId = String(node.props.collectionId || 'tasks');
    const rows = runtime.getRecords(colId);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2">
        <div className="font-semibold text-sm">{String(node.props.title || 'Tasks')}</div>
        {rows.map((t) => (
          <div key={String(t.id)} className="py-2 border-b border-slate-200/30 flex items-center justify-between">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={Boolean(t.completed)} onChange={(e) => runtime.updateRecord(colId, String(t.id), { completed: e.target.checked })} className="w-4 h-4 accent-blue-600" />
              <span className={Boolean(t.completed) ? 'line-through opacity-50 text-sm' : 'text-sm'}>{String(t.title)}</span>
            </label>
            <button type="button" onClick={() => runtime.deleteRecord(colId, String(t.id))} className="text-xs text-red-500">Remove</button>
          </div>
        ))}
      </div>
    );
  }`,
  'business.category_manager': `({ node, runtime }) => {
    const [name, setName] = React.useState('');
    const colId = String(node.props.collectionId || 'categories');
    const rows = runtime.getRecords(colId);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-3">
        <div className="font-semibold text-sm">{String(node.props.title || 'Categories')}</div>
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { runtime.createRecord(colId, { name: name.trim() }); setName(''); } }} className="flex gap-2">
          <input type="text" placeholder="New category..." value={name} onChange={(e) => setName(e.target.value)} className="flex-1 px-3 py-1.5 rounded-lg border text-sm bg-transparent" />
          <button type="submit" style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3 py-1.5 rounded-lg text-sm">Add</button>
        </form>
        <div className="flex flex-wrap gap-2">{rows.map((r) => <span key={String(r.id)} className="px-3 py-1 rounded-full text-xs bg-slate-500/15">{String(r.name)}</span>)}</div>
      </div>
    );
  }`,
  'business.transaction_history': `({ node, runtime }) => (
    <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2">
      <div className="font-semibold text-sm">{String(node.props.title || 'Transactions')}</div>
      {runtime.getRecords(String(node.props.collectionId || runtime.project.collections[0]?.id || '')).map((r) => (
        <div key={String(r.id)} className="py-1.5 border-b border-slate-200/30 flex justify-between text-sm">
          <span>{String(r.title)}</span><span className="font-semibold">{formatCurrency(Number(r.amount || 0))}</span>
        </div>
      ))}
    </div>
  )`,
  'chart.line': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const data = colId ? runtime.groupAggregate(colId, String(node.dataBinding?.groupByField || node.props.groupByField || 'date'), String(node.dataBinding?.field || node.props.valueField || 'amount')) : [];
    const maxVal = Math.max(1, ...data.map((d) => d.value));
    const pts = data.map((d, i) => ({ x: data.length === 1 ? 210 : 28 + (i / (data.length - 1)) * 364, y: 152 - (d.value / maxVal) * 124, label: d.label }));
    const pathD = pts.map((p, i) => \`\${i === 0 ? 'M' : 'L'} \${p.x} \${p.y}\`).join(' ');
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm">
        <div className="text-sm font-semibold mb-2">{String(node.props.title || 'Trend')}</div>
        <svg viewBox="0 0 420 180" className="w-full h-44">{pathD && <path d={pathD} fill="none" stroke={runtime.project.theme.primaryColor} strokeWidth={3} />}{pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4} fill={runtime.project.theme.primaryColor} />)}</svg>
      </div>
    );
  }`,
  'chart.bar': `({ node, runtime }) => {
    const colors = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const data = colId ? runtime.groupAggregate(colId, String(node.dataBinding?.groupByField || node.props.groupByField || 'category'), String(node.dataBinding?.field || node.props.valueField || 'amount')) : [];
    const maxVal = Math.max(1, ...data.map((d) => d.value));
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-2.5">
        <div className="text-sm font-semibold">{String(node.props.title || 'Bar Chart')}</div>
        {data.map((d, idx) => (
          <div key={d.label} className="flex flex-col gap-1">
            <div className="flex justify-between text-xs"><span>{d.label}</span><span className="font-semibold">{formatCurrency(d.value)}</span></div>
            <div className="h-2.5 rounded-full bg-slate-500/15 overflow-hidden"><div className="h-full rounded-full" style={{ width: \`\${Math.max(4, Math.round((d.value / maxVal) * 100))}%\`, backgroundColor: colors[idx % colors.length] }} /></div>
          </div>
        ))}
      </div>
    );
  }`,
  'chart.pie': `({ node, runtime }) => {
    const colors = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const data = colId ? runtime.groupAggregate(colId, String(node.dataBinding?.groupByField || node.props.groupByField || 'category'), String(node.dataBinding?.field || node.props.valueField || 'amount')) : [];
    const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
    const circ = 2 * Math.PI * 52;
    let cum = 0;
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: \`\${runtime.project.theme.borderRadius}px\`, ...node.style }} className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3">
        <div className="text-sm font-semibold">{String(node.props.title || 'Pie Chart')}</div>
        <div className="flex flex-wrap items-center gap-5">
          <svg width="140" height="140" viewBox="0 0 140 140">{total > 0 && data.map((d, i) => { const f = Math.max(0, d.value) / total; const seg = f * circ; const off = -cum * circ; cum += f; return <circle key={d.label} cx="70" cy="70" r={52} fill="none" stroke={colors[i % colors.length]} strokeWidth="24" strokeDasharray={\`\${seg} \${circ - seg}\`} strokeDashoffset={off} transform="rotate(-90 70 70)" />; })}</svg>
          <div className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
            {data.map((d, i) => <div key={d.label} className="flex justify-between text-xs"><span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colors[i % colors.length] }} />{d.label}</span><span className="font-semibold">{total > 0 ? Math.round((d.value / total) * 100) : 0}%</span></div>)}
          </div>
        </div>
      </div>
    );
  }`,
  'chart.stats_card': `({ node, runtime }) => {
    const colId = String(node.dataBinding?.collectionId || node.props.collectionId || runtime.project.collections[0]?.id || '');
    const field = String(node.dataBinding?.field || node.props.field || 'amount');
    const agg = (node.dataBinding?.aggregation || node.props.aggregation || 'avg') as 'sum' | 'avg' | 'count' | 'min' | 'max';
    const val = colId ? runtime.aggregate(colId, field, agg) : 0;
    const formatted = node.props.format === 'integer' ? String(Math.round(val)) : node.props.format === 'number' ? val.toFixed(2) : formatCurrency(val);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor, ...node.style }} className="border border-slate-200/70 rounded-xl p-4">
        <div className="text-xs opacity-70">{String(node.props.title || 'Stat')}</div>
        <div className="text-2xl font-bold mt-1" style={{ color: runtime.project.theme.primaryColor }}>{formatted}</div>
      </div>
    );
  }`,
  'device.local_storage': `({ node }) => (
    <div className="border border-emerald-500/30 bg-emerald-500/10 rounded-xl px-3.5 py-2.5 text-xs flex justify-between">
      <span className="font-medium">{String(node.props.label || 'Offline-Ready Local Storage Enabled')}</span>
      <span className="opacity-75">Auto-saved locally</span>
    </div>
  )`,
  'device.camera': `({ node, runtime }) => {
    const ref = React.useRef<HTMLInputElement>(null);
    return (
      <>
        <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && runtime.showNotification('Photo captured', 'success')} />
        <button type="button" onClick={() => ref.current?.click()} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">{String(node.props.label || 'Take Photo')}</button>
      </>
    );
  }`,
  'device.file_picker': `({ node, runtime }) => {
    const ref = React.useRef<HTMLInputElement>(null);
    return (
      <>
        <input ref={ref} type="file" accept={String(node.props.accept || '.csv,.json')} className="hidden" onChange={(e) => e.target.files?.[0] && runtime.showNotification(\`Selected \${e.target.files[0].name}\`, 'info')} />
        <button type="button" onClick={() => ref.current?.click()} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">{String(node.props.label || 'Choose File')}</button>
      </>
    );
  }`,
  'device.file_download': `({ node, runtime }) => (
    <button type="button" onClick={() => { const c = String(node.props.collectionId || runtime.project.collections[0]?.id || ''); if (c) triggerDownload(\`\${c}.csv\`, runtime.exportCsv(c)); }} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">
      {String(node.props.label || 'Download Report')}
    </button>
  )`,
  'device.share_file': `({ node, runtime }) => (
    <button type="button" onClick={async () => { const c = String(node.props.collectionId || runtime.project.collections[0]?.id || ''); const csv = c ? runtime.exportCsv(c) : runtime.exportBackup(); if (navigator.clipboard) { await navigator.clipboard.writeText(csv); runtime.showNotification('Copied for sharing', 'success'); } }} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">
      {String(node.props.label || 'Share Report')}
    </button>
  )`,
  'auth.login_form': `({ node, runtime }) => {
    const [mode, setMode] = React.useState<'login' | 'register'>('login');
    const [name, setName] = React.useState('');
    const [email, setEmail] = React.useState('');
    const [password, setPassword] = React.useState('');

    const errors = useAuthFieldErrors();
    const [busy, setBusy] = React.useState(false);
    const enableDemo = node.props.enableDemoAccount !== false;
    const demoEmail = String(node.props.demoEmail || 'demo@example.com');
    const demoPassword = String(node.props.demoPassword || 'Demo1234!');
    const demoName = String(node.props.demoName || 'Demo User');
    const demoRole = String(node.props.demoRole || 'user');
    const redirectPage = String(node.props.redirectPage || '');
    React.useEffect(() => {
      if (enableDemo) void runtime.ensureDemoUser({ name: demoName, email: demoEmail, password: demoPassword, role: demoRole });
    }, [enableDemo, demoName, demoEmail, demoPassword, demoRole]);
    if (runtime.currentUser) {
      return (
        <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-5 max-w-md w-full mx-auto flex flex-col gap-3">
          <div className="font-semibold text-sm text-emerald-600">Signed in as {runtime.currentUser.name}</div>
          <div className="text-xs opacity-75">{runtime.currentUser.email}</div>
          <div className="flex gap-2">
            {redirectPage && <button type="button" onClick={() => runtime.navigate(redirectPage)} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3.5 py-1.5 rounded-lg text-xs font-semibold">Continue</button>}
            <button type="button" onClick={() => runtime.logout()} className="px-3.5 py-1.5 rounded-lg border text-xs">Sign Out</button>
          </div>
        </div>
      );
    }
    const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (busy) return;
      const companion = authCompanionTarget(e.currentTarget);
      errors.clear();
      setBusy(true);
      try {
        const result = mode === 'register' ? await runtime.register({ name, email, password }) : await runtime.login(email, password);
        if (!result.ok) {
          const error = result.error || 'Authentication failed.';
          errors.setField(error);
          reportAuthResult(companion, error);
          return;
        }
        reportAuthResult(companion, null);
        runtime.showNotification(mode === 'register' ? 'Account created and signed in!' : 'Welcome back, ' + (result.user?.name || '') + '!', 'success');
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
      <form onSubmit={onSubmit} data-auth-mode={mode} onInvalidCapture={errors.onInvalid} style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-5 max-w-md w-full mx-auto flex flex-col gap-3 shadow-sm">
        <div>
          <h3 className="font-bold text-base">{mode === 'register' ? 'Create Account' : String(node.props.title || 'Sign In')}</h3>
          {Boolean(node.props.subtitle) && <p className="text-xs opacity-70">{String(node.props.subtitle)}</p>}
        </div>

        {mode === 'register' && <><input {...errors.input('name')} type="text" required placeholder="Full name" value={name} onChange={(e) => { setName(e.target.value); errors.clearField('name'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('name')}</>}
        <input {...errors.input('email')} type="email" autoComplete="email" required placeholder="Email address" value={email} onChange={(e) => { setEmail(e.target.value); errors.clearField('email'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('email')}
        <input {...errors.input('password')} type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={6} placeholder="Password" value={password} onChange={(e) => { setPassword(e.target.value); errors.clearField('password'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('password')}
        {errors.notice('form')}
        <button type="submit" disabled={busy} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="w-full py-2 rounded-lg text-sm font-semibold">{mode === 'register' ? 'Create Account' : String(node.props.submitLabel || 'Sign In')}</button>
        {enableDemo && mode === 'login' && (
          <div className="border rounded-lg p-2.5 text-xs flex items-center justify-between gap-2 bg-slate-500/5">
            <div className="truncate font-mono text-[11px]">{demoEmail} / {demoPassword}</div>
            <button type="button" onClick={() => { setEmail(demoEmail); setPassword(demoPassword); }} className="px-2 py-1 rounded border text-[11px]">Fill Demo</button>
          </div>
        )}
        {node.props.allowRegisterToggle !== false && (
          <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); errors.clear(); }} className="text-xs underline opacity-75">
            {mode === 'login' ? 'Create an account' : 'Already have an account? Sign in'}
          </button>
        )}
      </form>
    );
  }`,
  'auth.register_form': `({ node, runtime }) => {
    const [name, setName] = React.useState('');
    const [email, setEmail] = React.useState('');
    const [password, setPassword] = React.useState('');

    const errors = useAuthFieldErrors();
    const [busy, setBusy] = React.useState(false);
    const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (busy) return;
      const companion = authCompanionTarget(e.currentTarget);
      errors.clear();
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
        runtime.showNotification('Account registered!', 'success');
        if (node.props.redirectPage) runtime.navigate(String(node.props.redirectPage));
      } catch {
        const error = 'Could not reach the account service. Please try again.';
        errors.setField(error, 'form');
        reportAuthResult(companion, error, false);
      } finally {
        setBusy(false);
      }
    };
    return (
      <form onSubmit={onSubmit} data-auth-mode="register" onInvalidCapture={errors.onInvalid} style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="border border-slate-200/70 rounded-xl p-5 max-w-md w-full mx-auto flex flex-col gap-3">
        <h3 className="font-bold text-base">{String(node.props.title || 'Create Account')}</h3>

        <input {...errors.input('name')} type="text" required placeholder="Full name" value={name} onChange={(e) => { setName(e.target.value); errors.clearField('name'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('name')}
        <input {...errors.input('email')} type="email" autoComplete="email" required placeholder="Email address" value={email} onChange={(e) => { setEmail(e.target.value); errors.clearField('email'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('email')}
        <input {...errors.input('password')} type="password" autoComplete="new-password" required minLength={6} placeholder="Password" value={password} onChange={(e) => { setPassword(e.target.value); errors.clearField('password'); }} className="px-3 py-2 rounded-lg border text-sm bg-transparent" />{errors.notice('password')}
        {errors.notice('form')}
        <button type="submit" disabled={busy} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="w-full py-2 rounded-lg text-sm font-semibold">{String(node.props.submitLabel || 'Register')}</button>
      </form>
    );
  }`,
  'auth.profile_bar': `({ node, runtime }) => (
    <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-auth-profile-bar border border-slate-200/70 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs">
      <span>{runtime.currentUser ? \`\${runtime.currentUser.name} (\${runtime.currentUser.email})\` : String(node.props.signedOutText || 'Guest session')}</span>
      {runtime.currentUser ? (
        <button type="button" onClick={() => runtime.logout()} className="px-3 py-1 rounded border">Sign Out</button>
      ) : (
        Boolean(node.props.loginPage) && <button type="button" onClick={() => runtime.navigate(String(node.props.loginPage))} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3 py-1 rounded">Sign In</button>
      )}
    </div>
  )`,
  'auth.protected_section': `({ node, runtime, children }) => {
    const reqRole = String(node.props.requiredRole || 'any');
    const ok = Boolean(runtime.currentUser) && (reqRole === 'any' || runtime.currentUser?.role === reqRole);
    if (!ok) {
      return (
        <div className="border border-dashed rounded-xl p-6 text-center flex flex-col items-center gap-2">
          <div className="font-semibold text-sm">{String(node.props.lockedTitle || 'Sign in required')}</div>
          <div className="text-xs opacity-75">{String(node.props.lockedMessage || '')}</div>
          {Boolean(node.props.loginPage) && <button type="button" onClick={() => runtime.navigate(String(node.props.loginPage))} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-4 py-1.5 rounded-lg text-xs font-semibold">Go to Login</button>}
        </div>
      );
    }
    return <div className="flex flex-col gap-3 w-full">{children}</div>;
  }`,
  'ecom.store_navbar': `({ node, runtime }) => {
    const totals = runtime.getCartTotals();
    const cartPage = String(node.props.cartPage || '');
    const cinematic = runtime.project.presentation === 'cinematic';
    const isAdmin = runtime.currentUser?.role === 'admin';
    const pages = cinematic
      ? runtime.project.pages.filter((p) => isAdmin || !/admin/i.test(p.name || p.id || p.slug || ''))
      : runtime.project.pages;
    if (!cinematic) {
      return (
        <header style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-store-navbar w-full border border-slate-200/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <span className="font-bold text-base">{String(node.props.brandName || runtime.project.name)}</span>
          <nav className="flex flex-wrap gap-1.5">
            {pages.map((p) => (
              <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} data-cinematic-role="nav" aria-current={p.id === runtime.activePageId ? 'page' : undefined} style={p.id === runtime.activePageId ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' } : undefined} className="px-3 py-1.5 rounded-lg text-xs font-medium">
                {p.name}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {runtime.currentUser && <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600">{runtime.currentUser.name}</span>}
            <button type="button" onClick={() => cartPage && runtime.navigate(cartPage)} className="px-3 py-1.5 rounded-lg border text-xs font-semibold">Cart ({totals.itemCount})</button>
          </div>
        </header>
      );
    }
    return (
      <header style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-store-navbar w-full border border-slate-200/70 rounded-xl px-4 py-3 flex items-center justify-between gap-3 shadow-sm">
        <span className="font-bold text-base">{String(node.props.brandName || runtime.project.name)}</span>
        <nav className="tf-nav-desktop flex flex-wrap gap-1.5">
          {pages.map((p) => (
            <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} data-cinematic-role="nav" aria-current={p.id === runtime.activePageId ? 'page' : undefined} style={p.id === runtime.activePageId ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' } : undefined} className="px-3 py-1.5 rounded-lg text-xs font-medium">
              {p.name}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {runtime.currentUser && <span className="tf-user-badge text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600">{runtime.currentUser.name}</span>}
          <button type="button" onClick={() => cartPage && runtime.navigate(cartPage)} className="px-3 py-1.5 rounded-lg border text-xs font-semibold">Cart ({totals.itemCount})</button>
          <details className="tf-nav-disclosure" data-cinematic-role="details">
            <summary aria-label="Navigation menu" data-cinematic-role="details" className="cursor-pointer px-2.5 py-1.5 rounded-lg border text-xs font-semibold list-none">&#9776;</summary>
            <nav className="tf-nav-menu">
              {pages.map((p) => (
                <button key={p.id} type="button" onClick={() => runtime.navigate(p.id)} data-cinematic-role="nav" aria-current={p.id === runtime.activePageId ? 'page' : undefined} style={p.id === runtime.activePageId ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' } : undefined} className="px-3 py-1.5 rounded-lg text-xs font-medium text-left w-full">
                  {p.name}
                </button>
              ))}
            </nav>
          </details>
        </div>
      </header>
    );
  }`,
  'ecom.hero_banner': `({ node, runtime }) => {
    const { presentation, demoPack, demoCopy, theme } = runtime.project;
    const media = demoPack && presentation && presentation !== 'minimal'
      ? import.meta.env.BASE_URL + 'demo-media/' + demoPack : null;
    const showVideo = presentation === 'cinematic' && typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: no-preference) and (min-width: 768px)').matches;
    const headline = demoCopy && node.props.headline === 'Modern Essentials & Workspace Tech' ? demoCopy.headline : node.props.headline;
    const subtitle = demoCopy && String(node.props.subtitle).includes('SQLite API') ? demoCopy.subtitle : node.props.subtitle;
    const handleCta = () => {
      const activePage = runtime.project.pages.find((p) => p.id === runtime.activePageId);
      const isStorefront = String(node.props.ctaPage) === runtime.activePageId
        || (activePage && activePage.name === String(node.props.ctaPage))
        || (!node.props.ctaPage && Boolean(runtime.activePageId));
      if (isStorefront && typeof document !== 'undefined') {
        const heading = document.querySelector<HTMLElement>('.tf-catalog-heading');
        if (heading) {
          heading.focus({ preventScroll: true });
          heading.scrollIntoView({ block: 'start', behavior: typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          return;
        }
      }
      if (node.props.ctaPage) runtime.navigate(String(node.props.ctaPage));
    };
    return (
      <div style={{ background: 'linear-gradient(135deg, ' + theme.primaryColor + ', ' + theme.accentColor + ')' }}
        onPointerMove={presentation === 'cinematic' ? event => {
          if (event.pointerType !== 'mouse' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          event.currentTarget.style.setProperty('--tf-spot-x', (event.clientX - bounds.left) + 'px');
          event.currentTarget.style.setProperty('--tf-spot-y', (event.clientY - bounds.top) + 'px');
        } : undefined}
        className={'tf-store-hero tf-' + (presentation || 'standard') + ' rounded-2xl p-6 sm:p-8 text-white shadow-md flex flex-col gap-3'}>
        {media && <div className="tf-store-media" aria-hidden="true">
          <img src={media + '.jpg'} alt="" />
          {showVideo && <video src={media + '.mp4'} autoPlay muted playsInline preload="none" />}
        </div>}
        <div className="tf-store-content flex flex-col gap-3">
          {Boolean(node.props.badge) && <span className="tf-store-badge px-3 py-1 rounded-full bg-white/20 text-xs font-semibold w-fit">{String(node.props.badge)}</span>}
          <h1 className="text-2xl sm:text-3xl font-extrabold">{String(headline || 'Storefront')}</h1>
          <p className="text-sm text-white/90 max-w-2xl">{String(subtitle || '')}</p>
          <div className="flex flex-wrap items-center gap-3">
            {Boolean(node.props.ctaPage) && <button type="button" data-cinematic-primary data-cinematic-role="hero" onClick={handleCta} className="px-4 py-2 rounded-lg bg-white text-slate-900 font-semibold text-xs">{String(node.props.ctaLabel || 'Shop Now')}{presentation === 'cinematic' && <span className="tf-control-icon" aria-hidden="true">&#8599;</span>}</button>}
            {Boolean(node.props.promoHint) && <span className="tf-store-promo text-xs font-mono bg-black/20 px-3 py-1.5 rounded-lg">{String(node.props.promoHint)}</span>}
          </div>
        </div>
      </div>
    );
  }`,
  'ecom.product_catalog': `({ node, runtime }) => {
    const [q, setQ] = React.useState('');
    const [cat, setCat] = React.useState('All');
    const rail = React.useRef<HTMLDivElement>(null);
    const catalogHeading = React.useRef<HTMLHeadingElement>(null);
    const reel = React.useRef<HTMLDivElement>(null);
    const [scene, setScene] = React.useState(0);
    const [position, setPosition] = React.useState({ signature: '', index: 0 });
    const cinematic = runtime.project.presentation === 'cinematic';
    const prods = runtime.getRecords('products');
    const cats = ['All', ...Array.from(new Set(prods.map((p) => String(p.category || 'General'))))];
    const list = prods.filter((p) => (cat === 'All' || String(p.category || 'General') === cat) && (!q.trim() || String(p.name || '').toLowerCase().includes(q.toLowerCase())));
    const detailPage = String(node.props.detailPage || '');
    const cols = Math.max(1, Math.min(4, Number(node.props.columns ?? 3)));
    const gridCls = cols === 1 ? 'grid-cols-1' : cols === 2 ? 'grid-cols-1 md:grid-cols-2' : cols === 4 ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
    const signature = JSON.stringify(list.map(product => product.id));
    const visiblePosition = position.signature === signature ? position.index : 0;
    const goTo = (index: number, behavior: ScrollBehavior = 'auto') => {
      const track = rail.current;
      const card = track?.children[Math.min(Math.max(index, 0), list.length - 1)] as HTMLElement | undefined;
      if (track && card) track.scrollTo({ left: card.offsetLeft, behavior });
    };
    const syncPosition = () => {
      const track = rail.current;
      if (!track) return;
      const items = Array.from(track.children) as HTMLElement[];
      if (!items.length) return;
      const nearest = items.reduce((best, item, index) =>
        Math.abs(item.offsetLeft - track.scrollLeft) < Math.abs(items[best].offsetLeft - track.scrollLeft) ? index : best, 0);
      setPosition({ signature, index: nearest });
    };
    const homePage = runtime.project.pages[0];
    const firstCatalog = homePage && Object.values(homePage.components as Record<string, ComponentNode>).find(component => component.templateId === 'ecom.product_catalog');
    const story = cinematic && homePage?.id === runtime.activePageId && firstCatalog?.id === node.id ? runtime.project.story : undefined;
    const reelMediaRoot = import.meta.env.BASE_URL + 'demo-media/' + (runtime.project.demoPack ?? 'workspace');
    const storyImage = story ? reelMediaRoot + '-story.jpg' : undefined;
    const reelVideo = story && runtime.project.demoPack && typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: no-preference)').matches ? import.meta.env.BASE_URL + 'demo-media/' + runtime.project.demoPack + '.mp4' : undefined;
    const goToScene = (index: number) => {
      const track = reel.current;
      if (!track || !story) return;
      const target = Math.max(0, Math.min(story.highlights.length - 1, index));
      track.scrollTo({ left: target * track.clientWidth });
    };
    const cartPage = story && runtime.project.pages.find(page => Object.values(page.components as Record<string, ComponentNode>).some(component => component.templateId === 'ecom.cart_panel'));
    const browseCollection = () => {
      const heading = catalogHeading.current;
      if (!heading) return;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    return (
      <div className="flex flex-col gap-4 w-full">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 ref={catalogHeading} tabIndex={-1} className="tf-catalog-heading text-lg font-bold">{String(node.props.title || 'Products')}</h2>
          <input type="search" placeholder="Search products..." value={q} onChange={(e) => setQ(e.target.value)} className="px-3 py-1.5 rounded-lg border text-xs bg-transparent" />
        </div>
        <div className="flex flex-wrap gap-1.5">{cats.map((c) => <button key={c} type="button" onClick={() => setCat(c)} style={cat === c ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' } : undefined} className="px-3 py-1 rounded-full border text-xs">{c}</button>)}</div>
        <div key={cinematic ? signature : undefined} ref={rail} className={cinematic ? 'tf-product-rail' : 'grid gap-4 ' + gridCls}
          role={cinematic ? 'region' : undefined} aria-label={cinematic ? 'Product carousel' : undefined}
          tabIndex={cinematic ? 0 : undefined} onScroll={cinematic ? syncPosition : undefined}
          onKeyDown={cinematic ? event => {
            if (event.target !== event.currentTarget) return;
            const targets: Partial<Record<string, number>> = { ArrowRight: visiblePosition + 1, ArrowLeft: visiblePosition - 1, Home: 0, End: list.length - 1 };
            const target = targets[event.key];
            if (target === undefined) return;
            event.preventDefault();
            goTo(target);
          } : undefined}>
          {list.map((p) => {
            const pid = String(p.id);
            const stock = Number(p.stock ?? p.quantity ?? 0);
            return (
              <div key={pid} style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-product-card border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/10">{String(p.category || 'Item')}</span>
                  {cinematic && runtime.project.demoPack === 'books' && <div className="tf-book-cover" aria-hidden="true"><span>{String(p.name || p.title)}</span></div>}
                  <h3 className="font-semibold text-base mt-1">{String(p.name || p.title)}</h3>
                  <p className="text-xs opacity-70 mt-1">{String(p.description || '')}</p>
                </div>
                <div className="flex flex-col gap-2 pt-2 border-t border-slate-500/15">
                  <div className="flex justify-between"><span className="font-bold">{formatCurrency(Number(p.price || 0))}</span><span className="text-xs opacity-75">{stock} in stock</span></div>
                  <div className="flex gap-2">
                    <button type="button" data-cinematic-primary data-cinematic-role="buy" disabled={stock <= 0} onClick={() => { const r = runtime.addToCart(pid, 1); runtime.showNotification(r.ok ? 'Added to cart' : (r.error || 'Error'), r.ok ? 'success' : 'error'); }} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="flex-1 py-2 rounded-lg text-xs font-semibold disabled:opacity-40">{stock <= 0 ? 'Sold Out' : 'Add to Cart'}{cinematic && stock > 0 && <span className="tf-control-icon" aria-hidden="true">+</span>}</button>
                    {detailPage && (runtime.project.productSeo ? <a href={'/products/' + encodeURIComponent(pid)} data-cinematic-role="details" className="px-3 py-2 rounded-lg border text-xs inline-flex items-center">Details</a> : <button type="button" onClick={() => { runtime.selectProduct(pid); runtime.navigate(detailPage); }} data-cinematic-role="details" className="px-3 py-2 rounded-lg border text-xs">Details</button> )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {cinematic && list.length > 1 && (
          <div className="tf-rail-controls" aria-label="Carousel navigation">
            <button type="button" className="tf-rail-arrow" aria-label="Previous product" disabled={visiblePosition === 0}
              onClick={() => goTo(visiblePosition - 1)}>&#8592;</button>
            <div className="tf-rail-console">
              <div className="tf-rail-scrubber" style={{ '--tf-rail-progress': (visiblePosition / (list.length - 1) * 100) + '%' } as React.CSSProperties}>
                <input type="range" className="tf-rail-range" aria-label="Product position" min={0} max={list.length - 1}
                  value={visiblePosition} aria-valuetext={String(list[visiblePosition]?.name || list[visiblePosition]?.title || '')}
                  onChange={event => {
                    const index = Number(event.currentTarget.value);
                    setPosition({ signature, index });
                    goTo(index, 'instant');
                  }} />
              </div>
              <div className="tf-rail-points">
                {list.map((product, index) => (
                  <button key={String(product.id)} type="button" className="tf-rail-point"
                    aria-label={'Show ' + String(product.name || product.title)} aria-pressed={visiblePosition === index}
                    onClick={() => goTo(index)} />
                ))}
              </div>
            </div>
            <button type="button" className="tf-rail-arrow" aria-label="Next product" disabled={visiblePosition >= list.length - 1}
              onClick={() => goTo(visiblePosition + 1)}>&#8594;</button>
          </div>
        )}
        {story && (
          <div className="tf-landing">
            <section className="tf-landing-story tf-landing-reveal" aria-label="About the collection">
              {storyImage && <img src={storyImage} alt="" loading="lazy" />}
              <div className="tf-landing-story-body">
                <h2>{story.title}</h2>
                <p>{story.description}</p>
                <button type="button" className="tf-landing-action" data-cinematic-role="discover" onClick={browseCollection}>Explore collection <span className="tf-control-icon" aria-hidden="true">&#8599;</span></button>
              </div>
            </section>
            <section className="tf-reel" aria-label="Collection scenes">
              <div ref={reel} className="tf-reel-track" aria-label="Swipe collection scenes" role="region" tabIndex={0}
                onScroll={event => {
                  const track = event.currentTarget;
                  setScene(Math.max(0, Math.min(story.highlights.length - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth)))));
                }}
                onKeyDown={event => {
                  if (event.target !== event.currentTarget) return;
                  const destinations: Partial<Record<string, number>> = { ArrowLeft: scene - 1, ArrowRight: scene + 1, Home: 0, End: story.highlights.length - 1 };
                  const destination = destinations[event.key];
                  if (destination === undefined) return;
                  event.preventDefault();
                  goToScene(destination);
                }}>
                {story.highlights.map((highlight, index) => (
                  <article key={highlight.title} className="tf-reel-scene" aria-label={highlight.title}>
                    <div className="tf-reel-media" aria-hidden="true">
                      <img src={reelMediaRoot + '-scene-' + (index + 1) + '.jpg'} alt="" loading="lazy" />
                      {index === 1 && index === scene && reelVideo && (
                        <video src={reelVideo} poster={reelMediaRoot + '-scene-' + (index + 1) + '.jpg'} autoPlay muted playsInline preload="none" />
                      )}
                    </div>
                    <div className="tf-reel-copy">
                      <h3>{highlight.title}</h3>
                      <p>{highlight.description}</p>
                    </div>
                  </article>
                ))}
              </div>
              <div className="tf-reel-controls" aria-label="Scene navigation">
                <button type="button" className="tf-rail-arrow" data-cinematic-role="reel-prev" aria-label="Previous scene" disabled={scene === 0} onClick={() => goToScene(scene - 1)}>&#8592;</button>
                <div className="tf-reel-seek">
                  {story.highlights.map((highlight, index) => (
                    <button key={highlight.title} type="button" aria-label={'Jump to scene: ' + highlight.title} aria-current={scene === index}
                      onClick={() => goToScene(index)} />
                  ))}
                </div>
                <button type="button" className="tf-rail-arrow" data-cinematic-role="reel-next" aria-label="Next scene" disabled={scene === story.highlights.length - 1} onClick={() => goToScene(scene + 1)}>&#8594;</button>
              </div>
            </section>
            <section className="tf-landing-reveal" aria-label="Shopping questions">
              <h2>Before you order</h2>
              <div className="tf-faq">
                <details><summary>How do I check availability?</summary><p>Each product card shows its current stock. Open the product details for more information.</p></details>
                <details><summary>Can I change quantities?</summary><p>Use the controls in your cart to adjust quantities or remove an item before checkout.</p></details>
                <details><summary>Which payment methods are available?</summary><p>Checkout shows the available payment methods before you place your order.</p></details>
              </div>
            </section>
            <footer className="tf-landing-footer">
              <h2>Ready to take a look?</h2>
              <div className="tf-landing-actions">
                <button type="button" className="tf-landing-action" data-cinematic-primary onClick={browseCollection}>Browse products</button>
                {cartPage && <button type="button" className="tf-landing-action" onClick={() => runtime.navigate(cartPage.name)}>View cart <span aria-hidden="true">&#8599;</span></button>}
              </div>
            </footer>
          </div>
        )}
      </div>
    );
  }`,
  'ecom.product_detail': `({ node, runtime }) => {
    const [qty, setQty] = React.useState(1);
    const prods = runtime.getRecords('products');
    const p = prods.find((x) => String(x.id) === runtime.selectedProductId) ?? prods[0];
    if (!p) return null;
    const pid = String(p.id);
    const catalogPage = String(node.props.catalogPage || '');
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-6 flex flex-col gap-3">
        {catalogPage && (
          <button type="button" onClick={() => runtime.navigate(catalogPage)} className="text-xs underline opacity-75 hover:opacity-100 w-fit">← Back to Storefront</button>
        )}
        {runtime.project.presentation === 'cinematic' && runtime.project.demoPack === 'books' && <div className="tf-book-cover" aria-hidden="true"><span>{String(p.name || p.title)}</span></div>}
        <h2 className="text-2xl font-bold">{String(p.name || p.title)}</h2>
        <div className="text-xl font-bold" style={{ color: runtime.project.theme.primaryColor }}>{formatCurrency(Number(p.price || 0))}</div>
        <p className="text-sm opacity-80">{String(p.description || '')}</p>
        <div className="flex gap-2">
          <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className="w-16 px-2 py-1.5 rounded border text-sm bg-transparent" />
          <button type="button" onClick={() => { const r = runtime.addToCart(pid, qty); runtime.showNotification(r.ok ? 'Added to cart' : (r.error || 'Error'), r.ok ? 'success' : 'error'); }} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-4 py-2 rounded-lg text-sm font-semibold">Add to Cart</button>
          {Boolean(node.props.checkoutPage) && <button type="button" onClick={() => { runtime.addToCart(pid, qty); runtime.navigate(String(node.props.checkoutPage)); }} className="px-4 py-2 rounded-lg border text-sm">Buy Now</button>}
        </div>
      </div>
    );
  }`,
  'ecom.cart_panel': `({ node, runtime }) => {
    const [code, setCode] = React.useState('');
    const t = runtime.getCartTotals({
      taxRate: Number(node.props.taxRatePercent ?? 8) / 100,
      shippingFee: Number(node.props.shippingFee ?? 10),
      freeShippingMin: Number(node.props.freeShippingMin ?? 100),
    });
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-5 flex flex-col gap-3">
        <h3 className="font-bold text-base">{String(node.props.title || 'Cart')} ({t.itemCount})</h3>
        {runtime.cart.length === 0 ? (
          <div className="text-xs opacity-70 flex flex-col items-start gap-2">
            <span>Cart is empty.</span>
            {Boolean(node.props.shopPage) && <button type="button" onClick={() => runtime.navigate(String(node.props.shopPage))} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3.5 py-1.5 rounded-lg font-medium">Browse Products</button>}
          </div>
        ) : (
          <>
            {runtime.cart.map((i) => (
              <div key={i.productId} className="flex justify-between items-center py-2 border-b border-slate-500/15 text-sm">
                <span>{i.title} ({formatCurrency(i.price)})</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => runtime.updateCartQuantity(i.productId, i.quantity - 1)} className="w-6 h-6 rounded border">-</button>
                  <span>{i.quantity}</span>
                  <button type="button" onClick={() => runtime.updateCartQuantity(i.productId, i.quantity + 1)} className="w-6 h-6 rounded border">+</button>
                </div>
              </div>
            ))}
            <div className="flex gap-2">
              <input type="text" placeholder="Promo code" value={code} onChange={(e) => setCode(e.target.value)} className="flex-1 px-2.5 py-1.5 rounded border text-xs bg-transparent" />
              <button type="button" onClick={() => { const r = runtime.applyCoupon(code); runtime.showNotification(r.ok ? 'Applied code' : (r.error || 'Invalid'), r.ok ? 'success' : 'error'); }} className="px-3 py-1.5 rounded border text-xs font-semibold">Apply</button>
            </div>
            <div className="text-xs flex flex-col gap-1 pt-2 border-t">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatCurrency(t.subtotal)}</span></div>
              {t.discount > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>-{formatCurrency(t.discount)}</span></div>}
              <div className="flex justify-between"><span>Shipping</span><span>{t.shipping === 0 ? 'Free' : formatCurrency(t.shipping)}</span></div>
              <div className="flex justify-between"><span>Tax</span><span>{formatCurrency(t.tax)}</span></div>
              <div className="flex justify-between font-bold text-sm"><span>Total</span><span>{formatCurrency(t.total)}</span></div>
            </div>
          </>
        )}
      </div>
    );
  }`,
  'ecom.checkout_form': `({ node, runtime }) => {
    const [name, setName] = React.useState(runtime.currentUser?.name || '');
    const [email, setEmail] = React.useState(runtime.currentUser?.email || '');
    const [addr, setAddr] = React.useState('');
    const codOnly = node.props.codOnly === true;
    const [selectedPayment, setPaymentMethod] = React.useState('Cash on Delivery');
    const orderKey = React.useRef<string | undefined>(undefined);
    const [submitting, setSubmitting] = React.useState(false);
    const paymentMethod = codOnly ? 'Cash on Delivery' : selectedPayment;
    const [ord, setOrd] = React.useState<Record<string, unknown> | null>(null);
    const taxRate = Number(node.props.taxRatePercent ?? 8) / 100;
    const shippingFee = Number(node.props.shippingFee ?? 10);
    const freeShippingMin = Number(node.props.freeShippingMin ?? 100);
    const t = runtime.getCartTotals({ taxRate, shippingFee, freeShippingMin });
    const submit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submitting) return;
      setSubmitting(true);
      orderKey.current ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      const res = await runtime.placeOrder({ customerName: name, customerEmail: email, shippingAddress: addr, paymentMethod, taxRate, shippingFee, freeShippingMin, idempotencyKey: orderKey.current })
        .catch(() => ({ ok: false, order: undefined, paymentUrl: undefined, error: 'Checkout unavailable. Please retry.' }));
      setSubmitting(false);
      if (!res.ok) { runtime.showNotification(res.error || 'Error', 'error'); return; }
      orderKey.current = undefined;
      if (res.paymentUrl) {
        const url = new URL(res.paymentUrl);
        if (['https://sandbox.vnpayment.vn', 'https://pay.vnpay.vn'].includes(url.origin)) window.location.assign(url.href);
        return;
      }
      setOrd(res.order || null);
      runtime.showNotification(\`Order \${String(res.order?.orderNumber || '')} confirmed!\`, 'success');
    };
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-5 flex flex-col gap-3">
        <h3 className="font-bold text-base">{String(node.props.title || 'Checkout')}</h3>
        {ord && (
          <div className="p-3 rounded bg-emerald-500/15 text-emerald-700 text-xs font-semibold flex flex-col gap-1">
            <div>Order Confirmed: {String(ord.orderNumber)} ({formatCurrency(Number(ord.total || 0))})</div>
            {Boolean(node.props.ordersPage) && <button type="button" onClick={() => runtime.navigate(String(node.props.ordersPage))} className="text-left underline">View Order History →</button>}
          </div>
        )}
        <form onSubmit={submit} className="flex flex-col gap-2.5 text-xs">
          <input type="text" required placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} className="px-3 py-2 rounded border text-sm bg-transparent" />
          <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="px-3 py-2 rounded border text-sm bg-transparent" />
          <input type="text" required placeholder="Shipping Address" value={addr} onChange={(e) => setAddr(e.target.value)} className="px-3 py-2 rounded border text-sm bg-transparent" />
          <label className="flex flex-col gap-1">
            <span>Payment Method</span>
            <select aria-label="Payment Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="px-3 py-2 rounded border text-sm bg-transparent">
              {!codOnly && runtime.vnpayEnabled && <option>VNPay</option>}
              <option>Cash on Delivery</option>
              {!codOnly && <option>Bank Transfer</option>}
            </select>
          </label>
          <button type="submit" disabled={submitting || runtime.cart.length === 0} style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="py-2 rounded-lg text-sm font-semibold disabled:opacity-40">Place Order ({formatCurrency(t.total)})</button>
        </form>
      </div>
    );
  }`,
  'ecom.order_history': `({ node, runtime }) => (
    <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-5 flex flex-col gap-2">
      <div className="font-bold text-base">{String(node.props.title || 'Order History')}</div>
      {runtime.getRecords('orders').map((o) => (
        <div key={String(o.id)} className="py-2 border-b border-slate-500/15 flex justify-between text-xs">
          <div><div className="font-semibold">{String(o.orderNumber || o.id)} · {String(o.customerName)}</div><div className="opacity-70">{String(o.itemsSummary || '')}</div></div>
          <div className="text-right"><div className="font-bold">{formatCurrency(Number(o.total || 0))}</div><div>{String(o.status)}</div></div>
        </div>
      ))}
    </div>
  )`,
  'ecom.admin_orders': `({ node, runtime }) => (
    <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2">
      <div className="font-bold text-sm">{String(node.props.title || 'Orders Admin')}</div>
      {runtime.getRecords('orders').map((o) => (
        <div key={String(o.id)} className="py-2 border-b border-slate-500/15 flex items-center justify-between text-xs gap-2">
          <span>{String(o.orderNumber || o.id)} · {String(o.customerName)} ({formatCurrency(Number(o.total || 0))})</span>
          <select value={String(o.status || 'Pending')} onChange={(e) => void runtime.updateOrderStatus(String(o.id), e.target.value)} className="px-2 py-1 rounded border text-xs bg-transparent">
            {['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      ))}
    </div>
  )`,
  'ecom.coupon_bar': `({ node, runtime }) => {
    const [code, setCode] = React.useState('');
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2 text-xs">
        <div className="font-bold text-sm">{String(node.props.title || 'Promo Codes')}</div>
        <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) { runtime.createRecord('coupons', { code: code.trim().toUpperCase(), type: 'percent', value: 15, minOrder: 0, active: true }); setCode(''); } }} className="flex gap-2">
          <input type="text" placeholder="NEWCODE" value={code} onChange={(e) => setCode(e.target.value)} className="px-2.5 py-1.5 rounded border bg-transparent" />
          <button type="submit" style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3 py-1.5 rounded font-semibold">Add Coupon</button>
        </form>
        <div className="flex flex-wrap gap-1.5">{runtime.getRecords('coupons').map((c) => <span key={String(c.id)} className="px-2.5 py-1 rounded border font-mono">{String(c.code)}</span>)}</div>
      </div>
    );
  }`,
  'ecom.product_reviews': `({ node, runtime }) => {
    const [comment, setComment] = React.useState('');
    const productId = runtime.selectedProductId ?? String(runtime.getRecords('products')[0]?.id ?? '');
    const list = runtime.getRecords('reviews').filter(review => String(review.productId) === productId);
    return (
      <div style={{ backgroundColor: runtime.project.theme.surfaceColor }} className="tf-commerce-panel border border-slate-200/70 rounded-xl p-4 flex flex-col gap-2 text-xs">
        <div className="font-bold text-sm">{String(node.props.title || 'Customer Reviews')} ({list.length})</div>
        <form onSubmit={(e) => { e.preventDefault(); if (comment.trim()) { runtime.createRecord('reviews', { productId, author: runtime.currentUser?.name || 'Customer', rating: 5, comment: comment.trim(), createdAt: new Date().toISOString().slice(0, 10) }); setComment(''); } }} className="flex gap-2">
          <input type="text" placeholder="Write a review..." value={comment} onChange={(e) => setComment(e.target.value)} className="flex-1 px-2.5 py-1.5 rounded border bg-transparent" />
          <button type="submit" style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }} className="px-3 py-1.5 rounded font-semibold">Post</button>
        </form>
        {list.map((r) => <div key={String(r.id)} className="py-1.5 border-b border-slate-500/15"><strong>{String(r.author)}</strong>: {String(r.comment)}</div>)}
      </div>
    );
  }`,
};

export function getActionSnippet(templateId: string): string {
  return `({ node, runtime }) => (
    <button type="button" onClick={() => runtime.executeActionStep(${JSON.stringify(templateId)}, node.props)} className="px-3.5 py-2 rounded-lg border text-sm font-medium w-fit">
      {String(node.props.label || ${JSON.stringify(templateId)})}
    </button>
  )`;
}
