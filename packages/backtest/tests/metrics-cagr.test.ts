import { describe, expect, it } from 'vitest';
import { computeMetrics, type EquityPoint } from '../src/metrics';

const SECONDS_PER_YEAR = 365.25 * 86400;

function curve(points: readonly (readonly [time: number, equity: number])[]): EquityPoint[] {
  return points.map(([time, equity]) => ({ time, equity, drawdownPct: 0 }));
}

function metricsFor(equityCurve: readonly EquityPoint[], initialCash = 10_000) {
  return computeMetrics(initialCash, equityCurve, []);
}

describe('computeMetrics CAGR', () => {
  it('computes 10% CAGR for a 1-year curve growing 10,000 -> 11,000', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 11_000],
      ]),
    );
    expect(m.cagrPct).toBeCloseTo(10, 10);
  });

  it('computes 21% CAGR for a 6-month curve growing 10,000 -> 11,000', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR / 2, 11_000],
      ]),
    );
    // (1.1)^(1/0.5) - 1 = 21%
    expect(m.cagrPct).toBeCloseTo(21, 10);
  });

  it('computes 10% CAGR for a 2-year curve growing 10,000 -> 12,100', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 11_000],
        [2 * SECONDS_PER_YEAR, 12_100],
      ]),
    );
    expect(m.cagrPct).toBeCloseTo(10, 10);
  });

  it('computes a negative CAGR for a losing 1-year curve', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 9_000],
      ]),
    );
    expect(m.cagrPct).toBeCloseTo(-10, 10);
  });

  it('uses the exact UTC-seconds span, not a calendar-year approximation', () => {
    // 100 days is 100 / 365.25 years; doubling over that span must annualize
    // with the exact fraction, not with 100 / 365.
    const days = 100 * 86400;
    const m = metricsFor(
      curve([
        [0, 10_000],
        [days, 20_000],
      ]),
    );
    expect(m.cagrPct).toBeCloseTo((Math.pow(2, SECONDS_PER_YEAR / days) - 1) * 100, 8);
  });

  it('returns 0 CAGR for a single-bar curve', () => {
    const m = metricsFor(curve([[0, 10_000]]));
    expect(m.cagrPct).toBe(0);
  });

  it('returns 0 CAGR for an empty curve', () => {
    const m = metricsFor([]);
    expect(m.cagrPct).toBe(0);
  });

  it('returns 0 CAGR for a zero-duration curve', () => {
    const m = metricsFor(
      curve([
        [1000, 10_000],
        [1000, 11_000],
      ]),
    );
    expect(m.cagrPct).toBe(0);
  });

  it('returns 0 CAGR when initial cash is zero', () => {
    const m = metricsFor(
      curve([
        [0, 0],
        [SECONDS_PER_YEAR, 11_000],
      ]),
      0,
    );
    expect(m.cagrPct).toBe(0);
  });

  it('returns 0 CAGR when final equity is not positive', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 0],
      ]),
    );
    expect(m.cagrPct).toBe(0);
  });
});

describe('computeMetrics annualized volatility', () => {
  it('returns 0 volatility for perfectly steady monthly growth', () => {
    // 12 equal +1% monthly steps: every log return is identical, so the
    // Welford standard deviation is zero.
    const points: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      points.push([(i * SECONDS_PER_YEAR) / 12, 10_000 * Math.pow(1.01, i)]);
    }
    const m = metricsFor(curve(points));
    expect(m.cagrPct).toBeCloseTo((Math.pow(1.01, 12) - 1) * 100, 8);
    expect(m.annualizedVolatilityPct).toBeCloseTo(0, 8);
  });

  it('annualizes volatility from two symmetric half-year log returns', () => {
    // Log returns +ln(1.1) and -ln(1.1) over one year: sample std is
    // ln(1.1) * sqrt(2), periods per year is 2, so annualized vol is
    // ln(1.1) * 2 * 100 percent.
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR / 2, 11_000],
        [SECONDS_PER_YEAR, 10_000],
      ]),
    );
    expect(m.annualizedVolatilityPct).toBeCloseTo(Math.log(1.1) * 2 * 100, 8);
  });

  it('returns 0 volatility for a single-bar curve', () => {
    const m = metricsFor(curve([[0, 10_000]]));
    expect(m.annualizedVolatilityPct).toBe(0);
  });

  it('returns 0 volatility for an empty curve', () => {
    const m = metricsFor([]);
    expect(m.annualizedVolatilityPct).toBe(0);
  });

  it('returns 0 volatility when only one return interval exists', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 11_000],
      ]),
    );
    expect(m.annualizedVolatilityPct).toBe(0);
  });

  it('returns 0 volatility for a zero-duration curve', () => {
    const m = metricsFor(
      curve([
        [1000, 10_000],
        [1000, 11_000],
        [1000, 10_500],
      ]),
    );
    expect(m.annualizedVolatilityPct).toBe(0);
  });

  it('returns 0 volatility when any equity value is not positive', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR / 2, 0],
        [SECONDS_PER_YEAR, 10_000],
      ]),
    );
    expect(m.annualizedVolatilityPct).toBe(0);
  });

  it('scales with the square root of periods per year', () => {
    // Same alternating +-ln(1.1) returns, sampled monthly instead of
    // half-yearly: the monthly sample std is ln(1.1) * sqrt(12/11) over 12
    // intervals, the half-yearly one is ln(1.1) * sqrt(2) over 2 intervals,
    // so the monthly figure is 6 / sqrt(11) times the half-yearly figure.
    const halfYear = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR / 2, 11_000],
        [SECONDS_PER_YEAR, 10_000],
      ]),
    );
    const monthlyPoints: [number, number][] = [[0, 10_000]];
    let equity = 10_000;
    for (let i = 1; i <= 12; i++) {
      equity *= i % 2 === 1 ? 1.1 : 1 / 1.1;
      monthlyPoints.push([(i * SECONDS_PER_YEAR) / 12, equity]);
    }
    const monthly = metricsFor(curve(monthlyPoints));
    expect(monthly.annualizedVolatilityPct).toBeCloseTo(
      halfYear.annualizedVolatilityPct * (6 / Math.sqrt(11)),
      6,
    );
  });
});

describe('computeMetrics CAGR + volatility determinism', () => {
  it('returns identical metrics for identical inputs', () => {
    const points = curve([
      [0, 10_000],
      [SECONDS_PER_YEAR / 4, 10_500],
      [SECONDS_PER_YEAR / 2, 9_800],
      [SECONDS_PER_YEAR, 11_200],
    ]);
    const first = metricsFor(points);
    const second = metricsFor(points);
    expect(second).toEqual(first);
    expect(first.cagrPct).toBeCloseTo(12, 10);
    expect(first.annualizedVolatilityPct).toBeGreaterThan(0);
  });

  it('leaves the pre-existing metrics unchanged', () => {
    const m = metricsFor(
      curve([
        [0, 10_000],
        [SECONDS_PER_YEAR, 11_000],
      ]),
    );
    expect(m.initialCash).toBe(10_000);
    expect(m.finalEquity).toBe(11_000);
    expect(m.totalReturnPct).toBe(10);
    expect(m.maxDrawdownPct).toBe(0);
    expect(m.totalFills).toBe(0);
  });
});
