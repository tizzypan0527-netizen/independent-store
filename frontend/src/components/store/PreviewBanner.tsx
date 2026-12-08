/**
 * 草稿预览提示条
 *
 * 只在带 ?preview=<令牌> 打开时出现（令牌由后台签发、2 小时有效）。
 * 同时该页面的 metadata 会输出 noindex，避免草稿被搜索引擎收录。
 */
export function PreviewBanner({ editHref }: { editHref: string }) {
  return (
    <div className="preview-banner" role="status">
      <strong>Preview mode</strong>
      <span>This page is not published yet — only people with this preview link can see it.</span>
      <a href={editHref}>Edit in admin</a>
    </div>
  )
}
