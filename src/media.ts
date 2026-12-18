import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { check, fail, quant } from './core.js'
import type { IOOptions, RangeMs } from './types.js'

const local = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mov,avi']
async function run(command: 'ffmpeg' | 'ffprobe', args: string[], o: IOOptions) {
  check(o)
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] })
  const stop = () => {
    child.kill('SIGKILL')
  }
  o.signal?.addEventListener('abort', stop, { once: true })
  try {
    const chunks: Buffer[] = []
    let bytes = 0
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 32 * 1024 * 1024) stop()
      else chunks.push(chunk)
    })
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    }).catch(() => fail('UNSUPPORTED_FORMAT', 'FFmpeg and ffprobe are required for video operations'))
    check(o)
    if (code !== 0) fail('UNSUPPORTED_FORMAT', 'Media could not be read, copied or decoded safely')
    return Buffer.concat(chunks).toString()
  } finally {
    o.signal?.removeEventListener('abort', stop)
  }
}
async function flatMP4(path: string) {
  const h = await open(path, 'r')
  try {
    const { size } = await h.stat()
    let pos = 0,
      moov = false
    const b = Buffer.alloc(16)
    while (pos < size) {
      const { bytesRead } = await h.read(b, 0, 16, pos)
      if (bytesRead < 8) return false
      const type = b.toString('ascii', 4, 8)
      if (type === 'moof' || type === 'mfra' || type === 'styp') return false
      if (type === 'moov') moov = true
      let length = b.readUInt32BE()
      if (length === 1) {
        if (bytesRead !== 16) return false
        length = Number(b.readBigUInt64BE(8))
      } else if (length === 0) length = size - pos
      if (length < 8 || !Number.isSafeInteger(length)) return false
      pos += length
    }
    return pos === size && moov
  } finally {
    await h.close()
  }
}
interface Stream {
  codec_type: string
  codec_name: string
  profile?: string
  start_time: string
  duration: string
  avg_frame_rate: string
}
export async function probe(path: string, o: IOOptions, cut = false) {
  const data = JSON.parse(
    await run('ffprobe', [...local, '-show_streams', '-show_format', '-of', 'json', path], o),
  )
  const streams: Stream[] = data.streams
  const v = streams.filter((s) => s.codec_type === 'video'),
    a = streams.filter((s) => s.codec_type === 'audio')
  const durationMs = Number(v[0]?.duration ?? data.format.duration) * 1000
  if (!v.length || !Number.isFinite(durationMs) || durationMs <= 0)
    fail('UNSUPPORTED_FORMAT', 'Missing video duration')
  const [n, d] = v[0].avg_frame_rate.split('/').map(Number)
  const frameMs = n > 0 && d > 0 ? (1000 * d) / n : 0
  if (
    cut &&
    (!/\.mp4$/i.test(path) ||
      !data.format.format_name.split(',').includes('mp4') ||
      !frameMs ||
      v.length !== 1 ||
      v[0].codec_name !== 'h264' ||
      a.length > 1 ||
      streams.length !== 1 + a.length ||
      Math.abs(Number(v[0].start_time)) > 0.000001 ||
      a.some(
        (s) =>
          s.codec_name !== 'aac' ||
          s.profile !== 'LC' ||
          !(Math.abs(Number(s.start_time)) < 0.025) ||
          !(Math.abs(Number(s.duration) * 1000 - durationMs) < Math.max(frameMs, 25)),
      ) ||
      !(await flatMP4(path)))
  )
    fail('UNSUPPORTED_CUT', 'Expected a flat H.264 MP4 with optional synchronised AAC-LC')
  return { durationMs: quant(durationMs), frameMs, audio: a.length }
}
export async function keys(path: string, o: IOOptions) {
  // Some video loggers mark independent pictures in MP4's sync sample
  // table without setting H.264 IDR flags. These are candidates only.
  // Verify each cut against a continuous decode of the source.
  const packets = await run(
    'ffprobe',
    [
      ...local,
      '-select_streams',
      'v:0',
      '-show_packets',
      '-show_entries',
      'packet=pts_time,flags',
      '-of',
      'csv=p=0',
      path,
    ],
    o,
  )
  const times: number[] = []
  for (const line of packets.split('\n')) {
    const [time, flags] = line.split(',')
    if (!flags?.includes('K')) continue
    const at = Number(time) * 1000
    if (!Number.isFinite(at) || at < 0 || (times.length && at <= times.at(-1)!))
      fail('UNSUPPORTED_CUT', 'Invalid MP4 sync sample time')
    times.push(quant(at))
  }
  if (times[0] !== 0) fail('UNSUPPORTED_CUT', 'Missing initial MP4 sync sample')
  return times
}
// Compare the decoded pictures too. A stream copy may contain byte-identical
// packets but lack a reference picture needed to reconstruct the first GOP.
export async function pictures(path: string, o: IOOptions, r?: RangeMs) {
  // Older FFmpeg releases only have -vsync. New builds have removed it.
  const help = await run('ffmpeg', ['-hide_banner', '-h', 'long'], o)
  const passthrough = help.includes('-fps_mode') ? ['-fps_mode', 'passthrough'] : ['-vsync', '0']
  return run(
    'ffmpeg',
    [
      '-nostdin',
      '-xerror',
      '-err_detect',
      'explode',
      ...local,
      ...(r ? ['-t', String(r.endMs / 1000)] : []),
      '-i',
      path,
      '-map',
      '0:v:0',
      ...(r ? ['-vf', 'trim=start=' + r.startMs / 1000 + ':end=' + r.endMs / 1000] : []),
      ...passthrough,
      '-c:v',
      'rawvideo',
      '-threads',
      '1',
      '-f',
      'hash',
      '-hash',
      'sha256',
      '-',
    ],
    o,
  )
}
export async function cutMedia(src: string, target: string, r: RangeMs, o: IOOptions) {
  await run(
    'ffmpeg',
    [
      '-nostdin',
      '-n',
      ...local,
      '-ss',
      String(r.startMs / 1000),
      '-i',
      src,
      '-t',
      String((r.endMs - r.startMs) / 1000),
      '-map',
      '0',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      target,
    ],
    o,
  )
}
export async function decode(path: string, o: IOOptions) {
  await run(
    'ffmpeg',
    ['-nostdin', '-xerror', ...local, '-i', path, '-map', '0:v', '-map', '0:a?', '-f', 'null', '-'],
    o,
  )
}
export async function payload(path: string, o: IOOptions, r?: RangeMs) {
  return run(
    'ffmpeg',
    [
      '-nostdin',
      ...local,
      ...(r ? ['-ss', String(r.startMs / 1000)] : []),
      '-i',
      path,
      ...(r ? ['-t', String((r.endMs - r.startMs) / 1000)] : []),
      '-map',
      '0:v:0',
      '-c',
      'copy',
      '-f',
      'hash',
      '-hash',
      'sha256',
      '-',
    ],
    o,
  )
}
