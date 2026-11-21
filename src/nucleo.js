// Lógica del menú y de la compra, sin dependencias: la usan el servidor y la app del móvil.
// Trabaja sobre un "estado" plano (lo que devuelve /api/estado).

export const DIAS = ['Sábado', 'Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
export const COMIDAS = ['Desayuno', 'Almuerzo', 'Cena'];
const INICIO = 6; // getDay() del sábado: la compra se hace el sábado
const EPS = 1e-6;

/* ---------- Fechas: la semana es la fecha (aaaa-mm-dd) del sábado en que empieza ---------- */
const pad = (n) => (n < 10 ? '0' : '') + n;
export const clave = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function aFecha(k) { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d, 12); }
export function inicioSemana(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  x.setDate(x.getDate() - ((x.getDay() - INICIO + 7) % 7));
  return clave(x);
}
export const semanaDe = (k) => inicioSemana(aFecha(k));
export const diaDe = (d) => DIAS[(d.getDay() - INICIO + 7) % 7];
export function sumarDias(k, n) { const d = aFecha(k); d.setDate(d.getDate() + n); return clave(d); }
export const fechaDia = (semana, dia) => sumarDias(semana, DIAS.indexOf(dia));
export const semanasEntre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / (7 * 864e5));
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function etiquetaSemana(k) {
  const a = aFecha(k), b = aFecha(sumarDias(k, 6));
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${MESES[b.getMonth()]}`;
  return `${a.getDate()} ${MESES[a.getMonth()]} – ${b.getDate()} ${MESES[b.getMonth()]}`;
}

/* ---------- Formatos ---------- */
export function numES(n, dec = 2) {
  return Number(n).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}
export const eur = (n) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',') + ' €';
export function cantidad(c, unidad) {
  if (unidad === 'g') return c >= 1000 ? numES(c / 1000) + ' kg' : numES(Math.round(c), 0) + ' g';
  if (unidad === 'ml') return c >= 1000 ? numES(c / 1000) + ' l' : numES(Math.round(c), 0) + ' ml';
  return numES(c, c < 10 ? 2 : 0) + ' ud';
}
export const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ---------- Índices ---------- */
export function indices(e) {
  if (e._ix) return e._ix;
  const rec = new Map(e.recetas.map((r) => [r.id, r]));
  const ing = new Map(e.ingredientes.map((i) => [i.id, i]));
  const prod = new Map(Object.entries(e.productos || {}));
  Object.defineProperty(e, '_ix', { value: { rec, ing, prod }, enumerable: false, configurable: true });
  return e._ix;
}
export function olvidarIndices(e) { delete e._ix; }

/* ---------- Quién come y raciones ---------- */
export function listaNombres(v) {
  if (Array.isArray(v)) return v;
  return String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
}
export function comenRutina(e, dia, comida) {
  const r = (e.rutina || []).find((x) => x.dia === dia && x.comida === comida);
  if (r) return listaNombres(r.comen).filter((n) => n !== 'Nadie');
  return (e.personas || []).map((p) => p.nombre);
}
export function comenHueco(e, p) {
  const l = listaNombres(p && p.comen);
  if (l.length === 1 && l[0] === 'Nadie') return [];
  if (l.length) return l;
  return comenRutina(e, p.dia, p.comida);
}
export function racionesDePersonas(e, nombres) {
  const ps = e.personas || [];
  if (!ps.length) return Number(e.config.comensales) || 2;
  return nombres.reduce((t, n) => { const p = ps.find((x) => x.nombre === n); return t + (p ? Number(p.racion) || 1 : 1); }, 0);
}
const vacio = (v) => v === '' || v === null || v === undefined || (typeof v === 'number' && isNaN(v));
/** Raciones de un hueco: ajuste a mano > nadie come (0) > receta de ración fija > suma de quienes comen. */
export function racionesHueco(e, p, rec) {
  if (!vacio(p.raciones)) return Number(p.raciones);
  const quien = comenHueco(e, p);
  if (!quien.length) return 0;
  if (rec && rec.raciones) return Number(rec.raciones);
  return racionesDePersonas(e, quien);
}
export const planSemana = (e, semana) => e.plan.filter((p) => p.semana === semana);

/* ---------- Guarniciones ---------- */
export const tiposDe = (r) => listaNombres(r && r.tipos);
export const esGuarnicion = (r) => !!r && tiposDe(r).some((t) => norm(t) === 'guarnicion');
export const recetaPideGuarnicion = (r) => !!r && /pide guarnicion/.test(norm(r.etiquetas));
export function pideGuarnicion(e, p) {
  const r = indices(e).rec.get(p.receta);
  return p.comida === 'Almuerzo' && recetaPideGuarnicion(r) && racionesHueco(e, p, r) >= 1.5;
}
export const faltaGuarnicion = (e, p) => pideGuarnicion(e, p) && !p.guarnicion;
/** Recetas que se cocinan en un hueco: el plato y su guarnición (mismas raciones). */
export function recetasHueco(e, p) {
  const { rec } = indices(e);
  const out = [], r = rec.get(p.receta), g = p.guarnicion && rec.get(p.guarnicion);
  if (r) out.push(r);
  if (g && g !== r) out.push(g);
  return out;
}

/* ---------- Precios ---------- */
/** Precio de una unidad de ingrediente (g, ml o ud) según su producto. */
export function precioUnidadIng(e, i) {
  const p = i && i.producto && indices(e).prod.get(i.producto);
  if (!p || p.precio == null || !i.por_envase) return 0;
  return p.precio / i.por_envase;
}
export function costeRacion(e, r) {
  const { ing } = indices(e);
  return (r.ingredientes || []).reduce((s, l) => {
    return s + l.cant * precioUnidadIng(e, ing.get(l.ing));
  }, 0);
}
export function costeHueco(e, p) {
  const r = indices(e).rec.get(p.receta), rac = racionesHueco(e, p, r);
  return recetasHueco(e, p).reduce((s, x) => s + costeRacion(e, x) * rac, 0);
}
export const costeSemana = (e, semana) => planSemana(e, semana).reduce((s, p) => s + costeHueco(e, p), 0);

/* ---------- Necesidades de la semana ---------- */
/** { idIngrediente: { cant, recetas: [nombre], dias: [{ dia, cant }] } } */
export function necesidades(e, semana, plan) {
  const { rec, ing } = indices(e);
  const nec = {};
  const apuntar = (id, cant, receta, dia) => {
    const n = nec[id] || (nec[id] = { cant: 0, recetas: [], dias: [] });
    n.cant += cant;
    if (receta && !n.recetas.includes(receta)) n.recetas.push(receta);
    if (dia) n.dias.push({ dia, cant });
  };
  for (const p of plan || planSemana(e, semana)) {
    const r = rec.get(p.receta);
    if (!r || p.hecho === 0) continue;
    const rac = racionesHueco(e, p, r);
    if (!rac) continue;
    for (const x of recetasHueco(e, p)) {
      for (const l of x.ingredientes || []) if (ing.has(l.ing)) apuntar(l.ing, l.cant * rac, x.nombre, p.dia);
    }
  }
  for (const i of e.ingredientes) if (i.fijo > 0) apuntar(i.id, Number(i.fijo), 'Compra fija', null);
  return nec;
}

/* ---------- Lista de la compra por producto ---------- */
/**
 * Lista de la semana. stock = { idProducto: envases en casa } (despensa).
 * Devuelve { lineas, basicos, extras, total, pendiente, avisos }.
 * Cada línea: { producto, envases, comprar, coste, para: [recetas], ingredientes: [...], marca, sinEquivalencia }
 */
export function lista(e, semana, { stock = {} } = {}) {
  const { ing, prod } = indices(e);
  const nec = necesidades(e, semana);
  const marcas = (e.marcas && e.marcas[semana]) || {};
  const porProd = new Map();
  const basicos = [];
  const avisos = [];

  for (const [idStr, n] of Object.entries(nec)) {
    let i = ing.get(Number(idStr));
    if (!i || n.cant <= EPS) continue;
    const recetas = n.recetas.slice();
    if (i.incluido_en) {
      // Pechuga, muslos, carcasa: vienen con el pollo entero, que ya es compra fija
      const padre = ing.get(i.incluido_en);
      if (padre && padre.producto) {
        const l = porProd.get(padre.producto) || nuevaLinea(padre.producto);
        porProd.set(padre.producto, l);
        for (const r of recetas) if (!l.para.includes(r)) l.para.push(r);
        l.incluye.push(i.nombre);
        continue;
      }
    }
    if (i.basico) {
      const m = i.producto ? marcas['p:' + i.producto] : null;
      const falta = !!(m && m.estado === 'falta');
      basicos.push({ ingrediente: i.id, nombre: i.nombre, producto: i.producto || null, para: recetas, falta });
      if (!falta) continue; // un básico solo se compra cuando se ha acabado
    }
    if (!i.producto) {
      avisos.push(`"${i.nombre}" no tiene producto de Mercadona: no entra en la lista`);
      continue;
    }
    const l = porProd.get(i.producto) || nuevaLinea(i.producto);
    porProd.set(i.producto, l);
    let env;
    if (i.por_envase > 0) env = n.cant / i.por_envase;
    else { env = 1; l.sinEquivalencia = true; }
    if (i.basico) env = Math.max(env, 1);
    l.envases += env;
    l.ingredientes.push({ id: i.id, nombre: i.nombre, cant: n.cant, unidad: i.unidad });
    for (const r of recetas) if (!l.para.includes(r)) l.para.push(r);
  }

  const lineas = [];
  for (const l of porProd.values()) {
    const p = prod.get(l.producto);
    const enCasa = Math.max(0, Number(stock[l.producto]) || 0);
    l.enCasa = enCasa;
    l.comprar = Math.max(0, Math.ceil(l.envases - enCasa - EPS));
    l.sobra = l.comprar + enCasa - l.envases;
    l.precio = p && p.precio != null ? p.precio : null;
    l.coste = l.precio != null ? l.comprar * l.precio : 0;
    l.marca = marcas['p:' + l.producto] || null;
    l.orden = p ? p.orden ?? 1e9 : 1e9;
    l.pasillo = p ? p.cat0 || 'Otros' : 'Otros';
    if (l.comprar > 0) lineas.push(l);
  }

  const extras = (e.extras || []).filter((x) => x.semana === semana).map((x) => {
    const p = x.producto && prod.get(x.producto);
    return { ...x, precio: x.precio ?? (p ? p.precio : null), pasillo: p ? p.cat0 : x.cat || 'Otros', orden: p ? p.orden : 1e9, marca: marcas['x:' + x.id] || null };
  });

  lineas.sort((a, b) => a.orden - b.orden);
  const total = lineas.reduce((s, l) => s + l.coste, 0) + extras.reduce((s, x) => s + (x.precio || 0) * (x.cantidad || 1), 0);
  const hecho = (m) => !!m && ['carro', 'en_casa', 'no_habia'].includes(m.estado);
  const pendiente = lineas.filter((l) => !hecho(l.marca)).reduce((s, l) => s + l.coste, 0)
    + extras.filter((x) => !hecho(x.marca)).reduce((s, x) => s + (x.precio || 0) * (x.cantidad || 1), 0);
  return { semana, lineas, basicos, extras, total, pendiente, avisos };
}
function nuevaLinea(producto) {
  return { producto, envases: 0, ingredientes: [], para: [], incluye: [], sinEquivalencia: false };
}
