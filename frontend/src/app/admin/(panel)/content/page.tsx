import { redirect } from 'next/navigation'

// 「内容」入口默认打开页面管理（子菜单：页面 / 博客 / 媒体库）
export default function ContentIndex() {
  redirect('/admin/content/pages')
}
