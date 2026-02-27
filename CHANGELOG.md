# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo.

## [Unreleased]

### Added
- Documento de QA manual guiado y checklist de regresion (`docs/qa-regression-checklist.md`).
- Plan de hardening/release Dia 10 (`docs/day10-hardening-release-plan.md`).
- Guia de ejecucion, testing y arquitectura (`docs/run-test-architecture.md`).
- Release notes de cierre Dia 10 (`docs/release-notes-day10.md`) y plantilla reutilizable (`docs/release-notes-template.md`).
- README raiz con quick start y mapa de documentacion.

### Changed
- Dia 9: mejoras de accesibilidad y teclado (BookSelector, modales, focus visible consistente, labels ARIA en botones icon-only).
- Dia 8: tipado fuerte y reduccion de `any` en parsing de engine, PGN y hooks de juego.
- Dia 7: limpieza de backend legado y consolidacion de arquitectura wrapper-only para Stockfish.
- Dia 6: reemplazo de `prompt/confirm/alert` por modales controlados en React.
- Dia 5: extraccion de hooks compartidos para libros y estudio seleccionado (`useBooks`, `useSelectedBook`).

### Notes
- Flujo de engine vigente: frontend -> wrapper HTTP Stockfish en `localhost:9000`.
- Validar release con `npm run lint`, `npm run test` y checklist manual de QA.
