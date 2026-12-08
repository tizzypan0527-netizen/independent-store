import { ContentEditor } from '@/components/admin/ContentEditor'

type Params = Promise<{ id: string }>

export default async function EditPost({ params }: { params: Params }) {
  const { id } = await params
  return <ContentEditor kind="post" id={id} />
}
