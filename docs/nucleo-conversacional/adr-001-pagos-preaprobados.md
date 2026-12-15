# ADR-001 — Pre-aprobación asistida de comprobantes de pago por internet

- **Estado:** Diseño preliminar acordado (14/12/2026) — **no implementar** hasta validar en campo el modelo de cuentas/comisiones con barberías reales y coordinar contratos compartidos.
- **Ámbito:** `src/core/` (contratos y validación determinística) y puntos de integración con `Seresta Local (Electron)` y `Seresta Intermediario (Cloudflare + Meta)`.

## 1. Principio de producto y alcance

Seresta **no actúa como pasarela de pagos**, no custodia dinero, no procesa devoluciones ni cobra comisión por transacción:

1. El cliente transfiere directamente a los medios propios configurados por el negocio o barbero (Llaves Bre-B, Nequi, Daviplata, Bancolombia, PSE, link propio de Wompi/Bold, etc.) y envía la captura del comprobante por WhatsApp.
2. El sistema **extrae los datos visibles** de la captura y ejecuta una **pre-validación automática** contra la configuración del negocio.
3. Si el comprobante no cumple los requisitos mínimos (imagen repetida, monto insuficiente, cuenta/llave distinta, fecha antigua, estado no exitoso o referencia ya usada), el bot lo informa de inmediato al cliente para que envíe un comprobante válido sin interrumpir al barbero.
4. Si cumple todos los filtros (**pre-aprobado**), separa el horario y notifica al propietario/barbero. **La aceptación o rechazo final siempre la toma el propietario/barbero** tras verificar el ingreso real en su cuenta.

## 2. Comparación de alternativas técnicas (imagen → datos)

| Criterio | A. OCR local puro (`tesseract.js` / WASM) | B. OCR Cloud clásico (Cloud Vision / Textract) | C. IA Multimodal económica con JSON estricto (Gemini Flash-Lite / Flash, GPT-4o-mini) |
| --- | --- | --- | --- |
| **Costo aprox. por 1.000 comprobantes** | **\$0 USD** | ~\$1.50 USD (~$6.500 COP) | **~\$0.10 – \$0.30 USD (~$450 – $1.500 COP)** redimensionando a ~1024 px |
| **Precisión en bancos/billeteras de Colombia** | **Baja/Media y frágil.** Falla en modo oscuro, fondos de color o fotos a otra pantalla; mezcla columnas y confunde remitente con destinatario. | **Alta en lectura de texto**, pero entrega texto plano: exige programar y mantener parsers/regex por cada app bancaria cuando cambia su diseño. | **Muy alta.** Comprende Nequi, Llaves Bre-B, Bancolombia, Daviplata, PSE y Wompi sin plantillas por banco; distingue quién envía vs. quién recibe. |
| **Compatibilidad Local (Electron) + Intermediario (Workers)** | Viable en Electron; pesado en CPU/memoria WASM para Cloudflare Workers. | Sí (HTTPS). | **Idéntica en ambos productos** (`fetch` HTTPS desde el adaptador). |
| **Privacidad** | 100 % local. | Sale a nube del proveedor OCR. | Sale a la API (enviar **únicamente** los bytes de la captura redimensionada, nunca historial de conversación ni datos del contacto; informar en términos del negocio). |

### Decisión técnica acordada: Enfoque Híbrido en 3 capas

1. **Capa 0 — Filtro local de costo \$0 (antes de invocar IA):**
   - Solo descargar/procesar imágenes cuando la conversación esté explícitamente en estado de espera de comprobante (stickers, fotos o audios fuera de ese paso consumen **0 llamadas a IA**).
   - Validar MIME/dimensiones razonables y calcular hash **`SHA-256`** de los bytes de la imagen: si ese archivo exacto ya fue registrado antes, rechazar de inmediato a costo \$0.
2. **Capa 1 — Extractor multimodal económico (`src/connectors/`, fuera de `src/core/`):**
   - La IA **nunca decide si aprueba el pago** (mitigación contra *prompt injection* visual en capturas editadas).
   - Con temperatura `0` y esquema JSON estricto, **solo extrae**: `isPaymentReceipt`, `visibleStatus` (`approved` | `pending` | `rejected` | `unknown`), `amount`, `currency`, `visibleRecipient` (nombre, celular, llave o dígitos visibles), `visibleDateTime`, `referenceId` y `institution`.
   - **Seguridad de credenciales:** nunca empaquetar una API Key propia quemada dentro del instalador `.exe` de Electron (usar proxy ligero autenticado por licencia o clave configurada por el local; en Cloudflare Workers vive en secretos del Worker).
3. **Capa 2 — Pre-validación 100 % determinística (`src/core/`):**
   - El núcleo recibe solo el contrato tipado `ExtractedPaymentReceipt` a través de un puerto puro (`PaymentReceiptInspector`) y valida en TypeScript:
     - `isPaymentReceipt === true` y `visibleStatus === 'approved'`.
     - `amount >= montoMinimoEsperado` en la moneda configurada (`COP`).
     - Coincidencia del destinatario contra los medios configurados, **soportando enmascaramiento bancario** habitual en Colombia (p. ej. últimos 4 dígitos `***4567` o iniciales del titular `Cri***`).
     - Ventana temporal válida del comprobante resuelta con `business-time.ts`.
     - Unicidad de `(institution, referenceId)` en el repositorio local (`SQLite` / `D1`) para impedir reutilizar un pago real en dos citas distintas (p. ej. foto tomada desde otro ángulo para cambiar el `SHA-256`).

## 3. Bloqueo del hueco en 2 fases (protección de agenda + ahorro de cuota de Google Calendar)

Para evitar que otro cliente o una cita presencial ocupen el espacio mientras el propietario verifica el pago, sin desperdiciar la cuota diaria de Google Calendar en intentos abandonados:

1. **Fase 1 — Espera de captura del cliente (ventana corta, p. ej. 10 min):**
   - El hueco se reclama únicamente en la base local (`SQLite` en Local / `D1` en Intermediario).
   - Como el motor ya cruza Google Calendar + reservas locales que bloquean (`listBlockingAppointments`), **ningún otro cliente por WhatsApp puede tomar ese horario**.
   - **0 escrituras en Google Calendar:** si el cliente desiste y nunca envía comprobante, el bloqueo local vence sin haber consumido cuota de Calendar.
2. **Fase 2 — Comprobante pre-aprobado esperando confirmación del propietario/barbero (ventana larga):**
   - Apenas el comprobante supera la pre-validación determinística, se crea el evento en el Google Calendar del barbero con prefijo visible: `⏳ [POR VERIFICAR PAGO] Cita - <Cliente>`.
   - Así el barbero lo ve de inmediato en el calendario de su celular y **no agenda encima a un cliente presencial** aunque tarde 30–60 minutos en revisar su banco.
   - Al cliente se le informa que su comprobante coincidió, que su horario ya quedó separado y que recibirá confirmación apenas el negocio verifique el ingreso.
   - Cuando el propietario/barbero confirma, la reserva pasa a `confirmed` definitiva (y si excepcionalmente rechaza por captura fraudulenta, se elimina el evento de Calendar, se libera el hueco y se notifica al cliente).

## 4. Canal de confirmación del propietario/barbero y ahorro de mensajes de Meta

- **En Seresta Local (Electron):**
  - Bandeja **«Pagos por verificar»** directamente en la interfaz de escritorio Electron (leyendo el mismo SQLite local), mostrando la imagen del comprobante, los datos extraídos verificados y botones **Confirmar / Rechazar**, acompañada de alerta visual/notificación de Windows. Costo de mensajería: **\$0** (opcionalmente aviso a un WhatsApp administrador secundario si el negocio lo configura).
- **En Seresta Intermediario (Cloudflare + Meta Cloud API):**
  - Confirmación desde un panel web ligero del negocio (con notificaciones web) para **ahorrar plantillas pagas de Meta** hacia el barbero/propietario.
  - La notificación final de cita confirmada hacia el **cliente** por WhatsApp sale **sin costo adicional en Meta (\$0)** siempre que el propietario confirme dentro de la ventana de atención al cliente de 24 horas abierta por el último mensaje del cliente.

## 5. Modelo de configuración y punto pendiente de validación en campo

Para soportar tanto barberías con **caja única del propietario** (liquidación posterior de porcentajes por corte) como barberías con **recaudo directo por barbero** (alquiler de silla), la futura configuración seguirá la misma herencia ya usada en `horariosAtencion`:

- **Nivel negocio (`negocio.json`):** política de pago por defecto (`modo`: `'desactivado'` | `'opcional'` | `'obligatorio'`, regla de monto mínimo `%` / fijo / `100 %`, y lista de cuentas/llaves receptoras). Inicialmente el modo recomendado por defecto cuando un local active pagos será **`opcional`**, permitiendo que cada propietario lo pase a `obligatorio` con sus montos mínimos si lo desea.
- **Nivel barbero (opcional):** override de política/monto o cuentas propias cuando el local opere con recaudo individual por barbero; si se omite, hereda del negocio.

### Requisitos previos antes de iniciar implementación

1. **Validación de campo con barberías:** confirmar con propietarios/barberos reales cómo reparten y reciben transferencias en el día a día (caja central del dueño vs. Nequi por barbero, y preferencia entre anticipo fijo anti-inasistencia vs. pago total).
2. **Coordinación entre líneas (`AGENTS.md`):** acordar en zona compartida (`src/core/types.ts`, `src/config/load-config.ts` y `whatsapp-connector.ts`) la recepción de adjuntos de imagen antes de escribir código en `src/core/`, `Local` o `Intermediario`.
