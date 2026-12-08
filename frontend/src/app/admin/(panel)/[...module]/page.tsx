import { notFound } from 'next/navigation'
import { ModulePlaceholder } from '@/components/admin/ModulePlaceholder'
import { MODULE_PLANS } from '@/components/admin/nav'

type Params = Promise<{ module: string[] }>

// 规划中的模块统一走这里，例如 /admin/orders、/admin/products/categories
export default async function PlannedModule({ params }: { params: Params }) {
  const { module } = await params
  const id = module[module.length - 1]
  if (!MODULE_PLANS[id]) notFound()
  return <ModulePlaceholder id={id} />
}
