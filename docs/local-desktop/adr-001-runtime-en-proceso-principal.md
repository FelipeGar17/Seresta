# ADR 001: Ubicación del runtime en el proceso principal (Fase 2)

- **Fecha:** 2026-11-10
- **Estado:** Aceptado para Fase 2 (revisable)

## Contexto

El plan exige `start/stop` del runtime desde la app de escritorio y considera que "un fallo del navegador no debe cerrar la app". Las opciones son ejecutar `createLocalRuntime` en el **proceso principal** de Electron o aislarlo en un **proceso hijo/utility process** con IPC.

## Decisión

Ejecutar el runtime en el **proceso principal** en la Fase 2.

## Justificación

- **Simplicidad y recursos:** menor sobrecarga (un proceso menos, sin duplicar carga de módulos/IPC de dominio), alineado con "ahorrar recursos y flujo simple".
- **Integración directa:** el runtime ya es una composición inyectable con eventos; el main puede reenviar estado/eventos al renderer por IPC de lista blanca sin un protocolo adicional completo.
- **Riesgo acotado:** `whatsapp-web.js` gestiona su propio navegador/Chromium; el runtime incluye manejo de errores, reconexión y cierre limpio. Un fallo fatal del conector se reporta como estado de error y no implica, por sí mismo, caída del proceso principal.

## Consecuencias

- Si se observan caídas del main asociadas al runtime/Chromium, migrar a `utilityProcess`/proceso hijo en una fase posterior, manteniendo la misma interfaz `start/stop/eventos` y moviendo solo la composición.
- El renderer nunca accede al runtime directamente; toda interacción pasa por preload/IPC validado.

## Revisión futura

Evaluar aislamiento en proceso hijo si el piloto muestra inestabilidad o si se requiere mayor tolerancia a fallos.
