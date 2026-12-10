import type { DeckItem, ParsedDeck } from './deckImport'

/* Bộ thẻ có sẵn do Mực soạn — thêm vào Ôn tập bằng một chạm (nút “Nhập bộ thẻ”). */

const deck = (cards: [string, string, string?][], tag?: string): DeckItem[] => cards.map(([front, back, ex]) => ({ front, back, ex, tag }))

export interface StarterDeck extends ParsedDeck {
  id: string
  icon: string
  description: string
}

export const STARTER_DECKS: StarterDeck[] = [
  {
    id: 'starter-ielts-collocations',
    icon: '🧩',
    title: 'Collocation cho IELTS Writing',
    description: 'Những cụm từ đi liền nhau tự nhiên, dùng được ngay trong bài luận Task 2.',
    cards: deck(
      [
        ['pursue a career', 'theo đuổi sự nghiệp', 'Many mothers choose to pursue a career outside the home.'],
        ['devote time to', 'dành thời gian cho', 'Parents should devote more time to their children.'],
        ['play a crucial role in', 'đóng vai trò then chốt trong', 'Teachers play a crucial role in shaping values.'],
        ['have a detrimental effect on', 'gây ảnh hưởng có hại tới', 'Stress can have a detrimental effect on health.'],
        ['raise awareness of', 'nâng cao nhận thức về', 'Campaigns can raise awareness of recycling.'],
        ['address the issue', 'giải quyết vấn đề', 'Governments must address the issue of housing.'],
        ['strike a balance between', 'cân bằng giữa', 'It is hard to strike a balance between work and family.'],
        ['bear responsibility for', 'chịu trách nhiệm về', 'Companies should bear responsibility for pollution.'],
        ['gain valuable experience', 'tích luỹ kinh nghiệm quý', 'Part-time jobs help students gain valuable experience.'],
        ['meet the needs of', 'đáp ứng nhu cầu của', 'Public transport must meet the needs of commuters.'],
        ['pose a threat to', 'đe doạ tới', 'Plastic waste poses a threat to marine life.'],
        ['reach a consensus', 'đạt được đồng thuận', 'The two sides failed to reach a consensus.'],
        ['widen the gap between', 'nới rộng khoảng cách giữa', 'Technology may widen the gap between rich and poor.'],
        ['take measures to', 'có biện pháp để', 'Authorities should take measures to reduce traffic.'],
        ['a growing number of', 'ngày càng nhiều', 'A growing number of people work from home.'],
        ['financial independence', 'độc lập tài chính', 'A job gives women financial independence.'],
        ['emotional well-being', 'sức khoẻ tinh thần', 'Children’s emotional well-being depends on care.'],
        ['the root cause of', 'nguyên nhân gốc rễ của', 'Poverty is the root cause of many crimes.'],
        ['broaden one’s horizons', 'mở mang tầm mắt', 'Travelling broadens young people’s horizons.'],
        ['make a significant contribution to', 'đóng góp đáng kể cho', 'Immigrants make a significant contribution to the economy.'],
      ],
      'collocation',
    ),
  },
  {
    id: 'starter-linking',
    icon: '🔗',
    title: 'Cụm nối ý cho bài luận',
    description: 'Mở bài, chuyển đoạn, nêu quan điểm và kết luận mạch lạc hơn.',
    cards: deck(
      [
        ['It is often argued that…', 'Người ta thường cho rằng…', 'It is often argued that mothers should stay at home.'],
        ['This essay will discuss both views…', 'Bài luận sẽ bàn cả hai quan điểm…'],
        ['On the one hand, … On the other hand, …', 'Một mặt… Mặt khác…'],
        ['Those who support this view argue that…', 'Những người ủng hộ quan điểm này cho rằng…'],
        ['A case in point is…', 'Một ví dụ điển hình là…'],
        ['This is mainly because…', 'Điều này chủ yếu là vì…'],
        ['As a result, …', 'Kết quả là…'],
        ['Admittedly, …', 'Phải thừa nhận rằng…'],
        ['From my perspective, …', 'Theo góc nhìn của tôi…'],
        ['In conclusion, …', 'Tóm lại…'],
        ['It is undeniable that…', 'Không thể phủ nhận rằng…'],
        ['There is no doubt that…', 'Chắc chắn rằng…'],
      ],
      'chunk',
    ),
  },
  {
    id: 'starter-idioms',
    icon: '🎭',
    title: 'Thành ngữ tiếng Anh thông dụng',
    description: 'Thành ngữ hay gặp trong hội thoại và Speaking, kèm nghĩa và ví dụ.',
    cards: deck(
      [
        ['a piece of cake', 'dễ như ăn bánh', 'The test was a piece of cake.'],
        ['break the ice', 'phá vỡ sự ngại ngùng', 'He told a joke to break the ice.'],
        ['hit the books', 'cắm đầu học', 'I need to hit the books tonight.'],
        ['once in a blue moon', 'hiếm khi, năm thì mười hoạ', 'I eat fast food once in a blue moon.'],
        ['under the weather', 'hơi mệt, không khoẻ', 'I’m feeling a bit under the weather.'],
        ['cost an arm and a leg', 'đắt cắt cổ', 'That phone cost an arm and a leg.'],
        ['on the same page', 'cùng chung suy nghĩ', 'Let’s make sure we’re on the same page.'],
        ['the tip of the iceberg', 'phần nổi của tảng băng', 'These problems are just the tip of the iceberg.'],
        ['burn the midnight oil', 'thức khuya làm việc', 'She burned the midnight oil before the exam.'],
        ['get the hang of', 'bắt đầu quen, nắm được cách', 'You’ll get the hang of it soon.'],
        ['call it a day', 'dừng việc, nghỉ thôi', 'We’re tired — let’s call it a day.'],
        ['a blessing in disguise', 'trong cái rủi có cái may', 'Losing that job was a blessing in disguise.'],
      ],
      'idiom',
    ),
  },
  {
    id: 'starter-phrasal',
    icon: '🧭',
    title: 'Cụm động từ thường gặp',
    description: 'Phrasal verb thông dụng nhất, học theo ngữ cảnh.',
    cards: deck(
      [
        ['bring up', 'nuôi nấng; nêu ra', 'She was brought up by her grandparents.'],
        ['look after', 'chăm sóc', 'Who looks after the children?'],
        ['give up', 'từ bỏ', 'Never give up on your dreams.'],
        ['carry out', 'tiến hành, thực hiện', 'Scientists carried out an experiment.'],
        ['come up with', 'nghĩ ra', 'She came up with a brilliant idea.'],
        ['cut down on', 'cắt giảm', 'You should cut down on sugar.'],
        ['figure out', 'tìm ra, hiểu ra', 'I can’t figure out this problem.'],
        ['put off', 'trì hoãn', 'Don’t put off your homework.'],
        ['set up', 'thành lập, thiết lập', 'They set up a small business.'],
        ['take up', 'bắt đầu (sở thích); chiếm', 'He took up painting last year.'],
        ['turn down', 'từ chối; vặn nhỏ', 'She turned down the job offer.'],
        ['look forward to', 'mong đợi', 'I look forward to hearing from you.'],
      ],
      'phrasal verb',
    ),
  },
]
