/** Mở hộp thoại "Nhập từ app khác" (mã nạp lười, không vào gói chính) */
export async function openImporter(target?: import('./ImportPanel').ImportTarget & { title?: string }) {
  const [{ mountOverlay }, { ImportDialog }, { createElement }] = await Promise.all([import('@/lib/overlay'), import('./ImportDialog'), import('react')])
  await mountOverlay((close) => createElement(ImportDialog, { onClosed: close, target }))
}
