// Estado completo que reciben los móviles (todo salvo el catálogo entero de Mercadona).
import { ultimoSeq, leerMeta } from './db.js';

const lista = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

export function cargarEstado(db) {
  const recetas = db.prepare('SELECT * FROM receta ORDER BY nombre COLLATE NOCASE').all().map((r) => ({ ...r, ingredientes: [] }));
  const porId = new Map(recetas.map((r) => [r.id, r]));
  for (const l of db.prepare('SELECT * FROM receta_ing').all()) {
    const r = porId.get(l.receta);
    if (r) r.ingredientes.push({ ing: l.ingrediente, cant: l.cantidad });
  }
  const ingredientes = db.prepare('SELECT * FROM ingrediente ORDER BY nombre COLLATE NOCASE').all()
    .map((i) => ({ ...i, candidatos: i.candidatos ? JSON.parse(i.candidatos) : [] }));
  const plan = db.prepare('SELECT * FROM plan ORDER BY semana').all().map((p) => ({ ...p }));
  const marcas = {};
  for (const m of db.prepare('SELECT * FROM marca').all()) (marcas[m.semana] || (marcas[m.semana] = {}))[m.clave] = { ...m };
  const extras = db.prepare('SELECT * FROM extra ORDER BY creado').all().map((x) => ({ ...x }));
  const habituales = db.prepare('SELECT * FROM habitual').all().map((h) => ({ ...h }));
  const config = {};
  const reglas = [];
  for (const c of db.prepare('SELECT * FROM config ORDER BY orden, clave').all()) {
    if (c.clave.startsWith('regla:')) reglas.push({ nombre: c.clave.slice(6), valor: c.valor, nota: c.nota });
    else config[c.clave] = c.valor;
  }
  config.comensales = Number(config.comensales) || 2;
  config.comidas = lista(config.comidas).length ? lista(config.comidas) : ['Desayuno', 'Almuerzo', 'Cena'];
  config.excluir = lista(config.excluir);

  // Productos que hacen falta en el móvil: los enlazados, extras, habituales y los candidatos a revisar
  const ids = new Set();
  for (const i of ingredientes) { if (i.producto) ids.add(i.producto); for (const c of i.candidatos) ids.add(c.id); }
  for (const x of extras) if (x.producto) ids.add(x.producto);
  for (const h of habituales) ids.add(h.producto);
  const productos = {};
  const sel = db.prepare('SELECT * FROM producto WHERE id = ?');
  for (const id of ids) { const p = sel.get(id); if (p) productos[id] = { ...p }; }

  return {
    seq: ultimoSeq(db),
    personas: db.prepare('SELECT * FROM persona ORDER BY id').all().map((p) => ({ ...p })),
    rutina: db.prepare('SELECT * FROM rutina').all().map((r) => ({ ...r })),
    config, reglas, recetas, ingredientes, productos, plan, marcas, extras, habituales,
    mercadona: { ultima: leerMeta(db, 'mercadona_ultima'), estado: JSON.parse(leerMeta(db, 'mercadona_estado') || 'null'), almacen: leerMeta(db, 'mercadona_almacen') },
  };
}
