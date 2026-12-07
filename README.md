# ⚽ Futebol Analytics

Plataforma de estatísticas de futebol que combina **rastreamento por vídeo** (visão computacional) com **sensores nos atletas** (GPS, IMU e frequência cardíaca) para gerar relatórios físicos, fisiológicos, técnicos e táticos por jogador.

**🔗 Demo ao vivo: https://fer23d.github.io/futebol-analytics/**

> Por enquanto o dashboard roda com uma **partida simulada**, fisicamente plausível e com os defeitos reais de cada fonte. Assim dá para desenhar o produto antes de ter dados de verdade.

## Rodando

```bash
npm install
npm run dev      # http://localhost:5180
npm test         # testes do simulador e das métricas
npm run build
```

## O que tem no dashboard

| Aba | O que mostra |
|---|---|
| **Time** | Cadastro de times por **modalidade** (campo 11, society 7, futsal 5) com as regras de cada uma. **Prancheta tática interativa**: arraste os jogadores, solte um sobre o outro para trocar, use os esquemas pré-definidos (7 de campo, 4 de society, 4 de futsal) e grave os seus. Banco de reservas no limite da regra. A partida simulada segue a modalidade do time ativo (quadra, duração e ritmo próprios) |
| **Elenco** | Cadastro de atletas do time ativo (validação, FC máx. estimada, zonas de FC, consentimento LGPD, responsável para menores). Salvo só no navegador, com exportar/importar |
| **Partida** | Replay 2D animado dos 22 atletas e da bola, com linha do tempo clicável (finalizações e gols), velocidade de 1× a 60×, rastro e painel ao vivo do atleta (velocidade, FC, distância) |
| **Jogador** | 12 KPIs comparados com a média da posição, mapa de calor, mapa de ações (passes, finalizações, desarmes), distância por bloco, velocidade, FC e zonas de FC |
| **Comparar** | Radar de percentis e tabela lado a lado entre dois atletas quaisquer |
| **Equipe** | Resumo dos times, distância por atleta, posicionamento médio (desenho tático real) e tabela ordenável |
| **Vídeo × Sensor** | O que cada fonte mede, onde cada uma falha e o erro de cada uma contra a referência |
| **Relatório** | Relatório individual pronto para imprimir em PDF, com destaques gerados automaticamente |

Filtros globais: **período** (jogo todo, 1º tempo, 2º tempo, últimos 15') e **fonte de dados** (vídeo, sensor ou fusão). O botão **Nova partida** gera outro jogo, e há tema claro e escuro.

### Partida real

Em **📂 Partida → Importar arquivo de partida** o site abre um jogo de verdade no lugar da simulação: grave o jogo
com câmera fixa, rode o vídeo (`services/vision`) e os coletes (`services/sensors`) e junte tudo com
`services/merge/build_match.py`. Funciona só com vídeo, só com sensores ou com os dois. Passo a passo em
[services/merge/README.md](services/merge/README.md); formato do arquivo em
[docs/schema/partida.schema.json](docs/schema/partida.schema.json). O mesmo menu baixa a partida aberta nesse
formato, para servir de modelo.

## Estrutura

```
apps/web/            dashboard (React + TypeScript + Vite + Recharts)
  src/domain/        tipos do domínio
  src/data/          simulador · fusão das fontes · métricas (+ testes)
  src/views/         uma tela por aba
services/vision/     vídeo → posições em metros (YOLO + ByteTrack + homografia)
services/sensors/    CSV dos coletes → posições em metros + sincronização com o vídeo
services/merge/      vídeo + sensores → arquivo de partida que o site importa (📂 Partida)
docs/                arquitetura, sensores, roadmap, schema JSON
```

## Documentação

- [Arquitetura e LGPD](docs/ARQUITETURA.md)
- [Vale a pena usar sensores?](docs/SENSORES.md)
- [Roadmap](docs/ROADMAP.md)
- [Contrato de dados](docs/schema/tracking.schema.json)
