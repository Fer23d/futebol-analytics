# Roadmap

## Fase 0: protótipo (✓ este repositório)
- [x] Dashboard interativo com dados simulados (replay, jogador, comparação, equipe, fontes, relatório)
- [x] Modelo de fusão vídeo + sensor
- [x] Esqueletos dos serviços de visão e de sensores
- [x] Cadastro de atletas e escalação (salvo no navegador)
- [x] Times por modalidade (campo, society, futsal) e prancheta tática com esquemas gravados
- [x] Simulação de partida e relatórios para futsal (40 × 20 m, 2 × 20 min) e society (50 × 30 m, 2 × 25 min)
- [ ] Futsal indoor: trocar GPS por LPS/UWB (sem sinal de satélite em ginásio)

## Fase 1: primeiro jogo real
- [ ] Gravar uma partida com câmera fixa e alta (que mostre o campo inteiro)
- [ ] Rodar `services/vision` e ajustar a calibração
- [x] Tela de **identificação** no site (📂 Partida → Identificar atletas do vídeo): clicar na trajetória e escolher o atleta; gera o `video.assign`
- [x] Importar partida real (vídeo + sensores) no dashboard — `services/merge` + botão 📂 Partida
- [ ] Marcação semiautomática de eventos (passe, chute, desarme) na linha do tempo

## Fase 2: sensores
- [ ] Integrar com um fornecedor de colete ou com cintas cardíacas Bluetooth
- [x] Rotular os tracks do vídeo automaticamente pela correlação com o colete
- [ ] Histórico de carga semanal (ACWR) e alertas de risco de lesão

## Fase 3: produto
- [ ] Backend (FastAPI + PostgreSQL/TimescaleDB), autenticação por clube
- [ ] Temporada: evolução do atleta jogo a jogo
- [ ] Detecção automática de eventos com IA
- [ ] Relatório de scout exportável (PDF) e compartilhável
- [ ] App do atleta (ver o próprio relatório)
