import { ProductEditor } from '@/components/admin/ProductEditor'

type Params = Promise<{ id: string }>

export default async function EditProductPage({ params }: { params: Params }) {
  const { id } = await params
  return <ProductEditor id={id} />
}
