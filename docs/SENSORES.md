# Vale a pena usar sensores nos atletas?

**Resposta curta: sim, como complemento ao vídeo, e não como substituto.** Uma fonte cobre o ponto cego da outra.

## O que cada fonte entrega

| | Vídeo (visão computacional) | Sensor (colete GPS + IMU + cinta) |
|---|---|---|
| Posição e distância | ✓ (some quando o atleta é encoberto) | ✓ (viés de cerca de 0,5 m, sempre presente) |
| Velocidade e sprints | ✓ (derivada da posição, com ruído) | ✓✓ (Doppler, bem precisa) |
| Acelerações, impactos, saltos | fraco | ✓✓ (IMU a 100 Hz ou mais) |
| Frequência cardíaca e carga interna | ✗ | ✓ |
| Bola, passes, finalizações | ✓ | ✗ |
| Adversários | ✓ | ✗ (só quem veste o colete) |
| Contexto tático | ✓ | ✗ |
| Custo por atleta | ~0 | alto (colete + licença) |
| Funciona em ginásio / estádio coberto | ✓ | GPS ✗ (precisa de LPS/UWB) |

## Por que fundir as duas fontes

1. **O sensor cobre as lacunas do vídeo.** Na simulação, o vídeo enxerga cada atleta ~97% do tempo. Nos 3% restantes (aglomeração na área, saída de quadro) a distância calculada só com vídeo sai de 5% a 10% menor que a real.
2. **O vídeo corrige o viés do GPS.** Onde as duas fontes existem, a média ponderada pela variância de cada uma aproxima a posição da real.
3. **O sensor traz a fisiologia.** A frequência cardíaca, o tempo em cada zona e o Player Load explicam *por que* o atleta caiu de rendimento no 2º tempo, coisa que o vídeo não mostra.
4. **O vídeo traz o técnico e o tático.** Sem ele não há passes, xG nem mapa de ações.

A aba **Vídeo × Sensor** do dashboard demonstra isso com os dados de cada atleta.

## Como sincronizar as fontes

- Relógio: o colete grava em UTC e a câmera tem um timestamp. O apito inicial vira o instante t = 0.
- Ajuste fino: correlação cruzada entre a velocidade medida pelo GPS e a velocidade derivada do vídeo (`services/sensors/ingest.py → estimate_offset`). A precisão fica em ±1 s.
- Identidade: o colete já sabe quem é o atleta. Com isso, ele pode **rotular automaticamente o track do vídeo** que mais se correlaciona com ele. É o maior ganho prático, porque elimina o "quem é quem" manual.

## Sugestões de hardware

- **Profissional:** Catapult, STATSports ou Polar Team Pro. São caros, mas têm API e exportação em CSV.
- **Base / amador:** coletes GPS de 10 Hz mais baratos, ou só cintas cardíacas Bluetooth (Polar H10, Garmin HRM). Isso já entrega a parte fisiológica, e o vídeo cobre o resto.
- **Ambiente coberto:** sistemas LPS/UWB (âncoras ao redor da quadra).

## Cuidados

- **LGPD:** frequência cardíaca é **dado de saúde**, classificado como dado sensível. Isso exige consentimento específico (dos responsáveis, no caso de menores), finalidade clara, acesso restrito e direito de exclusão.
- Os dados não podem ser usados contra o atleta (por exemplo, numa negociação contratual) sem que isso esteja explícito no termo de consentimento.
