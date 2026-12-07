import { useEffect, useRef, useState } from 'react';
import type { Match } from '../domain/types';
import { toMatchFile } from '../data/matchFile';

const DOCS = 'https://github.com/Fer23d/futebol-analytics/tree/main/services/merge#readme';

/**
 * Menu "Partida" do topo: importar um arquivo de partida real, voltar para a simulação e
 * baixar a partida aberta no formato de importação (serve de modelo).
 */
export function MatchMenu({
  match,
  onImport,
  onBackToSim,
  busy,
}: {
  match: Match;
  onImport: (file: File) => void;
  onBackToSim: () => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const downloadTemplate = () => {
    const blob = new Blob([JSON.stringify(toMatchFile(match))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `partida-${match.kind === 'imported' ? 'importada' : 'simulada'}-${match.modality}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setOpen(false);
  };

  return (
    <div className="menu-wrap" ref={boxRef}>
      <button className="btn" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog" disabled={busy}>
        {busy ? 'Lendo…' : '📂 Partida'}
      </button>
      {open && (
        <div className="menu-panel" role="dialog" aria-label="Partida">
          <p className="menu-title">Partida real</p>
          <p className="muted small">
            Grave o jogo, rode o vídeo e os sensores nos scripts de <code>services/</code> e importe aqui o arquivo gerado.{' '}
            <a href={DOCS} target="_blank" rel="noreferrer">
              Como gerar o arquivo
            </a>
          </p>
          <button
            className="btn primary block"
            onClick={() => {
              fileRef.current?.click();
            }}
          >
            Importar arquivo de partida (.json)
          </button>
          {match.kind === 'imported' && (
            <button
              className="btn block"
              onClick={() => {
                onBackToSim();
                setOpen(false);
              }}
            >
              Fechar partida importada e voltar à simulação
            </button>
          )}
          <a className="btn block" href="#identificar" onClick={() => setOpen(false)} title="Para as trajetórias do vídeo que o script não reconheceu">
            Identificar atletas do vídeo
          </a>
          <hr />
          <button className="btn block" onClick={downloadTemplate} title="O mesmo formato que o site importa">
            Baixar a partida aberta neste formato (modelo)
          </button>
          <p className="muted small">
            A partida importada fica só neste navegador. Nada é enviado para servidor.
          </p>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onImport(f);
            setOpen(false);
          }
          e.target.value = '';
        }}
      />
    </div>
  );
}
