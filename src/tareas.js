// Tareas automáticas: catálogo de Mercadona cada mañana y copia de seguridad cada noche.
// Si el portátil estaba apagado a esa hora, la tarea se hace en cuanto arranca.
import { readdirSync, unlinkSync, mkdirSync, existsSync, copyFileSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { leerMeta, ponerMeta, registrar } from './db.js';
import { actualizarMercadona } from './mercadona.js';
import { enlazarTodo } from './enlazar.js';

export const ZONA = 'Europe/Madrid';
export function horaLocal(d = new Date()) {
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const [fecha, hm] = f.split(' ');
  const [h, m] = hm.split(':').map(Number);
  return { fecha, h, m, minutos: h * 60 + m };
}

/** Copia consistente de la base de datos (VACUUM INTO); guarda las últimas `dias`. */
export function copiaLocal(db, carpeta, { dias = 30, fecha = horaLocal().fecha } = {}) {
  mkdirSync(carpeta, { recursive: true });
  const destino = join(carpeta, `menu-${fecha}.db`);
  try { unlinkSync(destino); } catch { /* no existía */ }
  db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`);
  const copias = readdirSync(carpeta).filter((f) => /^menu-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const f of copias.slice(0, Math.max(0, copias.length - dias))) unlinkSync(join(carpeta, f));
  return destino;
}

/** Sustituye la base por una copia (con el servicio parado). Lo que había se aparta, no se borra. */
export function restaurarCopia(origen, rutaDb) {
  if (!origen || !existsSync(origen)) throw new Error('Indica la copia a restaurar (archivo .db)');
  if (resolve(origen) === resolve(rutaDb)) throw new Error('Esa es la base en uso, no una copia');
  // Se comprueba la copia antes de tocar nada
  const prueba = new DatabaseSync(origen, { readOnly: true });
  let recetas;
  try {
    const estado = prueba.prepare('PRAGMA integrity_check').get().integrity_check;
    if (estado !== 'ok') throw new Error('La copia está dañada: ' + estado);
    recetas = prueba.prepare('SELECT COUNT(*) AS n FROM receta').get().n;
  } finally { prueba.close(); }
  let aparte = null;
  if (existsSync(rutaDb)) {
    aparte = `${rutaDb}.antes-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    // El -wal puede tener cambios aún sin volcar: se aparta con su base
    for (const x of ['', '-wal', '-shm']) if (existsSync(rutaDb + x)) renameSync(rutaDb + x, aparte + x);
  }
  copyFileSync(origen, rutaDb);
  return { recetas, aparte };
}

const TAREAS = [
  { nombre: 'mercadona', hora: 6 * 60, fn: async (ctx) => { const r = await actualizarMercadona(ctx.db, { log: ctx.log }); enlazarTodo(ctx.db); return r; } },
  { nombre: 'copia', hora: 3 * 60 + 30, fn: (ctx) => ({ archivo: copiaLocal(ctx.db, ctx.carpetaCopias) }) },
];

export function programar(ctx, { cadaMs = 60_000 } = {}) {
  const enMarcha = new Set();
  const revisar = async () => {
    const t = horaLocal();
    for (const tarea of ctx.tareas || TAREAS) {
      const ultima = leerMeta(ctx.db, 'tarea_' + tarea.nombre);
      if (ultima === t.fecha || t.minutos < tarea.hora || enMarcha.has(tarea.nombre)) continue;
      const err = JSON.parse(leerMeta(ctx.db, 'tarea_' + tarea.nombre + '_error') || 'null');
      if (err && Date.now() - Date.parse(err.cuando) < 60 * 60_000) continue; // tras un fallo, reintenta cada hora
      enMarcha.add(tarea.nombre);
      try {
        const r = await tarea.fn(ctx);
        ponerMeta(ctx.db, 'tarea_' + tarea.nombre, t.fecha);
        ponerMeta(ctx.db, 'tarea_' + tarea.nombre + '_error', null);
        ctx.log(`Tarea ${tarea.nombre} hecha`, r && r.archivo ? r.archivo : '');
      } catch (e) {
        ctx.log(`Tarea ${tarea.nombre} falló: ${e.message}`);
        ponerMeta(ctx.db, 'tarea_' + tarea.nombre + '_error', JSON.stringify({ cuando: new Date().toISOString(), error: e.message }));
        registrar(ctx.db, 'aviso', { tarea: tarea.nombre, error: e.message }, 'sistema');
      } finally {
        enMarcha.delete(tarea.nombre);
      }
    }
  };
  const timer = setInterval(() => { revisar().catch((e) => ctx.log('Error en tareas: ' + e.message)); }, cadaMs);
  timer.unref();
  setTimeout(() => revisar().catch(() => {}), 5000).unref();
  return { parar: () => clearInterval(timer), revisar };
}
