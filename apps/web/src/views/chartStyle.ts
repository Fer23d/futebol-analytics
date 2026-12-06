import type { VizTheme } from '../theme/theme';

/** Estilo comum dos gráficos: grade discreta, eixos recessivos, texto nas cores de texto. */
export function chartProps(theme: VizTheme) {
  return {
    margins: { margin: { top: 8, right: 16, left: 0, bottom: 0 } },
    grid: { stroke: theme.grid, vertical: false },
    axis: {
      stroke: theme.axis,
      tick: { fill: theme.text2, fontSize: 11 },
      tickLine: false,
    },
  };
}

export function tooltipStyle(theme: VizTheme) {
  return {
    contentStyle: {
      background: theme.surface,
      border: `1px solid ${theme.axis}`,
      borderRadius: 8,
      color: theme.text,
      fontSize: 12,
      boxShadow: '0 4px 16px rgba(0,0,0,.25)',
    },
    labelStyle: { color: theme.text2 },
    itemStyle: { color: theme.text },
  };
}
