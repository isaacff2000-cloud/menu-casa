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
  if (unidad === 'g') return c >= 1000 ? numES(c / 1000) + ' kg' : numES(c, c < 10 ? 1 : 0) + ' g';
  if (unidad === 'ml') return c >= 1000 ? numES(c / 1000) + ' l' : numES(c, c < 10 ? 1 : 0) + ' ml';
  return numES(c, c < 10 ? 2 : 0) + ' ud';
}
export const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ---------- Productos de Mercadona ---------- */
/** Texto del envase: "Malla · 5 kg", "Pack-3 · 3 latas · 0,225 kg". */
export function textoEnvase(p) {
  const partes = [];
  if (p.envase) partes.push(p.envase);
  if (p.uds) partes.push(`${p.uds} ${p.nombre_uds || 'ud'}`);
  if (p.tam != null && !(p.tam_formato === 'ud' && p.uds)) {
    let t = p.tam, f = p.tam_formato || '';
    if ((f === 'kg' || f === 'l') && t < 1) { t *= 1000; f = f === 'kg' ? 'g' : 'ml'; }
    partes.push(`${p.aprox ? '≈ ' : ''}${numES(t, t < 10 ? 2 : 0)} ${f}`.trim());
  }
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

/* ---------- Equilibrio, historial y sugerencias ---------- */
const PERECEDERAS = new Set(['Fruta y verdura', 'Carne', 'Marisco y pescado', 'Charcutería y quesos', 'Panadería y pastelería', 'Huevos, leche y mantequilla', 'Postres y yogures']);
export const excluida = (e, r) => !!r.excluida || (e.config.excluir || []).some((x) => norm(x) === norm(r.nombre));

export function equilibrio(e, semana, plan) {
  const { rec } = indices(e);
  const c = {};
  for (const p of plan || planSemana(e, semana)) {
    if (p.comida === 'Desayuno') continue;
    const r = rec.get(p.receta);
    if (!r) continue;
    const k = r.proteina || 'Otro';
    c[k] = (c[k] || 0) + 1;
  }
  const cfg = e.config;
  return {
    cuenta: c,
    avisos: [
      { clave: 'Pescado', valor: c.Pescado || 0, objetivo: Number(cfg.objetivo_pescado) || 1, tipo: 'min' },
      { clave: 'Legumbre', valor: c.Legumbre || 0, objetivo: Number(cfg.objetivo_legumbre) || 1, tipo: 'min' },
      { clave: 'Precocinado', valor: c.Precocinado || 0, objetivo: Number(cfg.max_precocinados) || 2, tipo: 'max' },
    ].map((a) => ({ ...a, ok: a.tipo === 'min' ? a.valor >= a.objetivo : a.valor <= a.objetivo })),
  };
}

export function historial(e, semana) {
  const h = {};
  for (const p of e.plan) {
    if (!p.receta) continue;
    const x = h[p.receta] || (h[p.receta] = { veces: 0, ultima: null });
    x.veces++;
    if (p.semana < semana && (!x.ultima || p.semana > x.ultima)) x.ultima = p.semana;
  }
  return h;
}

function desayunoHabitual(e, semana) {
  const c = {};
  let total = 0;
  for (const p of e.plan) {
    if (p.comida !== 'Desayuno' || p.semana > semana || !p.receta) continue;
    c[p.receta] = (c[p.receta] || 0) + 1;
    total++;
  }
  let mejor = null;
  for (const k of Object.keys(c)) if (!mejor || c[k] > c[mejor]) mejor = k;
  return mejor && c[mejor] / total >= 0.5 ? Number(mejor) : null;
}

/** Recetas ordenadas para un hueco, con los motivos. */
export function sugerencias(e, semana, dia, comida, plan, azar) {
  plan = plan || planSemana(e, semana);
  const { rec, ing, prod } = indices(e);
  const h = historial(e, semana), eq = equilibrio(e, semana, plan).cuenta, cfg = e.config;
  const habitual = comida === 'Desayuno' ? desayunoHabitual(e, semana) : null;
  const enSemana = {}, ingsSemana = new Set();
  for (const p of plan) {
    if (p.dia === dia && p.comida === comida) continue;
    enSemana[p.receta] = (enSemana[p.receta] || 0) + 1;
    const r = rec.get(p.receta);
    if (r) for (const l of r.ingredientes) {
      const i = ing.get(l.ing), pr = i && i.producto && prod.get(i.producto);
      if (i && !i.basico && pr && PERECEDERAS.has(pr.cat0)) ingsSemana.add(l.ing);
    }
  }
  const mismoDia = plan.filter((p) => p.dia === dia && p.comida !== comida && p.comida !== 'Desayuno').map((p) => rec.get(p.receta)?.proteina);
  const platos = e.recetas.filter((r) => !esGuarnicion(r) && !excluida(e, r));
  let candidatas = platos.filter((r) => !tiposDe(r).length || tiposDe(r).includes(comida));
  if (!candidatas.length) candidatas = platos.slice();
  const objP = Number(cfg.objetivo_pescado) || 1, objL = Number(cfg.objetivo_legumbre) || 1, maxPre = Number(cfg.max_precocinados) || 2;
  return candidatas.map((r) => {
    const motivos = [];
    let s = 0;
    const hr = h[r.id] || { veces: 0, ultima: null };
    const hace = hr.ultima ? semanasEntre(hr.ultima, semana) : null;
    s += hace === null ? 4 : Math.min(hace, 8);
    if (hace === null) motivos.push(hr.veces ? 'Esta semana' : 'Nunca planificada');
    else if (hace >= 3) motivos.push(`Hace ${hace} semanas`);
    s += Math.min(hr.veces * 0.15, 1.5);
    if (r.id === habitual) { s += 12; motivos.unshift('La de siempre'); }
    const rep = enSemana[r.id] || 0;
    if (rep && comida !== 'Desayuno') { s -= rep * 6; motivos.push(`Ya está ${rep}× esta semana`); }
    if (comida !== 'Desayuno') {
      if (r.proteina === 'Pescado' && (eq.Pescado || 0) < objP) { s += 3; motivos.push('Falta pescado'); }
      if (r.proteina === 'Legumbre' && (eq.Legumbre || 0) < objL) { s += 3; motivos.push('Falta legumbre'); }
      if (r.proteina === 'Precocinado' && (eq.Precocinado || 0) >= maxPre) { s -= 6; motivos.push('Muchos precocinados'); }
      if (r.proteina && mismoDia.includes(r.proteina)) s -= 2;
      const yaVan = eq[r.proteina] || 0;
      if (r.proteina && yaVan >= 2 && r.proteina !== 'Pescado') s -= (yaVan - 1) * 1.2;
    }
    const comparte = r.ingredientes.filter((l) => ingsSemana.has(l.ing)).map((l) => ing.get(l.ing).nombre);
    if (comparte.length) { s += Math.min(comparte.length * 0.7, 3); motivos.push('Aprovecha ' + comparte.slice(0, 2).join(', ').toLowerCase()); }
    if (azar) s += azar() * 1.5;
    return { receta: r.id, nombre: r.nombre, puntos: s, motivos, coste: costeRacion(e, r), proteina: r.proteina, tiempo: r.tiempo, hace };
  }).sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Guarnición a proponer: la menos repetida esa semana y, a igualdad, la que hace más que no se pone. */
export function sugerirGuarnicion(e, semana, plan) {
  const gs = e.recetas.filter(esGuarnicion);
  if (!gs.length) return null;
  const enSemana = {}, ultima = {};
  for (const p of plan || planSemana(e, semana)) if (p.guarnicion) enSemana[p.guarnicion] = (enSemana[p.guarnicion] || 0) + 1;
  for (const p of e.plan) if (p.guarnicion && p.semana < semana && (!ultima[p.guarnicion] || p.semana > ultima[p.guarnicion])) ultima[p.guarnicion] = p.semana;
  return gs.slice().sort((a, b) => (enSemana[a.id] || 0) - (enSemana[b.id] || 0)
    || String(ultima[a.id] || '').localeCompare(String(ultima[b.id] || '')) || a.nombre.localeCompare(b.nombre, 'es'))[0].id;
}

/** Huecos vacíos rellenados con la mejor sugerencia (no toca los que ya tienen plato). */
export function autocompletar(e, semana, azar) {
  const plan = planSemana(e, semana).slice(), nuevos = [];
  for (const dia of DIAS) for (const comida of e.config.comidas || COMIDAS) {
    if (plan.some((p) => p.dia === dia && p.comida === comida && p.receta)) continue;
    const s = sugerencias(e, semana, dia, comida, plan, azar)[0];
    if (!s) continue;
    const previo = plan.find((p) => p.dia === dia && p.comida === comida) || {};
    const p = { ...previo, semana, dia, comida, receta: s.receta, guarnicion: null };
    if (pideGuarnicion(e, p)) p.guarnicion = sugerirGuarnicion(e, semana, plan);
    plan.push(p);
    nuevos.push(p);
  }
  return nuevos;
}

export const copiarSemana = (e, desde, hasta) => planSemana(e, desde).map((p) => ({
  semana: hasta, dia: p.dia, comida: p.comida, receta: p.receta, guarnicion: p.guarnicion, raciones: p.raciones, nota: p.nota, comen: p.comen,
}));

/** Texto de la lista para compartir por WhatsApp. */
export function textoLista(e, l) {
  const { prod } = indices(e);
  const out = [`🛒 Compra ${etiquetaSemana(l.semana)}`];
  const hecho = (m) => !!m && ['carro', 'en_casa', 'no_habia'].includes(m.estado);
  let pasillo = null;
  const todas = [...l.lineas.map((x) => ({ ...x, nombre: prod.get(x.producto)?.nombre || '?' })), ...l.extras.map((x) => ({ ...x, comprar: x.cantidad }))]
    .filter((x) => !hecho(x.marca)).sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9));
  for (const x of todas) {
    if (x.pasillo !== pasillo) { out.push('', `*${x.pasillo}*`); pasillo = x.pasillo; }
    out.push(`• ${x.nombre}${x.comprar > 1 ? ` × ${x.comprar}` : ''}`);
  }
  out.push('', `Total aprox.: ${eur(l.pendiente)}`);
  return out.join('\n');
}
