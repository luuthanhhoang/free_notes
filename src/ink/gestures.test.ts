import { describe, expect, it } from 'vitest'
import type { Stroke } from '../db'
import { classifyTap, densify, eraseSplit, isScribble, mapPressure, peaks, scribbleTargets, smoothPressure } from './gestures'
import { shapePoints, straightenLine } from './shapes'
import { audioExt, baseMime, isWebKit, pickRecordingMime, sniffAudioType } from './media'

const stroke = (id: string, pts: number[][], size = 3): Stroke => ({ id, tool: 'pen', color: '#000', size, points: pts.map((p) => [p[0], p[1], 0.5]) })

/** gạch đi gạch lại theo chiều ngang trên vùng x0..x1, trôi dần xuống */
function zigzag(x0: number, x1: number, y: number, n: number, drift = 2) {
  const out: number[][] = []
  for (let i = 0; i <= n; i++) {
    const a = i % 2 ? x1 : x0
    const b = i % 2 ? x0 : x1
    for (let t = 0; t < 6; t++) out.push([a + ((b - a) * t) / 6, y + i * drift + t * 0.2, 0.5])
  }
  return out
}

/** chữ "mmm": các nhịp lên xuống theo chiều dọc, tiến dần sang phải */
function mmm(x: number, y: number, h: number, humps: number) {
  const out: number[][] = []
  for (let i = 0; i < humps * 2; i++) {
    const up = i % 2 === 0
    for (let t = 0; t < 6; t++) out.push([x + i * 12 + t * 2, up ? y + h - (h * t) / 6 : y + (h * t) / 6, 0.5])
  }
  return out
}

describe('isScribble', () => {
  it('nhận ra nét gạch đi gạch lại dày đặc', () => {
    expect(isScribble(zigzag(100, 180, 50, 10))).toBe(true)
  })
  it('không nhận nhầm chữ "mmm" hay nét thẳng', () => {
    expect(isScribble(mmm(0, 0, 30, 3))).toBe(false)
    const line = Array.from({ length: 40 }, (_, i) => [i * 5, 10, 0.5])
    expect(isScribble(line)).toBe(false)
  })
  it('bỏ qua nét quá ngắn', () => {
    expect(isScribble(zigzag(0, 6, 0, 10, 0.2))).toBe(false)
  })
})

describe('scribbleTargets', () => {
  it('chỉ xoá nét nằm dưới vùng gạch', () => {
    const word = stroke('word', [[110, 55], [130, 60], [150, 58], [170, 62]])
    const far = stroke('far', [[400, 400], [460, 420]])
    const scribble = zigzag(100, 180, 50, 10)
    expect(scribbleTargets([word, far], scribble)).toEqual(['word'])
  })
  it('không xoá nét dài chỉ bị gạch qua một góc', () => {
    const long = stroke('long', [[0, 58], [600, 58]])
    expect(scribbleTargets([long], zigzag(100, 180, 50, 10))).toEqual([])
  })
})

describe('áp lực bút', () => {
  it('nâng áp lực nhẹ để nét không quá mảnh, giữ thứ tự', () => {
    expect(mapPressure(0.05)).toBeGreaterThan(0.25)
    expect(mapPressure(1)).toBe(1)
    expect(mapPressure(0.2)).toBeLessThan(mapPressure(0.6))
    expect(mapPressure(NaN)).toBeCloseTo(0.16)
  })
  it('làm mượt áp lực', () => {
    expect(smoothPressure(undefined, 0.8)).toBe(0.8)
    const v = smoothPressure(0.2, 1)
    expect(v).toBeGreaterThan(0.2)
    expect(v).toBeLessThan(1)
  })
})

describe('classifyTap', () => {
  it('hai ngón hoàn tác, ba ngón làm lại', () => {
    expect(classifyTap({ fingers: 2, duration: 150, travel: 3 })).toBe('undo')
    expect(classifyTap({ fingers: 3, duration: 200, travel: 5 })).toBe('redo')
  })
  it('bỏ qua khi giữ lâu hoặc đã kéo/chụm', () => {
    expect(classifyTap({ fingers: 2, duration: 600, travel: 3 })).toBe(null)
    expect(classifyTap({ fingers: 2, duration: 150, travel: 40 })).toBe(null)
    expect(classifyTap({ fingers: 1, duration: 100, travel: 0 })).toBe(null)
  })
})

describe('định dạng ghi âm', () => {
  const only = (...ok: string[]) => (t: string) => ok.includes(t)
  it('Safari/iPad ưu tiên MP4 dù có hỗ trợ WebM', () => {
    expect(pickRecordingMime(only('audio/webm;codecs=opus', 'audio/mp4'), true)).toBe('audio/mp4')
  })
  it('Chrome ưu tiên WebM/Opus', () => {
    expect(pickRecordingMime(only('audio/webm;codecs=opus', 'audio/mp4'), false)).toBe('audio/webm;codecs=opus')
  })
  it('không hỗ trợ gì → chuỗi rỗng (để trình duyệt tự chọn)', () => {
    expect(pickRecordingMime(() => false, true)).toBe('')
    expect(pickRecordingMime(() => { throw new Error('x') }, false)).toBe('')
  })
  it('nhận ra WebKit trên iPad', () => {
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'
    expect(isWebKit({ userAgent: ipad, maxTouchPoints: 5 })).toBe(true)
    expect(isWebKit({ userAgent: ipad, maxTouchPoints: 0 })).toBe(true) // Safari trên Mac
    expect(isWebKit({ userAgent: 'Mozilla/5.0 (X11) AppleWebKit/537.36 Chrome/131 Safari/537.36', userAgentData: {} })).toBe(false)
    expect(isWebKit({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0' })).toBe(false)
  })
  it('đuôi tệp và kiểu MIME gọn', () => {
    expect(audioExt('audio/mp4;codecs=mp4a.40.2')).toBe('m4a')
    expect(audioExt('audio/webm;codecs=opus')).toBe('webm')
    expect(baseMime('audio/mp4;codecs=mp4a.40.2')).toBe('audio/mp4')
    expect(baseMime('')).toBe('audio/mp4')
  })
})

describe('sniffAudioType', () => {
  const bytes = (...xs: (number | string)[]) =>
    new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])))
  it('nhận ra MP4, WebM, Ogg', () => {
    expect(sniffAudioType(bytes(0, 0, 0, 0x20, 'ftypM4A '))).toBe('audio/mp4')
    expect(sniffAudioType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0, 0))).toBe('audio/webm')
    expect(sniffAudioType(bytes('OggS', 0))).toBe('audio/ogg')
    expect(sniffAudioType(bytes(1, 2, 3, 4))).toBe(null)
  })
})

describe('eraseSplit — tẩy một phần', () => {
  let n = 0
  const nid = () => `n${++n}`
  const line = stroke('L', Array.from({ length: 21 }, (_, i) => [i * 10, 0]), 2)
  it('cắt đôi nét khi tẩy ở giữa', () => {
    const out = eraseSplit(line, 100, 0, 8, nid)!
    expect(out).toHaveLength(2)
    expect(out[0].id).toBe('L')
    expect(out[1].id).not.toBe('L')
    expect(Math.max(...out[0].points.map((p) => p[0]))).toBeLessThan(92)
    expect(Math.min(...out[1].points.map((p) => p[0]))).toBeGreaterThan(108)
  })
  it('không chạm → null; tẩy hết → mảng rỗng', () => {
    expect(eraseSplit(line, 100, 80, 5, nid)).toBe(null)
    expect(eraseSplit(stroke('d', [[5, 5], [6, 6]]), 5, 5, 10, nid)).toEqual([])
  })
  it('hình đã nắn ít đỉnh vẫn cắt đúng chỗ', () => {
    const rect = { ...stroke('R', [[0, 0], [200, 0], [200, 100], [0, 100], [0, 0]], 2), shape: 1 as const }
    const out = eraseSplit(rect, 100, 0, 6, nid)!
    expect(out.length).toBe(2)
    expect(out.every((s) => s.shape === 1)).toBe(true)
  })
  it('densify chèn điểm vào đoạn dài', () => {
    expect(densify([[0, 0, 0.5], [100, 0, 0.5]], 10).length).toBeGreaterThan(9)
  })
})

describe('peaks — dạng sóng', () => {
  it('chuẩn hoá theo khúc to nhất', () => {
    const s = new Float32Array(400)
    s[12] = 0.2 // lấy mẫu cách 4 điểm
    s[300] = -0.8
    const p = peaks(s, 4)
    expect(p).toHaveLength(4)
    expect(p[3]).toBe(1)
    expect(p[0]).toBeCloseTo(0.25)
    expect(peaks(new Float32Array(0), 3)).toEqual([0, 0, 0])
  })
})

describe('straightenLine & shapePoints', () => {
  it('nắn dạ quang gần ngang thành ngang hẳn', () => {
    const pts = Array.from({ length: 20 }, (_, i) => [i * 10, 50 + (i % 2) * 2, 0.5])
    const out = straightenLine(pts)!
    expect(out).toHaveLength(2)
    expect(out[0][1]).toBe(out[1][1])
  })
  it('nét cong rõ thì giữ nguyên', () => {
    const arc = Array.from({ length: 20 }, (_, i) => [i * 10, Math.sin(i / 6) * 60, 0.5])
    expect(straightenLine(arc)).toBe(null)
  })
  it('hình vẽ sẵn khép kín', () => {
    const r = shapePoints('rect', [0, 0], [100, 50])
    expect(r[0]).toEqual(r[r.length - 1])
    expect(shapePoints('arrow', [0, 0], [100, 0])).toHaveLength(5)
    const e = shapePoints('ellipse', [0, 0], [100, 50])
    expect(e[0][0]).toBeCloseTo(e[e.length - 1][0])
  })
})
