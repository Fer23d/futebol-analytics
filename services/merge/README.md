# Partida real: do jogo gravado ao site

Este passo junta o **vídeo** e os **sensores** de um jogo num único arquivo, que você abre no site em
**📂 Partida → Importar arquivo de partida**. Tudo roda no seu computador; o site não envia o arquivo para lugar nenhum.

```
câmera ──► services/vision/pipeline.py ──► tracking.json ─┐
                                                          ├─► services/merge/build_match.py ──► partida-completa.json ──► site
coletes ─► services/sensors/ingest.py ───► sensor-*.json ─┘                 ▲
                                                               partida.json (times, atletas, lado de ataque)
```

Dá para usar **só vídeo** (sem coletes) ou **só sensores** (sem câmera). Com só vídeo você tem posição,
distância, velocidade e mapa de calor de todo mundo; com sensor entram frequência cardíaca, carga e
velocidade mais precisa.

## Passo a passo

### 1. No jogo

- **Câmera fixa**, num ponto alto, pegando o campo inteiro, **sem zoom e sem mexer**. 4K e 30 fps ou mais.
  Campo grande: duas câmeras (uma por metade) dão resultado melhor.
- **Coletes**: ligue todos antes do aquecimento. No apito inicial, anote o horário (ou faça um sinal visível
  para a câmera com todos os coletes juntos, como um salto).
- **Futsal / ginásio**: GPS não funciona coberto. Use sensor de posicionamento interno (UWB/LPS) ou só a
  cinta cardíaca + vídeo para a posição.

### 2. Vídeo → `tracking.json`

```bash
cd services/vision
pip install -r requirements.txt
# calib.json: 4+ pontos do campo clicados na imagem e onde ficam em metros (veja calib.example.json)
python pipeline.py --video jogo.mp4 --calib calib.json --out tracking.json
# futsal/society: informe a quadra, ex.: --length 40 --width 20
```

### 3. Coletes → `sensor-<atleta>.json` (um por atleta)

```bash
cd services/sensors
pip install -r requirements.txt
python ingest.py --csv atleta10.csv --stadium estadio.json --player home-10 --kickoff 2026-12-06T19:00:00Z --out sensor-home-10.json
```

`estadio.json` tem a latitude/longitude dos cantos do campo (medidas uma vez por local) e, para quadra menor,
`length`/`width`.

### 4. Configuração da partida → `partida.json`

Copie [`partida.example.json`](partida.example.json) e preencha: times, atletas (o `id` do atleta é o mesmo
usado no `--player` do sensor), modalidade e **para que lado a casa atacou no 1º tempo** na imagem da câmera.
O script gira o campo no tempo certo para que a casa sempre apareça atacando para a direita.

### 5. Juntar tudo

```bash
cd services/merge
pip install -r requirements.txt
python build_match.py --config partida.json --video tracking.json \
    --sensor sensor-home-*.json --out partida-completa.json --report pendentes.csv
```

O script:

1. **Identifica pelo sensor** cada pedaço de trajetória do vídeo que anda junto com o colete de um atleta.
2. **Costura** os pedaços que sobraram (quando um some e outro aparece perto, logo depois e com o mesmo
   uniforme). Na dúvida, ele não junta: é melhor você identificar dois pedaços do que misturar dois atletas.
3. Lista as **trajetórias pendentes** (as mais longas primeiro, com início, fim, posição média e os
   `track_id`), na tela e em `pendentes.csv`.

### 6. Identificar quem falta

Quem não usa colete (adversários, por exemplo) aparece nas pendentes.

**Pelo site (mais fácil):** **📂 Partida → Identificar atletas do vídeo**. Arraste `tracking.json`,
`partida.json` e `pendentes.csv`. Para cada trajetória pendente, o site mostra onde ela anda no campo (como
na imagem da câmera) e o horário do jogo; abra o vídeo nesse horário, veja quem é e clique no atleta. Ele
sugere primeiro os atletas do time provável e avisa (⚠) quem já está em outra trajetória no mesmo horário.
Se uma trajetória juntou dois atletas, use **Separar pedaços**. No fim, **Baixar partida.json** e rode o
passo 5 de novo com ele. O andamento fica guardado no navegador.

**À mão:** abra o vídeo no tempo indicado, veja quem é e escreva em `video.assign` da configuração:

```json
"video": { "assign": { "12": "away-9", "57": "away-9", "3": "ignorar" } }
```

Use `"ignorar"` para árbitro, gandula e quem mais o vídeo detectar. Rode o passo 5 de novo, até as
pendentes que importam acabarem.

### 7. Abrir no site

**📂 Partida → Importar arquivo de partida** e escolha `partida-completa.json`. Todas as abas (replay,
jogador, comparação, equipe, vídeo × sensor, relatório) passam a usar o jogo real. A partida fica guardada
no navegador até você clicar em **voltar à simulação**.

## Sincronia de relógio

Se o colete e o vídeo não começam no mesmo segundo, use `--auto-sync`: o script compara a velocidade do
colete com a do vídeo e desloca o relógio do sensor (mostra quanto deslocou). Também dá para corrigir à mão
em `sensor_offsets`.

## O que ainda não vem do vídeo

O rastreamento entrega **posições**. Passes, finalizações e desarmes ainda não são detectados
automaticamente; se você anotar os eventos, eles podem ir em `events` na configuração (mesmo formato do
arquivo de partida, veja [`docs/schema/partida.schema.json`](../../docs/schema/partida.schema.json)).

## Testes

```bash
python -m unittest test_build_match.py
```

Para testar o caminho inteiro sem gravar um jogo, `apps/web/scripts/fake-raw-data.ts` gera, a partir de uma
partida simulada, arquivos iguais aos do vídeo e dos coletes (com trajetórias quebradas e troca de lado no
intervalo) e um gabarito de identificação:

```bash
cd apps/web
npx vite-node scripts/fake-raw-data.ts -- ../../tmp/raw futsal
cd ../../services/merge
python build_match.py --config ../../tmp/raw/partida.json --video ../../tmp/raw/tracking.json --sensor ../../tmp/raw/sensor-*.json --out ../../tmp/raw/partida-completa.json
```
