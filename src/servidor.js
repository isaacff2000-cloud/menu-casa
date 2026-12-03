// Servidor HTTP: API, avisos en directo (SSE) y la app web. Escucha solo dentro del portátil;
// Tailscale lo publica con HTTPS para vuestros dispositivos y nada más.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';
import { avisos, ultimoSeq, leerMeta } from './db.js';
import { cargarEstado } from './estado.js';
import { aplicar } from './ops.js';
import { actualizarMercadona } from './mercadona.js';
import { fichas, normalizar, enlazarTodo } from './enlazar.js';
import * as N from './nucleo.js';

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const MAX_CUERPO = 1_000_000;

function json(res, codigo, datos, cabeceras = {}) {
  const cuerpo = JSON.stringify(datos);
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cabeceras });
  res.end(cuerpo);
}
async function leerCuerpo(req) {
  let n = 0;
  const trozos = [];
  for await (const t of req) { n += t.length; if (n > MAX_CUERPO) throw Object.assign(new Error('Petición demasiado grande'), { codigo: 413 }); trozos.push(t); }
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('JSON no válido'), { codigo: 400 }); }
}

/** Quién hace la petición: Tailscale Serve añade la cuenta del dispositivo. */
function quien(db, req) {
  const login = req.headers['tailscale-user-login'];
  if (login) {
    const p = db.prepare('SELECT nombre FROM persona WHERE lower(login) = lower(?)').get(String(login));
    return p ? p.nombre : String(login);
  }
  return req.headers['x-quien'] ? String(req.headers['x-quien']).slice(0, 40) : null;
}

export function crearServidor({ db, carpetaWeb, version = 'dev', log = console.log, fetchFn = fetch }) {
  const clientes = new Set();
  avisos.on('cambio', (ev) => {
    const msg = `id: ${ev.seq}\nevent: cambio\ndata: ${JSON.stringify({ seq: ev.seq, tipo: ev.tipo, por: ev.por })}\n\n`;
    for (const c of clientes) c.write(msg);
  });
  const latido = setInterval(() => { for (const c of clientes) c.write(': latido\n\n'); }, 25_000);
  latido.unref();

  let catalogo = null; // índice de búsqueda, se rehace cuando cambia el catálogo
  avisos.on('cambio', (ev) => { if (ev.tipo === 'catalogo') catalogo = null; });
  const buscar = (q, limite) => {
    if (!catalogo) catalogo = db.prepare('SELECT * FROM producto WHERE activo = 1').all().map((p) => ({ p, f: fichas(p.nombre), n: normalizar(p.nombre) }));
    const qf = fichas(q);
    if (!qf.length) return [];
    const out = [];
    for (const x of catalogo) {
      let ok = 0;
      for (const w of qf) if (x.f.some((f) => f.startsWith(w))) ok++;
      if (ok === qf.length) out.push({ ...x.p, _p: (x.n.startsWith(normalizar(q)) ? 2 : 0) + (x.f[0] && x.f[0].startsWith(qf[0]) ? 1 : 0) - x.f.length / 20 });
    }
    return out.sort((a, b) => b._p - a._p).slice(0, limite).map(({ _p, ...p }) => p);
  };

  let mercadonaEnMarcha = null;

  const rutas = {
    'GET /api/salud': () => ({ ok: true, version, seq: ultimoSeq(db), importado: leerMeta(db, 'importado'), mercadona: leerMeta(db, 'mercadona_ultima') }),
    'GET /api/estado': (req, res) => {
      const seq = ultimoSeq(db);
      if (req.headers['if-none-match'] === `"${seq}"`) { res.writeHead(304); res.end(); return undefined; }
      json(res, 200, { ...cargarEstado(db), yo: quien(db, req) }, { ETag: `"${seq}"` });
      return undefined;
    },
    'GET /api/lista': (req, res, url) => {
      const semana = url.searchParams.get('semana') || N.inicioSemana(new Date());
      const e = cargarEstado(db);
      const l = N.lista(e, semana);
      return { ...l, productos: Object.fromEntries(l.lineas.map((x) => [x.producto, e.productos[x.producto]])) };
    },
    'GET /api/catalogo': (req, res, url) => {
      const limite = Math.min(300, Number(url.searchParams.get('limite')) || 30);
      const cat0 = url.searchParams.get('cat0');
      if (cat0) {
        // Una sección del catálogo, en el orden de la web de Mercadona
        const cat1 = url.searchParams.get('cat1');
        return db.prepare(`SELECT * FROM producto WHERE activo = 1 AND cat0 = ? AND (? IS NULL OR cat1 = ?)
          ORDER BY orden IS NULL, orden, nombre LIMIT ?`).all(cat0, cat1, cat1, limite);
      }
      return buscar(url.searchParams.get('q') || '', Math.min(100, limite));
    },
    'GET /api/catalogo/secciones': () => {
      const filas = db.prepare(`SELECT cat0, cat1, COUNT(*) AS n, MIN(orden) AS o FROM producto
        WHERE activo = 1 AND cat0 IS NOT NULL GROUP BY cat0, cat1 ORDER BY o IS NULL, o, cat0, cat1`).all();
      const secciones = [];
      for (const f of filas) {
        let s = secciones.find((x) => x.nombre === f.cat0);
        if (!s) secciones.push(s = { nombre: f.cat0, n: 0, sub: [] });
        s.n += f.n;
        if (f.cat1) s.sub.push({ nombre: f.cat1, n: f.n });
      }
      return secciones;
    },
    'POST /api/ops': async (req) => {
      const cuerpo = await leerCuerpo(req);
      const ops = Array.isArray(cuerpo.ops) ? cuerpo.ops : [];
      if (ops.length > 500) throw Object.assign(new Error('Demasiadas operaciones'), { codigo: 413 });
      return { resultados: aplicar(db, ops, quien(db, req)), seq: ultimoSeq(db) };
    },
    'POST /api/mercadona': async () => {
      if (!mercadonaEnMarcha) {
        mercadonaEnMarcha = actualizarMercadona(db, { fetchFn, log }).then((r) => { enlazarTodo(db); return r; }).finally(() => { mercadonaEnMarcha = null; });
      }
      const r = await mercadonaEnMarcha;
      return { productos: r.productos, nuevos: r.nuevos, cambios: r.cambios.length, desaparecidos: r.desaparecidos };
    },
    'GET /api/eventos': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 3000\nevent: hola\ndata: ${JSON.stringify({ seq: ultimoSeq(db) })}\n\n`);
      clientes.add(res);
      req.on('close', () => clientes.delete(res));
      return undefined;
    },
  };

  const COMPARTIDOS = { '/nucleo.js': new URL('./nucleo.js', import.meta.url) };
  async function estatico(req, res, ruta) {
    if (COMPARTIDOS[ruta]) {
      res.writeHead(200, { 'Content-Type': TIPOS['.js'], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(await readFile(COMPARTIDOS[ruta]));
      return;
    }
    let rel;
    try { rel = decodeURIComponent(ruta); } catch { res.writeHead(400); res.end(); return; }
    if (rel.endsWith('/')) rel += 'index.html';
    const fichero = normalize(join(carpetaWeb, rel));
    if (!fichero.startsWith(normalize(carpetaWeb))) { res.writeHead(403); res.end(); return; }
    let f = fichero;
    try { if (!(await stat(f)).isFile()) throw new Error(); } catch { f = join(carpetaWeb, 'index.html'); }
    try {
      const datos = await readFile(f);
      const sinCache = /(\.html|\.js|\.css|\.webmanifest)$/.test(f);
      res.writeHead(200, { 'Content-Type': TIPOS[extname(f)] || 'application/octet-stream', 'Cache-Control': sinCache ? 'no-cache' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(req.method === 'HEAD' ? undefined : datos);
    } catch { res.writeHead(404); res.end('No encontrado'); }
  }

  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const ruta = rutas[`${req.method} ${url.pathname}`];
    try {
      if (ruta) {
        const r = await ruta(req, res, url);
        if (r !== undefined) json(res, 200, r);
      } else if (url.pathname.startsWith('/api/')) json(res, 404, { error: 'No existe' });
      else if (req.method === 'GET' || req.method === 'HEAD') await estatico(req, res, url.pathname);
      else json(res, 405, { error: 'Método no permitido' });
    } catch (e) {
      log(`Error en ${req.method} ${url.pathname}: ${e.message}`);
      if (!res.headersSent) json(res, e.codigo || 500, { error: e.message });
      else res.end();
    }
  });
  servidor.on('close', () => { clearInterval(latido); for (const c of clientes) c.end(); });
  return servidor;
}
