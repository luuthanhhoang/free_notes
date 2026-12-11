import { GraduationCap } from 'lucide-react'
import { pageTitle, usePages } from '@/lib/app'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { canMoveInto, moveIntoSubject } from './move'
import { useSubjects } from './store'

/** Menu thao tác trang → "Chuyển vào môn…": cách làm bằng bàn phím / chạm thay cho kéo thả lên môn */
export function MoveToSubjectSub({ pageId }: { pageId: string }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <GraduationCap /> Chuyển vào không gian…
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56">
        {/* chỉ mở mới đọc danh sách môn → menu mỗi dòng cây không tốn truy vấn */}
        <Choices pageId={pageId} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

function Choices({ pageId }: { pageId: string }) {
  const subjects = useSubjects()
  const pages = usePages()
  if (!subjects || !pages) return null
  const byId = new Map(pages.map((p) => [p.id, p]))
  const list = subjects.filter((s) => s.folderId !== pageId)
  if (!list.length) return <DropdownMenuItem disabled>Chưa có không gian nào</DropdownMenuItem>
  return (
    <>
      {list.map((s) => {
        const here = byId.get(pageId)?.parentId === s.folderId
        return (
          <DropdownMenuItem key={s.id} disabled={here || !canMoveInto(pageId, s.folderId, pages)} onSelect={() => void moveIntoSubject(pageId, s.folderId)}>
            <span className="grid size-4 place-items-center">
              <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            </span>
            <span className="truncate">{pageTitle(byId.get(s.folderId))}</span>
            {here && <span className="ml-auto text-xs text-muted-foreground">đang ở đây</span>}
          </DropdownMenuItem>
        )
      })}
    </>
  )
}
