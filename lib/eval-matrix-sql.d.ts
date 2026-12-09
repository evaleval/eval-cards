export function normalizeSnapshotId(raw: string | null | undefined): string
export function judgeRank(condition: string | null | undefined): number
export function winsJudgePick(
  previous: string | null | undefined,
  condition: string | null | undefined,
): boolean
export function factModelKeySql(alias: string, hasAggregationKey: boolean): string
export function pooledMedianSql(
  column: string,
  options?: { alias?: string; hasRelationship?: boolean },
): string
export function pooledFactScoreSql(options?: {
  alias?: string
  hasCanonical?: boolean
  hasRelationship?: boolean
}): string
