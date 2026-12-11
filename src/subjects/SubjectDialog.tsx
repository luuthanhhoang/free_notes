import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { db } from '@/db'
import { toast } from '@/lib/app'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SUBJECT_COLORS, type Subject } from './model'
import { SPACE_IS_LABEL } from '@/components/concepts'
import { createSubject, goSubject, patchSubject, renameSubject, unmarkSubject } from './store'

/** Tạo môn mới (subject = undefined) hoặc sửa thông tin môn */
export function SubjectDialog({ open, onOpenChange, subject, name: initialName = '' }: { open: boolean; onOpenChange: (o: boolean) => void; subject?: Subject; name?: string }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [teacher, setTeacher] = useState('')
  const [room, setRoom] = useState('')
  const [color, setColor] = useState<string>(SUBJECT_COLORS[0])

  useEffect(() => {
    if (!open) return
    setCode(subject?.code ?? '')
    setTeacher(subject?.teacher ?? '')
    setRoom(subject?.room ?? '')
    setColor(subject?.color ?? SUBJECT_COLORS[Math.floor(Math.random() * SUBJECT_COLORS.length)])
    if (subject) db.pages.get(subject.folderId).then((p) => setName(p?.title ?? ''))
    else setName(initialName)
  }, [open, subject, initialName])

  const save = async () => {
    const extra = { code: code.trim(), teacher: teacher.trim(), room: room.trim(), color }
    if (subject) {
      await patchSubject(subject, extra)
      await renameSubject(subject, name)
      toast('Đã lưu thông tin không gian.')
    } else {
      if (!name.trim()) return
      const folderId = await createSubject(name, extra)
      goSubject(folderId)
    }
    onOpenChange(false)
  }

  const unmark = async () => {
    if (!subject) return
    await unmarkSubject(subject)
    onOpenChange(false)
    toast('Đã bỏ đánh dấu không gian. Thư mục và mọi ghi chú vẫn còn nguyên.')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{subject ? 'Thông tin không gian' : 'Không gian mới'}</DialogTitle>
          <DialogDescription>
            {subject
              ? 'Tên không gian cũng là tên thư mục chứa ghi chú của không gian.'
              : 'Không gian là một thư mục có thêm trang tổng quan: ghi chú, bộ thẻ, việc, lịch và màu riêng. Tạo mới thì Mực tạo thư mục cùng tên ở ngoài cùng.'}
          </DialogDescription>
        </DialogHeader>
        {!subject && (
          <p className="-mt-1 rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Đã có thư mục sẵn? Mở menu “…” của thư mục và chọn <b className="font-medium text-foreground">Biến thành không gian</b>. {SPACE_IS_LABEL}
          </p>
        )}
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field label="Tên không gian">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Giải tích 1, IELTS Writing…" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Mã">
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="MATH101" />
            </Field>
            <Field label="Phòng">
              <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="B4-302" />
            </Field>
          </div>
          <Field label="Giảng viên">
            <Input value={teacher} onChange={(e) => setTeacher(e.target.value)} placeholder="Tên thầy / cô" />
          </Field>
          <Field label="Màu">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Màu không gian">
              {SUBJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={c}
                  onClick={() => setColor(c)}
                  className={cn('grid size-7 place-items-center rounded-full ring-offset-2 ring-offset-popover transition-transform active:scale-90', color === c && 'ring-2')}
                  style={{ background: c, ['--tw-ring-color' as string]: c }}
                >
                  {color === c && <Check className="size-3.5 text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </Field>
          <DialogFooter className="mt-1 gap-2 sm:justify-between">
            {subject ? (
              <Button type="button" variant="ghost" className="text-muted-foreground" onClick={unmark}>
                Bỏ đánh dấu không gian
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!name.trim()}>
              {subject ? 'Lưu' : 'Tạo không gian'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}
