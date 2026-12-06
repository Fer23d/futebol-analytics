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
| **Elenco** | Cadastro de atletas (validação, FC máx. estimada pela idade, zonas de FC, consentimento LGPD, responsável para menores), escalação 4-3-3 no campo e opção de usar o elenco na partida. Salvo só no navegador, com exportar/importar JSON |
| **Partida** | Replay 2D animado dos 22 atletas e da bola, com linha do tempo clicável (finalizações e gols), velocidade de 1× a 60×, rastro e painel ao vivo do atleta (velocidade, FC, distância) |
| **Jogador** | 12 KPIs comparados com a média da posição, mapa de calor, mapa de ações (passes, finalizações, desarmes), distância por bloco, velocidade, FC e zonas de FC |
| **Comparar** | Radar de percentis e tabela lado a lado entre dois atletas quaisquer |
| **Equipe** | Resumo dos times, distância por atleta, posicionamento médio (desenho tático real) e tabela ordenável |
| **Vídeo × Sensor** | O que cada fonte mede, onde cada uma falha e o erro de cada uma contra a referência |
| **Relatório** | Relatório individual pronto para imprimir em PDF, com destaques gerados automaticamente |

Filtros globais: **período** (jogo todo, 1º tempo, 2º tempo, últimos 15') e **fonte de dados** (vídeo, sensor ou fusão). O botão **Nova partida** gera outro jogo, e há tema claro e escuro.

## Estrutura

```
apps/web/            dashboard (React + TypeScript + Vite + Recharts)
  src/domain/        tipos do domínio
  src/data/          simulador · fusão das fontes · métricas (+ testes)
  src/views/         uma tela por aba
services/vision/     vídeo → posições em metros (YOLO + ByteTrack + homografia)
services/sensors/    CSV dos coletes → posições em metros + sincronização com o vídeo
docs/                arquitetura, sensores, roadmap, schema JSON
```

## Documentação

- [Arquitetura e LGPD](docs/ARQUITETURA.md)
- [Vale a pena usar sensores?](docs/SENSORES.md)
- [Roadmap](docs/ROADMAP.md)
- [Contrato de dados](docs/schema/tracking.schema.json)
