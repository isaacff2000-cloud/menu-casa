// Aplica una operación sobre el estado del móvil al instante (antes de que conteste el servidor).
// Debe hacer lo mismo que src/ops.js; si el servidor la rechaza, al recargar el estado se deshace sola.
import { olvidarIndices } from './nucleo.js';

const lista = (v) => (Array.isArray(v) ? v.join(', ') : v || null);

export function aplicarLocal(e, o) {
  const f = LOCAL[o.tipo];
  if (f) { f(e, o); olvidarIndices(e); }
}

const LOCAL = {
  marcar(e, o) {
    const m = e.marcas[o.semana] || (e.marcas[o.semana] = {});
    if (!o.estado) delete m[o.clave];
    else m[o.clave] = { semana: o.semana, clave: o.clave, estado: o.estado, cantidad: o.cantidad ?? null, precio: o.precio ?? null, por: e.yo || null, cuando: new Date().toISOString() };
  },
  'plan.poner'(e, o) {
    const i = e.plan.findIndex((p) => p.semana === o.semana && p.dia === o.dia && p.comida === o.comida);
    const antes = i >= 0 ? e.plan[i] : {};
    const v = (k) => (k in o ? o[k] : antes[k] ?? null);
    const p = { semana: o.semana, dia: o.dia, comida: o.comida, receta: v('receta'), guarnicion: v('guarnicion'),
      raciones: v('raciones') === '' ? null : v('raciones'), nota: v('nota') || null, comen: lista(v('comen')), hecho: v('hecho') };
    if (i >= 0) e.plan[i] = p; else e.plan.push(p);
  },
  'plan.quitar'(e, o) { e.plan = e.plan.filter((p) => !(p.semana === o.semana && p.dia === o.dia && p.comida === o.comida)); },
  'extra.anadir'(e, o) {
    if (o.productoDatos && !e.productos[o.producto]) e.productos[o.producto] = o.productoDatos;
    e.extras.push({ id: o.idExtra, semana: o.semana, producto: o.producto || null, nombre: o.nombre, cantidad: Number(o.cantidad) || 1,
      precio: o.precio ?? null, cat: o.cat || null, por: e.yo || null, creado: new Date().toISOString() });
  },
  'extra.cantidad'(e, o) {
    const n = Number(o.cantidad);
    if (!(n > 0)) return LOCAL['extra.quitar'](e, o);
    const x = e.extras.find((y) => y.id === o.idExtra);
    if (x) x.cantidad = n;
    return undefined;
  },
  'extra.quitar'(e, o) {
    e.extras = e.extras.filter((x) => x.id !== o.idExtra);
    for (const s of Object.values(e.marcas)) delete s['x:' + o.idExtra];
  },
  'ingrediente.enlazar'(e, o) {
    if (o.productoDatos && !e.productos[o.producto]) e.productos[o.producto] = o.productoDatos;
    const i = e.ingredientes.find((x) => x.id === o.ingrediente);
    if (i) Object.assign(i, { producto: o.producto, por_envase: Number(o.por_envase), enlace: 'revisado' });
  },
  'receta.guardar'(e, o) {
    const r = { ...o.receta, id: o.receta.id || o.idNuevo, tipos: lista(o.receta.tipos), excluida: o.receta.excluida ? 1 : 0 };
    const i = e.recetas.findIndex((x) => x.id === r.id);
    if (i >= 0) e.recetas[i] = { ...e.recetas[i], ...r }; else e.recetas.push({ ingredientes: [], ...r });
  },
  'receta.borrar'(e, o) { e.recetas = e.recetas.filter((r) => r.id !== o.receta); },
  'ingrediente.guardar'(e, o) {
    if (o.productoDatos && o.ingrediente.producto) e.productos[o.ingrediente.producto] = o.productoDatos;
    const n = { candidatos: [], ...o.ingrediente, id: o.ingrediente.id || o.idNuevo, enlace: o.ingrediente.producto ? 'revisado' : 'sin', basico: o.ingrediente.basico ? 1 : 0 };
    const i = e.ingredientes.findIndex((x) => x.id === n.id);
    if (i >= 0) e.ingredientes[i] = { ...e.ingredientes[i], ...n }; else e.ingredientes.push(n);
  },
  'persona.guardar'(e, o) { const p = e.personas.find((x) => x.nombre === o.nombre); if (p) Object.assign(p, { racion: Number(o.racion) || 1, login: o.login || null }); },
  'rutina.poner'(e, o) {
    const r = e.rutina.find((x) => x.dia === o.dia && x.comida === o.comida);
    const comen = lista(o.comen) || 'Nadie';
    if (r) r.comen = comen; else e.rutina.push({ dia: o.dia, comida: o.comida, comen });
  },
  'config.poner'(e, o) {
    if (o.clave.startsWith('regla:')) {
      const nombre = o.clave.slice(6), r = e.reglas.find((x) => x.nombre === nombre);
      if (o.valor === null) e.reglas = e.reglas.filter((x) => x.nombre !== nombre);
      else if (r) Object.assign(r, { valor: o.valor, nota: o.nota ?? r.nota }); else e.reglas.push({ nombre, valor: o.valor, nota: o.nota || null });
    } else if (o.clave === 'excluir') e.config.excluir = String(o.valor || '').split(',').map((x) => x.trim()).filter(Boolean);
    else e.config[o.clave] = o.valor;
  },
  'habitual.poner'(e, o) {
    if (o.productoDatos && !e.productos[o.producto]) e.productos[o.producto] = o.productoDatos;
    const h = e.habituales.find((x) => x.producto === o.producto);
    if (h) Object.assign(h, { cada: o.cada ?? null, cantidad: Number(o.cantidad) || 1, activo: 1 });
    else e.habituales.push({ producto: o.producto, cada: o.cada ?? null, cantidad: Number(o.cantidad) || 1, ultima: null, acabado: 0, activo: 1 });
  },
  'habitual.quitar'(e, o) { const h = e.habituales.find((x) => x.producto === o.producto); if (h) h.activo = 0; },
  'habitual.acabado'(e, o) { const h = e.habituales.find((x) => x.producto === o.producto); if (h) h.acabado = 1; },
};
