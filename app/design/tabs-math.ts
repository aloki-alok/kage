export function indicatorShift(index: number): string {
  return `translateX(${Math.max(0, index) * 100}%)`
}

export function nextTab(count: number, current: number, key: string): number {
  if (count === 0) return -1
  if (key === 'ArrowRight') return (current + 1) % count
  if (key === 'ArrowLeft') return (current - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return current
}
