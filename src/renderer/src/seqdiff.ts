export type DiffOp = { t: 'eq'; a: number; b: number } | { t: 'del'; a: number } | { t: 'add'; b: number }

/** Longest-common-subsequence diff of two string sequences. Indices refer to the input arrays. */
export function diffSeq(a: string[], b: string[]): DiffOp[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }

  const ops: DiffOp[] = []
  for (let i = 0; i < start; i++) ops.push({ t: 'eq', a: i, b: i })

  const n = endA - start
  const m = endB - start
  // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB)
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[start + i] === b[start + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      ops.push({ t: 'eq', a: start + i, b: start + j })
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push({ t: 'del', a: start + i })
      i++
    } else {
      ops.push({ t: 'add', b: start + j })
      j++
    }
  }
  while (i < n) ops.push({ t: 'del', a: start + i++ })
  while (j < m) ops.push({ t: 'add', b: start + j++ })

  for (let k = 0; endA + k < a.length; k++) ops.push({ t: 'eq', a: endA + k, b: endB + k })
  return ops
}
