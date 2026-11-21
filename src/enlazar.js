// Enlace automático ingrediente → producto de Mercadona, con candidatos para revisar.
import { transaccion } from './db.js';
import { porEnvase } from './mercadona.js';

const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'y', 'e', 'a', 'al', 'para', 'sin', 'o', 'un', 'una', 'hacendado', 'deliplus', 'compy']);
// Palabras que describen pero que los nombres de Mercadona no suelen llevar
const BLANDAS = new Set(['seco', 'fresco', 'entero', 'conserva', 'tira', 'lata', 'paquete', 'bote', 'para', 'cocinar']);
const SINONIMOS = {
  parmesano: ['grana', 'padano', 'parmigiano'],
  batata: ['boniato'],
  espagueti: ['spaghetti'],
  perrito: ['hot', 'dog', 'perrito'],
  bacon: ['bacon'],
  ketchup: ['ketchup', 'tomate'],
  fajita: ['tortilla'],
  pechuga: ['pechuga', 'filete'],
  alita: ['ala'],
  ternera: ['vacuno', 'ternera', 'anojo'],
  espiral: ['helice'],
};
// Variantes "de siempre" cuando hay varias (sal fina, comino molido, leche entera...)
const DEFECTO = new Set(['natural', 'clasica', 'clasico', 'molida', 'molido', 'fina', 'fino', 'entera', 'largo', 'original', 'mediano']);
const NO_COMIDA = new Set(['Limpieza y hogar', 'Cuidado del cabello', 'Cuidado facial y corporal', 'Maquillaje', 'Mascotas', 'Bebé', 'Fitoterapia y parafarmacia']);
// Sección de la hoja antigua → categorías de Mercadona donde suele estar
const SECCION_CAT = {
  'Frutería y verdura': ['Fruta y verdura'],
  'Panadería': ['Panadería y pastelería'],
  'Carnicería': ['Carne'],
  'Charcutería y quesos': ['Charcutería y quesos'],
  'Pescadería': ['Marisco y pescado'],
  'Lácteos y huevos': ['Huevos, leche y mantequilla', 'Postres y yogures'],
  'Refrigerados': ['Pizzas y platos preparados', 'Charcutería y quesos', 'Panadería y pastelería'],
  'Despensa': ['Arroz, legumbres y pasta', 'Conservas, caldos y cremas', 'Cereales y galletas', 'Cacao, café e infusiones', 'Azúcar, caramelos y chocolate', 'Aceite, especias y salsas'],
  'Salsas y especias': ['Aceite, especias y salsas'],
  'Congelados': ['Congelados'],
};

export function normalizar(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function raiz(w) {
  if (w.length > 4 && /[nrldzj]es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
  return w;
}
export function fichas(s) {
  return normalizar(s).split(' ').filter((w) => w && !VACIAS.has(w) && !/^\d/.test(w)).map(raiz);
}

function puntuar(ing, fi, p, fp) {
  const duras = fi.filter((w) => !BLANDAS.has(w));
  const base = duras.length ? duras : fi;
  const conj = new Set(fp);
  const tiene = (w) => conj.has(w) || (SINONIMOS[w] || []).some((s) => conj.has(s));
  const hits = base.filter(tiene).length;
  if (!hits) return 0;
  const cobertura = hits / base.length;
  const sobrantes = fp.filter((w) => !fi.includes(w) && !Object.values(SINONIMOS).flat().includes(w)).length;
  const precision = hits / (hits + sobrantes);
  let s = 0.6 * cobertura + 0.25 * precision;
  if (fp[0] && tiene(fp[0]) && fp[0] === base[0]) s += 0.08;
  const cats = SECCION_CAT[ing.seccion] || [];
  if (cats.includes(p.cat0)) s += 0.1;
  if (NO_COMIDA.has(p.cat0)) s -= 0.5;
  if (p.cat0 === 'Congelados' && ing.seccion !== 'Congelados') s -= 0.12;
  if (ing.seccion === 'Congelados' && p.cat0 !== 'Congelados') s -= 0.1;
  if (p.cat0 === 'Pizzas y platos preparados' && ing.seccion !== 'Refrigerados') s -= 0.08;
  if (/hacendado/i.test(p.nombre)) s += 0.02;
  if (fp.some((w) => DEFECTO.has(w))) s += 0.03;
  // Tamaño parecido al envase que se calculaba antes
  const pe = ing.envase_est && porEnvase(p, ing.unidad);
  if (pe) s += 0.05 * Math.max(0, 1 - Math.abs(Math.log2(pe / ing.envase_est)) / 2);
  // Precio por g / ml / ud parecido al que se estimaba (evita el jamón entero o el plátano macho)
  if (pe && ing.precio_est > 0 && p.precio > 0) {
    const r = (p.precio / pe) / (ing.precio_est / ing.envase_est);
    s += 0.06 * Math.max(0, 1 - Math.abs(Math.log2(r)) / 2);
    if (r > 4 || r < 0.25) s -= 0.15;
  }
  if (fi.includes('seco') && p.cat0 === 'Arroz, legumbres y pasta') s += 0.08;
  if (fi.includes('cocido') && p.cat0 === 'Conservas, caldos y cremas') s += 0.05;
  return Math.round(s * 1000) / 1000;
}

/** Mejores productos para un ingrediente: [{ id, nombre, puntos }] ordenados. */
export function candidatos(ing, productos, n = 5) {
  const fi = fichas(ing.nombre);
  if (!fi.length) return [];
  const out = [];
  for (const p of productos) {
    const s = puntuar(ing, fi, p, p._fichas || (p._fichas = fichas(p.nombre)));
    if (s > 0.3) out.push({ id: p.id, nombre: p.nombre, puntos: s });
  }
  out.sort((a, b) => b.puntos - a.puntos || a.nombre.length - b.nombre.length);
  return out.slice(0, n);
}

/** Nivel de confianza del primer candidato. */
export function veredicto(cands) {
  if (!cands.length) return 'sin';
  const a = cands[0], clave = fichas(a.nombre).join(' ');
  // Mismo producto en otro tamaño (Leche entera 1 l / pack de 6): decide el tamaño, no es una duda
  const b = cands.slice(1).find((c) => fichas(c.nombre).join(' ') !== clave);
  return a.puntos >= 0.85 && (!b || a.puntos - b.puntos >= 0.06) ? 'auto' : 'dudoso';
}

/**
 * Enlaza los ingredientes. Respeta los revisados a mano y los enlaces previos de la hoja
 * (salvo que el producto ya no exista); a todos les guarda candidatos para la revisión.
 */
export function enlazarTodo(db, { soloSinEnlace = false } = {}) {
  const productos = db.prepare("SELECT * FROM producto WHERE activo = 1 AND origen = 'mercadona'").all();
  const porId = new Map(db.prepare('SELECT * FROM producto WHERE activo = 1').all().map((p) => [p.id, p]));
  const ings = db.prepare('SELECT * FROM ingrediente').all();
  const upd = db.prepare('UPDATE ingrediente SET producto = ?, por_envase = ?, enlace = ?, enlace_conf = ?, candidatos = ? WHERE id = ?');
  const res = { auto: 0, dudoso: 0, sin: 0, previo: 0, revisado: 0, tienda: 0, incluido: 0 };
  transaccion(db, () => {
    for (const ing of ings) {
      if (ing.incluido_en) res.incluido++; // se enlaza igual (para el coste), aunque no se compre aparte
      if (soloSinEnlace && ing.producto) continue;
      const cands = candidatos(ing, productos);
      const actual = ing.producto && porId.get(ing.producto);
      // Un producto "de tienda" puesto en la importación pasa a Mercadona si aparece en el catálogo
      // (claro → automático; con dudas → el mejor, para revisar). Los elegidos a mano quedan "revisado".
      if (actual && ing.enlace === 'tienda' && cands.length) {
        const v = veredicto(cands), p = porId.get(cands[0].id);
        res[v]++;
        upd.run(p.id, porEnvase(p, ing.unidad), v, cands[0].puntos, JSON.stringify(cands), ing.id);
        continue;
      }
      if (actual && ['revisado', 'previo', 'tienda'].includes(ing.enlace)) {
        res[ing.enlace]++;
        upd.run(ing.producto, ing.por_envase ?? porEnvase(actual, ing.unidad), ing.enlace, ing.enlace_conf, JSON.stringify(cands), ing.id);
        continue;
      }
      const v = veredicto(cands);
      res[v]++;
      const elegido = v === 'sin' ? null : porId.get(cands[0].id);
      upd.run(elegido ? elegido.id : null, elegido ? porEnvase(elegido, ing.unidad) : null, v, cands[0] ? cands[0].puntos : null, JSON.stringify(cands), ing.id);
    }
  });
  return res;
}
