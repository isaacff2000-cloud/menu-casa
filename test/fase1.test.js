import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { abrir, leerMeta } from '../src/db.js';
import { leerXlsx } from '../src/xlsx.js';
import { importarLibro, completarImportacion } from '../src/importar.js';
import { normalizar, guardarCatalogo, porEnvase, textoEnvase, actualizarMercadona } from '../src/mercadona.js';
import { candidatos, veredicto, fichas, enlazarTodo } from '../src/enlazar.js';
import { cargarEstado } from '../src/estado.js';
import { aplicar } from '../src/ops.js';
import { crearServidor } from '../src/servidor.js';
import { copiaLocal, programar, restaurarCopia } from '../src/tareas.js';
import * as N from '../src/nucleo.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const XLSX = readFileSync(join(AQUI, 'fixtures/hoja.xlsx'));
const CATALOGO = JSON.parse(readFileSync(join(AQUI, 'fixtures/catalogo.json'), 'utf8'));
const SEM = '2026-01-03';

function baseImportada() {
  const db = abrir(':memory:');
  const r = importarLibro(db, leerXlsx(XLSX));
  guardarCatalogo(db, normalizar(CATALOGO), '2026-01-02');
  const c = completarImportacion(db);
  return { db, ...r, completado: c };
}

test('lee el .xlsx con todas las pestañas', () => {
  const l = leerXlsx(XLSX);
  assert.ok(l.Plan && l.Ingredientes && l.Mercadona);
  assert.equal(l.Plan[1][3], 'Pollo asado');
  assert.equal(l.Ingredientes[7][7], true); // Sal: despensa
  assert.equal(l.Mercadona[1][4], 5.3);
});

test('importa la hoja y avisa de lo que no cuadra', () => {
  const { db, cuenta, avisos } = baseImportada();
  assert.equal(cuenta.ingredientes, 8);
  assert.equal(cuenta.recetas, 4);
  assert.equal(cuenta.lineas_receta, 6); // la del ingrediente fantasma se salta
  assert.ok(avisos.some((a) => a.includes('Ingrediente fantasma')));
  assert.ok(avisos.some((a) => a.includes('Plato fantasma')));
  assert.equal(db.prepare("SELECT excluida FROM receta WHERE nombre = 'Plato vetado'").get().excluida, 1);
  assert.equal(leerMeta(db, 'mercadona_almacen'), 'tst1');
  // Reglas: lo de Hipercor pasa a Mercadona y la config obsoleta desaparece
  const regla = db.prepare("SELECT * FROM config WHERE clave = 'regla:Pescado fresco'").get();
  assert.ok(!/hipercor/i.test(regla.nota));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM config WHERE clave LIKE '%upermercad%'").get().n, 0);
  // No se puede importar dos veces
  assert.throws(() => importarLibro(db, leerXlsx(XLSX)), /ya tiene datos/);
});

test('enlaza con Mercadona: previos, automáticos, de tienda e incluidos', () => {
  const { db, completado } = baseImportada();
  const ing = (n) => db.prepare('SELECT * FROM ingrediente WHERE nombre = ?').get(n);
  assert.equal(ing('Patata').enlace, 'previo');
  assert.equal(ing('Patata').producto, '901');
  assert.equal(ing('Patata').por_envase, 5000);
  assert.equal(ing('Cebolla').producto, '902');
  assert.equal(ing('Cebolla').por_envase, 1000);
  assert.equal(ing('Calabacín').producto, '903'); // verde mejor que blanco por precio parecido
  assert.equal(ing('Pez espada').enlace, 'tienda');
  const pez = db.prepare('SELECT * FROM producto WHERE id = ?').get(ing('Pez espada').producto);
  assert.equal(pez.origen, 'tienda');
  assert.equal(pez.precio, 28);
  assert.equal(ing('Muslos de pollo').incluido_en, ing('Pollo entero').id);
  assert.ok(completado.tienda.includes('Pez espada'));
  // Las marcas por ingrediente pasan al producto
  assert.equal(db.prepare("SELECT estado FROM marca WHERE semana = ? AND clave = 'p:901'").get(SEM).estado, 'en_casa');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM marca WHERE clave LIKE 'i:%'").get().n, 0);
  // Volver a enlazar respeta previos y de tienda
  enlazarTodo(db);
  assert.equal(ing('Pez espada').enlace, 'tienda');
  assert.equal(ing('Patata').producto, '901');
});

test('el buscador no confunde comida con limpieza y detecta dudas', () => {
  const prods = normalizar(CATALOGO);
  const c = candidatos({ nombre: 'Sal', seccion: 'Salsas y especias', unidad: 'g', envase_est: 1000, precio_est: 0.4 }, prods);
  assert.equal(c[0].nombre, 'Sal fina Hacendado');
  assert.equal(veredicto(c), 'dudoso'); // fina o gruesa: lo decidís vosotros
  assert.deepEqual(fichas('Limones y Calabacines'), ['limon', 'calabacin']);
  const lejia = candidatos({ nombre: 'Lejía', seccion: 'Frutería y verdura', unidad: 'ud' }, prods);
  assert.ok(!lejia.length || veredicto(lejia) !== 'auto'); // nunca se enlaza solo un producto de limpieza a comida
});

test('catálogo: historial de precios y productos que desaparecen', () => {
  const { db } = baseImportada();
  assert.equal(db.prepare("SELECT precio FROM producto WHERE id = '901'").get().precio, 5.5);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM precio_hist WHERE producto = '901'").get().n, 1);
  const sinPatatas = structuredClone(CATALOGO);
  sinPatatas.detail['101'].categories[0].products = sinPatatas.detail['101'].categories[0].products.filter((p) => p.id !== '901');
  sinPatatas.detail['601'].categories[0].products[0].price_instructions.unit_price = '1.99';
  const r = guardarCatalogo(db, normalizar(sinPatatas), '2026-01-09');
  assert.deepEqual(r.desaparecidos.map((d) => d.id), ['901']);
  assert.equal(r.cambios.length, 1);
  assert.equal(db.prepare("SELECT activo FROM producto WHERE id = '901'").get().activo, 0);
  assert.throws(() => guardarCatalogo(db, [], '2026-01-10'), /vacío/);
});

test('envases: cuánto trae cada producto', () => {
  const [patatas, , calabacin, , , , nata] = normalizar(CATALOGO);
  assert.equal(porEnvase(patatas, 'g'), 5000);
  assert.equal(porEnvase(calabacin, 'ud'), 1);
  assert.equal(porEnvase(calabacin, 'g'), 390);
  assert.equal(porEnvase(nata, 'ml'), 600);
  assert.equal(porEnvase(nata, 'ud'), 3);
  assert.equal(textoEnvase(nata), 'Pack-3 · 3 ud · 600 ml');
  assert.equal(textoEnvase(patatas), 'Malla · 5 kg');
  assert.equal(N.cantidad(0.4, 'g'), '0,4 g');
});

test('raciones, guarniciones y lista por producto', () => {
  const { db } = baseImportada();
  const e = cargarEstado(db);
  const ix = N.indices(e);
  const hueco = (dia, comida) => e.plan.find((p) => p.semana === SEM && p.dia === dia && p.comida === comida);
  const sab = hueco('Sábado', 'Almuerzo'), dom = hueco('Domingo', 'Almuerzo'), cena = hueco('Sábado', 'Cena');
  assert.equal(N.racionesHueco(e, sab, ix.rec.get(sab.receta)), 2);
  assert.equal(N.racionesHueco(e, dom, ix.rec.get(dom.receta)), 1); // solo Isaac
  assert.equal(N.racionesHueco(e, cena, ix.rec.get(cena.receta)), 3); // ración fija
  assert.equal(N.pideGuarnicion(e, sab), true);
  assert.equal(N.pideGuarnicion(e, dom), false);

  const l = N.lista(e, SEM);
  const linea = (nombre) => l.lineas.find((x) => e.productos[x.producto].nombre === nombre);
  // Patatas: 2 raciones × 200 g = 400 g de una malla de 5 kg → 1
  assert.equal(linea('Patatas').comprar, 1);
  assert.equal(linea('Patatas').marca.estado, 'en_casa');
  // Calabacín: 3 ud → 3 piezas
  assert.equal(linea('Calabacín verde').comprar, 3);
  // Muslos (incluidos en el pollo entero) no se compran aparte: van en la línea del pollo
  assert.equal(linea('Muslos de pollo deshuesados con piel'), undefined);
  assert.ok(linea('Pollo entero').incluye.includes('Muslos de pollo'));
  assert.ok(linea('Pollo entero').para.includes('Pollo asado'));
  // La sal es un básico: no se compra salvo que se haya acabado
  assert.equal(linea('Sal fina Hacendado'), undefined);
  assert.equal(l.basicos[0].nombre, 'Sal');
  assert.equal(l.extras.length, 1);
  // Con despensa: si en casa hay 3 piezas de calabacín, no se compran
  assert.equal(N.lista(e, SEM, { stock: { 903: 3 } }).lineas.find((x) => x.producto === '903'), undefined);
  // Si la sal se acaba, entra en la lista
  aplicar(db, [{ tipo: 'marcar', semana: SEM, clave: 'p:' + e.ingredientes.find((i) => i.nombre === 'Sal').producto, estado: 'falta' }], 'Ana');
  const e2 = cargarEstado(db);
  assert.equal(N.lista(e2, SEM).lineas.filter((x) => /^Sal /.test(e2.productos[x.producto].nombre)).length, 1);
});

test('semanas de sábado a viernes', () => {
  assert.equal(N.inicioSemana(new Date(2026, 10, 21)), '2026-11-21'); // sábado
  assert.equal(N.inicioSemana(new Date(2026, 10, 27)), '2026-11-21'); // viernes
  assert.equal(N.inicioSemana(new Date(2026, 10, 28)), '2026-11-28');
  assert.equal(N.etiquetaSemana('2026-11-28'), '28 nov – 4 dic');
  assert.equal(N.fechaDia('2026-11-21', 'Lunes'), '2026-11-23');
});

test('operaciones: se validan y no se repiten', () => {
  const { db } = baseImportada();
  const ops = [
    { id: 'x1', tipo: 'plan.poner', semana: '2026-01-10', dia: 'Lunes', comida: 'Cena', receta: 1, comen: ['Ana'] },
    { id: 'x1', tipo: 'plan.poner', semana: '2026-01-10', dia: 'Lunes', comida: 'Cena', receta: 1 },
    { id: 'x2', tipo: 'plan.poner', semana: '2026-01-10', dia: 'Lunes', comida: 'Merienda', receta: 1 },
    { id: 'x3', tipo: 'plan.poner', semana: '2026-01-10', dia: 'Lunes', comida: 'Almuerzo', receta: 999 },
    { id: 'x4', tipo: 'extra.anadir', semana: '2026-01-10', nombre: 'Lejía', producto: '931' },
    { id: 'x5', tipo: 'ingrediente.enlazar', ingrediente: 3, producto: '904', por_envase: 1 },
    { id: 'x6', tipo: 'marcar', semana: '2026-01-10', clave: 'p:931', estado: 'volando' },
  ];
  const r = aplicar(db, ops, 'Isaac');
  assert.deepEqual(r.map((x) => x.ok), [true, true, false, false, true, true, false]);
  assert.equal(r[1].repetida, true);
  assert.equal(db.prepare("SELECT comen FROM plan WHERE semana = '2026-01-10'").get().comen, 'Ana');
  assert.equal(db.prepare('SELECT enlace FROM ingrediente WHERE id = 3').get().enlace, 'revisado');
  assert.equal(db.prepare("SELECT por FROM extra WHERE nombre = 'Lejía'").get().por, 'Isaac');
});

test('extras sueltos: cambiar la cantidad y quitarlos al llegar a cero', () => {
  const { db } = baseImportada();
  const r = aplicar(db, [
    { id: 'c1', tipo: 'extra.anadir', semana: '2026-01-10', idExtra: 'gal', nombre: 'Galletas', cantidad: 1 },
    { id: 'c2', tipo: 'marcar', semana: '2026-01-10', clave: 'x:gal', estado: 'carro' },
    { id: 'c3', tipo: 'extra.cantidad', idExtra: 'gal', cantidad: 3 },
    { id: 'c4', tipo: 'extra.cantidad', idExtra: 'gal', cantidad: 'mucho' },
  ], 'Isaac');
  assert.deepEqual(r.map((x) => x.ok), [true, true, true, false]);
  assert.equal(db.prepare("SELECT cantidad FROM extra WHERE id = 'gal'").get().cantidad, 3);
  aplicar(db, [{ id: 'c5', tipo: 'extra.cantidad', idExtra: 'gal', cantidad: 0 }], 'Isaac');
  assert.equal(db.prepare("SELECT 1 FROM extra WHERE id = 'gal'").get(), undefined);
  assert.equal(db.prepare("SELECT 1 FROM marca WHERE clave = 'x:gal'").get(), undefined);
});

function pedir(puerto, metodo, ruta, cuerpo, cabeceras = {}) {
  return new Promise((ok, mal) => {
    const req = request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers: { 'Content-Type': 'application/json', ...cabeceras } }, (res) => {
      let d = '';
      res.on('data', (t) => (d += t));
      res.on('end', () => ok({ codigo: res.statusCode, cab: res.headers, texto: d, json: () => JSON.parse(d) }));
    });
    req.on('error', mal);
    if (cuerpo) req.write(JSON.stringify(cuerpo));
    req.end();
  });
}

test('servidor: API, ETag, avisos en directo y archivos', async () => {
  const { db } = baseImportada();
  db.prepare("UPDATE persona SET login = 'ana@example.com' WHERE nombre = 'Ana'").run();
  const web = mkdtempSync(join(tmpdir(), 'web-'));
  writeFileSync(join(web, 'index.html'), '<h1>hola</h1>');
  const s = crearServidor({ db, carpetaWeb: web, log: () => {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  try {
    assert.equal((await pedir(p, 'GET', '/api/salud')).json().ok, true);
    const est = await pedir(p, 'GET', '/api/estado');
    assert.equal(est.codigo, 200);
    assert.equal((await pedir(p, 'GET', '/api/estado', null, { 'If-None-Match': est.cab.etag })).codigo, 304);

    // Avisos en directo
    const eventos = [];
    const sse = request({ host: '127.0.0.1', port: p, path: '/api/eventos' }, (res) => res.on('data', (t) => eventos.push(String(t))));
    sse.end();
    await new Promise((r) => setTimeout(r, 100));
    const r = await pedir(p, 'POST', '/api/ops', { ops: [{ id: 'o1', tipo: 'marcar', semana: SEM, clave: 'p:902', estado: 'carro' }] }, { 'Tailscale-User-Login': 'ana@example.com' });
    assert.equal(r.json().resultados[0].ok, true);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(eventos.join('').includes('"tipo":"marcar","por":"Ana"'));
    sse.destroy();

    assert.equal((await pedir(p, 'GET', '/api/catalogo?q=lej')).json()[0].id, '931');
    const secciones = (await pedir(p, 'GET', '/api/catalogo/secciones')).json();
    const limpieza = secciones.find((x) => x.nombre === db.prepare("SELECT cat0 FROM producto WHERE id = '931'").get().cat0);
    assert.ok(limpieza && limpieza.n > 0 && limpieza.sub.length > 0);
    const sub = limpieza.sub[0].nombre;
    const enSeccion = (await pedir(p, 'GET', `/api/catalogo?cat0=${encodeURIComponent(limpieza.nombre)}&cat1=${encodeURIComponent(sub)}`)).json();
    assert.ok(enSeccion.length > 0 && enSeccion.every((x) => x.cat0 === limpieza.nombre && x.cat1 === sub));
    const lista = (await pedir(p, 'GET', `/api/lista?semana=${SEM}`)).json();
    assert.ok(lista.lineas.length > 0 && lista.productos['902']);
    assert.equal((await pedir(p, 'GET', '/')).texto, '<h1>hola</h1>');
    assert.equal((await pedir(p, 'GET', '/../../etc/passwd')).texto, '<h1>hola</h1>'); // nunca sale de la carpeta web
    assert.equal((await pedir(p, 'GET', '/%2e%2e/%2e%2e/etc/passwd')).texto, '<h1>hola</h1>');
    assert.equal((await pedir(p, 'GET', '/..%2f..%2f..%2fetc%2fpasswd')).codigo, 403);
    assert.equal((await pedir(p, 'GET', '/api/nada')).codigo, 404);
    assert.equal((await pedir(p, 'POST', '/api/ops', 'no es json')).codigo, 200); // un texto JSON válido sin ops no hace nada
    assert.deepEqual((await pedir(p, 'POST', '/api/ops', 'no es json')).json().resultados, []);
  } finally {
    s.closeAllConnections();
    s.close();
  }
});

test('copias de seguridad: se guardan y se rotan', () => {
  const { db } = baseImportada();
  const dir = mkdtempSync(join(tmpdir(), 'copias-'));
  for (const f of ['2026-01-01', '2026-01-02', '2026-01-03']) copiaLocal(db, dir, { dias: 2, fecha: f });
  assert.deepEqual(readdirSync(dir).sort(), ['menu-2026-01-02.db', 'menu-2026-01-03.db']);
  const copia = abrir(join(dir, 'menu-2026-01-03.db'));
  assert.equal(copia.prepare('SELECT COUNT(*) n FROM receta').get().n, 4);
});

test('restaurar: vuelve a la copia, aparta lo que había y rechaza lo que no vale', () => {
  const dir = mkdtempSync(join(tmpdir(), 'restaurar-'));
  const ruta = join(dir, 'menu.db');
  const db = abrir(ruta);
  db.prepare("INSERT INTO meta (clave, valor) VALUES ('marca', 'antes')").run();
  const copia = copiaLocal(db, join(dir, 'copias'), { fecha: '2026-01-01' });
  db.prepare("UPDATE meta SET valor = 'después' WHERE clave = 'marca'").run();
  // Sin cerrar: el último cambio sigue en el -wal, como tras un apagado brusco
  const mala = join(dir, 'mala.db');
  writeFileSync(mala, 'esto no es una base de datos');
  assert.throws(() => restaurarCopia(mala, ruta));
  assert.throws(() => restaurarCopia(join(dir, 'no-existe.db'), ruta), /Indica la copia/);
  assert.throws(() => restaurarCopia(ruta, ruta), /base en uso/);
  assert.equal(readdirSync(dir).filter((f) => f.includes('.antes-')).length, 0, 'si la copia no vale no se toca nada');
  const { aparte } = restaurarCopia(copia, ruta);
  const marca = (r) => { const x = abrir(r); const v = leerMeta(x, 'marca'); x.close(); return v; };
  assert.equal(marca(ruta), 'antes');
  assert.equal(marca(aparte), 'después');
  db.close();
});

test('tareas: se hacen una vez al día y reintentan tras un fallo', async () => {
  const db = abrir(':memory:');
  let veces = 0, fallos = 0;
  const ctx = { db, log: () => {}, tareas: [
    { nombre: 'prueba', hora: 0, fn: () => { veces++; } },
    { nombre: 'rota', hora: 0, fn: () => { fallos++; throw new Error('sin red'); } },
  ] };
  const t = programar(ctx, { cadaMs: 1e9 });
  await t.revisar(); await t.revisar();
  t.parar();
  assert.equal(veces, 1);
  assert.equal(fallos, 1); // no reintenta hasta pasada una hora
  assert.ok(JSON.parse(leerMeta(db, 'tarea_rota_error')).error.includes('sin red'));
});

test('actualizarMercadona con una API falsa', async () => {
  const db = abrir(':memory:');
  db.prepare("INSERT INTO config (clave, valor) VALUES ('codigo_postal', '00000')").run();
  const fetchFn = async (url, opts = {}) => {
    if (url.includes('change-pc')) return { ok: true, status: 200, headers: new Map([['x-customer-wh', 'tst9']]) };
    const m = url.match(/categories\/(\d+)\//);
    const cuerpo = m ? CATALOGO.detail[m[1]] : CATALOGO.categories;
    return { ok: !!cuerpo, status: cuerpo ? 200 : 404, json: async () => cuerpo, headers: new Map() };
  };
  const r = await actualizarMercadona(db, { fetchFn });
  assert.equal(r.productos, 10);
  assert.equal(leerMeta(db, 'mercadona_almacen'), 'tst9');
});
