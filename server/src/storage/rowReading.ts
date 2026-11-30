/** node:sqlite가 돌려주는 행에서 열 값을 타입에 맞게 꺼낸다. 스키마와 맞지 않으면 바로 알린다. */
type DatabaseRow = Record<string, unknown>

export function readStringColumn(row: DatabaseRow, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') {
    throw new TypeError(`DB 열 ${column}의 값이 문자열이 아닙니다`)
  }
  return value
}

export function readNullableStringColumn(row: DatabaseRow, column: string): string | null {
  const value = row[column]
  if (value === null) return null
  return readStringColumn(row, column)
}

export function readIntegerColumn(row: DatabaseRow, column: string): number {
  const value = row[column]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`DB 열 ${column}의 값이 정수가 아닙니다`)
  }
  return value
}
