# QA Manual Guiado + Checklist de Regresion (Dia 10)

Fecha: ____ / ____ / ______
Tester: ____________________
Branch/Commit: ____________________

## 0) Preparacion

- [ ] Levantar wrapper/engine (`npm run engine:up` en `frontend` o equivalente Docker)
- [ ] Levantar frontend (`npm run dev`)
- [ ] Confirmar app accesible en navegador
- [ ] Limpiar estado previo (reiniciar partida, revisar estudio seleccionado)

## 1) Smoke test (2-3 min)

- [ ] La app carga sin errores visibles
- [ ] Navegacion principal responde correctamente
- [ ] No hay errores en consola al cargar pantalla principal

## 2) Entrenamiento (modo libro)

- [ ] Elegir color blancas/negras y empezar
- [ ] Jugar una jugada correcta de libro (aceptada)
- [ ] Jugar una jugada incorrecta (feedback correcto)
- [ ] Boton de ayuda muestra pistas esperadas
- [ ] "Mostrar jugada correcta" mueve y deshace sin romper estado
- [ ] Undo de jugada del ordenador funciona
- [ ] Undo de jugada completa funciona
- [ ] Reiniciar vuelve estado inicial limpio
- [ ] Log de jugadas se actualiza coherentemente

## 3) Modo Masa (Explorer)

- [ ] Activar modo masa
- [ ] Si hay datos, se muestra distribucion y juega una variante valida
- [ ] Si no hay datos, finaliza modo masa con mensaje correcto
- [ ] Retry en error vuelve a intentar sin bloquear UI
- [ ] Desactivar modo masa retorna a flujo normal sin artefactos

## 4) Estudios / PGN

- [ ] Selector de estudio abre/cierra y permite seleccionar opcion
- [ ] Crear estudio (nombre valido) funciona
- [ ] Crear estudio (nombre invalido/vacio) muestra error
- [ ] Importar PGN valido crea/actualiza estudio
- [ ] Importar PGN invalido muestra error controlado
- [ ] Exportar PGN del estudio seleccionado descarga archivo
- [ ] Borrar estudio pide confirmacion y elimina correctamente

## 5) Modales y formularios

- [ ] Todos los modales abren con foco en elemento util
- [ ] `Esc` cierra modal cuando corresponde
- [ ] `Tab` y `Shift+Tab` quedan dentro del modal (focus trap)
- [ ] Al cerrar modal, el foco vuelve al control anterior
- [ ] Mensajes de error/validacion son legibles

## 6) Accesibilidad y teclado

- [ ] Todos los botones icon-only tienen etiqueta accesible (lectores)
- [ ] Focus visible claro y consistente en botones/inputs/dropdowns
- [ ] Book selector: flechas, enter/espacio, home/end, esc, tab
- [ ] No hay trampas de foco fuera de modales

## 7) Contraste/lectura (quick pass)

- [ ] Texto principal y secundario legibles en fondos base
- [ ] Botones primarios y danger legibles (normal/hover)
- [ ] Indicador de foco visible en fondos panel y fondo principal
- [ ] Textos auxiliares (meta/estado/error) legibles

## 8) Responsive rapido

- [ ] Desktop: layout estable sin solapes
- [ ] Mobile/tablet: controles usables y sin cortes graves
- [ ] Scrolls y paneles funcionan sin bloqueos

## 9) No regresiones tecnicas

- [ ] `npm run lint` OK
- [ ] `npm run test` OK
- [ ] Sin errores nuevos en consola durante pruebas manuales

## Resultado final

- Estado general: [ ] PASS   [ ] FAIL
- Riesgos abiertos:
  - 
- Notas:
  - 
