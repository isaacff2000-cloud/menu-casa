// Esquema de la base de datos. Cada versión se aplica una sola vez y en orden.
export const VERSIONES = [
  `
  CREATE TABLE meta (clave TEXT PRIMARY KEY, valor TEXT);

  -- Catálogo de Mercadona (y productos "de tienda" que no están en la web)
  CREATE TABLE producto (
    id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    envase TEXT,                 -- "Malla", "Bandeja", "Pack-3"...
    precio REAL,                 -- precio de un envase o pieza
    tam REAL,                    -- tamaño del envase en tam_formato
    tam_formato TEXT,            -- kg, l, ud, m
    uds INTEGER,                 -- unidades dentro (latas, briks...)
    nombre_uds TEXT,
    precio_ref REAL,             -- precio por kg / l / ud
    ref_formato TEXT,
    aprox INTEGER DEFAULT 0,     -- tamaño aproximado (piezas de fruta, bandejas al peso)
    cat0 TEXT, cat1 TEXT, cat2 TEXT,
    orden INTEGER,               -- orden del catálogo, para agrupar por pasillos
    imagen TEXT, url TEXT,
    origen TEXT NOT NULL DEFAULT 'mercadona',   -- mercadona | tienda
    activo INTEGER NOT NULL DEFAULT 1,
    visto TEXT, alta TEXT
  );
  CREATE INDEX producto_cat ON producto(cat0, cat1);

  CREATE TABLE precio_hist (
    producto TEXT NOT NULL, fecha TEXT NOT NULL, precio REAL NOT NULL,
    PRIMARY KEY (producto, fecha)
  );

  CREATE TABLE ingrediente (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
    unidad TEXT NOT NULL CHECK (unidad IN ('g', 'ml', 'ud')),
    producto TEXT REFERENCES producto(id),
    por_envase REAL,             -- cuántas unidades del ingrediente trae un envase del producto
    envase_est REAL,             -- envase que se calculaba antes (pista para elegir tamaño)
    precio_est REAL,             -- precio estimado antiguo de ese envase
    enlace TEXT NOT NULL DEFAULT 'sin',   -- sin | auto | dudoso | previo | revisado
    enlace_conf REAL,
    candidatos TEXT,             -- JSON: [{id, puntos}] para la pantalla de revisión
    basico INTEGER NOT NULL DEFAULT 0,    -- básico de despensa (aceite, sal, especias)
    fijo REAL,                   -- compra fija semanal (en unidades del ingrediente)
    incluido_en INTEGER REFERENCES ingrediente(id),
    dura_dias INTEGER,           -- cuánto dura en casa (si no, según el tipo de producto)
    notas TEXT,
    seccion TEXT                 -- sección antigua de la hoja (solo como pista)
  );

  CREATE TABLE receta (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
    tipos TEXT,                  -- "Almuerzo, Cena", "Guarnición"...
    proteina TEXT,
    raciones REAL,               -- raciones fijas (vacío = según quién come)
    tiempo REAL,
    etiquetas TEXT,
    notas TEXT,
    excluida INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE receta_ing (
    receta INTEGER NOT NULL REFERENCES receta(id) ON DELETE CASCADE,
    ingrediente INTEGER NOT NULL REFERENCES ingrediente(id),
    cantidad REAL NOT NULL,
    PRIMARY KEY (receta, ingrediente)
  );

  CREATE TABLE persona (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL UNIQUE,
    racion REAL NOT NULL DEFAULT 1,
    login TEXT,                  -- cuenta de Tailscale, para saber quién hace cada cambio
    notas TEXT
  );

  CREATE TABLE rutina (
    dia TEXT NOT NULL, comida TEXT NOT NULL, comen TEXT,
    PRIMARY KEY (dia, comida)
  );

  CREATE TABLE plan (
    semana TEXT NOT NULL, dia TEXT NOT NULL, comida TEXT NOT NULL,
    receta INTEGER REFERENCES receta(id),
    guarnicion INTEGER REFERENCES receta(id),
    raciones REAL,               -- ajuste a mano
    nota TEXT,
    comen TEXT,                  -- vacío = rutina; "Nadie"
    hecho INTEGER,               -- 0 = no se hizo (lo no gastado vuelve a la despensa)
    PRIMARY KEY (semana, dia, comida)
  );

  -- Lo marcado en la compra de cada semana
  CREATE TABLE marca (
    semana TEXT NOT NULL,
    clave TEXT NOT NULL,         -- p:<producto> | x:<extra>
    estado TEXT NOT NULL,        -- carro | no_habia | en_casa
    cantidad REAL,
    precio REAL,                 -- precio real si cambió
    por TEXT, cuando TEXT,
    PRIMARY KEY (semana, clave)
  );

  CREATE TABLE extra (
    id TEXT PRIMARY KEY,
    semana TEXT NOT NULL,
    producto TEXT REFERENCES producto(id),
    nombre TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1,
    precio REAL,
    cat TEXT,
    por TEXT, creado TEXT
  );

  CREATE TABLE habitual (
    producto TEXT PRIMARY KEY REFERENCES producto(id),
    cada REAL,                   -- cada cuántas semanas (vacío = solo con "se ha acabado")
    cantidad REAL NOT NULL DEFAULT 1,
    ultima TEXT,                 -- última semana en que se compró
    acabado INTEGER NOT NULL DEFAULT 0,
    activo INTEGER NOT NULL DEFAULT 1
  );

  -- Movimientos de la despensa, en envases del producto (0,5 = medio envase)
  CREATE TABLE despensa (
    id INTEGER PRIMARY KEY,
    fecha TEXT NOT NULL,
    producto TEXT NOT NULL REFERENCES producto(id),
    envases REAL NOT NULL,
    motivo TEXT NOT NULL,        -- compra | consumo | ajuste | tirado | acabado | inicial
    ref TEXT, por TEXT
  );
  CREATE INDEX despensa_prod ON despensa(producto, fecha);

  CREATE TABLE config (clave TEXT PRIMARY KEY, valor TEXT, nota TEXT, orden INTEGER);

  -- Registro de cambios: sincroniza los móviles y alimenta los avisos
  CREATE TABLE cambio (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL, por TEXT, tipo TEXT NOT NULL, datos TEXT
  );

  -- Operaciones ya aplicadas (un móvil sin cobertura puede reenviarlas: no se repiten)
  CREATE TABLE op (id TEXT PRIMARY KEY, seq INTEGER, ts TEXT);
  `,
];
