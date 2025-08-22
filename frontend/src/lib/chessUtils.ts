export function fenKeyFromFull(fenFull: string): string {
  const parts = fenFull.split(' ');
  return parts.slice(0, 4).join(' ');
}

export function parseUci(uci: string): { from: string; to: string; promotion?: 'q'|'r'|'b'|'n' } | null {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
  if (!m) return null;
  const [, from, to, promo] = m;
  return promo ? { from, to, promotion: promo as any } : { from, to };
}
