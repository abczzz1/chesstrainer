# Plantilla de Release Notes

Copia y pega este formato para documentar cada cierre de version.

## 1) Resumen ejecutivo

- Objetivo del release:
- Estado del release:

## 2) Cambios incluidos

### Funcionales
- 

### No funcionales (calidad, accesibilidad, tipado, DX)
- 

## 3) Resumen por fases/dias

- Fase/Dia 1:
- Fase/Dia 2:
- Fase/Dia 3:

## 4) Validacion de calidad

Checklist manual ejecutado: `docs/qa-regression-checklist.md`

- Estado final QA: PASS / FAIL
- Casos manuales destacados:
  - 

Evidencia tecnica (comandos ejecutados):

```bash
npm run lint
npm run test
npm run build
```

Resultados:
- Lint:
- Test:
- Build:

## 5) Riesgos residuales y mitigaciones

1. Riesgo:
   - Mitigacion:
2. Riesgo:
   - Mitigacion:

## 6) Impacto y compatibilidad

- Breaking changes: Si / No
- Migraciones requeridas: Si / No
- Impacto en datos locales (Dexie):

## 7) Checklist de cierre de version

- [ ] QA manual completo y adjunto
- [ ] Lint/Test/Build en verde
- [ ] Changelog actualizado (`CHANGELOG.md`)
- [ ] Documentacion actualizada
- [ ] Riesgos residuales documentados
