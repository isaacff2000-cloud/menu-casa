// Cambios que mandan los móviles. Cada operación lleva un id propio: si llega dos veces, se aplica una.
import { randomUUID } from 'node:crypto';
import { transaccion, registrar, ahora } from './db.js';
import { DIAS } from './nucleo.js';

const ESTADOS_MARCA = new Set(['carro', 'no_habia', 'en_casa', 'falta']);
const SEMANA = /^\d{4}-\d{2}-\d{2}$/;

class ErrorOp extends Error {}
const exigir = (cond, msg) => { if (!cond) throw new ErrorOp(msg); };
const recetaId = (db, v) => {
  if (v === null || v === undefined || v === '') return null;
  const f = db.prepare('SELECT id FROM receta WHERE id = ?').get(Number(v));
  exigir(f, `La receta ${v} no existe`);
  return f.id;
};
const comida = (db, c) => {
  const v = (db.prepare("SELECT valor FROM config WHERE clave = 'comidas'").get() || {}).valor;
  const comidas = v ? v.split(',').map((x) => x.trim()) : ['Desayuno', 'Almuerzo', 'Cena'];
  exigir(comidas.includes(c), `Comida desconocida: ${c}`);
  return c;
};

export const OPS = {
  marcar(db, o) {
    exigir(SEMANA.test(o.semana) && /^[px]:.+/.test(o.clave || ''), 'Marca mal formada');
    if (!o.estado) { db.prepare('DELETE FROM marca WHERE semana = ? AND clave = ?').run(o.semana, o.clave); return; }
    exigir(ESTADOS_MARCA.has(o.estado), `Estado desconocido: ${o.estado}`);
    db.prepare(`INSERT INTO marca (semana, clave, estado, cantidad, precio, por, cuando) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(semana, clave) DO UPDATE SET estado = excluded.estado, cantidad = excluded.cantidad, precio = excluded.precio, por = excluded.por, cuando = excluded.cuando`)
      .run(o.semana, o.clave, o.estado, o.cantidad ?? null, o.precio ?? null, o.por, ahora());
  },
  'plan.poner'(db, o) {
    exigir(SEMANA.test(o.semana) && DIAS.includes(o.dia), 'Hueco mal formado');
    comida(db, o.comida);
    const antes = db.prepare('SELECT * FROM plan WHERE semana = ? AND dia = ? AND comida = ?').get(o.semana, o.dia, o.comida) || {};
    const v = (k) => (k in o ? o[k] : antes[k] ?? null);
    db.prepare(`INSERT OR REPLACE INTO plan (semana, dia, comida, receta, guarnicion, raciones, nota, comen, hecho) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(o.semana, o.dia, o.comida, recetaId(db, v('receta')), recetaId(db, v('guarnicion')), v('raciones') === '' ? null : v('raciones'),
        v('nota') || null, Array.isArray(v('comen')) ? v('comen').join(', ') : v('comen') || null, v('hecho'));
  },
  'plan.quitar'(db, o) {
    db.prepare('DELETE FROM plan WHERE semana = ? AND dia = ? AND comida = ?').run(o.semana, o.dia, o.comida);
  },
  'extra.anadir'(db, o) {
    exigir(SEMANA.test(o.semana) && String(o.nombre || '').trim(), 'Falta el nombre o la semana');
    if (o.producto) exigir(db.prepare('SELECT 1 FROM producto WHERE id = ?').get(o.producto), 'Ese producto no existe');
    db.prepare('INSERT INTO extra (id, semana, producto, nombre, cantidad, precio, cat, por, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(o.idExtra || randomUUID().slice(0, 8), o.semana, o.producto || null, String(o.nombre).trim(), Number(o.cantidad) || 1, o.precio ?? null, o.cat || null, o.por, ahora());
  },
  'extra.cantidad'(db, o) {
    const n = Number(o.cantidad);
    exigir(Number.isFinite(n), 'Cantidad mal formada');
    if (n <= 0) return OPS['extra.quitar'](db, o);
    db.prepare('UPDATE extra SET cantidad = ? WHERE id = ?').run(n, o.idExtra);
    return undefined;
  },
  'extra.quitar'(db, o) {
    db.prepare('DELETE FROM extra WHERE id = ?').run(o.idExtra);
    db.prepare("DELETE FROM marca WHERE clave = ?").run('x:' + o.idExtra);
  },
  'ingrediente.enlazar'(db, o) {
    const i = db.prepare('SELECT * FROM ingrediente WHERE id = ?').get(o.ingrediente);
    exigir(i, 'Ese ingrediente no existe');
    exigir(db.prepare('SELECT 1 FROM producto WHERE id = ?').get(o.producto), 'Ese producto no existe');
    exigir(Number(o.por_envase) > 0, 'Falta cuánto trae un envase');
    db.prepare("UPDATE ingrediente SET producto = ?, por_envase = ?, enlace = 'revisado' WHERE id = ?").run(o.producto, Number(o.por_envase), i.id);
  },
  'habitual.poner'(db, o) {
    exigir(db.prepare('SELECT 1 FROM producto WHERE id = ?').get(o.producto), 'Ese producto no existe');
    db.prepare(`INSERT INTO habitual (producto, cada, cantidad, activo) VALUES (?, ?, ?, 1)
      ON CONFLICT(producto) DO UPDATE SET cada = excluded.cada, cantidad = excluded.cantidad, activo = 1`).run(o.producto, o.cada ?? null, Number(o.cantidad) || 1);
  },
  'receta.guardar'(db, o) {
    const r = o.receta || {};
    const nombre = String(r.nombre || '').trim();
    exigir(nombre, 'La receta necesita un nombre');
    const otra = db.prepare('SELECT id FROM receta WHERE nombre = ? AND id IS NOT ?').get(nombre, r.id ?? null);
    exigir(!otra, `Ya hay una receta llamada "${nombre}"`);
    const tipos = Array.isArray(r.tipos) ? r.tipos.join(', ') : r.tipos || null;
    let id = r.id;
    if (id) {
      exigir(db.prepare('SELECT 1 FROM receta WHERE id = ?').get(id), 'Esa receta no existe');
      db.prepare('UPDATE receta SET nombre = ?, tipos = ?, proteina = ?, raciones = ?, tiempo = ?, etiquetas = ?, notas = ?, excluida = ? WHERE id = ?')
        .run(nombre, tipos, r.proteina || null, r.raciones || null, r.tiempo || null, r.etiquetas || null, r.notas || null, r.excluida ? 1 : 0, id);
    } else {
      id = Number(db.prepare('INSERT INTO receta (id, nombre, tipos, proteina, raciones, tiempo, etiquetas, notas, excluida) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(o.idNuevo ?? null, nombre, tipos, r.proteina || null, r.raciones || null, r.tiempo || null, r.etiquetas || null, r.notas || null, r.excluida ? 1 : 0).lastInsertRowid);
    }
    if (Array.isArray(r.ingredientes)) {
      db.prepare('DELETE FROM receta_ing WHERE receta = ?').run(id);
      const ins = db.prepare('INSERT INTO receta_ing (receta, ingrediente, cantidad) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET cantidad = excluded.cantidad');
      for (const l of r.ingredientes) {
        exigir(db.prepare('SELECT 1 FROM ingrediente WHERE id = ?').get(l.ing), `El ingrediente ${l.ing} no existe`);
        exigir(Number(l.cant) > 0, 'Cada ingrediente necesita una cantidad mayor que 0');
        ins.run(id, l.ing, Number(l.cant));
      }
    }
  },
  'receta.borrar'(db, o) {
    const usada = db.prepare('SELECT COUNT(*) n FROM plan WHERE receta = ? OR guarnicion = ?').get(o.receta, o.receta).n;
    exigir(!usada, 'Esa receta está en algún menú: quítala de ahí antes de borrarla');
    db.prepare('DELETE FROM receta WHERE id = ?').run(o.receta);
  },
  'ingrediente.guardar'(db, o) {
    const i = o.ingrediente || {};
    const nombre = String(i.nombre || '').trim();
    exigir(nombre, 'El ingrediente necesita un nombre');
    exigir(['g', 'ml', 'ud'].includes(i.unidad), 'La unidad tiene que ser g, ml o ud');
    if (i.producto) exigir(db.prepare('SELECT 1 FROM producto WHERE id = ?').get(i.producto), 'Ese producto no existe');
    const otro = db.prepare('SELECT id FROM ingrediente WHERE nombre = ? AND id IS NOT ?').get(nombre, i.id ?? null);
    exigir(!otro, `Ya hay un ingrediente llamado "${nombre}"`);
    const vals = [nombre, i.unidad, i.producto || null, Number(i.por_envase) || null, i.producto ? 'revisado' : 'sin', i.basico ? 1 : 0,
      Number(i.fijo) || null, i.incluido_en || null, Number(i.dura_dias) || null, i.notas || null];
    if (i.id) {
      exigir(db.prepare('SELECT 1 FROM ingrediente WHERE id = ?').get(i.id), 'Ese ingrediente no existe');
      db.prepare('UPDATE ingrediente SET nombre = ?, unidad = ?, producto = ?, por_envase = ?, enlace = ?, basico = ?, fijo = ?, incluido_en = ?, dura_dias = ?, notas = ? WHERE id = ?').run(...vals, i.id);
    } else {
      db.prepare('INSERT INTO ingrediente (nombre, unidad, producto, por_envase, enlace, basico, fijo, incluido_en, dura_dias, notas, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...vals, o.idNuevo ?? null);
    }
  },
  'persona.guardar'(db, o) {
    exigir(String(o.nombre || '').trim(), 'Falta el nombre');
    db.prepare('UPDATE persona SET racion = ?, login = ?, notas = ? WHERE nombre = ?').run(Number(o.racion) || 1, o.login || null, o.notas || null, o.nombre);
  },
  'rutina.poner'(db, o) {
    exigir(DIAS.includes(o.dia), 'Día desconocido');
    comida(db, o.comida);
    db.prepare('INSERT OR REPLACE INTO rutina (dia, comida, comen) VALUES (?, ?, ?)').run(o.dia, o.comida, Array.isArray(o.comen) ? o.comen.join(', ') : o.comen || 'Nadie');
  },
  'config.poner'(db, o) {
    exigir(/^[a-z_]+$|^regla:.+$/.test(o.clave || ''), 'Clave de configuración no válida');
    if (o.valor === null) db.prepare('DELETE FROM config WHERE clave = ?').run(o.clave);
    else db.prepare('INSERT INTO config (clave, valor, nota) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, nota = COALESCE(excluded.nota, config.nota)')
      .run(o.clave, String(o.valor), o.nota ?? null);
  },
  'habitual.quitar'(db, o) { db.prepare('UPDATE habitual SET activo = 0 WHERE producto = ?').run(o.producto); },
  'habitual.acabado'(db, o) { db.prepare('UPDATE habitual SET acabado = 1 WHERE producto = ?').run(o.producto); },
};

/** Aplica una lista de operaciones. Devuelve por cada una { id, ok, error? }. */
export function aplicar(db, ops, por) {
  const res = [];
  for (const o of ops) {
    const id = String(o.id || randomUUID());
    if (db.prepare('SELECT 1 FROM op WHERE id = ?').get(id)) { res.push({ id, ok: true, repetida: true }); continue; }
    const fn = OPS[o.tipo];
    if (!fn) { res.push({ id, ok: false, error: `Operación desconocida: ${o.tipo}` }); continue; }
    try {
      transaccion(db, () => {
        fn(db, { ...o, por });
        const { id: _i, productoDatos: _p, ...datos } = o;
        const seq = registrar(db, o.tipo, datos, por);
        db.prepare('INSERT INTO op (id, seq, ts) VALUES (?, ?, ?)').run(id, seq, ahora());
      });
      res.push({ id, ok: true });
    } catch (e) {
      res.push({ id, ok: false, error: e instanceof ErrorOp ? e.message : 'Error interno: ' + e.message });
    }
  }
  return res;
}
