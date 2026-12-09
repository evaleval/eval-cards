/**
 * A smoothed picture of how a set of 0–1 scores is spread: a Gaussian
 * kernel density with Silverman's bandwidth, sampled across the range the
 * scores occupy. Computed over every model, so a chart that only draws a
 * sample of the dots still shows the true shape.
 */
export interface ScoreDensity {
  /** The score range the curve is sampled across. */
  lo: number
  hi: number
  /** Curve heights, evenly spaced from `lo` to `hi`, scaled so the peak is 1. */
  ys: number[]
  min: number
  q1: number
  median: number
  q3: number
  max: number
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function scoreDensity(
  scores: readonly number[],
  samples = 96,
  bounds: { min?: number | null; max?: number | null } = { min: 0, max: 1 },
): ScoreDensity | null {
  const sorted = scores.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  const n = sorted.length
  if (n < 3) return null
  const min = sorted[0]
  const max = sorted[n - 1]
  const q1 = quantile(sorted, 0.25)
  const median = quantile(sorted, 0.5)
  const q3 = quantile(sorted, 0.75)
  const mean = sorted.reduce((t, v) => t + v, 0) / n
  const sd = Math.sqrt(sorted.reduce((t, v) => t + (v - mean) ** 2, 0) / n)
  const iqr = q3 - q1
  const sigma = iqr > 0 ? Math.min(sd, iqr / 1.34) : sd
  // A floor keeps the curve drawable when every score is nearly the same.
  const isUnitScale = bounds.min === 0 && bounds.max === 1
  const absFloor = isUnitScale ? 0.004 : Math.max(Math.abs(max) * 0.004, 0.004)
  const bandwidth = Math.max(1.06 * sigma * Math.pow(n, -0.2), (max - min) / 60, absFloor)
  const rawLo = min - 2.5 * bandwidth
  const rawHi = max + 2.5 * bandwidth
  let lo = bounds.min != null && Number.isFinite(bounds.min) ? Math.max(bounds.min, rawLo) : rawLo
  let hi = bounds.max != null && Number.isFinite(bounds.max) ? Math.min(bounds.max, rawHi) : rawHi
  if (hi <= lo) {
    lo = rawLo
    hi = rawHi
  }
  const ys: number[] = []
  for (let i = 0; i < samples; i++) {
    const x = lo + ((hi - lo) * i) / (samples - 1)
    let sum = 0
    for (const v of sorted) {
      const u = (x - v) / bandwidth
      sum += Math.exp(-0.5 * u * u)
    }
    ys.push(sum)
  }
  const peak = Math.max(...ys, 1e-12)
  return { lo, hi, ys: ys.map((y) => Number((y / peak).toFixed(4))), min, q1, median, q3, max }
}
