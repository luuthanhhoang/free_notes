import { useEffect, useState } from 'react'
import { collectCards, isDue, onCardsChanged } from '@/lib/flashcards'

/** Số thẻ ghi nhớ đến hạn ôn (cập nhật khi ôn xong / quay lại tab) */
export function useDueCards() {
  const [due, setDue] = useState(0)
  useEffect(() => {
    let alive = true
    const count = () =>
      collectCards()
        .then((cards) => alive && setDue(cards.filter((c) => isDue(c.card)).length))
        .catch(() => {})
    count()
    const off = onCardsChanged(count)
    const onVis = () => document.visibilityState === 'visible' && count()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      off()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])
  return due
}
