export const analysisPanels = ['table', 'scenario'] as const;
export type AnalysisPanel = (typeof analysisPanels)[number];

// Only trusted component names enter OpenUI. Labels, values and tool output
// are passed through React context and can never become program text.
export function analysisProgram(panels: readonly AnalysisPanel[], allowScenario: boolean) {
  const components = ['Plot()'];
  for (const panel of new Set(panels)) {
    if (panel === 'table') components.push('Breakdown()');
    if (panel === 'scenario' && allowScenario) components.push('Savings()');
  }
  return 'root = Analysis([' + components.join(', ') + '])';
}
