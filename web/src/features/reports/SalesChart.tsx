import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatMoney, plural } from '@shared/money'
import type { Report } from '@shared/types'
import { axisMoney, axisTicks, bucketLong, bucketShort } from './period'

type Bucket = Report['series'][number]

function Reading({ bucket, by }: { bucket: Bucket | undefined; by: Report['bucketBy'] }) {
  if (!bucket) return null
  return (
    <div className="rep-tip">
      <span className="small muted">{bucketLong(bucket.bucket, by)}</span>
      <strong className="num">{formatMoney(bucket.revenueCents)}</strong>
      <span className="small">{bucket.qty === 0 ? 'Nenhuma venda' : `${plural(bucket.qty, 'produto', 'produtos')}, você recebe ${formatMoney(bucket.netCents)}`}</span>
    </div>
  )
}

export default function SalesChart({ series, bucketBy }: Pick<Report, 'series' | 'bucketBy'>) {
  const ticks = axisTicks(Math.max(...series.map((s) => s.revenueCents)))
  const top = ticks.at(-1) ?? 0
  const tick = { fill: 'var(--ink-3)', fontSize: 14 }
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="15%">
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="bucket" tickFormatter={(b: string) => bucketShort(b, bucketBy)} tick={tick} tickLine={false} tickMargin={8} axisLine={{ stroke: 'var(--line-3)' }} minTickGap={18} />
        <YAxis ticks={ticks} domain={[0, top]} tickFormatter={axisMoney(top)} tick={tick} tickLine={false} axisLine={false} width="auto" />
        <Tooltip cursor={{ fill: 'var(--hover)' }} content={({ active, label }) => active ? <Reading bucket={series.find((s) => s.bucket === label)} by={bucketBy} /> : null} />
        <Bar dataKey="revenueCents" name="Vendido" fill="var(--sold)" radius={[4, 4, 0, 0]} maxBarSize={24} />
      </BarChart>
    </ResponsiveContainer>
  )
}
