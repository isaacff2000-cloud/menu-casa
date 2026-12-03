// Estado de la app en el móvil: copia local, cola de cambios sin enviar y sincronización en directo.
import { aplicarLocal } from './local.js';
import { olvidarIndices } from './nucleo.js';

const CLAVE_ESTADO = 'menu.estado', CLAVE_COLA = 'menu.cola';
const oyentes = new Set();

export const S = {
  estado: null,        // lo que hay que pintar: servidor + cambios pendientes
  servidor: null,      // última copia recibida del servidor
  cola: [],            // operaciones aún no confirmadas
  confirmadas: [],     // confirmadas, pero quizá aún no incluidas en la copia del servidor ({ op, seq })
  conectado: navigator.onLine,
  enviando: false,
  error: null,         // último error para mostrar
  aviso: null,         // { texto, tipo } mensajes breves
};

function leer(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio: se sigue en memoria */ } }

export function suscribir(fn) { oyentes.add(fn); return () => oyentes.delete(fn); }
function avisar() { for (const fn of oyentes) fn(S); }

function recomponer() {
  if (!S.servidor) return;
  const e = structuredClone(S.servidor);
  olvidarIndices(e);
  S.confirmadas = S.confirmadas.filter((c) => c.seq > e.seq);
  for (const op of [...S.confirmadas.map((c) => c.op), ...S.cola]) { try { aplicarLocal(e, op); } catch { /* el servidor decidirá */ } }
  S.estado = e;
}

export function mensaje(texto, tipo = 'info') {
  S.aviso = { texto, tipo, t: Date.now() };
  avisar();
  setTimeout(() => { if (S.aviso && Date.now() - S.aviso.t >= 3900) { S.aviso = null; avisar(); } }, 4000);
}

let pidiendo = null, otraVez = false;
export async function recargar() {
  if (pidiendo) { otraVez = true; return pidiendo; }
  pidiendo = (async () => {
    try {
      const cab = S.servidor ? { 'If-None-Match': `"${S.servidor.seq}"` } : {};
      const r = await fetch('/api/estado', { headers: cab, cache: 'no-store' });
      if (r.status === 304) return;
      if (!r.ok) throw new Error('El servidor respondió ' + r.status);
      S.servidor = await r.json();
      guardar(CLAVE_ESTADO, S.servidor);
      S.conectado = true;
      recomponer();
    } catch {
      S.conectado = false;
    } finally {
      pidiendo = null;
      avisar();
      if (otraVez) { otraVez = false; recargar(); }
    }
  })();
  return pidiendo;
}

let reintento = null;
async function vaciarCola() {
  if (S.enviando || !S.cola.length) return;
  S.enviando = true;
  avisar();
  const lote = S.cola.slice(0, 200);
  try {
    const r = await fetch('/api/ops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: lote }) });
    if (!r.ok) throw new Error('El servidor respondió ' + r.status);
    const { resultados, seq } = await r.json();
    const hechos = new Set(resultados.map((x) => x.id));
    const bien = new Set(resultados.filter((x) => x.ok).map((x) => x.id));
    for (const op of S.cola) if (bien.has(op.id)) S.confirmadas.push({ op, seq });
    const fallos = resultados.filter((x) => !x.ok);
    S.cola = S.cola.filter((op) => !hechos.has(op.id));
    guardar(CLAVE_COLA, S.cola);
    S.conectado = true;
    if (fallos.length) mensaje(fallos[0].error, 'error');
    await recargar();
  } catch {
    S.conectado = false;
    clearTimeout(reintento);
    reintento = setTimeout(vaciarCola, 5000);
  } finally {
    S.enviando = false;
    avisar();
    if (S.cola.length && S.conectado) setTimeout(vaciarCola, 0);
  }
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
/** Id para algo nuevo creado en el móvil (receta, ingrediente): número grande que no choca con los del servidor. */
export const idNuevo = () => 1e9 + Math.floor(Math.random() * 1e9);

/** Hace un cambio: se ve al momento y se manda al servidor (o se guarda hasta que haya conexión). */
export function hacer(...ops) {
  for (const op of ops) {
    op.id = op.id || uid();
    S.cola.push(op);
  }
  guardar(CLAVE_COLA, S.cola);
  recomponer();
  avisar();
  vaciarCola();
}

let fuente = null;
function escuchar() {
  if (fuente) fuente.close();
  fuente = new EventSource('/api/eventos');
  let t = null;
  const pedir = () => { clearTimeout(t); t = setTimeout(recargar, 250); };
  fuente.addEventListener('hola', (ev) => { S.conectado = true; const { seq } = JSON.parse(ev.data); if (!S.servidor || seq !== S.servidor.seq) pedir(); vaciarCola(); avisar(); });
  fuente.addEventListener('cambio', (ev) => { const { seq } = JSON.parse(ev.data); if (!S.servidor || seq > S.servidor.seq) pedir(); });
  fuente.onerror = () => { S.conectado = false; avisar(); };
}

export async function iniciar() {
  S.servidor = leer(CLAVE_ESTADO);
  S.cola = leer(CLAVE_COLA) || [];
  recomponer();
  avisar();
  await recargar();
  vaciarCola();
  escuchar();
  addEventListener('online', () => { recargar(); vaciarCola(); escuchar(); });
  addEventListener('offline', () => { S.conectado = false; avisar(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { recargar(); vaciarCola(); } });
}

/** Búsqueda en el catálogo completo de Mercadona (necesita conexión). */
export async function buscarCatalogo(q, limite = 30) {
  const r = await fetch(`/api/catalogo?q=${encodeURIComponent(q)}&limite=${limite}`);
  if (!r.ok) throw new Error('Sin conexión con el servidor');
  return r.json();
}

/** Productos de una sección del catálogo (cat1 opcional). */
export async function catalogoSeccion(cat0, cat1, limite = 300) {
  const r = await fetch(`/api/catalogo?cat0=${encodeURIComponent(cat0)}${cat1 ? `&cat1=${encodeURIComponent(cat1)}` : ''}&limite=${limite}`);
  if (!r.ok) throw new Error('Sin conexión con el servidor');
  return r.json();
}

/** Secciones del catálogo; se guardan para verlas aunque no haya cobertura. */
export async function seccionesCatalogo() {
  try {
    const r = await fetch('/api/catalogo/secciones');
    if (!r.ok) throw new Error();
    const s = await r.json();
    try { localStorage.setItem('menu.secciones', JSON.stringify(s)); } catch { /* */ }
    return s;
  } catch {
    try { return JSON.parse(localStorage.getItem('menu.secciones')) || []; } catch { return []; }
  }
}
