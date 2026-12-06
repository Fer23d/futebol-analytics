# Arquitetura

```
             ┌────────────────────┐        ┌────────────────────┐
  vídeo ───► │ services/vision    │        │ services/sensors   │ ◄─── CSV dos coletes
             │ YOLO + ByteTrack   │        │ GPS→metros, 1 Hz   │
             │ homografia → m     │        │ sincronização      │
             └─────────┬──────────┘        └─────────┬──────────┘
                       │ tracking.json (fonte=video) │ tracking.json (fonte=sensor)
                       └──────────────┬──────────────┘
                                      ▼
                        ┌───────────────────────────┐
                        │ Fusão + identidade        │  track_id ↔ atleta (clique, OCR
                        │ (apps/web/src/data/       │  ou correlação com o colete)
                        │  sources.ts)              │
                        └─────────────┬─────────────┘
                                      ▼
                        ┌───────────────────────────┐
                        │ Métricas                  │  distância, HSR, sprints, FC,
                        │ (apps/web/src/data/       │  zonas, xG, passes, percentis…
                        │  metrics.ts)              │
                        └─────────────┬─────────────┘
                                      ▼
                        ┌───────────────────────────┐
                        │ Dashboard (apps/web)      │  replay, jogador, comparar,
                        │ React + Recharts + SVG    │  equipe, fontes, relatório
                        └───────────────────────────┘
```

## Pastas

| Pasta | O que tem |
|---|---|
| `apps/web` | Dashboard em React + TypeScript (Vite). Por enquanto roda 100% no navegador, com dados simulados |
| `apps/web/src/domain` | Tipos do domínio: atleta, evento, trilha por fonte |
| `apps/web/src/data` | Simulador, camada de fusão e cálculo das métricas, todos com testes (`npm test`) |
| `apps/web/src/views` | Uma tela por aba |
| `services/vision` | Pipeline de visão em Python (esqueleto) |
| `services/sensors` | Ingestão dos coletes e sincronização (esqueleto) |
| `docs/schema` | Contrato JSON entre os serviços e o app |

## Decisões

- **1 Hz como taxa comum.** É o suficiente para relatórios e replay, e tudo é reamostrado para ela. As acelerações finas continuam no sensor a 10 Hz ou mais, se for preciso.
- **Métricas como funções puras** `(partida, atleta, fonte, intervalo) → números`. Isso facilita testar e trocar o cálculo do navegador para o backend depois.
- **A fonte é um parâmetro de primeira classe.** Toda tela pode ser vista como vídeo, sensor ou fusão. Isso ajuda a vender o produto e a auditar os números.
- **Limiares padrão de mercado:** alta intensidade (HSR) acima de 19,8 km/h, sprint acima de 25,2 km/h, aceleração acima de 3 m/s².

## Próximo backend (quando sair do protótipo)

- **API:** FastAPI + PostgreSQL/TimescaleDB, já que as séries temporais crescem rápido.
- **Fila:** o processamento de vídeo roda em GPU (Celery/RQ ou um job na nuvem).
- **Armazenamento:** vídeo em object storage, com prazo de retenção definido.
- **Autenticação:** por clube, com perfis de comissão técnica, atleta e responsável.

## LGPD

- **Sem reconhecimento facial.** A identidade vem do número da camisa ou do colete. Biometria é dado sensível e não é necessária aqui.
- **FC e carga são dados de saúde.** Exigem consentimento específico, criptografia em repouso e acesso por papel.
- **Menores de idade:** consentimento dos responsáveis, com a finalidade escrita no termo.
- **Retenção:** apagar o vídeo bruto depois de processado. Os relatórios agregados podem ficar guardados.
