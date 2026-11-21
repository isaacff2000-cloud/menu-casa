// Catálogo de Mercadona: descarga (API de su web, no oficial), normalización y guardado con historial de precios.
import { transaccion, leerMeta, ponerMeta, registrar } from './db.js';

const API = 'https://tienda.mercadona.es/api/';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function pedir(ruta, wh, fetchFn) {
  const url = API + ruta + (ruta.includes('?') ? '&' : '?') + 'lang=es' + (wh ? '&wh=' + encodeURIComponent(wh) : '');
  for (let intento = 0; intento < 3; intento++) {
    try {
      const r = await fetchFn(url, { headers: { Accept: 'application/json' } });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
    } catch { /* reintento */ }
    await espera(1000 * (intento + 1));
  }
  return null;
}

/** Almacén que sirve a un código postal (p. ej. 28050 → mad3). */
export async function almacenDe(codigoPostal, fetchFn = fetch) {
  for (const method of ['PUT', 'POST']) {
    try {
      const r = await fetchFn(API + 'postal-codes/actions/change-pc/', {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_postal_code: String(codigoPostal) }),
      });
      const wh = r.headers.get('x-customer-wh');
      if (wh) return wh;
    } catch { /* siguiente método */ }
  }
  return null;
}

/** Descarga el catálogo completo: { categories, detail: { idSubcategoria: json } }. */
export async function descargarCatalogo({ wh, fetchFn = fetch, pausa = 150, lote = 6 } = {}) {
  const categories = await pedir('categories/', wh, fetchFn);
  if (!categories || !categories.results) throw new Error('Mercadona no devolvió las categorías');
  const subs = [];
  for (const c of categories.results) for (const s of c.categories || []) subs.push(s.id);
  const detail = {};
  let fallos = 0;
  for (let i = 0; i < subs.length; i += lote) {
    const trozo = subs.slice(i, i + lote);
    const res = await Promise.all(trozo.map((id) => pedir(`categories/${id}/`, wh, fetchFn)));
    res.forEach((j, k) => { if (j) detail[trozo[k]] = j; else fallos++; });
    if (pausa) await espera(pausa);
  }
  if (fallos > subs.length / 4) throw new Error(`Mercadona falló en ${fallos} de ${subs.length} categorías`);
  return { categories, detail, fallos };
}

const num = (x) => (x === null || x === undefined || x === '' || isNaN(+x) ? null : +x);

/** Pasa el JSON crudo a filas de producto. */
export function normalizar(crudo) {
  const cat0De = {}, ordenSub = {};
  let n = 0;
  for (const c of crudo.categories.results || []) {
    for (const s of c.categories || []) { cat0De[s.id] = c.name; ordenSub[s.id] = n++; }
  }
  const vistos = new Map();
  const subIds = Object.keys(crudo.detail).sort((a, b) => (ordenSub[a] ?? 1e9) - (ordenSub[b] ?? 1e9));
  let orden = 0;
  for (const subId of subIds) {
    const j = crudo.detail[subId];
    for (const s of j.categories || []) {
      for (const p of s.products || []) {
        orden++;
        if (!p || !p.id || vistos.has(String(p.id))) continue;
        const pi = p.price_instructions || {};
        vistos.set(String(p.id), {
          id: String(p.id),
          nombre: String(p.display_name || '').trim(),
          envase: p.packaging || null,
          precio: num(pi.unit_price),
          tam: num(pi.unit_size),
          tam_formato: pi.size_format || null,
          uds: num(pi.total_units),
          nombre_uds: pi.unit_name || null,
          precio_ref: num(pi.reference_price),
          ref_formato: pi.reference_format || null,
          aprox: pi.approx_size ? 1 : 0,
          cat0: cat0De[subId] || null,
          cat1: j.name || null,
          cat2: s.name || null,
          orden,
          imagen: p.thumbnail || null,
          url: p.share_url || null,
        });
      }
    }
  }
  return [...vistos.values()];
}

/** Texto del envase: "Malla · 5 kg", "Pack-3 · 3 latas · 0,225 kg". */
export function textoEnvase(p) {
  const fmt = (x) => String(+x.toFixed(3)).replace('.', ',');
  const partes = [];
  if (p.envase) partes.push(p.envase);
  if (p.uds) partes.push(`${p.uds} ${p.nombre_uds || 'ud'}`);
  if (p.tam != null && !(p.tam_formato === 'ud' && p.uds)) partes.push(`${p.aprox ? '≈ ' : ''}${fmt(p.tam)} ${p.tam_formato || ''}`.trim());
  return partes.join(' · ');
}

/**
 * Cuánto de un ingrediente (en g, ml o ud) trae un envase del producto. null si no se puede saber.
 * 1 malla de 5 kg = 5000 g · 1 aguacate (pieza ≈0,18 kg) = 1 ud o 180 g · pack de 6 latas = 6 ud.
 */
export function porEnvase(p, unidad) {
  if (!p) return null;
  const peso = p.tam_formato === 'kg' || p.tam_formato === 'l' ? p.tam * 1000 : null;
  if (unidad === 'g' || unidad === 'ml') return peso;
  if (unidad === 'ud') {
    if (p.uds) return p.uds;
    if (p.tam_formato === 'ud' && p.tam) return p.tam;
    return 1;
  }
  return null;
}

const SQL_UPSERT = `INSERT INTO producto (id, nombre, envase, precio, tam, tam_formato, uds, nombre_uds, precio_ref, ref_formato, aprox, cat0, cat1, cat2, orden, imagen, url, origen, activo, visto, alta)
  VALUES (:id, :nombre, :envase, :precio, :tam, :tam_formato, :uds, :nombre_uds, :precio_ref, :ref_formato, :aprox, :cat0, :cat1, :cat2, :orden, :imagen, :url, 'mercadona', 1, :fecha, :fecha)
  ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, envase = excluded.envase, precio = excluded.precio, tam = excluded.tam,
    tam_formato = excluded.tam_formato, uds = excluded.uds, nombre_uds = excluded.nombre_uds, precio_ref = excluded.precio_ref,
    ref_formato = excluded.ref_formato, aprox = excluded.aprox, cat0 = excluded.cat0, cat1 = excluded.cat1, cat2 = excluded.cat2,
    orden = excluded.orden, imagen = excluded.imagen, url = excluded.url, activo = 1, visto = excluded.visto`;

/** Guarda el catálogo: precios nuevos al historial, productos que ya no están quedan inactivos. */
export function guardarCatalogo(db, productos, fecha) {
  if (!productos.length) throw new Error('Catálogo vacío: no se toca nada');
  return transaccion(db, () => {
    const previo = new Map(db.prepare("SELECT id, precio FROM producto WHERE origen = 'mercadona'").all().map((f) => [f.id, f.precio]));
    const up = db.prepare(SQL_UPSERT);
    const hist = db.prepare('INSERT INTO precio_hist (producto, fecha, precio) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET precio = excluded.precio');
    let nuevos = 0;
    const cambios = [];
    for (const p of productos) {
      up.run({ ...p, fecha });
      const antes = previo.get(p.id);
      if (antes === undefined) nuevos++;
      if (p.precio != null && (antes === undefined || antes === null || Math.abs(antes - p.precio) > 0.004)) {
        hist.run(p.id, fecha, p.precio);
        if (antes != null) cambios.push({ id: p.id, nombre: p.nombre, antes, ahora: p.precio });
      }
      previo.delete(p.id);
    }
    const quitar = db.prepare("UPDATE producto SET activo = 0 WHERE id = ? AND origen = 'mercadona'");
    for (const id of previo.keys()) quitar.run(id);
    // Productos enlazados o habituales que ya no aparecen: hay que avisar
    const desaparecidos = db.prepare(`SELECT DISTINCT p.id, p.nombre FROM producto p
      LEFT JOIN ingrediente i ON i.producto = p.id LEFT JOIN habitual h ON h.producto = p.id
      WHERE p.activo = 0 AND p.origen = 'mercadona' AND (i.id IS NOT NULL OR h.producto IS NOT NULL)`).all();
    return { productos: productos.length, nuevos, cambios, desaparecidos: desaparecidos.map((d) => ({ ...d })) };
  });
}

/** Proceso completo: almacén, descarga, guardado. Lo llaman la tarea diaria y el botón de la app. */
export async function actualizarMercadona(db, { fetchFn = fetch, crudo = null, fecha = null, log = () => {} } = {}) {
  let wh = leerMeta(db, 'mercadona_almacen');
  if (!crudo) {
    if (!wh) {
      const cp = (db.prepare("SELECT valor FROM config WHERE clave = 'codigo_postal'").get() || {}).valor;
      wh = cp ? await almacenDe(cp, fetchFn) : null;
      if (!wh) throw new Error('No se pudo saber qué almacén de Mercadona sirve a vuestro código postal');
      ponerMeta(db, 'mercadona_almacen', wh);
    }
    log(`Descargando el catálogo de Mercadona (almacén ${wh})…`);
    crudo = await descargarCatalogo({ wh, fetchFn });
  }
  const productos = normalizar(crudo);
  const hoy = fecha || new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const res = guardarCatalogo(db, productos, hoy);
  ponerMeta(db, 'mercadona_ultima', new Date().toISOString());
  ponerMeta(db, 'mercadona_estado', JSON.stringify({ ok: true, ...res, cambios: res.cambios.length, almacen: wh }));
  registrar(db, 'catalogo', { productos: res.productos, nuevos: res.nuevos, cambios: res.cambios.length, desaparecidos: res.desaparecidos }, 'sistema');
  log(`Catálogo: ${res.productos} productos, ${res.nuevos} nuevos, ${res.cambios.length} precios cambiados, ${res.desaparecidos.length} enlazados desaparecidos`);
  return res;
}
