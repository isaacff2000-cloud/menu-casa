import { h, render } from './vendor/preact.js';
import { useState, useEffect, useMemo, useRef } from './vendor/hooks.js';
import htm from './vendor/htm.js';
import * as N from './nucleo.js';
import { S, suscribir, iniciar, hacer, idNuevo, buscarCatalogo, catalogoSeccion, seccionesCatalogo, mensaje } from './almacen.js';

const html = htm.bind(h);
const DIAS = N.DIAS;
const PROTEINAS = ['Pollo', 'Ternera', 'Cerdo', 'Pescado', 'Legumbre', 'Huevo', 'Verdura', 'Pasta', 'Precocinado', 'Otro'];
const hoy = () => N.clave(new Date());

function useAlmacen() {
  const [, set] = useState(0);
  useEffect(() => suscribir(() => set((n) => n + 1)), []);
  return S;
}
function useGuardado(clave, inicial) {
  const [v, set] = useState(() => { try { return JSON.parse(localStorage.getItem(clave)) ?? inicial; } catch { return inicial; } });
  return [v, (x) => { set(x); try { localStorage.setItem(clave, JSON.stringify(x)); } catch { /* */ } }];
}

/* ---------- Piezas comunes ---------- */
function Hoja({ titulo, cerrar, children, pie }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') cerrar(); };
    addEventListener('keydown', esc);
    document.body.classList.add('con-hoja');
    return () => { removeEventListener('keydown', esc); document.body.classList.remove('con-hoja'); };
  }, []);
  return html`<div class="velo" onClick=${(e) => e.target === e.currentTarget && cerrar()}>
    <section class="hoja" role="dialog" aria-label=${titulo}>
      <header class="hoja-cab"><h2>${titulo}</h2><button class="icono" aria-label="Cerrar" onClick=${cerrar}>✕</button></header>
      <div class="hoja-cuerpo">${children}</div>
      ${pie && html`<footer class="hoja-pie">${pie}</footer>`}
    </section>
  </div>`;
}
const Chip = ({ activo, onClick, children, titulo }) => html`<button type="button" class=${'chip' + (activo ? ' activo' : '')} aria-pressed=${!!activo} title=${titulo} onClick=${onClick}>${children}</button>`;
function Paso({ valor, poner, min = 0, paso = 1, vacio = '' }) {
  const v = valor === null || valor === undefined || valor === '' ? null : Number(valor);
  return html`<span class="paso">
    <button type="button" aria-label="Menos" onClick=${() => poner(v === null ? null : Math.max(min, v - paso))}>−</button>
    <span>${v === null ? vacio : N.numES(v)}</span>
    <button type="button" aria-label="Más" onClick=${() => poner((v ?? min) + paso)}>+</button>
  </span>`;
}
const Foto = ({ p, tam = 44 }) => (p && p.imagen
  ? html`<img class="foto" src=${p.imagen} width=${tam} height=${tam} loading="lazy" alt="" referrerpolicy="no-referrer" onError=${(ev) => { ev.target.style.visibility = 'hidden'; }} />`
  : html`<span class="foto vacia" style=${`width:${tam}px;height:${tam}px`}>${p && p.origen === 'tienda' ? '🏷️' : '🛒'}</span>`);

function NavSemana({ semana, poner }) {
  const actual = N.inicioSemana(new Date());
  return html`<div class="nav-semana">
    <button class="icono" aria-label="Semana anterior" onClick=${() => poner(N.sumarDias(semana, -7))}>‹</button>
    <button class="semana" onClick=${() => poner(actual)}>
      <strong>${N.etiquetaSemana(semana)}</strong>
      <small>${semana === actual ? 'esta semana' : semana === N.sumarDias(actual, 7) ? 'la que viene' : semana < actual ? 'pasada' : 'más adelante'}</small>
    </button>
    <button class="icono" aria-label="Semana siguiente" onClick=${() => poner(N.sumarDias(semana, 7))}>›</button>
  </div>`;
}

/* ---------- Semana ---------- */
function Semana({ e, semana, ponerSemana }) {
  const [hueco, setHueco] = useState(null);
  const plan = N.planSemana(e, semana);
  const ix = N.indices(e);
  const eq = N.equilibrio(e, semana);
  const coste = N.costeSemana(e, semana);
  const fechaHoy = hoy();
  const rellenar = () => {
    const nuevos = N.autocompletar(e, semana, Math.random);
    if (!nuevos.length) return mensaje('No hay huecos vacíos');
    hacer(...nuevos.map((p) => ({ tipo: 'plan.poner', semana, dia: p.dia, comida: p.comida, receta: p.receta, guarnicion: p.guarnicion })));
    mensaje(`${nuevos.length} huecos rellenados`);
  };
  const copiar = () => {
    const ant = N.copiarSemana(e, N.sumarDias(semana, -7), semana);
    if (!ant.length) return mensaje('La semana anterior está vacía');
    if (plan.length && !confirm('Esta semana ya tiene platos. ¿Sustituirlos por los de la semana anterior?')) return;
    hacer(...plan.map((p) => ({ tipo: 'plan.quitar', semana, dia: p.dia, comida: p.comida })), ...ant.map((p) => ({ tipo: 'plan.poner', ...p })));
  };
  const vaciar = () => { if (plan.length && confirm('¿Vaciar todo el menú de esta semana?')) hacer(...plan.map((p) => ({ tipo: 'plan.quitar', semana, dia: p.dia, comida: p.comida }))); };

  return html`<div>
    <${NavSemana} semana=${semana} poner=${ponerSemana} />
    <section class="tarjeta resumen">
      <div><span class="grande">${N.eur(coste)}</span><small>coste del menú</small></div>
      <div class="equilibrio">${eq.avisos.map((a) => html`<span class=${'eq ' + (a.ok ? 'ok' : 'mal')} title=${a.tipo === 'min' ? `mínimo ${a.objetivo}` : `máximo ${a.objetivo}`}>${a.clave} ${a.valor}/${a.objetivo}</span>`)}</div>
    </section>
    <div class="acciones">
      <button onClick=${rellenar}>✨ Rellenar huecos</button>
      <button onClick=${copiar}>Copiar la anterior</button>
      <button class="sutil" onClick=${vaciar}>Vaciar</button>
    </div>
    ${DIAS.map((dia) => {
      const fecha = N.fechaDia(semana, dia);
      const huecos = (e.config.comidas || N.COMIDAS).map((comida) => plan.find((p) => p.dia === dia && p.comida === comida) || { semana, dia, comida });
      return html`<section class=${'tarjeta dia' + (fecha === fechaHoy ? ' hoy' : '')} key=${dia}>
        <h3>${dia} <small>${Number(fecha.slice(8))}</small>${fecha === fechaHoy ? html` <span class="etiqueta">hoy</span>` : ''}</h3>
        ${huecos.map((p) => {
          const r = ix.rec.get(p.receta), g = ix.rec.get(p.guarnicion);
          const rac = r ? N.racionesHueco(e, p, r) : 0;
          const quien = N.listaNombres(p.comen);
          return html`<button class="hueco" key=${p.comida} onClick=${() => setHueco(p)}>
            <span class="comida">${p.comida}</span>
            <span class="plato">
              ${r ? html`<strong>${r.nombre}</strong>` : html`<em class="vacio">Elegir plato</em>`}
              ${g ? html`<span class="extra">+ ${g.nombre}</span>` : N.faltaGuarnicion(e, p) ? html`<span class="extra alerta">sin guarnición</span>` : ''}
              ${(quien.length || p.nota) ? html`<small>${[quien.length ? (quien[0] === 'Nadie' ? 'No come nadie' : quien.join(' y ')) : '', p.nota].filter(Boolean).join(' · ')}</small>` : ''}
            </span>
            ${r ? html`<span class="rac">${rac ? `${N.numES(rac)} rac.` : '—'}</span>` : ''}
          </button>`;
        })}
      </section>`;
    })}
    ${hueco && html`<${EditorHueco} e=${e} hueco=${hueco} cerrar=${() => setHueco(null)} />`}
  </div>`;
}

function EditorHueco({ e, hueco, cerrar }) {
  const ix = N.indices(e);
  const [b, setB] = useState({ receta: hueco.receta ?? null, guarnicion: hueco.guarnicion ?? null, raciones: hueco.raciones ?? null, nota: hueco.nota || '', comen: N.listaNombres(hueco.comen) });
  const [q, setQ] = useState('');
  const [todas, setTodas] = useState(false);
  const pon = (k, v) => setB((x) => ({ ...x, [k]: v }));
  const p = { ...hueco, ...b };
  const r = ix.rec.get(b.receta);
  const plan = N.planSemana(e, hueco.semana);
  const sug = useMemo(() => N.sugerencias(e, hueco.semana, hueco.dia, hueco.comida, plan), [e, hueco]);
  const platos = e.recetas.filter((x) => !N.esGuarnicion(x));
  const visibles = q ? platos.filter((x) => N.norm(x.nombre).includes(N.norm(q)))
    : todas ? platos : sug.slice(0, 8).map((s) => ix.rec.get(s.receta));
  const motivos = Object.fromEntries(sug.map((s) => [s.receta, s.motivos]));
  const elegir = (id) => {
    const nuevo = { ...b, receta: id };
    if (id !== b.receta) { nuevo.raciones = null; nuevo.nota = ''; }
    const pp = { ...hueco, ...nuevo };
    nuevo.guarnicion = N.pideGuarnicion(e, pp) ? (b.guarnicion || N.sugerirGuarnicion(e, hueco.semana, plan)) : null;
    setB(nuevo);
  };
  const racAuto = r ? N.racionesHueco(e, { ...p, raciones: null }, r) : 0;
  const personas = e.personas.map((x) => x.nombre);
  const togglePersona = (n) => {
    if (n === 'Nadie') return pon('comen', b.comen[0] === 'Nadie' ? [] : ['Nadie']);
    const l = b.comen.filter((x) => x !== 'Nadie');
    pon('comen', l.includes(n) ? l.filter((x) => x !== n) : [...l, n]);
  };
  const guardar = () => {
    if (!b.receta) hacer({ tipo: 'plan.quitar', semana: hueco.semana, dia: hueco.dia, comida: hueco.comida });
    else hacer({ tipo: 'plan.poner', semana: hueco.semana, dia: hueco.dia, comida: hueco.comida, receta: b.receta, guarnicion: b.guarnicion, raciones: b.raciones, nota: b.nota, comen: b.comen });
    cerrar();
  };
  return html`<${Hoja} titulo=${`${hueco.dia} · ${hueco.comida}`} cerrar=${cerrar}
    pie=${html`${hueco.receta && html`<button class="sutil" onClick=${() => { hacer({ tipo: 'plan.quitar', semana: hueco.semana, dia: hueco.dia, comida: hueco.comida }); cerrar(); }}>Quitar</button>`}
      <button class="principal" onClick=${guardar}>Guardar</button>`}>
    ${r && html`<div class="elegido"><strong>${r.nombre}</strong><small>${N.eur(N.costeRacion(e, r))} por ración${r.tiempo ? ` · ${r.tiempo} min` : ''}</small></div>`}
    <input type="search" placeholder="Buscar receta…" value=${q} onInput=${(ev) => setQ(ev.target.value)} />
    ${!q && html`<div class="fila-chips"><${Chip} activo=${!todas} onClick=${() => setTodas(false)}>Sugeridas<//><${Chip} activo=${todas} onClick=${() => setTodas(true)}>Todas (${platos.length})<//></div>`}
    <ul class="opciones">
      ${visibles.filter(Boolean).map((x) => html`<li key=${x.id}><button class=${x.id === b.receta ? 'elegida' : ''} onClick=${() => elegir(x.id)}>
        <span>${x.nombre}${N.excluida(e, x) ? html` <small class="alerta">(excluida)</small>` : ''}</span>
        <small>${(motivos[x.id] || []).slice(0, 2).join(' · ') || x.proteina || ''}</small>
      </button></li>`)}
    </ul>
    ${r && N.pideGuarnicion(e, p) && html`<h4>Guarnición</h4><div class="fila-chips">
      ${e.recetas.filter(N.esGuarnicion).map((g) => html`<${Chip} key=${g.id} activo=${b.guarnicion === g.id} onClick=${() => pon('guarnicion', g.id)}>${g.nombre}<//>`)}
      <${Chip} activo=${!b.guarnicion} onClick=${() => pon('guarnicion', null)}>Sin guarnición<//>
    </div>`}
    ${r && html`
      <h4>Quién come</h4>
      <div class="fila-chips">
        <${Chip} activo=${!b.comen.length} onClick=${() => pon('comen', [])} titulo="Según la rutina">Rutina (${N.comenRutina(e, hueco.dia, hueco.comida).join(', ') || 'nadie'})<//>
        ${personas.map((n) => html`<${Chip} key=${n} activo=${b.comen.includes(n)} onClick=${() => togglePersona(n)}>${n}<//>`)}
        <${Chip} activo=${b.comen[0] === 'Nadie'} onClick=${() => togglePersona('Nadie')}>Nadie<//>
      </div>
      <h4>Raciones</h4>
      <div class="fila"><${Paso} valor=${b.raciones ?? racAuto} poner=${(v) => pon('raciones', v)} paso=${0.5} />
        ${b.raciones !== null ? html`<button class="enlace" onClick=${() => pon('raciones', null)}>Volver a automático (${N.numES(racAuto)})</button>` : html`<small>automático</small>`}</div>
      <h4>Nota</h4>
      <input type="text" value=${b.nota} placeholder="Ej.: hacer 3 raciones, sobra 1" onInput=${(ev) => pon('nota', ev.target.value)} />`}
  <//>`;
}

/* ---------- Compra ---------- */
function Compra({ e, semana, ponerSemana }) {
  const [ocultar, setOcultar] = useGuardado('menu.ocultarCogido', false);
  const [anadir, setAnadir] = useState(false);
  const [menuLinea, setMenuLinea] = useState(null);
  const l = useMemo(() => N.lista(e, semana), [e, semana]);
  const marcar = (clave, estado) => hacer({ tipo: 'marcar', semana, clave, estado });
  const hecho = (m) => !!m && ['carro', 'en_casa', 'no_habia'].includes(m.estado);
  const items = [
    ...l.lineas.map((x) => ({ ...x, clave: 'p:' + x.producto, p: e.productos[x.producto] })),
    ...l.extras.map((x) => ({ ...x, clave: 'x:' + x.id, p: x.producto ? e.productos[x.producto] : null, comprar: x.cantidad, coste: (x.precio || 0) * (x.cantidad || 1), esExtra: true })),
  ].sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9));
  const grupos = [];
  for (const it of items) {
    if (ocultar && hecho(it.marca)) continue;
    let g = grupos[grupos.length - 1];
    if (!g || g.pasillo !== it.pasillo) grupos.push(g = { pasillo: it.pasillo || 'Otros', items: [] });
    g.items.push(it);
  }
  const cogidos = items.filter((x) => hecho(x.marca)).length;
  const compartir = async () => {
    const texto = N.textoLista(e, l);
    try { if (navigator.share) await navigator.share({ text: texto }); else { await navigator.clipboard.writeText(texto); mensaje('Lista copiada'); } } catch { /* cancelado */ }
  };
  return html`<div>
    <${NavSemana} semana=${semana} poner=${ponerSemana} />
    <section class="tarjeta resumen">
      <div><span class="grande">${N.eur(l.pendiente)}</span><small>falta por coger · ticket ${N.eur(l.total)}</small></div>
      <div class="progreso" aria-label=${`${cogidos} de ${items.length}`}><span style=${`width:${items.length ? (100 * cogidos) / items.length : 0}%`}></span></div>
      <small>${cogidos} de ${items.length} cogidos</small>
    </section>
    <div class="acciones">
      <button class="principal" onClick=${() => setAnadir(true)}>＋ Añadir</button>
      <button onClick=${() => setOcultar(!ocultar)}>${ocultar ? 'Ver todo' : 'Ocultar lo cogido'}</button>
      <button onClick=${compartir}>Compartir</button>
    </div>
    ${l.avisos.map((a) => html`<p class="nota-aviso">${a}</p>`)}
    ${grupos.map((g) => html`<section class="tarjeta pasillo" key=${g.pasillo}>
      <h3>${g.pasillo}</h3>
      ${g.items.map((it) => {
        const est = it.marca && it.marca.estado;
        return html`<div class=${'linea ' + (est || '')} key=${it.clave}>
          <button class="marca" aria-label="Marcar como cogido" onClick=${() => marcar(it.clave, est === 'carro' ? null : 'carro')}>
            ${est === 'carro' ? '✓' : est === 'en_casa' ? '🏠' : est === 'no_habia' ? '✗' : ''}
          </button>
          <${Foto} p=${it.p} />
          <button class="texto" onClick=${() => marcar(it.clave, est === 'carro' ? null : 'carro')}>
            <strong>${it.comprar > 1 ? `${it.comprar} × ` : ''}${it.p ? it.p.nombre : it.nombre}</strong>
            <small>${[it.p && N.textoEnvase(it.p), it.para && it.para.length ? 'para ' + it.para.slice(0, 3).join(', ') + (it.para.length > 3 ? '…' : '') : '', it.esExtra ? 'añadido' + (it.por ? ' por ' + it.por : '') : '',
              est && est !== 'carro' ? (est === 'en_casa' ? 'ya había en casa' : 'no había') : ''].filter(Boolean).join(' · ')}</small>
          </button>
          <span class="precio">${it.coste ? N.eur(it.coste) : ''}</span>
          <button class="icono" aria-label="Más opciones" onClick=${() => setMenuLinea(it)}>⋯</button>
        </div>`;
      })}
    </section>`)}
    ${!items.length && html`<p class="vacio-grande">No hay nada que comprar esta semana todavía.</p>`}
    ${l.basicos.length > 0 && html`<section class="tarjeta">
      <h3>Básicos de casa</h3>
      <p class="ayuda">No se compran salvo que se acaben. Toca el que falte.</p>
      <div class="fila-chips">${l.basicos.map((b) => html`<${Chip} key=${b.ingrediente} activo=${b.falta}
        onClick=${() => b.producto ? marcar('p:' + b.producto, b.falta ? null : 'falta') : mensaje('Ese básico no tiene producto de Mercadona')}>${b.falta ? '⚠ ' : ''}${b.nombre}<//>`)}</div>
    </section>`}
    ${anadir && html`<${Anadir} e=${e} semana=${semana} cerrar=${() => setAnadir(false)} />`}
    ${menuLinea && html`<${Hoja} titulo=${menuLinea.p ? menuLinea.p.nombre : menuLinea.nombre} cerrar=${() => setMenuLinea(null)}>
      ${menuLinea.ingredientes && html`<p class="ayuda">${menuLinea.ingredientes.map((i) => `${i.nombre}: ${N.cantidad(i.cant, i.unidad)}`).join(' · ')}${menuLinea.incluye && menuLinea.incluye.length ? ` · incluye ${menuLinea.incluye.join(', ')}` : ''}</p>`}
      ${menuLinea.ingredientes && menuLinea.sobra > 0.05 && menuLinea.ingredientes.length === 1 && (() => {
        const i = N.indices(e).ing.get(menuLinea.ingredientes[0].id);
        const sobra = menuLinea.sobra * (i.por_envase || 0);
        const enMenu = new Set(N.planSemana(e, semana).flatMap((p) => [p.receta, p.guarnicion]));
        const ideas = e.recetas.filter((r) => !enMenu.has(r.id) && !N.excluida(e, r) && r.ingredientes.some((l) => l.ing === i.id)).slice(0, 3);
        return sobra > 0 && html`<p class="ayuda">Del envase sobrará ≈ ${N.cantidad(sobra, i.unidad)}.${ideas.length ? ` Para aprovecharlo (no está en el menú): ${ideas.map((r) => r.nombre).join(', ')}.` : ''}</p>`;
      })()}
      ${menuLinea.esExtra && (() => {
        const x = e.extras.find((y) => y.id === menuLinea.id);
        return x && html`<div class="fila"><span>Cantidad</span><${Paso} valor=${x.cantidad || 1} min=${1}
          poner=${(v) => hacer({ tipo: 'extra.cantidad', idExtra: x.id, cantidad: Math.max(1, v) })} /></div>`;
      })()}
      ${menuLinea.sinEquivalencia && html`<p class="nota-aviso">No sabemos cuánto trae un envase: se cuenta 1 por semana. Ajústalo en Recetas › ingrediente.</p>`}
      <div class="lista-botones">
        <button onClick=${() => { marcar(menuLinea.clave, 'carro'); setMenuLinea(null); }}>✓ En el carro</button>
        <button onClick=${() => { marcar(menuLinea.clave, 'en_casa'); setMenuLinea(null); }}>🏠 Ya hay en casa</button>
        <button onClick=${() => { marcar(menuLinea.clave, 'no_habia'); setMenuLinea(null); }}>✗ No había</button>
        <button onClick=${() => { marcar(menuLinea.clave, null); setMenuLinea(null); }}>Desmarcar</button>
        ${menuLinea.esExtra && html`<button class="peligro" onClick=${() => { hacer({ tipo: 'extra.quitar', idExtra: menuLinea.id }); setMenuLinea(null); }}>Quitar de la lista</button>`}
        ${menuLinea.p && menuLinea.p.url && html`<a class="boton" href=${menuLinea.p.url} target="_blank" rel="noopener noreferrer">Ver en Mercadona</a>`}
      </div>
    <//>`}
  </div>`;
}

function Buscador({ alElegir, textoLibre, pintar, placeholder = 'Buscar en Mercadona…' }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [estado, setEstado] = useState('');
  const t = useRef(null);
  const ref = useRef(null);
  useEffect(() => { ref.current && ref.current.focus(); }, []);
  useEffect(() => {
    clearTimeout(t.current);
    if (q.trim().length < 2) { setRes([]); setEstado(''); return undefined; }
    t.current = setTimeout(async () => {
      setEstado('buscando');
      try { setRes(await buscarCatalogo(q)); setEstado(''); } catch { setRes([]); setEstado('sin conexión'); }
    }, 250);
    return () => clearTimeout(t.current);
  }, [q]);
  return html`<div>
    <input ref=${ref} type="search" placeholder=${placeholder} value=${q} onInput=${(ev) => setQ(ev.target.value)} />
    ${estado && html`<p class="ayuda">${estado === 'buscando' ? 'Buscando…' : 'Sin conexión: puedes añadirlo como texto.'}</p>`}
    <ul class="opciones">
      ${textoLibre && q.trim() && html`<li><button onClick=${() => textoLibre(q.trim())}><span>Añadir «${q.trim()}» sin producto</span></button></li>`}
      ${res.map((p) => pintar ? html`<li key=${p.id}>${pintar(p)}</li>` : html`<li key=${p.id}><button class="producto" onClick=${() => alElegir(p)}>
        <${Foto} p=${p} tam=${40} />
        <span><span>${p.nombre}</span><small>${N.textoEnvase(p)} · ${p.cat0 || ''}</small></span>
        <strong>${p.precio != null ? N.eur(p.precio) : ''}</strong>
      </button></li>`)}
    </ul>
  </div>`;
}

const ICONOS_SECCION = {
  'Aceite, especias y salsas': '🫒', 'Agua y refrescos': '🥤', Aperitivos: '🥨', 'Arroz, legumbres y pasta': '🍝',
  'Azúcar, caramelos y chocolate': '🍫', Bebé: '🍼', Bodega: '🍷', 'Cacao, café e infusiones': '☕', Carne: '🥩',
  'Cereales y galletas': '🍪', 'Charcutería y quesos': '🧀', Congelados: '🧊', 'Conservas, caldos y cremas': '🥫',
  'Cuidado del cabello': '💇', 'Cuidado facial y corporal': '🧴', 'Fitoterapia y parafarmacia': '💊', 'Fruta y verdura': '🥦',
  'Huevos, leche y mantequilla': '🥚', 'Limpieza y hogar': '🧽', Maquillaje: '💄', 'Marisco y pescado': '🐟', Mascotas: '🐾',
  'Panadería y pastelería': '🥖', 'Pizzas y platos preparados': '🍕', 'Postres y yogures': '🍮', Zumos: '🧃',
};

/** Una fila de producto con − cantidad + que pone o quita el producto de la lista de la semana. */
function FilaProducto({ p, x, cambiar, sub }) {
  const n = x ? x.cantidad || 1 : 0;
  return html`<div class=${'fila-producto' + (n ? ' en-lista' : '')}>
    <${Foto} p=${p} tam=${44} />
    <span class="nombre"><span>${p.nombre}</span><small>${sub ?? [N.textoEnvase(p), p.precio != null ? N.eur(p.precio) : ''].filter(Boolean).join(' · ')}</small></span>
    ${n
      ? html`<${Paso} valor=${n} poner=${(v) => cambiar(v - n)} min=${0} />`
      : html`<button type="button" class="mas" aria-label=${'Añadir ' + p.nombre} onClick=${() => cambiar(1)}>＋</button>`}
  </div>`;
}

function Anadir({ e, semana, cerrar }) {
  const [modo, setModo] = useGuardado('menu.anadirModo', 'buscar');
  const deSemana = e.extras.filter((x) => x.semana === semana);
  const delProducto = (p) => deSemana.find((x) => x.producto === p.id);
  const delTexto = (t) => deSemana.find((x) => !x.producto && x.nombre.toLowerCase() === t.toLowerCase());
  // Suma (o resta) unidades: si ya está en la lista cambia la cantidad, si no lo añade
  const cambiar = (x, delta, nuevo) => {
    if (x) hacer({ tipo: 'extra.cantidad', idExtra: x.id, cantidad: (x.cantidad || 1) + delta });
    else if (delta > 0) {
      hacer({ tipo: 'extra.anadir', semana, idExtra: Math.random().toString(16).slice(2, 10), cantidad: delta, ...nuevo });
      mensaje(`Añadido: ${nuevo.nombre}`);
    }
  };
  const porProducto = (p) => (delta) => cambiar(delProducto(p), delta, { producto: p.id, productoDatos: p, nombre: p.nombre, precio: p.precio, cat: p.cat0 });
  const fila = (p) => html`<${FilaProducto} p=${p} x=${delProducto(p)} cambiar=${porProducto(p)} />`;
  const enLista = deSemana.length;
  return html`<${Hoja} titulo="Añadir a la lista" cerrar=${cerrar}
    pie=${html`<button class="principal" onClick=${cerrar}>Hecho${enLista ? ` · ${enLista} añadido${enLista > 1 ? 's' : ''} esta semana` : ''}</button>`}>
    <div class="segmentos" role="tablist">
      ${[['buscar', '🔍 Buscar'], ['secciones', '🗂️ Secciones'], ['otras', '🕘 Otras veces']].map(([k, t]) => html`<button type="button" role="tab"
        aria-selected=${modo === k} class=${modo === k ? 'activo' : ''} onClick=${() => setModo(k)}>${t}</button>`)}
    </div>
    ${modo === 'buscar' && html`<${Buscador} pintar=${fila} placeholder="Lejía, galletas, chocolate, papel de cocina…"
      textoLibre=${(t) => cambiar(delTexto(t), 1, { nombre: t })} />`}
    ${modo === 'secciones' && html`<${Secciones} fila=${fila} />`}
    ${modo === 'otras' && html`<${OtrasVeces} e=${e} semana=${semana} fila=${fila} delTexto=${delTexto} cambiar=${cambiar} />`}
  <//>`;
}

/** Recorre el catálogo de Mercadona por secciones, como los pasillos de la tienda. */
function Secciones({ fila }) {
  const [secciones, setSecciones] = useState(null);
  const [sec, setSec] = useGuardado('menu.anadirSeccion', null);
  const [sub, setSub] = useState(null);
  const [prods, setProds] = useState(null);
  useEffect(() => { seccionesCatalogo().then(setSecciones); }, []);
  const s = secciones && secciones.find((x) => x.nombre === sec);
  const subActual = s && (s.sub.find((x) => x.nombre === sub) ? sub : s.sub[0] && s.sub[0].nombre);
  useEffect(() => {
    if (!s) return undefined;
    let vivo = true;
    setProds(null);
    catalogoSeccion(s.nombre, subActual).then((r) => vivo && setProds(r)).catch(() => vivo && setProds('error'));
    return () => { vivo = false; };
  }, [sec, subActual, !!s]);
  if (!secciones) return html`<p class="ayuda">Cargando secciones…</p>`;
  if (!secciones.length) return html`<p class="ayuda">Sin conexión con el servidor: prueba a buscar o en «Otras veces».</p>`;
  if (!s) {
    return html`<ul class="secciones">${secciones.map((x) => html`<li key=${x.nombre}><button type="button" onClick=${() => { setSec(x.nombre); setSub(null); }}>
      <span class="icono-seccion">${ICONOS_SECCION[x.nombre] || '🛒'}</span><span>${x.nombre}</span><small>${x.n}</small>
    </button></li>`)}</ul>`;
  }
  return html`<div>
    <button type="button" class="volver" onClick=${() => setSec(null)}>‹ Todas las secciones</button>
    <h3 class="titulo-seccion">${ICONOS_SECCION[s.nombre] || '🛒'} ${s.nombre}</h3>
    ${s.sub.length > 1 && html`<div class="fila-chips desliza">${s.sub.map((x) => html`<${Chip} key=${x.nombre} activo=${x.nombre === subActual} onClick=${() => setSub(x.nombre)}>${x.nombre}<//>`)}</div>`}
    ${prods === null ? html`<p class="ayuda">Cargando…</p>`
      : prods === 'error' ? html`<p class="ayuda">Sin conexión con el servidor.</p>`
        : html`<div class="lista-productos">${prods.map((p) => html`<div key=${p.id}>${fila(p)}</div>`)}</div>`}
  </div>`;
}

/** Lo que se ha añadido a mano otras semanas, lo más repetido primero. */
function OtrasVeces({ e, semana, fila, delTexto, cambiar }) {
  const usados = useMemo(() => {
    const m = new Map();
    for (const x of e.extras) {
      if (x.semana === semana) continue;
      const k = x.producto ? 'p:' + x.producto : 't:' + x.nombre.toLowerCase();
      const u = m.get(k) || { x, veces: 0, ultima: '' };
      u.veces++;
      if (x.semana >= u.ultima) { u.ultima = x.semana; u.x = x; }
      m.set(k, u);
    }
    return [...m.values()].sort((a, b) => b.veces - a.veces || b.ultima.localeCompare(a.ultima));
  }, [e.extras, semana]);
  if (!usados.length) return html`<p class="ayuda">Aquí saldrá lo que añadáis a mano (limpieza, caprichos…) para volver a pedirlo de un toque.</p>`;
  const cuando = (u) => (u.veces > 1 ? `${u.veces} veces · ` : '') + 'última: semana ' + N.etiquetaSemana(u.ultima);
  return html`<div class="lista-productos">${usados.map((u) => {
    const p = u.x.producto && e.productos[u.x.producto];
    if (p) return html`<div key=${'p' + p.id}>${fila(p)}<small class="cuando">${cuando(u)}</small></div>`;
    const t = u.x.nombre;
    return html`<div key=${'t' + t}><${FilaProducto} p=${{ nombre: t }} x=${delTexto(t)} sub=${'sin producto de Mercadona · ' + cuando(u)}
      cambiar=${(d) => cambiar(delTexto(t), d, { nombre: t, precio: u.x.precio, cat: u.x.cat })} /></div>`;
  })}</div>`;
}

/* ---------- Recetas ---------- */
function Recetas({ e }) {
  const [q, setQ] = useState('');
  const [abierta, setAbierta] = useState(null);
  const [filtro, setFiltro] = useState('');
  const lista = e.recetas.filter((r) => (!q || N.norm(r.nombre).includes(N.norm(q))) && (!filtro || N.tiposDe(r).includes(filtro)));
  return html`<div>
    <input type="search" placeholder="Buscar receta…" value=${q} onInput=${(ev) => setQ(ev.target.value)} />
    <div class="fila-chips">${['', 'Desayuno', 'Almuerzo', 'Cena', 'Guarnición'].map((t) => html`<${Chip} key=${t} activo=${filtro === t} onClick=${() => setFiltro(t)}>${t || 'Todas'}<//>`)}</div>
    <div class="acciones"><button class="principal" onClick=${() => setAbierta({ id: null, nombre: q, tipos: filtro, ingredientes: [] })}>＋ Nueva receta</button></div>
    <section class="tarjeta">
      ${lista.map((r) => html`<button class="fila-lista" key=${r.id} onClick=${() => setAbierta(r)}>
        <span><strong>${r.nombre}</strong><small>${[r.tipos, r.proteina, r.raciones ? `${r.raciones} rac. fijas` : ''].filter(Boolean).join(' · ')}${r.excluida ? ' · excluida de propuestas' : ''}</small></span>
        <span class="precio">${N.eur(N.costeRacion(e, r))}</span>
      </button>`)}
      ${!lista.length && html`<p class="ayuda">Ninguna receta coincide.</p>`}
    </section>
    ${abierta && html`<${EditorReceta} e=${e} receta=${abierta} cerrar=${() => setAbierta(null)} />`}
  </div>`;
}

function EditorReceta({ e, receta, cerrar }) {
  const ix = N.indices(e);
  const [r, setR] = useState(() => ({ ...receta, tipos: N.tiposDe(receta), ingredientes: (receta.ingredientes || []).map((l) => ({ ...l })) }));
  const [nuevoIng, setNuevoIng] = useState(null);
  const [buscaIng, setBuscaIng] = useState('');
  const pon = (k, v) => setR((x) => ({ ...x, [k]: v }));
  const pide = /pide guarnici[oó]n/i.test(r.etiquetas || '');
  const tipoToggle = (t) => pon('tipos', r.tipos.includes(t) ? r.tipos.filter((x) => x !== t) : [...r.tipos, t]);
  const coste = N.costeRacion(e, { ingredientes: r.ingredientes });
  const candidatos = buscaIng.trim().length > 0 ? e.ingredientes.filter((i) => N.norm(i.nombre).includes(N.norm(buscaIng)) && !r.ingredientes.some((l) => l.ing === i.id)).slice(0, 8) : [];
  const guardar = () => {
    if (!r.nombre.trim()) return mensaje('Ponle un nombre', 'error');
    const limpio = { ...r, ingredientes: r.ingredientes.filter((l) => Number(l.cant) > 0).map((l) => ({ ing: l.ing, cant: Number(l.cant) })) };
    hacer({ tipo: 'receta.guardar', receta: limpio, idNuevo: r.id ? undefined : idNuevo() });
    cerrar();
  };
  const borrar = () => {
    if (e.plan.some((p) => p.receta === r.id || p.guarnicion === r.id)) return mensaje('Está en algún menú: quítala de ahí primero', 'error');
    if (confirm(`¿Borrar «${r.nombre}»?`)) { hacer({ tipo: 'receta.borrar', receta: r.id }); cerrar(); }
  };
  return html`<${Hoja} titulo=${r.id ? 'Receta' : 'Nueva receta'} cerrar=${cerrar}
    pie=${html`${r.id && html`<button class="peligro" onClick=${borrar}>Borrar</button>`}<button class="principal" onClick=${guardar}>Guardar</button>`}>
    <label>Nombre<input type="text" value=${r.nombre} onInput=${(ev) => pon('nombre', ev.target.value)} /></label>
    <h4>Para</h4>
    <div class="fila-chips">${['Desayuno', 'Almuerzo', 'Cena', 'Guarnición'].map((t) => html`<${Chip} key=${t} activo=${r.tipos.includes(t)} onClick=${() => tipoToggle(t)}>${t}<//>`)}</div>
    <h4>Proteína</h4>
    <div class="fila-chips">${PROTEINAS.map((t) => html`<${Chip} key=${t} activo=${r.proteina === t} onClick=${() => pon('proteina', r.proteina === t ? null : t)}>${t}<//>`)}</div>
    <div class="dos">
      <label>Raciones fijas<input type="number" inputmode="decimal" min="0" step="0.5" placeholder="según quién come" value=${r.raciones ?? ''} onInput=${(ev) => pon('raciones', ev.target.value === '' ? null : Number(ev.target.value))} /></label>
      <label>Minutos<input type="number" inputmode="numeric" min="0" value=${r.tiempo ?? ''} onInput=${(ev) => pon('tiempo', ev.target.value === '' ? null : Number(ev.target.value))} /></label>
    </div>
    <div class="fila-chips">
      <${Chip} activo=${pide} onClick=${() => pon('etiquetas', pide ? (r.etiquetas || '').replace(/,?\s*pide guarnici[oó]n/i, '').replace(/^,\s*/, '') : [r.etiquetas, 'Pide guarnición'].filter(Boolean).join(', '))}>Pide guarnición<//>
      <${Chip} activo=${!!r.excluida} onClick=${() => pon('excluida', r.excluida ? 0 : 1)}>No proponer<//>
    </div>
    <h4>Ingredientes por ración <small>· ${N.eur(coste)} por ración</small></h4>
    <ul class="ingredientes">
      ${r.ingredientes.map((l, k) => {
        const i = ix.ing.get(l.ing);
        return html`<li key=${l.ing}>
          <span>${i ? i.nombre : '?'}${i && !i.producto ? html` <small class="alerta">sin producto</small>` : ''}</span>
          <input type="number" inputmode="decimal" min="0" step="any" value=${l.cant} aria-label="Cantidad"
            onInput=${(ev) => pon('ingredientes', r.ingredientes.map((x, j) => (j === k ? { ...x, cant: ev.target.value } : x)))} />
          <span class="unidad">${i ? i.unidad : ''}</span>
          <button class="icono" aria-label="Quitar" onClick=${() => pon('ingredientes', r.ingredientes.filter((_, j) => j !== k))}>✕</button>
        </li>`;
      })}
    </ul>
    <input type="search" placeholder="Añadir ingrediente…" value=${buscaIng} onInput=${(ev) => setBuscaIng(ev.target.value)} />
    ${buscaIng.trim() && html`<ul class="opciones">
      ${candidatos.map((i) => html`<li key=${i.id}><button onClick=${() => { pon('ingredientes', [...r.ingredientes, { ing: i.id, cant: '' }]); setBuscaIng(''); }}><span>${i.nombre}</span><small>${i.unidad}</small></button></li>`)}
      <li><button onClick=${() => setNuevoIng({ nombre: buscaIng.trim(), unidad: 'g' })}><span>＋ Nuevo ingrediente «${buscaIng.trim()}»</span></button></li>
    </ul>`}
    <label>Notas<textarea rows="3" value=${r.notas || ''} onInput=${(ev) => pon('notas', ev.target.value)}></textarea></label>
    ${nuevoIng && html`<${EditorIngrediente} e=${e} ingrediente=${nuevoIng} cerrar=${(id) => { setNuevoIng(null); if (id) { pon('ingredientes', [...r.ingredientes, { ing: id, cant: '' }]); setBuscaIng(''); } }} />`}
  <//>`;
}

function EditorIngrediente({ e, ingrediente, cerrar }) {
  const [i, setI] = useState({ basico: 0, ...ingrediente });
  const [buscar, setBuscar] = useState(!ingrediente.producto);
  const pon = (k, v) => setI((x) => ({ ...x, [k]: v }));
  const p = i.producto ? (i._p || e.productos[i.producto]) : null;
  const elegir = (prod) => setI((x) => ({ ...x, producto: prod.id, _p: prod, por_envase: N.porEnvase(prod, x.unidad) }));
  const guardar = () => {
    if (!i.nombre.trim()) return mensaje('Falta el nombre', 'error');
    if (i.producto && !(Number(i.por_envase) > 0)) return mensaje('Indica cuánto trae un envase', 'error');
    const id = i.id || idNuevo();
    const { _p, candidatos, ...datos } = i;
    hacer({ tipo: 'ingrediente.guardar', ingrediente: { ...datos, id: i.id }, idNuevo: i.id ? undefined : id, productoDatos: _p });
    cerrar(id);
  };
  return html`<${Hoja} titulo=${i.id ? 'Ingrediente' : 'Nuevo ingrediente'} cerrar=${() => cerrar(null)} pie=${html`<button class="principal" onClick=${guardar}>Guardar</button>`}>
    <label>Nombre<input type="text" value=${i.nombre} onInput=${(ev) => pon('nombre', ev.target.value)} /></label>
    <h4>Se mide en</h4>
    <div class="fila-chips">${[['g', 'gramos'], ['ml', 'mililitros'], ['ud', 'unidades']].map(([u, t]) => html`<${Chip} key=${u} activo=${i.unidad === u}
      onClick=${() => setI((x) => ({ ...x, unidad: u, por_envase: p ? N.porEnvase(p, u) : x.por_envase }))}>${t}<//>`)}</div>
    <h4>Producto de Mercadona</h4>
    ${p && html`<div class="producto-elegido"><${Foto} p=${p} /><span><strong>${p.nombre}</strong><small>${N.textoEnvase(p)} · ${p.precio != null ? N.eur(p.precio) : ''}</small></span>
      <button class="enlace" onClick=${() => setBuscar(true)}>Cambiar</button></div>
      <label>Un envase trae (${i.unidad})<input type="number" inputmode="decimal" min="0" step="any" value=${i.por_envase ?? ''} onInput=${(ev) => pon('por_envase', ev.target.value)} /></label>`}
    ${buscar && html`<${Buscador} alElegir=${(prod) => { elegir(prod); setBuscar(false); }} />`}
    <div class="fila-chips"><${Chip} activo=${!!i.basico} onClick=${() => pon('basico', i.basico ? 0 : 1)}>Básico de casa (aceite, sal, especias)<//></div>
  <//>`;
}

/* ---------- Más ---------- */
function Mas({ e }) {
  const [seccion, setSeccion] = useState(null);
  const enl = e.ingredientes.reduce((m, i) => ((m[i.enlace] = (m[i.enlace] || 0) + 1), m), {});
  const filas = [
    ['productos', 'Revisar productos de Mercadona', `${enl.dudoso || 0} dudosos · ${enl.previo || 0} sin confirmar`],
    ['personas', 'Personas y rutina', e.personas.map((p) => p.nombre).join(', ')],
    ['reglas', 'Reglas del menú', `${e.reglas.length} reglas`],
    ['historial', 'Gasto e historial', 'últimas semanas, lo más repetido'],
    ['estado', 'Servidor y Mercadona', S.conectado ? 'conectado' : 'sin conexión'],
  ];
  return html`<div>
    <section class="tarjeta">${filas.map(([k, t, s]) => html`<button class="fila-lista" key=${k} onClick=${() => setSeccion(k)}><span><strong>${t}</strong><small>${s}</small></span><span>›</span></button>`)}</section>
    ${seccion === 'productos' && html`<${RevisarProductos} e=${e} cerrar=${() => setSeccion(null)} />`}
    ${seccion === 'personas' && html`<${PersonasRutina} e=${e} cerrar=${() => setSeccion(null)} />`}
    ${seccion === 'reglas' && html`<${Reglas} e=${e} cerrar=${() => setSeccion(null)} />`}
    ${seccion === 'estado' && html`<${Estado} e=${e} cerrar=${() => setSeccion(null)} />`}
    ${seccion === 'historial' && html`<${Historial} e=${e} cerrar=${() => setSeccion(null)} />`}
  </div>`;
}

function RevisarProductos({ e, cerrar }) {
  const [editar, setEditar] = useState(null);
  const ORDEN = { dudoso: 0, sin: 1, previo: 2, auto: 3, tienda: 4, revisado: 5 };
  const ings = e.ingredientes.slice().sort((a, b) => (ORDEN[a.enlace] ?? 9) - (ORDEN[b.enlace] ?? 9) || a.nombre.localeCompare(b.nombre, 'es'));
  const confirmar = (i, prod) => hacer({ tipo: 'ingrediente.enlazar', ingrediente: i.id, producto: prod.id, productoDatos: prod, por_envase: N.porEnvase(prod, i.unidad) || i.por_envase || 1 });
  const ETQ = { dudoso: 'Dudoso', sin: 'Sin producto', previo: 'De la hoja', auto: 'Automático', tienda: 'De tienda', revisado: 'Revisado' };
  return html`<${Hoja} titulo="Productos de Mercadona" cerrar=${cerrar}>
    <p class="ayuda">Cada ingrediente se compra como un producto concreto. Confirma el que está o toca otro candidato.</p>
    ${ings.map((i) => {
      const p = i.producto && e.productos[i.producto];
      const otros = (i.candidatos || []).filter((c) => c.id !== i.producto).slice(0, 3).map((c) => e.productos[c.id]).filter(Boolean);
      return html`<section class=${'revisar ' + i.enlace} key=${i.id}>
        <header><strong>${i.nombre}</strong><span class=${'etiqueta ' + i.enlace}>${ETQ[i.enlace] || i.enlace}</span></header>
        ${p ? html`<div class="producto-elegido"><${Foto} p=${p} /><span><span>${p.nombre}</span><small>${N.textoEnvase(p)} · ${p.precio != null ? N.eur(p.precio) : 'sin precio'} · trae ${N.cantidad(i.por_envase || 0, i.unidad)}</small></span>
          ${i.enlace !== 'revisado' && html`<button class="ok" onClick=${() => confirmar(i, p)}>Vale</button>`}</div>` : html`<p class="ayuda">Sin producto</p>`}
        ${otros.length > 0 && i.enlace !== 'revisado' && html`<div class="candidatos">${otros.map((c) => html`<button key=${c.id} onClick=${() => confirmar(i, c)}><${Foto} p=${c} tam=${36} /><span>${c.nombre}<small>${N.textoEnvase(c)} · ${c.precio != null ? N.eur(c.precio) : ''}</small></span></button>`)}</div>`}
        <button class="enlace" onClick=${() => setEditar(i)}>Buscar otro o ajustar…</button>
      </section>`;
    })}
    ${editar && html`<${EditorIngrediente} e=${e} ingrediente=${editar} cerrar=${() => setEditar(null)} />`}
  <//>`;
}

function PersonasRutina({ e, cerrar }) {
  const comidas = e.config.comidas || N.COMIDAS;
  const comen = (dia, comida) => N.comenRutina(e, dia, comida);
  const toggle = (dia, comida, n) => {
    const l = comen(dia, comida);
    const nueva = l.includes(n) ? l.filter((x) => x !== n) : [...l, n];
    hacer({ tipo: 'rutina.poner', dia, comida, comen: nueva.length ? nueva : 'Nadie' });
  };
  return html`<${Hoja} titulo="Personas y rutina" cerrar=${cerrar}>
    ${e.personas.map((p) => html`<div class="fila" key=${p.nombre}><strong>${p.nombre}</strong><span>ración</span>
      <${Paso} valor=${p.racion} paso=${0.25} min=${0.25} poner=${(v) => hacer({ tipo: 'persona.guardar', nombre: p.nombre, racion: v, login: p.login })} /></div>`)}
    <h4>Quién come cada día (por defecto)</h4>
    <table class="rutina"><thead><tr><th></th>${comidas.map((c) => html`<th>${c.slice(0, 3)}</th>`)}</tr></thead>
      <tbody>${DIAS.map((d) => html`<tr key=${d}><th>${d.slice(0, 3)}</th>${comidas.map((c) => html`<td>${e.personas.map((p) => html`<button class=${'mini' + (comen(d, c).includes(p.nombre) ? ' activo' : '')} onClick=${() => toggle(d, c, p.nombre)}>${p.nombre[0]}</button>`)}</td>`)}</tr>`)}</tbody></table>
  <//>`;
}

function Reglas({ e, cerrar }) {
  const [editando, setEditando] = useState(null);
  const objetivos = [['objetivo_pescado', 'Pescado por semana (mínimo)'], ['objetivo_legumbre', 'Legumbre por semana (mínimo)'], ['max_precocinados', 'Precocinados (máximo)']];
  return html`<${Hoja} titulo="Reglas del menú" cerrar=${cerrar}>
    ${objetivos.map(([k, t]) => html`<div class="fila" key=${k}><span>${t}</span><${Paso} valor=${Number(e.config[k]) || 0} poner=${(v) => hacer({ tipo: 'config.poner', clave: k, valor: v })} /></div>`)}
    <label>No proponer nunca (separadas por comas)<input type="text" value=${(e.config.excluir || []).join(', ')} onChange=${(ev) => hacer({ tipo: 'config.poner', clave: 'excluir', valor: ev.target.value })} /></label>
    <label>Peticiones para la semana que viene<textarea rows="2" placeholder="Ej.: el miércoles cenamos fuera" value=${e.config.peticiones || ''} onChange=${(ev) => hacer({ tipo: 'config.poner', clave: 'peticiones', valor: ev.target.value })}></textarea></label>
    <h4>Reglas para las propuestas</h4>
    ${e.reglas.map((r) => html`<button class="fila-lista" key=${r.nombre} onClick=${() => setEditando({ ...r })}><span><strong>${r.nombre}</strong><small>${r.valor}${r.nota ? ' — ' + r.nota : ''}</small></span></button>`)}
    <button class="enlace" onClick=${() => setEditando({ nombre: '', valor: '', nota: '', nueva: true })}>＋ Nueva regla</button>
    ${editando && html`<${Hoja} titulo=${editando.nueva ? 'Nueva regla' : editando.nombre} cerrar=${() => setEditando(null)}
      pie=${html`${!editando.nueva && html`<button class="peligro" onClick=${() => { hacer({ tipo: 'config.poner', clave: 'regla:' + editando.nombre, valor: null }); setEditando(null); }}>Borrar</button>`}
        <button class="principal" onClick=${() => { if (!editando.nombre.trim()) return; hacer({ tipo: 'config.poner', clave: 'regla:' + editando.nombre.trim(), valor: editando.valor, nota: editando.nota }); setEditando(null); }}>Guardar</button>`}>
      ${editando.nueva && html`<label>Nombre<input type="text" value=${editando.nombre} onInput=${(ev) => setEditando({ ...editando, nombre: ev.target.value })} /></label>`}
      <label>Regla<input type="text" value=${editando.valor} onInput=${(ev) => setEditando({ ...editando, valor: ev.target.value })} /></label>
      <label>Detalle<textarea rows="3" value=${editando.nota || ''} onInput=${(ev) => setEditando({ ...editando, nota: ev.target.value })}></textarea></label>
    <//>`}
  <//>`;
}

function Estado({ e, cerrar }) {
  const [act, setAct] = useState(false);
  const m = e.mercadona || {};
  const actualizar = async () => {
    setAct(true);
    try {
      const r = await fetch('/api/mercadona', { method: 'POST' }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      mensaje(`Catálogo al día: ${r.productos} productos, ${r.cambios} precios cambiados`);
    } catch (err) { mensaje('No se pudo: ' + err.message, 'error'); } finally { setAct(false); }
  };
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  return html`<${Hoja} titulo="Servidor y Mercadona" cerrar=${cerrar}>
    <dl class="datos">
      <dt>Conexión</dt><dd>${S.conectado ? 'Conectado' : 'Sin conexión: los cambios se guardan y se envían al volver'}</dd>
      <dt>Cambios pendientes</dt><dd>${S.cola.length}</dd>
      <dt>Tú eres</dt><dd>${e.yo || 'sin identificar'}</dd>
      <dt>Catálogo de Mercadona</dt><dd>${fmt(m.ultima)}${m.almacen ? ` · almacén ${m.almacen}` : ''}</dd>
    </dl>
    <button class="principal" disabled=${act || !S.conectado} onClick=${actualizar}>${act ? 'Actualizando… (1-2 min)' : 'Actualizar precios ahora'}</button>
  <//>`;
}

function Historial({ e, cerrar }) {
  const actual = N.inicioSemana(new Date());
  const semanas = [...new Set(e.plan.map((p) => p.semana))].sort().slice(-8).reverse();
  const h = N.historial(e, N.sumarDias(actual, 7));
  const ix = N.indices(e);
  const top = Object.entries(h).map(([id, x]) => ({ r: ix.rec.get(Number(id)), veces: x.veces })).filter((x) => x.r && !N.esGuarnicion(x.r)).sort((a, b) => b.veces - a.veces).slice(0, 8);
  const olvidadas = e.recetas.filter((r) => !N.esGuarnicion(r) && !N.excluida(e, r)).map((r) => ({ r, hace: h[r.id] && h[r.id].ultima ? N.semanasEntre(h[r.id].ultima, actual) : null }))
    .filter((x) => x.hace === null || x.hace >= 6).slice(0, 10);
  return html`<${Hoja} titulo="Gasto e historial" cerrar=${cerrar}>
    <h4>Por semana</h4>
    ${semanas.map((s) => { const l = N.lista(e, s); return html`<div class="fila" key=${s}><span>${N.etiquetaSemana(s)}</span><small>menú ${N.eur(N.costeSemana(e, s))}</small><strong>ticket ${N.eur(l.total)}</strong></div>`; })}
    <h4>Lo más repetido</h4>
    ${top.map((x) => html`<div class="fila" key=${x.r.id}><span>${x.r.nombre}</span><small>${x.veces} veces</small></div>`)}
    <h4>Hace tiempo que no las hacéis</h4>
    <p class="ayuda">${olvidadas.map((x) => x.r.nombre).join(' · ') || '—'}</p>
  <//>`;
}

/* ---------- App ---------- */
const PESTANAS = [['semana', 'Semana', '📅'], ['compra', 'Compra', '🛒'], ['recetas', 'Recetas', '📖'], ['mas', 'Más', '⚙️']];

function App() {
  const s = useAlmacen();
  const [tab, setTab] = useGuardado('menu.pestana', 'semana');
  const [semana, setSemana] = useState(() => N.inicioSemana(new Date()));
  useEffect(() => { scrollTo(0, 0); }, [tab]);
  const e = s.estado;
  const sync = !s.conectado ? ['desconectado', 'Sin conexión'] : s.cola.length ? ['pendiente', `Enviando ${s.cola.length}…`] : ['ok', 'Al día'];
  return html`<div class="app">
    <header class="barra">
      <h1>${PESTANAS.find((p) => p[0] === tab)[1]}</h1>
      <span class=${'sync ' + sync[0]} title=${sync[1]}><i></i>${sync[0] !== 'ok' ? sync[1] : ''}</span>
    </header>
    <main>
      ${!e ? html`<p class="vacio-grande">${s.conectado ? 'Cargando…' : 'Sin conexión con el servidor de casa. ¿Está Tailscale activo?'}</p>`
        : tab === 'semana' ? html`<${Semana} e=${e} semana=${semana} ponerSemana=${setSemana} />`
        : tab === 'compra' ? html`<${Compra} e=${e} semana=${semana} ponerSemana=${setSemana} />`
        : tab === 'recetas' ? html`<${Recetas} e=${e} />`
        : html`<${Mas} e=${e} />`}
    </main>
    ${s.aviso && html`<div class=${'toast ' + s.aviso.tipo} role="status">${s.aviso.texto}</div>`}
    <nav class="pestanas">${PESTANAS.map(([k, t, i]) => html`<button key=${k} class=${tab === k ? 'activa' : ''} aria-current=${tab === k ? 'page' : null} onClick=${() => setTab(k)}><span>${i}</span>${t}</button>`)}</nav>
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
iniciar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
