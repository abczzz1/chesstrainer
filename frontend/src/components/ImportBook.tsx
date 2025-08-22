import React, { useMemo, useState } from 'react';
import { addBook } from '../lib/db';
import { parsePgnToBook } from '../lib/pgnImport';

export function ImportBook({ onImported }: { onImported: (id: number) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const canImport = useMemo(() => !!file && name.trim().length > 0 && !busy, [file, name, busy]);

  const handleFile = async (f: File) => {
    setFile(f);
    setMsg(null);
    try {
      const text = await f.text();
      // Try to infer a name from tags
      const m = /\[(?:StudyName|Event|Opening)\s+"([^"]+)"\]/.exec(text);
      if (m && !name) setName(m[1]);
    } catch (e) {
      // ignore
    }
  };

  const doImport = async () => {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const text = await file.text();
      const bookData = parsePgnToBook(text, name.trim());
      const id = await addBook(bookData);
      setMsg(`Importado: ${name} (movimientos indexados: ${Object.keys(bookData.positions).length})`);
      onImported(id);
      setFile(null);
    } catch (e: any) {
      console.error(e);
      setMsg(`Error al importar: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="import-book">
      <label className="file-input">
        <span>PGN:</span>
        <input
          type="file"
          accept=".pgn,.PGN,text/plain"
          onChange={(e) => e.target.files && e.target.files[0] && handleFile(e.target.files[0])}
        />
      </label>
      <input
        type="text"
        placeholder="Nombre del libro"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button disabled={!canImport} onClick={doImport}>{busy ? 'Importando…' : 'Importar'}</button>
      {msg && <div className="msg">{msg}</div>}
    </div>
  );
}
