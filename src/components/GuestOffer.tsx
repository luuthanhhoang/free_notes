import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/** Hỏi đưa ghi chú tạo lúc chưa đăng nhập vào tài khoản (nạp lười từ App: hiếm khi cần) */
export default function GuestOffer({ count, onLater, onAccept }: { count: number; onLater: () => void; onAccept: () => void }) {
  return (
    <AlertDialog open={count > 0}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Đưa {count} trang trên máy này vào tài khoản?</AlertDialogTitle>
          <AlertDialogDescription>
            Đây là các ghi chú bạn tạo trước khi đăng nhập. Đưa vào tài khoản để chúng được đồng bộ và có mặt trên mọi thiết bị.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onLater}>Để sau</AlertDialogCancel>
          <AlertDialogAction onClick={onAccept}>Đưa vào tài khoản</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
