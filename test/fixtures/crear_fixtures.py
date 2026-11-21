"""Genera los datos de prueba (inventados; no son datos de nadie). Uso: python3 crear_fixtures.py"""
import json, openpyxl

wb = openpyxl.Workbook(); wb.remove(wb.active)
def hoja(nombre, filas):
    ws = wb.create_sheet(nombre)
    for f in filas: ws.append(f)

hoja('Plan', [['Semana','Día','Comida','Receta','Raciones','Nota','Comen','Guarnición'],
    ['2026-01-03','Sábado','Almuerzo','Pollo asado',None,None,None,'Patatas asadas'],
    ['2026-01-03','Sábado','Cena','Crema de calabacín',None,'Sobra 1',None,None],
    ['2026-01-03','Domingo','Almuerzo','Pollo asado',None,None,'Isaac',None],
    ['2026-01-03','Lunes','Cena','Plato fantasma',None,None,None,None]])
hoja('Personas', [['Nombre','Ración','Notas'],['Isaac',1,None],['Ana',1,None]])
hoja('Rutina', [['Día','Comida','Comen'],['Lunes','Almuerzo','Isaac']])
hoja('Recetas', [['Receta','Tipo','Proteína','Raciones','Tiempo (min)','Etiquetas','Notas'],
    ['Pollo asado','Almuerzo','Pollo',None,40,'Pide guarnición',None],
    ['Patatas asadas','Guarnición',None,None,30,None,None],
    ['Crema de calabacín','Cena',None,3,30,None,None],
    ['Plato vetado','Cena',None,None,10,None,None]])
hoja('RecetaIngredientes', [['Receta','Ingrediente','Cantidad por ración'],
    ['Pollo asado','Muslos de pollo',250],['Pollo asado','Sal',2],['Patatas asadas','Patata',200],
    ['Crema de calabacín','Calabacín',1],['Crema de calabacín','Cebolla',50],['Crema de calabacín','Nata para cocinar',50],
    ['Crema de calabacín','Ingrediente fantasma',1]])
hoja('Ingredientes', [['Ingrediente','Sección','Unidad','Envase (estimado)','Formato','Precio estimado (€)','A granel','Despensa','Fijo semanal','Notas','Súper preferido','Incluido en'],
    ['Patata','Frutería y verdura','g',2000,'Malla 2 kg',2.4,False,False,None,None,'Mercadona',None],
    ['Cebolla','Frutería y verdura','g',1000,'Malla 1 kg',1.4,False,False,None,None,'Mercadona',None],
    ['Calabacín','Frutería y verdura','ud',1,'Unidad',0.7,True,False,None,None,'Mercadona',None],
    ['Muslos de pollo','Carnicería','g',1000,'Del pollo',6.75,True,False,None,'Del pollo entero','Carnicería Hipercor','Pollo entero'],
    ['Pollo entero','Carnicería','ud',1,'Pieza',15,False,False,1,'Precio variable: apuntad el real','Carnicería Hipercor',None],
    ['Nata para cocinar','Lácteos y huevos','ml',200,'Brik',0.7,False,False,None,None,'Mercadona',None],
    ['Sal','Salsas y especias','g',1000,'Paquete',0.4,False,True,None,None,'Mercadona',None],
    ['Pez espada','Pescadería','g',1000,'Al peso',28,True,False,None,'Pescadería Hipercor','Pescadería Hipercor',None]])
hoja('Precios', [['Ingrediente','Súper','Producto','ID Mercadona','Envase','Formato','Precio automático (€)','Precio manual (€)','Actualizado'],
    ['Patata','Mercadona','Patatas','901',5000,'Malla · 5 kg',5.3,None,'2026-01-01'],
    ['Nata para cocinar','Mercadona','Nata','999',600,'Pack',1.85,None,'2026-01-01']])
hoja('Compra', [['Semana','Ingrediente','Estado','Por','Actualizado'],['2026-01-03','Patata','casa',None,None],['2026-01-03','Cebolla','carro','Ana',None]])
hoja('Extras', [['Id','Semana','Artículo','Sección','Precio (€)','Estado','Por','Súper'],['e1','2026-01-03','Estropajo','Otros',0.9,'comprado',None,'Mercadona']])
hoja('Config', [['Clave','Valor','Para qué sirve'],['Comensales',2,'x'],['Comidas','Desayuno, Almuerzo, Cena','x'],['Código postal','00000','x'],
    ['Almacén Mercadona','tst1','x'],['Supermercados','Mercadona, Hipercor','x'],['Excluir de propuestas','Plato vetado','x'],
    ['Pescado fresco','1 vez por semana','De la pescadería de Hipercor']])
hoja('Mercadona', [['ID','Producto','Envase','Formato','Precio (€)','Tamaño','Unidad de tamaño','Unidades','Precio referencia (€)','Formato referencia','Venta','Categoría','Imagen','Enlace','Actualizado'],
    ['901','Patatas','Malla · 5 kg','Malla',5.3,5,'kg',None,1.06,'kg',0,'Fruta y verdura > Verdura',None,None,'2026-01-01'],
    ['902','Cebollas','Malla · 1 kg','Malla',1.5,1,'kg',None,1.5,'kg',0,'Fruta y verdura > Verdura',None,None,'2026-01-01']])
wb.save('hoja.xlsx')

def prod(id, nombre, envase, precio, tam, fmt, uds=None, aprox=False):
    return {'id': id, 'display_name': nombre, 'packaging': envase, 'thumbnail': None, 'share_url': None,
            'price_instructions': {'unit_price': str(precio), 'unit_size': tam, 'size_format': fmt, 'total_units': uds, 'unit_name': None,
                                   'reference_price': str(round(precio / tam, 3)), 'reference_format': fmt, 'approx_size': aprox}}
catalogo = {
  'categories': {'results': [
    {'id': 1, 'name': 'Fruta y verdura', 'categories': [{'id': 101, 'name': 'Verdura'}]},
    {'id': 3, 'name': 'Carne', 'categories': [{'id': 301, 'name': 'Aves y pollo'}]},
    {'id': 6, 'name': 'Huevos, leche y mantequilla', 'categories': [{'id': 601, 'name': 'Mantequilla y margarina'}]},
    {'id': 12, 'name': 'Aceite, especias y salsas', 'categories': [{'id': 1201, 'name': 'Aceite, vinagre y sal'}]},
    {'id': 26, 'name': 'Limpieza y hogar', 'categories': [{'id': 2601, 'name': 'Lejía y líquidos fuertes'}]},
  ]},
  'detail': {
    '101': {'id': 101, 'name': 'Verdura', 'categories': [{'id': 1011, 'name': 'Patata', 'products': [
        prod('901', 'Patatas', 'Malla', 5.5, 5, 'kg'), prod('902', 'Cebollas', 'Malla', 1.5, 1, 'kg'),
        prod('903', 'Calabacín verde', 'Pieza', 0.74, 0.39, 'kg', aprox=True), prod('904', 'Calabacín blanco', 'Pieza', 0.9, 0.4, 'kg', aprox=True)]}]},
    '301': {'id': 301, 'name': 'Aves y pollo', 'categories': [{'id': 3011, 'name': 'Pollo', 'products': [
        prod('911', 'Pollo entero', 'Bandeja', 6.65, 1.9, 'kg', aprox=True), prod('912', 'Muslos de pollo deshuesados con piel', 'Bandeja', 2.93, 0.5, 'kg', aprox=True)]}]},
    '601': {'id': 601, 'name': 'Mantequilla y margarina', 'categories': [{'id': 6011, 'name': 'Nata', 'products': [
        prod('999', 'Nata ligera para cocinar Hacendado', 'Pack-3', 1.85, 0.6, 'l', uds=3)]}]},
    '1201': {'id': 1201, 'name': 'Aceite, vinagre y sal', 'categories': [{'id': 12011, 'name': 'Sal', 'products': [
        prod('921', 'Sal fina Hacendado', 'Paquete', 0.45, 1, 'kg'), prod('922', 'Sal gruesa Hacendado', 'Paquete', 0.45, 1, 'kg')]}]},
    '2601': {'id': 2601, 'name': 'Lejía y líquidos fuertes', 'categories': [{'id': 26011, 'name': 'Lejía', 'products': [
        prod('931', 'Lejía normal Tradicional Bosque Verde', 'Botella', 1.1, 2, 'l')]}]},
  },
}
json.dump(catalogo, open('catalogo.json', 'w'), ensure_ascii=False, indent=1)
