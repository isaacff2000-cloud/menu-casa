// Importa los datos de la hoja de Google (descargada como .xlsx) al nuevo modelo.
import { transaccion, registrar, ponerMeta } from './db.js';
import { enlazarTodo } from './enlazar.js';
import { porEnvase } from './mercadona.js';

const txt = (v) => (v === null || v === undefined ? '' : String(v).replace(/^'/, '').trim());
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
  return s === '' || isNaN(+s) ? null : +s;
};
const bool = (v) => v === true || /^(true|verdadero|sí|si|1)$/i.test(txt(v));

function tabla(libro, nombre) {
  const filas = libro[nombre];
  if (!filas) return [];
  return filas.slice(1).filter((f) => f && f.some((v) => v !== null && v !== ''));
}

// Configuración que deja de tener sentido con todo en Mercadona
const CONFIG_FUERA = new Set(['Supermercado', 'Supermercados', 'Modo compra', 'Tiendas especializadas', 'Almacén Mercadona', 'Mercadona actualizado', 'Secciones']);
const CLAVES = {
  'Comensales': 'comensales', 'Objetivo pescado': 'objetivo_pescado', 'Objetivo legumbre': 'objetivo_legumbre',
  'Máximo precocinados': 'max_precocinados', 'Comidas': 'comidas', 'Código postal': 'codigo_postal',
  'Excluir de propuestas': 'excluir', 'Peticiones próxima semana': 'peticiones', 'Semana de compra': 'semana_compra',
};
// Con todo en Mercadona, las reglas que hablaban de Hipercor cambian
const REESCRIBIR = [
  [/,? ?de la pescadería de Hipercor/gi, ' de Mercadona'],
  [/,? ?de la carnicería de Hipercor/gi, ' de Mercadona'],
  [/de la pescadería de Hipercor/gi, 'de Mercadona'],
  [/(carnicería|pescadería) de Hipercor/gi, 'Mercadona'],
  [/Hipercor/g, 'Mercadona'],
];
const limpiarRegla = (s) => REESCRIBIR.reduce((t, [a, b]) => t.replace(a, b), s);

const ESTADOS = { casa: 'en_casa', 'en casa': 'en_casa', carro: 'carro', comprado: 'carro', cogido: 'carro', falta: 'no_habia', 'no hay': 'no_habia', 'no había': 'no_habia', no_habia: 'no_habia' };

/**
 * Vuelca el libro en una base vacía. Devuelve un informe con lo importado y lo que no cuadró.
 * Si el libro trae la pestaña Mercadona, carga ese catálogo como punto de partida.
 */
export function importarLibro(db, libro, { por = 'importación' } = {}) {
  const avisos = [];
  const cuenta = {};
  transaccion(db, () => {
    const vacia = db.prepare('SELECT (SELECT COUNT(*) FROM receta) + (SELECT COUNT(*) FROM ingrediente) + (SELECT COUNT(*) FROM plan) AS n').get().n === 0;
    if (!vacia) throw new Error('La base de datos ya tiene datos: la importación solo se hace una vez, sobre una base vacía');

    // Catálogo guardado en la hoja (para no depender de Mercadona el primer día)
    const merca = tabla(libro, 'Mercadona');
    if (merca.length) {
      const ins = db.prepare(`INSERT OR IGNORE INTO producto (id, nombre, envase, precio, tam, tam_formato, uds, precio_ref, ref_formato, cat0, cat1, imagen, url, origen, activo, visto, alta, orden)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mercadona', 1, ?, ?, ?)`);
      merca.forEach((f, i) => {
        const [cat0, cat1] = txt(f[11]).split(' > ');
        ins.run(txt(f[0]), txt(f[1]), txt(f[3]) || null, num(f[4]), num(f[5]), txt(f[6]) || null, num(f[7]), num(f[8]), txt(f[9]) || null,
          cat0 || null, cat1 || null, txt(f[12]) || null, txt(f[13]) || null, txt(f[14]) || null, txt(f[14]) || null, i + 1);
      });
      cuenta.productos = merca.length;
    }

    // Personas y rutina
    const insP = db.prepare('INSERT INTO persona (nombre, racion, notas) VALUES (?, ?, ?)');
    for (const f of tabla(libro, 'Personas')) if (txt(f[0])) insP.run(txt(f[0]), num(f[1]) || 1, txt(f[2]) || null);
    const insR = db.prepare('INSERT OR REPLACE INTO rutina (dia, comida, comen) VALUES (?, ?, ?)');
    for (const f of tabla(libro, 'Rutina')) if (txt(f[0]) && txt(f[1])) insR.run(txt(f[0]), txt(f[1]), txt(f[2]));

    // Configuración y reglas
    const insC = db.prepare('INSERT OR REPLACE INTO config (clave, valor, nota, orden) VALUES (?, ?, ?, ?)');
    const excluir = [];
    tabla(libro, 'Config').forEach((f, i) => {
      const k = txt(f[0]);
      if (k === 'Almacén Mercadona' && /^[a-z]+\d+$/.test(txt(f[1]))) ponerMeta(db, 'mercadona_almacen', txt(f[1]));
      if (!k || CONFIG_FUERA.has(k)) return;
      const clave = CLAVES[k] || 'regla:' + k;
      let valor = txt(f[1]), nota = txt(f[2]);
      if (clave.startsWith('regla:')) { valor = limpiarRegla(valor); nota = limpiarRegla(nota); }
      if (clave === 'excluir') excluir.push(...valor.split(',').map((x) => x.trim()).filter(Boolean));
      insC.run(clave, valor, nota || null, i);
    });

    // Ingredientes (con su enlace previo a Mercadona, si la hoja lo tenía)
    const previos = {};
    for (const f of tabla(libro, 'Precios')) {
      if (txt(f[1]) === 'Mercadona' && txt(f[3])) previos[txt(f[0]).toLowerCase()] = { id: txt(f[3]), envase: num(f[4]) };
    }
    const existe = db.prepare('SELECT * FROM producto WHERE id = ?');
    const insI = db.prepare(`INSERT INTO ingrediente (nombre, unidad, producto, por_envase, enlace, basico, fijo, notas, seccion, envase_est, precio_est)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const incluidos = [];
    for (const f of tabla(libro, 'Ingredientes')) {
      const nombre = txt(f[0]);
      if (!nombre) continue;
      let unidad = txt(f[2]).toLowerCase();
      if (!['g', 'ml', 'ud'].includes(unidad)) { avisos.push(`Ingrediente "${nombre}": unidad "${unidad}" desconocida, se usa "ud"`); unidad = 'ud'; }
      const prev = previos[nombre.toLowerCase()];
      const prod = prev && existe.get(prev.id);
      const notas = [txt(f[9])].filter((x) => x && !/hipercor|pescader[ií]a|carnicer[ií]a|mostrador|precio por revisar|apuntad el real/i.test(x)).join('. ');
      insI.run(nombre, unidad, prod ? prod.id : null, prod ? (prev.envase || porEnvase(prod, unidad)) : null, prod ? 'previo' : 'sin',
        bool(f[7]) ? 1 : 0, num(f[8]), notas || null, txt(f[1]) || null, num(f[3]), num(f[5]));
      if (prev && !prod) avisos.push(`Ingrediente "${nombre}": el producto ${prev.id} de Mercadona ya no está en el catálogo; se buscará otro`);
      if (txt(f[11])) incluidos.push([nombre, txt(f[11])]);
    }
    const idIng = (n) => (db.prepare('SELECT id FROM ingrediente WHERE nombre = ?').get(n) || {}).id;
    for (const [n, padre] of incluidos) {
      const p = idIng(padre);
      if (p) db.prepare('UPDATE ingrediente SET incluido_en = ? WHERE nombre = ?').run(p, n);
      else avisos.push(`Ingrediente "${n}": "Incluido en ${padre}" no existe`);
    }
    cuenta.ingredientes = db.prepare('SELECT COUNT(*) n FROM ingrediente').get().n;

    // Recetas y sus ingredientes
    const insRe = db.prepare('INSERT INTO receta (nombre, tipos, proteina, raciones, tiempo, etiquetas, notas, excluida) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const exL = excluir.map((x) => x.toLowerCase());
    for (const f of tabla(libro, 'Recetas')) {
      const n = txt(f[0]);
      if (!n) continue;
      insRe.run(n, txt(f[1]) || null, txt(f[2]) || null, num(f[3]), num(f[4]), txt(f[5]) || null, txt(f[6]) || null, exL.includes(n.toLowerCase()) ? 1 : 0);
    }
    const idRec = (n) => (n ? (db.prepare('SELECT id FROM receta WHERE nombre = ?').get(n) || {}).id : null);
    const insRI = db.prepare('INSERT INTO receta_ing (receta, ingrediente, cantidad) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET cantidad = cantidad + excluded.cantidad');
    let ri = 0;
    for (const f of tabla(libro, 'RecetaIngredientes')) {
      const r = idRec(txt(f[0])), i = idIng(txt(f[1])), c = num(f[2]);
      if (!r || !i || c == null) { avisos.push(`Línea de receta "${txt(f[0])}" → "${txt(f[1])}" no cuadra y se ha saltado`); continue; }
      insRI.run(r, i, c);
      ri++;
    }
    cuenta.recetas = db.prepare('SELECT COUNT(*) n FROM receta').get().n;
    cuenta.lineas_receta = ri;

    // Menú
    const insPl = db.prepare('INSERT OR REPLACE INTO plan (semana, dia, comida, receta, guarnicion, raciones, nota, comen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    let pl = 0;
    for (const f of tabla(libro, 'Plan')) {
      const semana = txt(f[0]).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(semana)) continue;
      const r = idRec(txt(f[3])), g = idRec(txt(f[7]));
      if (txt(f[3]) && !r) avisos.push(`Menú ${semana} ${txt(f[1])} ${txt(f[2])}: la receta "${txt(f[3])}" no existe`);
      insPl.run(semana, txt(f[1]), txt(f[2]), r || null, g || null, num(f[4]), txt(f[5]) || null, txt(f[6]) || null);
      pl++;
    }
    cuenta.menu = pl;

    // Extras de la compra
    const insX = db.prepare('INSERT OR IGNORE INTO extra (id, semana, nombre, cantidad, precio, cat, por, creado) VALUES (?, ?, ?, 1, ?, ?, ?, ?)');
    const insM = db.prepare('INSERT OR REPLACE INTO marca (semana, clave, estado, por, cuando) VALUES (?, ?, ?, ?, ?)');
    let nx = 0;
    for (const f of tabla(libro, 'Extras')) {
      const id = txt(f[0]) || Math.random().toString(16).slice(2, 10), semana = txt(f[1]).slice(0, 10);
      if (!txt(f[2]) || !semana) continue;
      insX.run(id, semana, txt(f[2]), num(f[4]), txt(f[3]) || null, txt(f[6]) || null, null);
      const est = ESTADOS[txt(f[5]).toLowerCase()];
      if (est) insM.run(semana, 'x:' + id, est, txt(f[6]) || null, null);
      nx++;
    }
    cuenta.extras = nx;

    // Marcas de la compra: se guardan por ingrediente y pasan a su producto al enlazar (pasarMarcas)
    let nm = 0;
    for (const f of tabla(libro, 'Compra')) {
      const semana = txt(f[0]).slice(0, 10), est = ESTADOS[txt(f[2]).toLowerCase()];
      const i = idIng(txt(f[1]));
      if (!est || !i) continue;
      insM.run(semana, 'i:' + i, est, txt(f[3]) || null, txt(f[4]) || null);
      nm++;
    }
    cuenta.marcas = nm;

    ponerMeta(db, 'importado', new Date().toISOString());
    registrar(db, 'importacion', cuenta, por);
  });
  return { cuenta, avisos };
}

/** Pasa las marcas guardadas por ingrediente (i:) al producto enlazado (p:). */
export function pasarMarcas(db) {
  return transaccion(db, () => {
    const filas = db.prepare("SELECT m.*, i.producto, i.nombre FROM marca m JOIN ingrediente i ON 'i:' || i.id = m.clave").all();
    const perdidas = [];
    for (const m of filas) {
      if (m.producto) {
        db.prepare('INSERT OR REPLACE INTO marca (semana, clave, estado, cantidad, precio, por, cuando) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(m.semana, 'p:' + m.producto, m.estado, m.cantidad, m.precio, m.por, m.cuando);
      } else perdidas.push(m.nombre);
      db.prepare('DELETE FROM marca WHERE semana = ? AND clave = ?').run(m.semana, m.clave);
    }
    return { pasadas: filas.length - perdidas.length, perdidas };
  });
}


/**
 * Lo que no está en la web de Mercadona (pez espada, nectarina en invierno, Fage...) pasa a ser
 * un producto "de tienda" con el precio estimado que tenía la hoja; se puede cambiar o enlazar después.
 */
export function crearProductosTienda(db) {
  return transaccion(db, () => {
    const sin = db.prepare("SELECT * FROM ingrediente WHERE producto IS NULL AND incluido_en IS NULL").all();
    const hoy = new Date().toISOString().slice(0, 10);
    const creados = [];
    for (const i of sin) {
      const id = 't' + i.id;
      const env = i.envase_est > 0 ? i.envase_est : (i.unidad === 'ud' ? 1 : 1000);
      const tam = i.unidad === 'ud' ? env : env / 1000, fmt = i.unidad === 'g' ? 'kg' : i.unidad === 'ml' ? 'l' : 'ud';
      db.prepare(`INSERT OR REPLACE INTO producto (id, nombre, envase, precio, tam, tam_formato, precio_ref, ref_formato, cat0, origen, activo, alta, orden)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'tienda', 1, ?, ?)`)
        .run(id, i.nombre, 'En tienda', i.precio_est, tam, fmt, i.precio_est != null ? i.precio_est / tam : null, fmt, seccionACat(i.seccion), hoy, 1e6 + i.id);
      db.prepare("UPDATE ingrediente SET producto = ?, por_envase = ?, enlace = 'tienda' WHERE id = ?").run(id, env, i.id);
      creados.push(i.nombre);
    }
    return creados;
  });
}
const CAT = { 'Frutería y verdura': 'Fruta y verdura', 'Panadería': 'Panadería y pastelería', 'Carnicería': 'Carne', 'Pescadería': 'Marisco y pescado',
  'Charcutería y quesos': 'Charcutería y quesos', 'Lácteos y huevos': 'Postres y yogures', 'Congelados': 'Congelados', 'Despensa': 'Arroz, legumbres y pasta', 'Salsas y especias': 'Aceite, especias y salsas' };
const seccionACat = (s) => CAT[s] || 'Otros';

/** Pasos después de importar: enlazar con Mercadona, crear productos de tienda y pasar las marcas. */
export function completarImportacion(db) {
  const enlaces = enlazarTodo(db);
  const tienda = crearProductosTienda(db);
  const marcas = pasarMarcas(db);
  return { enlaces, tienda, marcas };
}
