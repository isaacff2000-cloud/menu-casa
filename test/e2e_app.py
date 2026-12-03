"""Prueba de la app en dos móviles a la vez (Isaac y Ana), con los datos inventados de test/fixtures.
Uso: python3 test/e2e_app.py      (necesita Python con playwright y Chromium)"""
import asyncio, json, os, shutil, subprocess, sys, tempfile, time, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUERTO = 8811
URL = f'http://127.0.0.1:{PUERTO}'
NODE = ['node', '--disable-warning=ExperimentalWarning', os.path.join(RAIZ, 'src/cli.js')]
ok = 0


def comprobar(cond, msg):
    global ok
    if not cond:
        raise AssertionError(msg)
    ok += 1
    print('  ✓', msg)


def api(ruta, datos=None):
    req = urllib.request.Request(URL + ruta, data=json.dumps(datos).encode() if datos is not None else None,
                                 headers={'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(req))


def linea(pg, nombre, sel='.linea'):
    return pg.locator(sel).filter(has=pg.locator('.texto strong', has_text=nombre))


async def esperar(cond, ms=4000):
    t = time.time()
    while time.time() - t < ms / 1000:
        if await cond():
            return True
        await asyncio.sleep(0.1)
    return False


async def main():
    from playwright.async_api import async_playwright
    datos = tempfile.mkdtemp()
    env = {**os.environ, 'MENU_DATOS': datos, 'PUERTO': str(PUERTO)}
    subprocess.run(NODE + ['importar', os.path.join(RAIZ, 'test/fixtures/hoja.xlsx')], env=env, check=True, capture_output=True)
    subprocess.run(NODE + ['mercadona', os.path.join(RAIZ, 'test/fixtures/catalogo.json')], env=env, check=True, capture_output=True)
    srv = subprocess.Popen(NODE + ['servir'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                api('/api/salud'); break
            except Exception:
                time.sleep(0.1)
        async with async_playwright() as p:
            b = await p.chromium.launch()
            errores = []

            async def movil(quien):
                ctx = await b.new_context(viewport={'width': 390, 'height': 844}, extra_http_headers={'x-quien': quien}, service_workers='block')
                pg = await ctx.new_page()
                pg.on('pageerror', lambda e: errores.append(f'{quien}: {e}'))
                await pg.clock.set_fixed_time('2026-01-05T12:00:00')
                await pg.goto(URL)
                await pg.wait_for_selector('.dia')
                return ctx, pg

            ci, isaac = await movil('Isaac')
            ca, ana = await movil('Ana')

            print('Semana')
            comprobar(await isaac.locator('.dia.hoy h3').inner_text() == 'Lunes 5 hoy' or 'Lunes' in await isaac.locator('.dia.hoy h3').inner_text(), 'marca el día de hoy (lunes 5)')
            sab = isaac.locator('.dia').first
            comprobar('Pollo asado' in await sab.inner_text() and 'Patatas asadas' in await sab.inner_text(), 'muestra plato y guarnición')
            # Elegir plato en un hueco vacío
            await isaac.locator('.dia').nth(3).locator('.hueco').nth(1).click()  # martes, almuerzo
            await isaac.get_by_role('button', name='Todas').click()
            await isaac.locator('.opciones button', has_text='Pollo asado').click()
            comprobar(await isaac.locator('.chip.activo', has_text='Patatas asadas').count() == 1, 'propone guarnición al elegir un plato que la pide')
            await isaac.get_by_role('button', name='Guardar').click()
            comprobar(await esperar(lambda: asyncio.sleep(0, any(p['dia'] == 'Martes' and p['comida'] == 'Almuerzo' and p['guarnicion'] for p in api('/api/estado')['plan']))), 'el hueco llega al servidor')
            comprobar(await esperar(lambda: ana.locator('.dia').nth(3).get_by_text('Pollo asado').count()), 'Ana lo ve sin recargar')
            # Lunes almuerzo: rutina = solo Isaac → 1 ración y no pide guarnición
            await isaac.locator('.dia').nth(2).locator('.hueco').nth(1).click()
            await isaac.get_by_role('button', name='Todas').click()
            await isaac.locator('.opciones button', has_text='Pollo asado').click()
            comprobar(await isaac.locator('.hoja h4', has_text='Guarnición').count() == 0, 'si come uno solo no pide guarnición')
            await isaac.get_by_role('button', name='Guardar').click()
            comprobar(await esperar(lambda: asyncio.sleep(0, '1 rac.' in '')) or '1 rac.' in await isaac.locator('.dia').nth(2).locator('.hueco').nth(1).inner_text(), 'raciones según la rutina (1)')

            print('Compra')
            for pg in (isaac, ana):
                await pg.locator('.pestanas button', has_text='Compra').click()
            await isaac.wait_for_selector('.linea')
            ceb = linea(isaac, 'Cebollas')
            comprobar('carro' in (await ceb.get_attribute('class')), 'importa lo que ya estaba en el carro')
            await linea(ana, 'Calabacín verde').locator('.marca').click()
            comprobar(await esperar(lambda: linea(isaac, 'Calabacín verde', '.linea.carro').count()), 'lo que marca Ana aparece en el móvil de Isaac')

            # Escribir mientras llegan cambios de la otra persona: el texto no se borra
            await isaac.get_by_role('button', name='＋ Añadir').click()
            campo = isaac.locator('.hoja input[type=search]')
            await campo.type('papel de coc', delay=40)
            await linea(ana, 'Patatas').locator('.marca').click()
            api('/api/ops', {'ops': [{'tipo': 'extra.anadir', 'semana': '2026-01-03', 'idExtra': 'zz1', 'nombre': 'Servilletas'}]})
            await isaac.wait_for_timeout(800)
            await campo.type('ina', delay=40)
            comprobar(await campo.input_value() == 'papel de cocina', 'el texto que se escribe no se borra con cambios de otros')
            await isaac.locator('.opciones button', has_text='Añadir «papel de cocina»').click()
            await isaac.keyboard.press('Escape')
            comprobar(await esperar(lambda: linea(ana, 'papel de cocina').count()), 'el extra de Isaac le sale a Ana')
            await isaac.locator('.pestanas button', has_text='Compra').click()
            lej = linea(isaac, 'Lejía')
            comprobar(await lej.count() == 0, 'la lejía aún no está')
            await isaac.get_by_role('button', name='＋ Añadir').click()
            await isaac.locator('.hoja input[type=search]').type('lejia')
            fila_lejia = isaac.locator('.hoja .fila-producto', has_text='Lejía normal')
            await fila_lejia.locator('button.mas').click()
            await fila_lejia.get_by_role('button', name='Más').click()
            comprobar(await esperar(lambda: asyncio.sleep(0, any(x['producto'] == '931' and x['cantidad'] == 2 for x in api('/api/estado')['extras']))),
                      'con + se suma otra unidad en vez de repetir la línea')
            await fila_lejia.get_by_role('button', name='Menos').click()
            # Por secciones del catálogo, sin buscar
            await isaac.get_by_role('tab', name='🗂️ Secciones').click()
            await isaac.locator('.secciones button').first.click()
            primera = isaac.locator('.hoja .lista-productos .fila-producto').first
            await primera.wait_for()
            nombre_sec = (await primera.locator('.nombre > span').inner_text()).strip()
            await primera.locator('button.mas').click()
            await isaac.keyboard.press('Escape')
            comprobar(await esperar(lambda: linea(isaac, 'Lejía normal').count()), 'añade un producto del catálogo (limpieza)')
            comprobar(await esperar(lambda: linea(isaac, nombre_sec).count()), 'añade un producto eligiendo por secciones')
            comprobar(not (await linea(isaac, 'Lejía normal').locator('strong').inner_text()).startswith('2 ×'), 'con − se resta la unidad')
            # La semana siguiente, lo de otras veces se vuelve a pedir de un toque
            await isaac.get_by_role('button', name='Semana siguiente').click()
            await isaac.get_by_role('button', name='＋ Añadir').click()
            await isaac.get_by_role('tab', name='🕘 Otras veces').click()
            await isaac.locator('.hoja .fila-producto', has_text='Lejía normal').locator('button.mas').click()
            await isaac.get_by_role('tab', name='🔍 Buscar').click()
            await isaac.keyboard.press('Escape')
            comprobar(await esperar(lambda: asyncio.sleep(0, any(x['producto'] == '931' and x['semana'] == '2026-01-10' for x in api('/api/estado')['extras']))),
                      'repetir desde «Otras veces» lo añade a la semana que se ve')
            await isaac.get_by_role('button', name='Semana anterior').click()

            print('Sin cobertura')
            await ci.set_offline(True)
            await linea(isaac, 'Lejía normal').locator('.marca').click()
            comprobar(await esperar(lambda: isaac.locator('.sync.desconectado, .sync.pendiente').count()), 'avisa de que hay cambios sin enviar')
            comprobar('carro' in await linea(isaac, 'Lejía normal').get_attribute('class'), 'se marca al momento aunque no haya red')
            cola = await isaac.evaluate("JSON.parse(localStorage.getItem('menu.cola') || '[]')")
            comprobar(any(o['tipo'] == 'marcar' and o['estado'] == 'carro' for o in cola), 'el cambio queda guardado en el móvil hasta que vuelva la red')
            await ci.set_offline(False)
            await isaac.evaluate('dispatchEvent(new Event("online"))')
            def lejia_marcada():
                e = api('/api/estado')
                ids = [x['id'] for x in e['extras'] if x['producto'] == '931']
                return any(e['marcas'].get('2026-01-03', {}).get('x:' + i, {}).get('estado') == 'carro' for i in ids)
            comprobar(await esperar(lambda: asyncio.sleep(0, lejia_marcada()), 8000), 'al volver la red se envía')
            comprobar(await esperar(lambda: linea(ana, 'Lejía normal', '.linea.carro').count()), 'y Ana lo ve')

            print('Recetas')
            await isaac.locator('.pestanas button', has_text='Recetas').click()
            await isaac.locator('.fila-lista', has_text='Crema de calabacín').click()
            fila = isaac.locator('.ingredientes li', has_text='Cebolla')
            await fila.locator('input').fill('80')
            await isaac.get_by_role('button', name='Guardar').click()
            def cebolla():
                e = api('/api/estado')
                r = next(r for r in e['recetas'] if r['nombre'] == 'Crema de calabacín')
                ceb = next(i['id'] for i in e['ingredientes'] if i['nombre'] == 'Cebolla')
                return any(l['ing'] == ceb and l['cant'] == 80 for l in r['ingredientes'])
            comprobar(await esperar(lambda: asyncio.sleep(0, cebolla())), 'cambiar una cantidad de receta se guarda')
            await isaac.get_by_role('button', name='＋ Nueva receta').click()
            await isaac.locator('.hoja label', has_text='Nombre').locator('input').fill('Tortilla de prueba')
            await isaac.locator('.hoja .chip', has_text='Cena').click()
            await isaac.locator('.hoja input[placeholder="Añadir ingrediente…"]').type('Patata')
            await isaac.locator('.hoja .opciones button', has_text='Patata').first.click()
            await isaac.locator('.ingredientes li', has_text='Patata').locator('input').fill('150')
            await isaac.get_by_role('button', name='Guardar').click()
            comprobar(await esperar(lambda: asyncio.sleep(0, any(r['nombre'] == 'Tortilla de prueba' for r in api('/api/estado')['recetas']))), 'crear receta nueva')

            print('Rellenar huecos')
            await isaac.locator('.pestanas button', has_text='Semana').click()
            await isaac.get_by_role('button', name='Semana siguiente').click()
            await isaac.get_by_role('button', name='✨ Rellenar huecos').click()
            comprobar(await esperar(lambda: asyncio.sleep(0, len([p for p in api('/api/estado')['plan'] if p['semana'] == '2026-01-10']) >= 14)), 'rellena la semana siguiente')
            comprobar(not any(r['nombre'] == 'Plato vetado' for p in api('/api/estado')['plan'] if p['semana'] == '2026-01-10'
                              for r in api('/api/estado')['recetas'] if r['id'] == p['receta']), 'nunca propone recetas excluidas')

            print('Más')
            await isaac.locator('.pestanas button', has_text='Más').click()
            await isaac.get_by_text('Revisar productos').click()
            bloque = isaac.locator('.revisar', has_text='Sal')
            await bloque.locator('.candidatos button').first.click()
            comprobar(await esperar(lambda: asyncio.sleep(0, next(i for i in api('/api/estado')['ingredientes'] if i['nombre'] == 'Sal')['enlace'] == 'revisado')), 'elegir el producto de un dudoso queda revisado')
            comprobar(not errores, 'sin errores de JavaScript: ' + '; '.join(errores))
            await b.close()
    finally:
        srv.terminate()
        shutil.rmtree(datos, ignore_errors=True)
    print(f'\n{ok} comprobaciones OK')


asyncio.run(main())
