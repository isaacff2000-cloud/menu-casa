#!/usr/bin/env node
// Uso: node src/cli.js <orden>
//   servir                      arranca la app (puerto 8787)
//   importar <hoja.xlsx>        importa la hoja de Google descargada como .xlsx (solo sobre una base vacía)
//   mercadona [catalogo.json]   actualiza el catálogo ahora (o desde un archivo descargado)
//   enlazar                     vuelve a buscar producto para los ingredientes sin revisar
//   copia                       hace una copia de seguridad ahora
//   restaurar <copia.db>        sustituye los datos por una copia (con el servicio parado)
//   resumen                     cuenta lo que hay en la base de datos
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrir } from './db.js';
import { leerXlsx } from './xlsx.js';
import { importarLibro, completarImportacion } from './importar.js';
import { actualizarMercadona } from './mercadona.js';
import { enlazarTodo } from './enlazar.js';
import { crearServidor } from './servidor.js';
import { programar, copiaLocal, restaurarCopia } from './tareas.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = process.env.MENU_DATOS || join(RAIZ, 'datos');
const RUTA_DB = join(DATOS, 'menu.db');
const COPIAS = join(DATOS, 'copias');
const VERSION = process.env.MENU_VERSION || JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version;
const log = (...a) => console.log(new Date().toISOString(), ...a);

const [orden, arg] = process.argv.slice(2);
// «restaurar» no abre la base: la va a sustituir
const db = orden === 'restaurar' ? null : abrir(RUTA_DB);

const ordenes = {
  async servir() {
    const puerto = Number(process.env.PUERTO || 8787);
    const host = process.env.HOST || '127.0.0.1';
    const s = crearServidor({ db, carpetaWeb: join(RAIZ, 'web'), version: VERSION, log });
    programar({ db, log, carpetaCopias: COPIAS });
    s.listen(puerto, host, () => log(`Menú semanal ${VERSION} en http://${host}:${puerto}`));
    const salir = () => { log('Parando…'); s.close(); db.close(); process.exit(0); };
    process.on('SIGTERM', salir);
    process.on('SIGINT', salir);
  },
  async importar() {
    if (!arg) throw new Error('Falta la ruta del .xlsx');
    const { cuenta, avisos } = importarLibro(db, leerXlsx(readFileSync(arg)));
    log('Importado:', JSON.stringify(cuenta));
    try { await actualizarMercadona(db, { log }); } catch (e) { log('Mercadona no responde ahora; se usa el catálogo de la hoja:', e.message); }
    const r = completarImportacion(db);
    log('Enlaces con Mercadona:', JSON.stringify(r.enlaces));
    if (r.tienda.length) log('Productos "de tienda" (no están en la web):', r.tienda.join(', '));
    for (const a of [...avisos, ...r.marcas.perdidas.map((n) => `Marca de compra perdida: ${n}`)]) log('Aviso:', a);
  },
  async mercadona() {
    const crudo = arg ? JSON.parse(readFileSync(arg, 'utf8')) : null;
    await actualizarMercadona(db, { crudo, log });
    log('Enlaces:', JSON.stringify(enlazarTodo(db)));
  },
  async enlazar() { log(JSON.stringify(enlazarTodo(db, { soloSinEnlace: arg === '--solo-sin' }))); },
  async copia() { log('Copia:', copiaLocal(db, COPIAS)); },
  async restaurar() {
    const { recetas, aparte } = restaurarCopia(arg, RUTA_DB);
    if (aparte) log('Los datos que había se guardan en', aparte);
    log(`Restaurada la copia (${recetas} recetas). Arranca de nuevo el servicio.`);
  },
  async resumen() {
    for (const t of ['producto', 'ingrediente', 'receta', 'receta_ing', 'plan', 'extra', 'marca', 'habitual', 'despensa', 'cambio']) {
      log(t.padEnd(12), db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n);
    }
    log('enlaces', JSON.stringify(db.prepare('SELECT enlace, COUNT(*) n FROM ingrediente GROUP BY enlace').all()));
  },
};

const fn = ordenes[orden];
if (!fn) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(orden ? 1 : 0); }
fn().then(() => { if (orden !== 'servir') db?.close(); }).catch((e) => { console.error('Error:', e.message); process.exit(1); });
