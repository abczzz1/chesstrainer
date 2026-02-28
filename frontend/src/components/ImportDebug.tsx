import React from 'react';

export function ImportDebug(props: {
  visible: boolean;
  logs: string[];
  summary: {
    total: number;
    enriched: number;
    noPositionData: number;
    maxDepthReached: number;
    noMatch: number;
    noCurrentMoves: number;
    errors: number;
  } | null;
  onClose: () => void;
}) {
  if (!props.visible) return null;
  const logText = props.logs.join('\n');
  return (
    <div className="import-debug-shell" aria-live="polite">
      <div className="import-debug-panel">
        <div className="import-debug-header">
          <strong>Debug importación (Lichess Explorer)</strong>
          <button onClick={props.onClose} className="button-secondary">Cerrar</button>
        </div>
        <div className="import-debug-summary">
          {props.summary ? (
            <>
              <span><strong>Total FEN:</strong> {props.summary.total}</span>
              <span><strong>1) FEN existente en Lichess:</strong> {props.summary.enriched}</span>
              <span><strong>2) FEN existente en Lichess pero con movimientos que no están en el PGN Local:</strong> {props.summary.noMatch}</span>
              <span><strong>3) FEN no existente en Lichess:</strong> {props.summary.noPositionData}</span>
              <span><strong>4) Profundidad máx. alcanzada:</strong> {props.summary.maxDepthReached}</span>
              <span><strong>Errores API:</strong> {props.summary.errors}</span>
              <span><strong>FEN local sin jugadas (sin consulta API):</strong> {props.summary.noCurrentMoves}</span>
            </>
          ) : (
            <span>Procesando… se irá llenando el detalle abajo.</span>
          )}
        </div>
        <div className="import-debug-body">
          <pre className="import-debug-log" tabIndex={0}>{logText || 'Sin eventos todavía.'}</pre>
        </div>
      </div>
    </div>
  );
}
