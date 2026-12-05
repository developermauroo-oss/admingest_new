"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { categoryGroup, clean, formats, generateLabelsPdf, labelCount, MAX_LABELS, modelFields, money, stockLabels, validPrice, validRows, type Format, type LabelRow, type ToolStock } from "../domain/labels";

const panel = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const button = "inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40";
const primary = button + " bg-indigo-600 text-white hover:bg-indigo-700";
const secondary = button + " border border-slate-200 text-slate-700 hover:bg-slate-50";
const input = "control-input mt-1";
const smallInput = "w-full min-w-0 rounded-md border border-slate-200 px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none";
const blank = (): Omit<LabelRow,"id"> => ({ sku: "", name: "", storage: "", color: "", price: "", quantity: 1 });
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 text-xs font-medium text-slate-600">{label}{children}</label>;
}
export function ToolsView({ view, stock = [], stockError = false }: { view: string; stock?: ToolStock[]; stockError?: boolean }) {
  if (view === "specs") return <section className={panel}><h2 className="text-lg font-semibold text-slate-900">Specs</h2><p className="mt-2 text-sm text-slate-500">Módulo preparado. Pendiente de conectar al catálogo de plantillas.</p></section>;
  return <LabelWorkspace key={view} hooks={view === "gancheras"} stock={stock} stockError={stockError} />;
}
function LabelWorkspace({ hooks, stock, stockError }: { hooks: boolean; stock: ToolStock[]; stockError: boolean }) {
  const [format, setFormat] = useState<Format>(hooks ? "hooks" : "small");
  const [scope, setScope] = useState("ALL");
  const warehouses = useMemo(() => [...new Set(stock.map(item => item.warehouse).filter(Boolean))].sort(), [stock]);
  const [warehouse, setWarehouse] = useState(warehouses[0] || "");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(blank);
  const [rows, setRows] = useState<LabelRow[]>([]);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<{ url: string; signature: string } | null>(null);
  const nextId = useRef(1);
  const f = formats[format];
  const total = labelCount(rows);
  const perPage = f.columns * f.rows;
  const pages = Math.ceil(total / perPage);
  const signature = JSON.stringify([format, rows]);
  const ready = validRows(rows, format);
  const currentPreview = preview?.signature === signature ? preview : null;

  useEffect(() => { return () => { if (preview) URL.revokeObjectURL(preview.url); }; }, [preview]);

  const catalog = useMemo(() => {
    const products = new Map<string, ToolStock>();
    for (const item of stock) {
      if (warehouse && item.warehouse !== warehouse) continue;
      if (!hooks && !categoryGroup(item.category)) continue;
      if (!products.has(item.sku)) products.set(item.sku, item);
    }
    return [...products.values()].sort((a,b) => a.name.localeCompare(b.name));
  }, [stock, warehouse, hooks]);
  const filtered = useMemo(() => {
    const term = clean(query);
    return catalog.filter(item => !term || clean(item.name + " " + item.sku).includes(term)).slice(0, 40);
  }, [catalog, query]);

  function patchDraft(patch: Partial<Omit<LabelRow,"id">>) { setDraft(old => ({ ...old, ...patch })); setMessage(""); }
  function selectProduct(product: ToolStock) {
    setDraft({ ...blank(), ...(hooks ? { name: product.name } : modelFields(product.name)), sku: product.sku });
    setQuery("");
    setMessage("");
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = { ...draft, name: clean(draft.name), storage: clean(draft.storage), color: clean(draft.color), id: nextId.current };
    if (!validRows([candidate], format)) { setMessage("Completa los campos y verifica el precio o cantidad."); return; }
    if (total + candidate.quantity > MAX_LABELS) { setMessage("Máximo " + MAX_LABELS + " etiquetas por trabajo."); return; }
    nextId.current++;
    setRows(old => {
      const matching = old.find(item => hooks ? item.sku === candidate.sku && item.name === candidate.name && Number(item.price) === Number(candidate.price) : item.name === candidate.name && item.storage === candidate.storage && item.color === candidate.color);
      return matching ? old.map(item => item.id === matching.id ? { ...item, quantity: item.quantity + candidate.quantity } : item) : [...old, candidate];
    });
    setDraft(blank());
    setMessage("");
  }
  function autoStock() {
    const generated = stockLabels(stock, scope, warehouse);
    if (!generated.length) { setMessage("No se encontraron equipos disponibles en Stock con el filtro elegido."); return; }
    if (generated.reduce((sum, item) => sum + item.quantity, 0) > MAX_LABELS) { setMessage("El stock supera el límite de impresión. Selecciona una categoría."); return; }
    if (rows.length && !window.confirm("¿Reemplazar la cola actual por el stock disponible?")) return;
    setRows(generated.map(item => ({ ...item, id: nextId.current++ })));
    setMessage("Cola generada desde la ubicación Stock. Revisa los campos sin identificar (-).");
  }
  function changeRow(id: number, patch: Partial<LabelRow>) {
    setRows(old => old.map(row => row.id === id ? { ...row, ...patch } : row));
    setMessage("");
  }
  function clearRows() {
    if (rows.length && window.confirm("¿Vaciar la cola de impresión?")) { setRows([]); setMessage(""); }
  }
  function generate() {
    try {
      const pdf = generateLabelsPdf(rows, format);
      const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
      setPreview({ url, signature });
      setMessage("");
    } catch { setMessage("No se pudo generar el PDF. Revisa los datos de la cola."); }
  }

  return <div className="space-y-4">
    <section className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-medium uppercase tracking-wide text-indigo-600">Herramientas de impresión</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">{hooks ? "Precios de gancheras" : "Marcador de modelo"}</h2>
          <p className="mt-1 text-sm text-slate-500">{hooks ? "Selecciona productos, asigna precios y prepara tarjetas para exhibición." : "Genera etiquetas de modelo, almacenamiento y color desde el inventario o manualmente."}</p></div>
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="block text-slate-500">Etiquetas</span><strong className="text-lg text-slate-900">{total}</strong></div>
          <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="block text-slate-500">Hojas A4</span><strong className="text-lg text-slate-900">{pages}</strong></div>
          <div className="rounded-lg bg-indigo-50 px-3 py-2"><span className="block text-indigo-700">Por hoja</span><strong className="text-lg text-indigo-900">{perPage}</strong></div>
        </div>
      </div>
    </section>
    {stockError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">No se pudo consultar el inventario. Puedes agregar etiquetas manualmente.</p>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
      <section className={panel + " space-y-3"}>
        <h3 className="text-sm font-semibold text-slate-900">1. Preparar etiquetas</h3>
        {!hooks && <Field label="Plantilla"><select className={input} value={format} onChange={e => setFormat(e.target.value as Format)}><option value="small">13 × 19 mm · 35 por hoja</option><option value="large">25 × 19 mm · 21 por hoja</option></select></Field>}
        {warehouses.length > 0 && <Field label="Almacén"><select className={input} value={warehouse} onChange={e => { setWarehouse(e.target.value); setQuery(""); }}><option value="">Todos los almacenes</option>{warehouses.map(value => <option key={value}>{value}</option>)}</select></Field>}
        {!hooks && <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3">
          <Field label="Categoría para carga automática"><select className={input} value={scope} onChange={e => setScope(e.target.value)}><option value="ALL">Todos: HHP, TAB y WEA</option><option>HHP</option><option>TAB</option><option>WEA</option></select></Field>
          <button type="button" className={primary + " mt-2 w-full"} onClick={autoStock} disabled={!stock.length}>Cargar desde stock disponible</button>
          <p className="mt-2 text-xs text-slate-500">Solo ubicación Stock; excluye exhibición y devoluciones.</p>
        </div>}
        <Field label="Buscar producto por SKU o nombre"><input className={input} value={query} onChange={e => setQuery(e.target.value)} placeholder="Ej. Galaxy S25" /></Field>
        {query.trim() && <div className="max-h-52 overflow-auto rounded-lg border border-slate-200 divide-y divide-slate-100">{filtered.length ? filtered.map(product => <button key={product.sku} type="button" onClick={() => selectProduct(product)} className="block w-full px-3 py-2 text-left hover:bg-indigo-50"><span className="block text-xs font-semibold text-slate-800">{product.name}</span><span className="text-xs text-slate-500">{product.sku}</span></button>) : <p className="p-3 text-xs text-slate-500">Sin coincidencias.</p>}</div>}
        <form onSubmit={add} className="space-y-3 border-t border-slate-100 pt-3">
          <Field label={hooks ? "Descripción de la tarjeta" : "Modelo"}><input className={input} required maxLength={180} value={draft.name} onChange={e => patchDraft({ name: e.target.value })} placeholder={hooks ? "Nombre del producto" : "S25U"} /></Field>
          {draft.sku && <p className="text-xs text-slate-500">SKU: {draft.sku}</p>}
          {hooks ? <Field label="Precio (S/)"><input className={input} type="number" min="0" max="999999.99" step=".01" required value={draft.price} onChange={e => patchDraft({ price: e.target.value })} placeholder="0.00" /></Field> : <div className="grid grid-cols-2 gap-2">
            <Field label="Almacenamiento"><input className={input} required maxLength={30} value={draft.storage} onChange={e => patchDraft({ storage: e.target.value })} placeholder="256GB" /></Field>
            <Field label="Color"><input className={input} required maxLength={40} value={draft.color} onChange={e => patchDraft({ color: e.target.value })} placeholder="BLACK" /></Field>
          </div>}
          <Field label="Cantidad"><input className={input} type="number" min="1" max={MAX_LABELS} step="1" required value={draft.quantity || ""} onChange={e => patchDraft({ quantity: Number(e.target.value) })} /></Field>
          <button type="submit" className={primary + " w-full"}>Agregar a la cola</button>
        </form>
      </section>
      <div className="min-w-0 space-y-4">
        <section className={panel}>
          <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-slate-900">2. Cola de impresión <span className="font-normal text-slate-400">({rows.length})</span></h3><button type="button" className={secondary} disabled={!rows.length} onClick={clearRows}>Vaciar</button></div>
          {message && <p role="status" className="mb-3 rounded-lg bg-indigo-50 p-2 text-xs text-indigo-800">{message}</p>}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[500px] text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="p-2">{hooks ? "Producto" : "Modelo"}</th>{hooks ? <th className="w-28 p-2">Precio S/</th> : <><th className="w-24 p-2">Capacidad</th><th className="w-28 p-2">Color</th></>}<th className="w-20 p-2">Cant.</th><th className="w-16 p-2"><span className="sr-only">Acción</span></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
              {!rows.length && <tr><td colSpan={hooks ? 4 : 5} className="p-8 text-center text-sm text-slate-400">Agrega un producto o genera etiquetas desde el stock.</td></tr>}
              {rows.map(row => <tr key={row.id}><td className="p-2"><input aria-label="Producto o modelo" className={smallInput} value={row.name} maxLength={180} onChange={e => changeRow(row.id, { name: e.target.value })} />{row.sku && <span className="mt-1 block text-[10px] text-slate-400">{row.sku}</span>}</td>
                {hooks ? <td className="p-2"><input aria-label="Precio" className={smallInput} type="number" min="0" max="999999.99" step=".01" value={row.price} onChange={e => changeRow(row.id, { price: e.target.value })} /></td> : <><td className="p-2"><input aria-label="Almacenamiento" className={smallInput} value={row.storage} maxLength={30} onChange={e => changeRow(row.id, { storage: e.target.value })} /></td><td className="p-2"><input aria-label="Color" className={smallInput} value={row.color} maxLength={40} onChange={e => changeRow(row.id, { color: e.target.value })} /></td></>}
                <td className="p-2"><input aria-label="Cantidad" className={smallInput} type="number" min="1" max={MAX_LABELS} step="1" value={row.quantity || ""} onChange={e => changeRow(row.id, { quantity: Number(e.target.value) })} /></td><td className="p-2"><button type="button" className="text-xs font-semibold text-rose-600" onClick={() => setRows(old => old.filter(item => item.id !== row.id))}>Quitar</button></td></tr>)}
              </tbody>
            </table>
          </div>
          {rows.length > 0 && !ready && <p className="mt-2 text-xs text-rose-700">Revisa los campos obligatorios, precios y cantidades enteras (máximo {MAX_LABELS} etiquetas).</p>}
        </section>
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-900">3. Vista previa e impresión</h3><p className="mt-1 text-xs text-slate-500">A4 · {f.width} × {f.height} mm · Imprimir al 100%, sin ajustar a página.</p></div>
            <div className="flex flex-wrap gap-2"><button className={primary} type="button" disabled={!ready} onClick={generate}>Generar PDF</button>{currentPreview && <a className={secondary} href={currentPreview.url} download={hooks ? "gancheras-A4.pdf" : "marcador-modelo-A4.pdf"}>Descargar PDF</a>}</div>
          </div>
          {rows.length > 0 && <div className="mt-3 flex flex-wrap items-start gap-2 rounded-lg bg-slate-50 p-3">{rows.slice(0, 12).map(row => <div key={row.id} className="relative"><div className={hooks ? "flex w-36 flex-col justify-between rounded bg-black p-2 text-center font-bold text-white" : "flex flex-col justify-center rounded border border-slate-300 bg-white p-1 text-center font-bold text-black"} style={{ aspectRatio: f.width / f.height, width: hooks ? 144 : format === "small" ? 54 : 89 }}>
            {hooks ? <><span className="line-clamp-3 text-[10px] uppercase">{row.name}</span><span className="text-lg">{validPrice(row.price) ? money(row.price) : "—"}</span></> : <>{[row.name,row.storage,row.color].map((line,i) => <span key={i} className="truncate text-[9px] uppercase">{line}</span>)}</>}
            </div><span className="mt-1 block text-center text-[10px] text-slate-500">× {row.quantity}</span></div>)}{rows.length > 12 && <p className="self-center text-xs text-slate-500">+ {rows.length - 12} referencias</p>}</div>}
          {currentPreview ? <iframe title="PDF de etiquetas A4" src={currentPreview.url} className="mt-3 h-[65vh] w-full rounded-lg border border-slate-200" /> : <p className="mt-3 rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">{preview ? "La cola cambió. Genera el PDF nuevamente." : "Genera el PDF para revisar todas las hojas antes de imprimir."}</p>}
        </section>
      </div>
    </div>
  </div>;
}
