# Dia 10 - Hardening y Release Plan

## Objetivo
Cerrar el ciclo de estabilizacion para release con:
1. QA manual guiado + checklist de regresion
2. Documentacion operativa y tecnica
3. Notas de release con changelog y evidencias

## Alcance

### A) QA manual guiado
- Ejecutar `docs/qa-regression-checklist.md`
- Registrar resultado por bloque (PASS/FAIL)
- Documentar incidencias con pasos de reproduccion

### B) Documentacion

1. Como correr
- Requisitos
- Comandos de arranque frontend + engine
- Variables de entorno relevantes

2. Como testear
- Lint (`npm run lint`)
- Test unitario (`npm run test`)
- Que cubren las pruebas actuales

3. Arquitectura
- Frontend (components/hooks/lib)
- Flujo de datos de entrenamiento y estudios
- Dependencias externas (Explorer / wrapper Stockfish)

### C) Notas de release + changelog
- Resumen por dias de trabajo
- Lista de cambios funcionales/no funcionales
- Riesgos conocidos y mitigaciones
- Checklist QA adjunto y evidencia de lint/test

## Checklist de ejecucion Dia 10

- [ ] QA manual completado y firmado
- [ ] Docs actualizadas (run/test/arquitectura)
- [ ] CHANGELOG actualizado
- [ ] Notas de release redactadas
- [ ] Validacion final de build/lint/tests

## Definition of Done

- No regresiones bloqueantes
- Documentacion suficiente para onboarding rapido
- Notas de release listas con trazabilidad clara
