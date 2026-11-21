import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { VERSIONES } from './esquema.js';

export const avisos = new EventEmitter(); // 'cambio' → { seq, tipo, por, datos }
avisos.setMaxListeners(100);

export function abrir(ruta) {
  if (ruta !== ':memory:') mkdirSync(dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrar(db);
  return db;
}

function migrar(db) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor TEXT)');
  const v = Number(leerMeta(db, 'version') || 0);
  for (let i = v; i < VERSIONES.length; i++) {
    transaccion(db, () => {
      db.exec(VERSIONES[i].replace('CREATE TABLE meta (clave TEXT PRIMARY KEY, valor TEXT);', ''));
      ponerMeta(db, 'version', String(i + 1));
    });
  }
}

export function leerMeta(db, clave) {
  const f = db.prepare('SELECT valor FROM meta WHERE clave = ?').get(clave);
  return f ? f.valor : null;
}
export function ponerMeta(db, clave, valor) {
  db.prepare('INSERT INTO meta (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor').run(clave, valor == null ? null : String(valor));
}

let profundidad = 0;
/** Ejecuta fn dentro de una transacción (anidable: solo la exterior confirma). */
export function transaccion(db, fn) {
  if (profundidad > 0) return fn();
  profundidad++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    profundidad--;
  }
}

export function ahora() { return new Date().toISOString(); }

/** Apunta un cambio (para sincronizar los móviles y para los avisos) y lo anuncia. */
export function registrar(db, tipo, datos, por) {
  const ts = ahora();
  const r = db.prepare('INSERT INTO cambio (ts, por, tipo, datos) VALUES (?, ?, ?, ?)').run(ts, por || null, tipo, datos == null ? null : JSON.stringify(datos));
  const ev = { seq: Number(r.lastInsertRowid), ts, tipo, por: por || null, datos };
  setImmediate(() => avisos.emit('cambio', ev));
  return ev.seq;
}

export function ultimoSeq(db) {
  const f = db.prepare('SELECT MAX(seq) AS s FROM cambio').get();
  return Number(f.s || 0);
}
