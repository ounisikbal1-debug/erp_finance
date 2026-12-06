export function calculateRetirementCssGain(
  monthlyNetTaxable: number,
  monthlyRetirementBenefit: number,
  cssRatePercent: number,
) {
  // CSS = 0,5 % du net imposable mensuel (après toutes déductions, simulateur TN)
  const css = Math.round((monthlyNetTaxable * (cssRatePercent / 100)) * 1000) / 1000;
  // cssBeforeRetirementGain = CSS sans avantage retraite (base = net imposable + avantage)
  const cssBeforeRetirementGain = Math.round(((monthlyNetTaxable + monthlyRetirementBenefit) * (cssRatePercent / 100)) * 1000) / 1000;

  return {
    cssBeforeRetirementGain,
    css,
    gainCss: Math.max(0, Math.round((cssBeforeRetirementGain - css) * 1000) / 1000),
  };
}
