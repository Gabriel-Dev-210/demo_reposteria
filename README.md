# Miga & Suspiro RD — Catálogo + Armador de Pedidos

SPA estática *mobile-first* para una repostería y picaderas: catálogo con variantes y precios, carrito local y envío del pedido por WhatsApp. Sin backend, sin base de datos, sin autenticación y sin pasarela de pago.

## Demo en vivo

- **Sitio publicado (GitHub Pages):** https://gabriel-dev-210.github.io/demo_reposteria/
- **Repositorio de la demo:** https://github.com/Gabriel-Dev-210/demo_reposteria (rama `master`)

La carpeta `demo_live_git/` es la **copia de despliegue** de ese repositorio: tiene su propio `.git` y su propio remoto. El proyecto de desarrollo no es un repositorio Git.

## Estado actual

El proyecto está **implementado y verificado**. El comportamiento acordado vive en `docs/specs/`, que es la **fuente de verdad**; la especificación comercial original está en `especificaci_n_t_cnica_cat_logo_y_armador_de_pedidos.md`.

| Specs | Tema | Estado |
|---|---|---|
| SPEC-001 … SPEC-010 | Datos, grid, tarjetas, carrito, WhatsApp, verificación y hardening | verificadas |
| SPEC-011 | Geolocalización opt-in en el mapa | archivada (mapa removido) |
| SPEC-012 | Rediseño visual artesanal | verificada (28/28 CA) |
| SPEC-013 | Nota única, ubicación en Google Maps y compactación | verificada (38/38 CA) |

SPEC-005 quedó re-verificada tras el cambio de mensaje de SPEC-013. El índice y las convenciones están en `docs/specs/README.md`.

## Qué hace la web

- **Hero de marca** con nombre, tagline y ubicación; la ubicación abre **Google Maps** en pestaña nueva.
- **Catálogo** de 6 productos en 3 categorías más `Todos`, con grid de 1, 2 y 3 columnas.
- **Filtros centrados y sticky**, con `aria-pressed` y contador dinámico de productos visibles.
- **Tarjetas** con imagen, badge opcional, descripción, selector de variantes y precio dinámico en `RD$` con separador de miles.
- **Carrito** con barra flotante, drawer, controles de cantidad, total estimado y CTA de WhatsApp.
- **Campo único «Nota del pedido»** (máx. 200 caracteres); solo viaja en el mensaje si tiene contenido.
- **Mensaje de WhatsApp** con saludo, una línea por variante, total estimado y nota opcional. Sin «Sector de entrega».
- **Persistencia** del carrito y la nota en `localStorage`; si el navegador lo bloquea, la app sigue funcionando en memoria.
- **Botón «Simular pedido»** para cargar una combinación de demostración.
- **Accesibilidad**: contraste AA, controles de 44 px y respeto a `prefers-reduced-motion`.

## Stack y decisiones

| Pieza | Decisión |
|---|---|
| UI | HTML5 + ES modules vanilla, sin framework ni bundler. |
| Estilos | Tailwind CSS compilado localmente (`src/css/tailwind.css`) + tokens y componentes en `src/css/styles.css`. |
| Tipografías | Inter y Playfair Display vía Google Fonts. |
| Datos | `data/catalog.json` es la única fuente de negocio. |
| Persistencia | `localStorage`, clave `miga-suspiro-cart-v1` (líneas y nota). Nunca se guardan precios. |
| Pedido | Deep link `https://wa.me/{phone}?text={encoded}`, con una sola codificación. |
| Ubicación | URL de búsqueda de Google Maps construida desde `business.location`. |
| Backend | No hay: sin servidor, base de datos, autenticación ni pagos. |

La aplicación se sirve tal cual. El único paso de compilación es el CSS de Tailwind, necesario solo al cambiar clases utilitarias:

```powershell
npx @tailwindcss/cli -i ./src/css/input.css -o ./src/css/tailwind.css --minify
```

Seguridad y privacidad: los datos se insertan con `textContent` (nunca `innerHTML`), el mensaje se codifica una sola vez y los enlaces externos usan `target="_blank"` + `rel="noopener noreferrer"`. No se envía nada a servidores propios: el pedido se completa desde WhatsApp y el carrito solo vive en el navegador.

## Estructura del proyecto

```text
Pagina Demo de Reposteria/
├── index.html                  # Punto de entrada único de la SPA
├── README.md                   # Este archivo
├── AGENTS.md                   # Reglas del proyecto
├── opencode.jsonc              # Configuración de OpenCode V2
├── especificaci_n_t_cnica_cat_logo_y_armador_de_pedidos.md
│
├── data/
│   ├── catalog.json            # Negocio, categorías, productos, variantes y precios
│   └── catalog.backup.json     # Respaldo manual del catálogo
│
├── src/
│   ├── css/
│   │   ├── input.css           # Entrada de Tailwind
│   │   ├── tailwind.css        # Tailwind compilado y minificado
│   │   └── styles.css          # Tokens, hero, tarjetas, barra, drawer y utilidades
│   └── js/
│       ├── app.js              # Arranque y conexión de módulos
│       ├── catalog.js          # Grid, filtros, contador, barra y drawer
│       ├── product-card.js     # Tarjeta, variantes y alta al carrito
│       ├── cart.js             # Estado, nota, totales y persistencia
│       ├── whatsapp.js         # Mensaje exacto y deep link wa.me
│       ├── hero.js             # Hero y enlace a Google Maps
│       └── utils.js            # Formato RD$, validaciones y helpers
│
├── assets/images/              # 6 fotos de producto
├── docs/specs/                 # Fuente de verdad del comportamiento
├── .opencode/                  # Agentes y skills (solo desarrollo)
└── demo_live_git/              # REPO APARTE DE DESPLIEGUE (su propio .git)
```

Notas:

- `demo_live_git/` es una copia de la app con su propio repositorio; no forma parte del código de desarrollo.
- `src/js/sector-map.js.bak` y `src/js/patch_sector_map.py` son restos del retiro del mapa y pueden eliminarse sin afectar al sitio.
- La copia de despliegue no incluye `docs/`, `.opencode/`, `AGENTS.md`, `opencode.jsonc` ni la especificación comercial.

## Cómo ejecutarlo en local

Los módulos ES y la carga de `data/catalog.json` requieren un servidor HTTP; **no abras `index.html` con `file://`**. Con Node instalado:

```powershell
npx serve .
```

Abre la URL que indique la consola (normalmente `http://localhost:3000`). Alternativas: `npx http-server .`, Live Server de VS Code o cualquier servidor estático.

Flujo de prueba: filtra por categoría, elige una variante, agrega unidades, abre el drawer, escribe una nota y pulsa el CTA de WhatsApp. El botón **«Simular pedido»** carga una combinación de demostración.

## Cómo editar el catálogo

Todo el contenido de negocio está en `data/catalog.json`. No hace falta tocar JavaScript. Después de editar, recarga la página.

### Negocio

```json
"business": {
  "name": "Miga & Suspiro RD",
  "tagline": "Repostería artesanal y picaderas listas para tu fiesta",
  "location": "Arroyo Hondo / Naco, Santo Domingo",
  "whatsappPhone": "18095550199",
  "currency": "RD$"
}
```

| Campo | Uso |
|---|---|
| `name` | Título del hero y saludo del mensaje. |
| `tagline` | Subtítulo del hero. |
| `location` | Texto visible y consulta de Google Maps; si queda vacío, el enlace se oculta. |
| `whatsappPhone` | Solo dígitos con código de país (10 a 15), sin `+`, espacios ni guiones. |
| `currency` | Prefijo de precios (`RD$`). |

### Categorías, productos y variantes

- La **primera categoría** se usa como «Todos».
- Cada categoría nueva debe existir en `categories` y coincidir con el `category` de sus productos.
- `id` de producto y variante deben ser únicos y estables: el carrito guardado los referencia.
- `price` es un número entero en pesos, sin símbolo, separadores ni decimales.
- `badge` puede ser `null`.
- `image` es una ruta relativa a la raíz (`./assets/images/...`).
- Cada producto necesita al menos una variante.

```json
{
  "id": "prod-01",
  "name": "Bandeja Mixta de Picaderas",
  "category": "Picaderas",
  "badge": "Más pedido",
  "description": "Surtido recién hecho de quipes de res, pastelitos de pollo y queso, y croquetas cremosas.",
  "image": "./assets/images/bandeja-mixta-picaderas.jpg",
  "variants": [
    { "id": "v-01-15", "label": "15 unidades", "price": 1350 },
    { "id": "v-01-30", "label": "30 unidades", "price": 2450 }
  ]
}
```

Validación del JSON:

```powershell
Get-Content -Raw data/catalog.json | ConvertFrom-Json
```

Si cambias clases de Tailwind en el HTML o el JS, regenera `src/css/tailwind.css` con el comando de la sección anterior.

## Cómo desplegar la demo

GitHub Pages publica desde el repositorio `demo_reposteria`, no desde la carpeta de desarrollo. La sincronización es manual:

1. Copia los archivos de la app y este README a `demo_live_git/`:

   ```powershell
   Copy-Item index.html, README.md -Destination demo_live_git\ -Force
   Copy-Item src, data, assets -Destination demo_live_git\ -Recurse -Force
   ```

2. Revisa y publica desde la copia de despliegue:

   ```powershell
   cd demo_live_git
   git status
   git add -A
   git commit -m "Actualizar demo"
   git push origin master
   ```

3. Abre https://gabriel-dev-210.github.io/demo_reposteria/ y fuerza una recarga (`Ctrl+F5`). GitHub Pages puede tardar un poco en reflejar el último commit.

La copia de despliegue conserva `sector-map.js`, `nominatim.js` y `assets/vendor/leaflet/` como respaldo, aunque la app ya no los referencia. Puedes eliminarlos si no necesitas ese respaldo.

Qué **no** se copia a la demo: `docs/`, `.opencode/`, `AGENTS.md`, `opencode.jsonc` ni la especificación comercial.

## Verificación y calidad

La verificación es manual y está alineada al stack, sin tests automatizados ni CI:

- Índice y convenciones: `docs/specs/README.md`.
- Checklist maestro de cierre: `docs/specs/SPEC-006-simulacion-y-verificacion.md`.
- JSON válido con `Get-Content -Raw data/catalog.json | ConvertFrom-Json`.
- Recorrido funcional en navegador de escritorio y móvil (RF-01 a RF-05).

| Comprobación | Resultado |
|---|---|
| Criterios de aceptación de SPEC-012 | 28/28 |
| Criterios de aceptación de SPEC-013 | 38/38 |
| Checklist maestro de SPEC-006 | PASA |
| Compactación vertical a 390 px | 4.016 px → 3.844 px |
| Accesibilidad | Contraste AA, controles de 44 px y `prefers-reduced-motion` |
| Seguridad | Sin hallazgos críticos ni altos abiertos |

## Equipo de agentes

El proyecto se desarrolla con un flujo *spec-driven* y agentes de OpenCode V2: `orchestrator` reparte el trabajo; `spec-architect` redacta specs; `clean-code-builder` implementa; `bug-solver` resuelve incidencias; `app-security-reviewer` revisa seguridad; `qa-verifier` contrasta criterios y cierra. Las reglas están en `AGENTS.md` y la configuración en `.opencode/`. Esta infraestructura es solo del proyecto de desarrollo y no se publica con la demo.

## Nota sobre este README en la demo

Este README también se publica en el repositorio de la demo como presentación del proyecto. Allí solo vive la aplicación (`index.html`, `src/`, `data/`, `assets/` y este README); la documentación de specs (`docs/specs/`) y la configuración de agentes pertenecen al proyecto de desarrollo, por lo que sus enlaces relativos no resuelven dentro de la demo.

- Demo: https://gabriel-dev-210.github.io/demo_reposteria/
- Repositorio: https://github.com/Gabriel-Dev-210/demo_reposteria