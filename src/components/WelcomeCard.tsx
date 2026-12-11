import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, NotebookPen, X } from 'lucide-react'
import { createPage, currentDbName } from '@/db'
import { openPage, readLocal, usePages, writeLocal } from '@/lib/app'
import { collectCards, onCardsChanged } from '@/lib/flashcards'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useSubjects } from '@/subjects/store'
import { SubjectDialog } from '@/subjects/SubjectDialog'
import { CONCEPTS, DeckIcon, SpaceIcon } from './concepts'
import { allDone, isFreshVault, readSeedIds, seedIds, seedKey, welcomeKey, welcomeSteps, welcomeVisibility, type WelcomeState } from './welcome'

const ImportDeckDialog = lazy(() => import('@/review/ImportDeck').then((m) => ({ default: m.ImportDeckDialog })))

/** Thẻ chào lần đầu ở trang chủ: 3 bước bấm làm ngay, tự đánh dấu xong, ẩn được (không hiện lại). */
export function WelcomeCard() {
  const pages = usePages()
  const subjects = useSubjects()
  const dbName = currentDbName
  const [state, setState] = useState<WelcomeState>(() => readLocal(welcomeKey(dbName), {}))
  useEffect(() => setState(readLocal(welcomeKey(dbName), {})), [dbName])
  const save = (patch: Partial<WelcomeState>) =>
    setState((s) => {
      const n = { ...s, ...patch }
      writeLocal(welcomeKey(dbName), n)
      return n
    })

  const seeds = useMemo(() => seedIds(pages ?? [], readSeedIds(localStorage.getItem(seedKey(dbName)))), [pages, dbName])
  const fresh = !!pages && isFreshVault(pages, seeds)
  const vis = welcomeVisibility(state, fresh)
  useEffect(() => {
    if (vis.start) save({ started: Date.now() })
  }, [vis.start]) // eslint-disable-line react-hooks/exhaustive-deps

  // Đếm thẻ chỉ khi thẻ chào đang hiện (kho mới → rẻ); cập nhật khi thẻ đổi. Thẻ mẫu trong trang hướng dẫn không tính.
  const [cards, setCards] = useState(0)
  useEffect(() => {
    if (!vis.show) return
    let alive = true
    const load = () => collectCards().then((c) => alive && setCards(c.filter((x) => !seeds.has(x.pageId)).length))
    load()
    const off = onCardsChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [vis.show, seeds])

  const [dialog, setDialog] = useState<'space' | 'deck' | null>(null)
  if (!pages || !subjects || !vis.show) return null

  const steps = welcomeSteps({ spaces: subjects.length, cards, pages, seeds }, state)
  const done = allDone(steps)
  const left = [steps.space, steps.deck, steps.notebook].filter((x) => !x).length

  const openNotebook = async () => {
    save({ notebook: Date.now() })
    const sample = pages.find((p) => seeds.has(p.id) && p.kind === 'notebook' && !p.trashed && !p.deleted)
    openPage(sample?.id ?? (await createPage('notebook', null)))
  }

  return (
    <section aria-labelledby="welcome-title" className="focus-rise relative mt-8 rounded-2xl border bg-card p-5 shadow-card sm:p-6">
      <button
        onClick={() => save({ dismissed: Date.now() })}
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label="Ẩn thẻ chào (không hiện lại)"
        title="Ẩn (không hiện lại)"
      >
        <X className="size-4" />
      </button>
      <div className="eyebrow">{done ? 'Xong rồi' : `Bắt đầu · còn ${left} bước`}</div>
      <h2 id="welcome-title" className="mt-1.5 pr-8 font-heading text-xl leading-snug font-semibold sm:text-2xl">
        {done ? 'Bạn đã sẵn sàng với Mực' : 'Ba bước để sắp xếp việc học'}
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Ghi chú nằm trong <b className="font-medium text-foreground">thư mục</b>. Gắn nhãn <b className="font-medium text-foreground">không gian</b> cho thư mục của một môn hay dự án để
        gom ghi chú, bộ thẻ, việc và lịch về một trang. Trang nào có thẻ ghi nhớ là một <b className="font-medium text-foreground">bộ thẻ</b>, ôn ở mục Ôn tập.
      </p>

      <ol className="mt-5 grid gap-2">
        <Step
          n={1}
          done={steps.space}
          icon={<SpaceIcon />}
          title="Tạo không gian đầu tiên"
          desc={CONCEPTS.space.hint}
          action={
            <Button size="sm" variant={steps.space ? 'ghost' : 'default'} onClick={() => setDialog('space')}>
              {steps.space ? 'Tạo thêm' : 'Tạo không gian'}
            </Button>
          }
        />
        <Step
          n={2}
          done={steps.deck}
          icon={<DeckIcon />}
          title="Thêm bộ thẻ ghi nhớ"
          desc="Nhập từ Anki (.apkg, .txt) hoặc CSV, hoặc chọn một bộ có sẵn của Mực."
          action={
            <Button size="sm" variant={steps.deck ? 'ghost' : steps.space ? 'default' : 'outline'} onClick={() => setDialog('deck')}>
              {steps.deck ? 'Nhập thêm' : 'Nhập bộ thẻ'}
            </Button>
          }
        />
        <Step
          n={3}
          done={steps.notebook}
          icon={<NotebookPen />}
          title="Mở sổ viết tay"
          desc="Viết bằng bút hoặc ngón tay như trên giấy; chú thích thẳng lên PDF."
          action={
            <Button size="sm" variant={steps.notebook ? 'ghost' : steps.space && steps.deck ? 'default' : 'outline'} onClick={() => void openNotebook()}>
              Mở sổ
            </Button>
          }
        />
      </ol>

      {done && (
        <div className="mt-4 flex justify-end">
          <Button size="sm" variant="outline" onClick={() => save({ dismissed: Date.now() })}>
            Ẩn thẻ này
          </Button>
        </div>
      )}

      <SubjectDialog open={dialog === 'space'} onOpenChange={(o) => setDialog(o ? 'space' : null)} />
      {dialog === 'deck' && (
        <Suspense fallback={null}>
          <ImportDeckDialog onClose={() => setDialog(null)} />
        </Suspense>
      )}
    </section>
  )
}

function Step({ n, done, icon, title, desc, action }: { n: number; done: boolean; icon: ReactNode; title: string; desc: string; action: ReactNode }) {
  return (
    <li className={cn('flex items-center gap-3 rounded-xl border px-3 py-3 transition-colors sm:px-4', done ? 'border-transparent bg-muted/50' : 'bg-background/60')}>
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums',
          done ? 'bg-ink text-ink-foreground' : 'bg-muted text-muted-foreground',
        )}
        aria-hidden
      >
        {done ? <Check className="size-4" strokeWidth={2.6} /> : n}
      </span>
      <span className="hidden size-4 shrink-0 text-muted-foreground sm:block [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', done && 'text-muted-foreground line-through decoration-foreground/30')}>
          {title}
          <span className="sr-only">{done ? ' (đã xong)' : ' (chưa làm)'}</span>
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{desc}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  )
}
