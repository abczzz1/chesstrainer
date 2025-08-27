import React from 'react';

export function ImportDebug(props: {
  visible: boolean;
  logs: string[];
  summary: { total: number; enriched: number; unchanged: number; errors: number } | null;
  onClose: () => void;
}) {
  if (!props.visible) return null;
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 9999,
    }}>
      <div style={{
        width: 'min(900px, 90vw)', height: 'min(70vh, 700px)',
        background: 'white', color: '#111827', borderRadius: 8, boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
        display: 'flex', flexDirection: 'column'
      }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #eee', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong>Debug importación (Lichess Explorer)</strong>
          <button onClick={props.onClose} style={{ padding: '6px 10px' }}>Cerrar</button>
        </div>
        <div style={{ padding: 12, borderBottom: '1px solid #f2f2f2', display: 'flex', gap: 16, alignItems: 'center' }}>
          {props.summary ? (
            <>
              <span><strong>Total FEN:</strong> {props.summary.total}</span>
              <span><strong>Enriquecidos:</strong> {props.summary.enriched}</span>
              <span><strong>Sin cambios:</strong> {props.summary.unchanged}</span>
              <span><strong>Errores:</strong> {props.summary.errors}</span>
            </>
          ) : (
            <span>Procesando… se irá llenando el detalle abajo.</span>
          )}
        </div>
        <div style={{ padding: 12, flex: 1, minHeight: 0 }}>
          <pre style={{
            margin: 0, padding: 12, height: '100%', overflow: 'auto', background: '#0b1020', color: '#e6edf3',
            borderRadius: 6, fontSize: 12, lineHeight: 1.4
          }}>
            {props.logs.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </pre>
        </div>
      </div>
    </div>
  );
}
