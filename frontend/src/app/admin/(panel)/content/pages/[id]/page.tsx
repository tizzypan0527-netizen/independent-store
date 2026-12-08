import { ContentEditor } from '@/components/admin/ContentEditor'

type Params = Promise<{ id: string }>

export default async function EditPage({ params }: { params: Params }) {
  const { id } = await params
  return <ContentEditor kind="page" id={id} />
}
