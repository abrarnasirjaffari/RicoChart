import type { Fill } from '@rico-chart/execution';

export interface EquityPoint {
  readonly time: number;
  readonly equity: number;
  readonly drawdownPct: number;
}

export interface BacktestMetrics {
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly totalReturnPct: number;
  readonly cagrPct: number;
  readonly annualizedVolatilityPct: number;
  readonly maxDrawdownPct: number;
  readonly totalFills: number;
  readonly closedTrades: number;
  readonly winRatePct: number;
  readonly profitFactor: number;
  readonly totalFees: number;
}

/** Seconds in a 365.25-day year; `time` on equity points is in UTC seconds. */
const SECONDS_PER_YEAR = 365.25 * 86400;

/**
 * Exact elapsed years spanned by an equity curve, from the first to the last
 * point. Returns 0 for curves too short to span any time, so callers can
 * treat single-bar and zero-duration curves as having no annualizable span.
 */
function elapsedYears(equityCurve: readonly EquityPoint[]): number {
  if (equityCurve.length < 2) return 0;
  const first = equityCurve[0]!;
  const last = equityCurve[equityCurve.length - 1]!;
  const spanSeconds = last.time - first.time;
  return spanSeconds > 0 ? spanSeconds / SECONDS_PER_YEAR : 0;
}

/**
 * Compound annual growth rate, in percent, from the exact UTC-seconds span
 * of the curve. Returns 0 when the curve spans no time or when either
 * endpoint equity is not positive (a growth ratio is undefined there).
 */
function computeCagrPct(initialCash: number, finalEquity: number, years: number): number {
  if (years <= 0 || initialCash <= 0 || finalEquity <= 0) return 0;
  return (Math.pow(finalEquity / initialCash, 1 / years) - 1) * 100;
}

/**
 * Annualized volatility of log returns, in percent. Per-period log returns
 * are accumulated with Welford's online algorithm (single pass, numerically
 * stable), then scaled by sqrt(periods per year), where periods per year is
 * the number of return intervals divided by the exact elapsed years. Returns
 * 0 when fewer than two returns exist, the curve spans no time, or any
 * equity value is not positive.
 */
function computeAnnualizedVolatilityPct(equityCurve: readonly EquityPoint[], years: number): number {
  if (equityCurve.length < 2 || years <= 0) return 0;

  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1]!.equity;
    const curr = equityCurve[i]!.equity;
    if (prev <= 0 || curr <= 0) return 0;
    const logReturn = Math.log(curr / prev);
    count++;
    const delta = logReturn - mean;
    mean += delta / count;
    m2 += delta * (logReturn - mean);
  }

  if (count < 2) return 0;
  const sampleStdDev = Math.sqrt(m2 / (count - 1));
  const periodsPerYear = count / years;
  return sampleStdDev * Math.sqrt(periodsPerYear) * 100;
}

export function computeMetrics(
  initialCash: number,
  equityCurve: readonly EquityPoint[],
  fills: readonly Fill[],
): BacktestMetrics {
  const finalEquity = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1]!.equity : initialCash;
  const totalReturnPct = initialCash > 0 ? ((finalEquity - initialCash) / initialCash) * 100 : 0;

  let maxDrawdownPct = 0;
  for (const pt of equityCurve) {
    if (pt.drawdownPct > maxDrawdownPct) maxDrawdownPct = pt.drawdownPct;
  }

  let closedTrades = 0;
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let totalFees = 0;

  for (const f of fills) {
    totalFees += f.fee;
    if (f.realizedPnl !== 0) {
      closedTrades++;
      if (f.realizedPnl > 0) {
        wins++;
        grossProfit += f.realizedPnl;
      } else {
        grossLoss += Math.abs(f.realizedPnl);
      }
    }
  }

  const winRatePct = closedTrades > 0 ? (wins / closedTrades) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const years = elapsedYears(equityCurve);

  return {
    initialCash,
    finalEquity,
    totalReturnPct,
    cagrPct: computeCagrPct(initialCash, finalEquity, years),
    annualizedVolatilityPct: computeAnnualizedVolatilityPct(equityCurve, years),
    maxDrawdownPct,
    totalFills: fills.length,
    closedTrades,
    winRatePct,
    profitFactor,
    totalFees,
  };
}
