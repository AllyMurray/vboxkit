import { createHash } from 'node:crypto'
import {
  VBoxKitError,
  type VBoxKitErrorCode,
  type IOOptions,
  type ProgressEvent,
  type RangeMs,
} from './types.js'

export function fail(code: VBoxKitErrorCode, message: string): never {
  throw new VBoxKitError(code, message)
}
export function input(condition: unknown, message = 'Invalid argument'): asserts condition {
  if (!condition) fail('INVALID_INPUT', message)
}
export function check(o: IOOptions) {
  if (o.signal?.aborted) fail('ABORTED', 'Operation cancelled')
}
export function progress(
  o: IOOptions,
  phase: ProgressEvent['phase'],
  completed: number,
  total: number | null,
  unit: ProgressEvent['unit'] = 'bytes',
) {
  check(o)
  o.onProgress?.({ phase, completed, total, unit })
  check(o)
}
export async function io<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (cause) {
    if (cause instanceof VBoxKitError) throw cause
    throw new VBoxKitError('IO_ERROR', 'Local file operation failed', { cause })
  }
}
export function us(ms: number): number {
  input(Number.isFinite(ms), 'Time must be finite')
  const n = Math.sign(ms) * Math.round(Math.abs(ms) * 1000)
  input(Number.isSafeInteger(n), 'Time outside microsecond precision')
  return n
}
export const quant = (ms: number) => us(ms) / 1000
export function range(r: RangeMs) {
  if (
    !(
      r &&
      Number.isFinite(r.startMs) &&
      Number.isFinite(r.endMs) &&
      r.startMs >= 0 &&
      us(r.startMs) < us(r.endMs)
    )
  )
    fail('INVALID_RANGE', 'Expected a nonempty half-open interval')
}
export const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
export function freeze<T>(x: T): T {
  if (x && typeof x === 'object' && !ArrayBuffer.isView(x) && !Object.isFrozen(x)) {
    for (const value of Object.values(x)) freeze(value)
    Object.freeze(x)
  }
  return x
}
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
