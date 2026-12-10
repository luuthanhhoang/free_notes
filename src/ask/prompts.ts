/* Hỏi ChatGPT / Claude miễn phí, không cần khoá API:
 * Mực dựng lời nhắc tiếng Việt kèm nội dung, mở trang chat của dịch vụ trong tab mới với tham số `q`
 * và chép sẵn lời nhắc vào clipboard (phòng khi đường dẫn quá dài hoặc tham số không được nhận). */

export type Provider = 'chatgpt' | 'claude'
export type AskAction = 'explain' | 'summarize' | 'quiz' | 'grammar' | 'grade' | 'ielts' | 'speaking' | 'custom'

export interface AskInput {
  /** nội dung đã chọn / cả trang / bản phiên âm */
  text: string
  /** tên trang (ngữ cảnh) */
  title?: string
  /** yêu cầu tự gõ (bắt buộc với 'custom', tuỳ chọn thêm cho hành động khác) */
  custom?: string
  /** đề bài (chấm IELTS, luyện nói) */
  task?: string
}

export interface ActionInfo {
  id: AskAction
  label: string
  hint: string
  /** nhóm hiển thị */
  group: 'learn' | 'english'
}

export const ACTIONS: ActionInfo[] = [
  { id: 'explain', label: 'Giải thích', hint: 'Giải thích dễ hiểu, có ví dụ', group: 'learn' },
  { id: 'summarize', label: 'Tóm tắt', hint: 'Ý chính, gạch đầu dòng', group: 'learn' },
  { id: 'quiz', label: 'Đố tôi', hint: 'Hỏi từng câu, chờ tôi trả lời', group: 'learn' },
  { id: 'custom', label: 'Tự gõ yêu cầu', hint: 'Hỏi bất cứ điều gì về nội dung này', group: 'learn' },
  { id: 'grammar', label: 'Dịch và giải thích ngữ pháp', hint: 'Dịch sát nghĩa, phân tích cấu trúc', group: 'english' },
  { id: 'grade', label: 'Chấm bài viết', hint: 'Sửa lỗi, gợi ý viết hay hơn', group: 'english' },
  { id: 'ielts', label: 'Chấm IELTS Writing', hint: 'Band theo 4 tiêu chí, bản sửa', group: 'english' },
  { id: 'speaking', label: 'Luyện speaking từ bản ghi', hint: 'Nhận xét bản phiên âm bài nói', group: 'english' },
]

export const PROVIDERS: Record<Provider, { name: string; url: (q: string) => string; home: string }> = {
  chatgpt: { name: 'ChatGPT', url: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}`, home: 'https://chatgpt.com/' },
  claude: { name: 'Claude', url: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}`, home: 'https://claude.ai/new' },
}

/** Độ dài đường dẫn an toàn (trình duyệt/máy chủ thường cắt hoặc từ chối URL quá dài) */
export const MAX_URL = 7500

const block = (label: string, s: string) => `${label}:\n"""\n${s.trim()}\n"""`

/** Lời nhắc tiếng Việt cho một hành động */
export function buildPrompt(action: AskAction, input: AskInput): string {
  const text = input.text.trim()
  const ctx = input.title?.trim() ? `(Trích từ ghi chú “${input.title.trim()}”.)\n\n` : ''
  const extra = input.custom?.trim() && action !== 'custom' ? `\n\nYêu cầu thêm của tôi: ${input.custom.trim()}` : ''
  const task = input.task?.trim() ? block('Đề bài', input.task) + '\n\n' : ''
  const lines: Record<AskAction, string> = {
    explain:
      'Bạn là gia sư kiên nhẫn. Hãy giải thích nội dung dưới đây bằng tiếng Việt cho người đang học: ' +
      'bắt đầu bằng một câu tóm ý, rồi giải thích từng khái niệm khó, kèm ví dụ gần gũi. ' +
      'Chỉ ra chỗ người học hay hiểu nhầm. Cuối cùng cho 2 câu hỏi ngắn để tôi tự kiểm tra.',
    summarize:
      'Tóm tắt nội dung dưới đây bằng tiếng Việt: một câu ý chính, sau đó 3–7 gạch đầu dòng các ý quan trọng ' +
      '(giữ thuật ngữ gốc trong ngoặc nếu có), và một dòng “Cần nhớ” ngắn gọn để ôn lại.',
    quiz:
      'Hãy đố tôi về nội dung dưới đây để kiểm tra mức hiểu. Hỏi lần lượt TỪNG câu một (trộn trắc nghiệm, ' +
      'câu ngắn và câu vận dụng, từ dễ đến khó, khoảng 8 câu), chờ tôi trả lời rồi mới chấm, giải thích ngắn ' +
      'và hỏi câu tiếp. Kết thúc thì tổng kết điểm và những phần tôi cần ôn lại. Dùng tiếng Việt, trừ khi nội dung là tiếng Anh.',
    grammar:
      'Tôi là người Việt đang học tiếng Anh. Với đoạn dưới đây: (1) dịch sát nghĩa rồi dịch tự nhiên sang tiếng Việt ' +
      '(nếu đoạn là tiếng Việt thì dịch sang tiếng Anh tự nhiên); (2) tách từng câu, chỉ ra cấu trúc ngữ pháp chính ' +
      '(thì, mệnh đề, cụm từ cố định, collocation) và giải thích vì sao dùng như vậy; (3) liệt kê từ/cụm đáng học kèm ' +
      'phiên âm IPA và một ví dụ. Giải thích bằng tiếng Việt.',
    grade:
      'Hãy chấm bài viết dưới đây như một giáo viên tận tâm. Trả lời bằng tiếng Việt, gồm: (1) nhận xét tổng quan ' +
      '2–3 câu; (2) bảng lỗi: câu gốc → câu sửa → giải thích ngắn (ngữ pháp, từ vựng, chính tả, mạch lạc); ' +
      '(3) 3 điều cần cải thiện nhất; (4) bản viết lại hoàn chỉnh giữ ý của tôi. Giữ nguyên ngôn ngữ của bài khi sửa.',
    ielts:
      'Bạn là giám khảo IELTS Writing. Hãy chấm bài dưới đây theo 4 tiêu chí chính thức: Task Achievement/Response, ' +
      'Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy. Với mỗi tiêu chí: band ước lượng ' +
      '(0–9, bước 0.5), lý do bám theo band descriptors, và ví dụ trích từ bài. Sau đó: band tổng; danh sách lỗi ' +
      '(câu gốc → câu sửa → giải thích); từ vựng nâng band có thể thay thế; một bản viết lại đạt khoảng band 7.5–8 ' +
      'giữ ý chính của tôi. Nhận xét bằng tiếng Việt, ví dụ và bản sửa bằng tiếng Anh. Nếu không rõ đây là Task 1 hay Task 2, hãy tự đoán và nói rõ.',
    speaking:
      'Đây là bản phiên âm tự động bài nói tiếng Anh của tôi (có thể sai vài từ do máy nghe nhầm, và không có dấu câu). ' +
      'Hãy đóng vai giám khảo IELTS Speaking: (1) ước lượng band cho Fluency and Coherence, Lexical Resource, ' +
      'Grammatical Range and Accuracy (Pronunciation chỉ đoán được qua từ máy nghe nhầm — nói rõ giới hạn này); ' +
      '(2) chỉ ra từ đệm, lặp ý, câu đứt quãng; (3) lỗi ngữ pháp/từ vựng: câu gốc → câu sửa; (4) một bản nói mẫu ' +
      'tự nhiên hơn giữ ý của tôi, kèm 5 cụm từ nên học; (5) 3 câu hỏi nối tiếp để tôi luyện tiếp. Nhận xét bằng tiếng Việt.',
    custom: input.custom?.trim() || 'Hãy giúp tôi với nội dung dưới đây.',
  }
  const label = action === 'speaking' ? 'Bản phiên âm' : action === 'ielts' || action === 'grade' ? 'Bài viết' : 'Nội dung'
  const content = text ? block(label, text) : ''
  return `${lines[action]}${extra}\n\n${ctx}${task}${content}`.trim() + '\n'
}

/** Đường dẫn mở chat. Lời nhắc quá dài → mở chat trống (người dùng dán từ clipboard) */
export function chatUrl(provider: Provider, prompt: string): { url: string; viaClipboard: boolean } {
  const url = PROVIDERS[provider].url(prompt)
  if (url.length <= MAX_URL) return { url, viaClipboard: false }
  return { url: PROVIDERS[provider].home, viaClipboard: true }
}

/** Hành động gợi ý theo nội dung: bài dài tiếng Anh → chấm bài; đoạn ngắn tiếng Anh → ngữ pháp */
export function suggestAction(text: string): AskAction {
  const t = text.trim()
  const words = t.split(/\s+/).filter(Boolean).length
  const latin = (t.match(/[a-z]/gi)?.length ?? 0) / Math.max(1, t.replace(/\s/g, '').length)
  const vi = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(t)
  if (latin > 0.85 && !vi) return words >= 120 ? 'ielts' : words <= 60 ? 'grammar' : 'grade'
  return words > 250 ? 'summarize' : 'explain'
}

const KEY = 'muc:ask-provider'
export function savedProvider(): Provider {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'claude' ? 'claude' : 'chatgpt'
  } catch {
    return 'chatgpt'
  }
}
export function saveProvider(p: Provider) {
  try {
    localStorage.setItem(KEY, p)
  } catch {
    /* chế độ riêng tư */
  }
}

/** Gọi NGAY trong sự kiện bấm (Safari chặn cửa sổ bật lên / clipboard ngoài cú bấm) */
export function sendToChat(provider: Provider, prompt: string): { viaClipboard: boolean; copied: Promise<boolean> } {
  const copied = navigator.clipboard?.writeText(prompt).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false)
  const { url, viaClipboard } = chatUrl(provider, prompt)
  window.open(url, '_blank', 'noopener,noreferrer')
  saveProvider(provider)
  return { viaClipboard, copied }
}
