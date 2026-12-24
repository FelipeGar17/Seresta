# Sistema Visual Oficial — Portal Web Seresta (Claro + Oscuro)

**Referencia de concordancia:** alineado con `Seresta Local` (`.exe`) en radios, sombras, estructura de botones, micro-interacciones GPU y compañera interactiva, sumando modo oscuro oficial y tipografía de marca **Baloo 2**.

---

## 1. Tipografía Oficial

- **Logo, títulos (`h1`–`h4`) y botones:** `Baloo 2` (pesos `500`, `600`, `700`, `800`) — bordes redondeados, amigables y coherentes con el logotipo oficial (hecho en *Baloo 2 SemiBold 600*).
- **Cuerpo, formularios, etiquetas y tablas:** `Inter` / `Segoe UI` (`400`, `500`, `600`) — lectura limpia y compacta sin saturar pantallas de datos.
- **Monoespaciada (códigos `routing_code`, IDs):** `Cascadia Mono`, `Consolas`, `ui-monospace`.

---

## 2. Paleta de Colores Oficial (Claro y Oscuro)

Activación dual:
1. Automática por sistema mediante `@media (prefers-color-scheme: dark)`.
2. Manual mediante atributo `data-theme="light"` / `data-theme="dark"` en `<html>` con persistencia en `localStorage`.

### Marca

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--brand-primary` | `#4F46E5` | `#818CF8` | Botones principales, enlaces, acciones |
| `--brand-primary-hover` | `#4338CA` | `#A5B4FC` | Hover del principal |
| `--brand-on-primary` | `#FFFFFF` | `#0E0F16` | Texto sobre `--brand-primary` |
| `--brand-deep` | `#1E1B4B` | `#C7D2FE` | Títulos y contraste |
| `--brand-soft` | `#F5F3FF` | `#211F52` | Fondo suave de marca |
| `--brand-border` | `#DDD6FE` | `#3C3A86` | Borde suave de marca |
| `--brand-accent` | `#FFC83D` | `#FFC83D` | **Solo para el botón de acción principal (CTA)** |
| `--brand-on-accent` | `#1E1B4B` | `#1E1B4B` | Texto sobre el amarillo |
| `--brand-confirm` | `#2BB673` | `#4ADE9A` | Confirmación positiva |
| `--logo` | `#290C46` | `#F5F3FF` | Logo e isotipo (cambia a `#F5F3FF` en modo oscuro) |

### Superficies y texto

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--bg-app` | `#F4F5F8` | `#0E0F16` | Fondo de la app |
| `--bg-sidebar` | `#FBFBFD` | `#12131B` | Barra lateral |
| `--bg-surface` | `#FFFFFF` | `#181A24` | Tarjetas |
| `--bg-subtle` | `#F8F9FC` | `#1D1F2B` | Fondo sutil |
| `--bg-hover` | `rgba(30,27,75,0.045)` | `rgba(236,237,244,0.06)` | Hover suave |
| `--bg-selected` | `#EEF2FF` | `#25285A` | Elemento seleccionado |
| `--text-primary` | `#181826` | `#ECEDF4` | Texto principal |
| `--text-secondary` | `#525866` | `#A9AEBD` | Texto secundario |
| `--text-muted` | `#717684` | `#8A90A0` | Texto tenue |
| `--border-subtle` | `#E4E7EC` | `#2A2D3A` | Borde suave |
| `--border-strong` | `#CBD5E1` | `#3B3F50` | Borde fuerte |

### Estados semánticos (fondo / borde / texto)

| Estado | Claro | Oscuro | Nota de contraste |
|---|---|---|---|
| **Éxito** | `#E6F6ED` / `#9FDBB9` / `#146C3B` | `#0F2E20` / `#1F5A3C` / `#6EE7A8` | — |
| **Advertencia** | `#FEF5E1` / `#F5D38E` / `#8A5200` | `#33260A` / `#6B4E12` / `#F5C26B` | — |
| **Error** | `#FDECEC` / `#F5B5B5` / `#9F1C1C` | `#3A1414` / `#7A2A2A` / `#FCA5A5` | — |
| **Info** | `#EEF2FF` / `#C7D2FE` / `#3730A3` | `#1E2150` / `#3C4190` / `#A5B4FC` | — |
| **Neutral** | `#EEF0F4` / `#D5D9E2` / `#383E4C` | `#1F222C` / `#343846` / `#C3C8D4` | Verificado: `#C3C8D4` sobre `#1F222C` = **9.43:1 (WCAG AAA)**. |

---

## 3. Reglas obligatorias de marca, Avatar y concordancia con Seresta Local

1. **Avatar de Seresta:**
   - **Nunca** colocar el avatar sobre fondos del mismo color del avatar ni sobre fondos índigo oscuro, porque se pierde.
   - En **modo oscuro**, el avatar lleva resplandor lavanda: `filter: drop-shadow(0 0 18px rgba(196, 181, 253, 0.5))`.
   - En **modo claro**, sombra suave: `filter: drop-shadow(0 6px 12px rgba(30, 27, 75, 0.14))`.
2. **Logo e Isotipo:** `#290C46` en modo claro y `#F5F3FF` en modo oscuro.
3. **Amarillo (`#FFC83D`):** reservado exclusivamente para el **botón de acción principal (CTA)** con texto `#1E1B4B`.
4. **Concordancia con `Seresta Local` (extraído de `layout.css`, `animations.css` y `views.css`):**
   - Radios: `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 14px`, `--radius-pill: 9999px`.
   - Sombras: `--shadow-card: 0 1px 2px rgba(16, 24, 40, 0.04)` (claro), `--shadow-modal: 0 16px 40px rgba(16, 24, 40, 0.18)`.
   - Sidebar colapsable (`216px` expandido / `68px` colapsado en móvil o toggle), ítem activo con `--bg-selected` + `--border-info` + `--brand-primary`, botón de guía con borde punteado `1px dashed var(--brand-border)` y fondo `var(--brand-soft)`.
   - Tarjeta de compañera estilo videojuego (`companion-card`): borde izquierdo `4px solid var(--brand-primary)`, animación suave flotante (`translate3d` GPU-only) y respeto a `prefers-reduced-motion`.
   - Micro-interacciones: elevación sutil `-2px` en tarjetas hover y `scale(0.985)` al presionar botones (potenciable con `motion/react` en la web).
