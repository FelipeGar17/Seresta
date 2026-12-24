# Mapa Maestro de Rutas, Subvistas y Casos de Uso — Portal Web Seresta

**Tablero FigJam conectado:** https://www.figma.com/board/udpCjOlhUnsYOg2yIf4841
**Alcance:** Ecosistema web unificado para **Seresta Local**, **Seresta Intermediaria** (foco operativo Carril B) y **Seresta (Número Propio)**.

---

## 1. Zona Pública (`seresta.iqfeedex.bond` / sin sesión)

| Ruta | Vista principal | Subvistas / Secciones | Acciones del usuario | Fase |
|---|---|---|---|---|
| `/` | **Portada general + Intro animada** | Intro escénica con Avatar · Hero · Comparador de las 3 modalidades · FAQ rápida · Footer legal | Explorar modalidades, ir al simulador o iniciar sesión / registrarse. | F3 |
| `/modalidad/local` | **Seresta Local (Windows)** | *Cómo funciona en PC* · *Planes y licencia* · *Requisitos* | Revisar modalidad de escritorio y crear cuenta para licencia/descarga `.exe`. | F3 |
| `/modalidad/intermediaria` | **Seresta Intermediaria (Nube)** | *Cómo funciona 24/7* · *Simulador chat libre* · *Planes y topes* · *FAQ* | **Escribir mensajes reales** contra plantilla del rubro elegido; iniciar registro. | F3 |
| `/demo` | **Simulador Interactivo Dedicado** | Selector de 7 rubros · Chat con escritura libre · Panel de catálogo vivo | Probar cómo atiende el bot sin gastar mensajes reales de Meta. | F3 |
| `/modalidad/seresta` | **Seresta (Número Propio)** | *Permisos Meta Business* · *Requisitos* · *Acceso anticipado* | Conocer edición con número propio y dejar su cuenta global preparada. | Base |
| `/planes` | **Comparador Global de Planes** | Tabla comparativa Local vs. Intermediaria vs. Seresta | Comparar costos, topes y elegir plan/modalidad. | F3/F8 |
| `/soporte` | **Centro de Ayuda y Contacto** | Preguntas frecuentes · Canales de soporte | Resolver dudas antes o después del registro. | F3 |

---

## 2. Rutas Legales y Cumplimiento (Obligatorias para Google OAuth, Meta y Habeas Data Colombia)

| Ruta | Vista | Propósito y obligación |
|---|---|---|
| `/legal/privacidad` | **Política de Privacidad** | Tratamiento de datos personales (Ley 1581/2012 Colombia), uso exacto de scopes Google Calendar y WhatsApp. Enlazada en OAuth Consent Screen y registro. |
| `/legal/terminos` | **Términos y Condiciones** | Condiciones del servicio para *Local*, *Intermediaria* y *Seresta*, límites de uso justo y política de planes. |
| `/legal/eliminacion-datos` | **Eliminación de Datos (UC-14)** | Instrucciones públicas exigidas por Meta Platform Policy + alcance del borrado en Seresta vs. eventos de Google Calendar. |

---

## 3. Acceso Global y Cuenta del Propietario (`app.seresta.iqfeedex.bond`)

| Ruta | Vista | Subvistas / Reglas | Fase |
|---|---|---|---|
| `/login` | **Inicio de sesión global** | Correo + contraseña · **Botón «Continuar con Google»** (`openid email profile`, separado de Calendar) · Enlace a `/recuperar-clave`. | F3 |
| `/registro` | **Registro global** | Selector de modalidad inicial · Correo + contraseña o **Registro con Google** · **Check obligatorio** de aceptación de `/legal/terminos` y `/legal/privacidad` (guarda `terms_accepted_at` y versión). | F3 |
| `/recuperar-clave` | **Recuperación de contraseña** | Solicitud de código/enlace temporal y cambio seguro de contraseña. | F3 |
| `/app/cuenta/perfil` | **Perfil global** | Nombre, correo, teléfono WhatsApp del dueño, cambio de contraseña y cuentas vinculadas (Google Login). | F3 |
| `/app/cuenta/modalidades` | **Selector / Hub de Modalidades** | Ver estado y activar o alternar entre *Local*, *Intermediaria* y *Seresta*. | F3 |
| `/app/cuenta/privacidad` | **Privacidad y Consentimientos** | Ver fecha/versión de términos aceptados, exportar resumen o solicitar baja de cuenta. | F3/F9 |

---

## 4. Dashboard Seresta Intermediaria (`/app/intermediaria/*`) — Menú Lateral

### 4.1 Alta guiada inicial (Wizard paso a paso con *Continuar / Atrás* y tarjetas desplegables)
- `/app/intermediaria/onboarding`
  - **Paso 1:** Tipo de negocio (7 rubros) + nombre comercial + ciudad + etiquetas dinámicas del profesional.
  - **Paso 2:** Servicios sugeridos editables (tarjetas desplegables: precio COP, duración, alias).
  - **Paso 3:** Equipo inicial de profesionales.
  - **Paso 4:** Horarios semanales multi-tramo (mañana/tarde) y política de anticipación.
  - **Paso 5:** Revisión final, validación con `parseBusinessConfig`, guardado en `business_directory` y entrega inmediata de enlace `wa.me` + QR.

### 4.2 Menú Lateral del Dashboard operativo
| Ruta | Sección del menú lateral | Subvistas / Tarjetas desplegables | Fase |
|---|---|---|---|
| `/app/intermediaria/resumen` | **Resumen** | Estado general del local · Salud rápida de conexiones · Accesos directos al QR y consumo. | F3 |
| `/app/intermediaria/equipo` | **Equipo (`{etiquetaProfesional}` según rubro)** | Dinámico (*Barberos*, *Estilistas*, *Manicuristas*, *Odontólogos*, *Profesionales*). Tarjeta desplegable por integrante (correo Google, servicios, horarios propios) · **Archivar** vs. **Modal Eliminar Permanente** (bloqueo con citas futuras + check Calendar desmarcado por defecto). | F3 |
| `/app/intermediaria/conexiones` | **Conexiones** | Valida que todo esté conectado y funcionando: **WhatsApp Central + Enlace `wa.me` + QR**, **Google Calendar OAuth Web** (calendarios secundarios, estado, reconexión — Fase 4) y **Diagnóstico operativo**. | F3/F4 |
| `/app/intermediaria/configuracion` | **Configuración** | Sub-divisiones internas: **`/datos`** (identidad, ciudad, rubro, etiquetas, activar/pausar), **`/servicios`** (tarjetas desplegables con precio COP, duración, alias), **`/horarios`** (multi-tramo semanal + cierres excepcionales) y **`/politicas`** (intervalo, anticipación mínima, plazo de cancelación). | F3 |
| `/app/intermediaria/consumo` | **Consumo** | Medidor mensual de citas y mensajes frente al tope del plan · Historial de actividad · Alertas de cupo. | F8 |
| `/app/intermediaria/planes` | **Planes** | Plan actual · Comparativa y cambio de plan · Recargas adicionales · Checkout sandbox y facturación. | F8 |
| `/app/intermediaria/ayuda` | **Ayuda** | Recorrido guiado con el Avatar · Preguntas frecuentes · Guías de uso y contacto a soporte. | F3 |

---

## 5. Dashboard Seresta Local (`/app/local/*`) y Seresta (`/app/seresta/*`)

| Ruta | Modalidad | Subvistas / Acciones | Fase |
|---|---|---|---|
| `/app/local/resumen` | Seresta Local | Estado de licencia · Versión vigente · Botón de descarga `.exe`. | F3 |
| `/app/local/licencia` | Seresta Local | Clave de activación · Plan/facturación · Dispositivo vinculado. | F8 |
| `/app/local/guias` | Seresta Local | Guía rápida de instalación en Windows y primeros pasos dentro de la app. | F3 |
| `/app/seresta/estado` | Seresta | Estado de cuenta preparada y comparativa frente a Intermediaria. | Base |
| `/app/seresta/meta-conexion` | Seresta | Checklist de requisitos Meta Business y flujo futuro de Embedded Signup (número propio). | Post-MVP |

---

## 6. Rutas de Sistema y Estados Especiales

| Ruta | Comportamiento |
|---|---|
| `/sesion-expirada` | Aviso amable con el Avatar cuando expira la cookie `HttpOnly`, conservando `?next=` para volver a donde estaba tras hacer login. |
| `/404` | Pantalla amigable con el Avatar ofreciendo volver a la portada o al Dashboard. |
