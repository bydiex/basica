/** Formato das respostas da API. Dinheiro em centavos, comissão em pontos-base, dias em 'YYYY-MM-DD'. */
export type Role = 'owner' | 'member'
export type PaymentMethod = 'pix' | 'dinheiro' | 'cartao' | 'outro'
export interface ApiErrorBody { error: { code: string; message: string; fields?: Record<string, string> } }

export interface User { id: number; name: string; email: string; role: Role; avatarUrl: string | null; hasPassword: boolean; hasGoogle: boolean }
export interface Settings { storeName: string; defaultCommissionBp: number; defaultDueDays: number; defaultMinStock: number }
export interface Me { user: User; settings: Settings }
export interface AuthConfig { google: boolean; needsSetup: boolean }
export interface InviteInfo { name: string; storeName: string; invitedBy: string }
export interface DesktopStart { ticket: string; code: string; expiresAt: string }
export interface DesktopClaim { status: 'pending' | 'ok' | 'expired' }
export interface TeamMember extends User { active: boolean; lastLoginAt: string | null }
export interface PendingInvite { id: number; name: string; role: Role; expiresAt: string }
export interface Team { members: TeamMember[]; invites: PendingInvite[] }
export interface CreatedInvite extends PendingInvite { url: string }
export interface CreatedPasswordLink { url: string }
export interface PasswordLinkInfo { name: string }

export interface ProductRef { id: number; name: string; brand: string | null; photoUrl: string | null }
export interface Product extends ProductRef {
  category: string | null; code: string | null; photoId: string | null
  costCents: number; priceCents: number; minStock: number
  /** em casa, pronto para entregar */
  stock: number
  /** com as pessoas agora */
  out: number
  /** vendidos desde sempre */
  sold: number
  /** minStock > 0 e stock <= minStock */
  low: boolean; archived: boolean; createdAt: string
}
export type StockMoveKind = 'inicial' | 'entrada' | 'ajuste' | 'perda' | 'entrega' | 'devolucao' | 'venda' | 'cancelamento'
export interface StockMove { id: number; kind: StockMoveKind; qty: number; note: string | null; personName: string | null; userName: string | null; createdAt: string }
export interface ProductDetail extends Product {
  holders: { personId: number; personName: string; qty: number; since: string }[]
  moves: StockMove[]
  revenueCents: number; profitCents: number; lastSoldOn: string | null
}

export interface PersonRef { id: number; name: string }
export interface Person extends PersonRef { phone: string | null; city: string | null; note: string | null; commissionBp: number; archived: boolean; createdAt: string }
export interface PersonListItem extends Person {
  /** quantos produtos estão com a pessoa agora, e quanto valem no preço de venda */
  itemsOut: number; valueOutCents: number
  /** quanto a pessoa ainda deve (negativo = crédito dela) */
  balanceCents: number
  soldTotal: number
  /** acerto combinado mais próximo, só entre entregas com produto em aberto */
  nextDueOn: string | null; overdue: boolean; lastSettledOn: string | null
}
export interface OpenItemDto { deliveryItemId: number; deliveredOn: string; remaining: number; priceCents: number; commissionBp: number }
/** Um produto que está com a pessoa, somando todas as entregas. */
export interface HoldingLine { product: ProductRef; qty: number; valueCents: number; since: string; dueOn: string | null; items: OpenItemDto[] }
export interface DeliverySummary { id: number; deliveredOn: string; dueOn: string | null; qty: number; sold: number; returned: number; remaining: number; valueCents: number; canceled: boolean; note: string | null }
export interface SettlementSummary { id: number; settledOn: string; sold: number; returned: number; totalCents: number; commissionCents: number; netCents: number; paidCents: number; canceled: boolean }
export interface Payment { id: number; personId: number; settlementId: number | null; paidOn: string; amountCents: number; method: PaymentMethod; note: string | null; canceled: boolean }
export interface PersonDetail extends PersonListItem {
  holding: HoldingLine[]; deliveries: DeliverySummary[]; settlements: SettlementSummary[]; payments: Payment[]
  revenueCents: number; commissionCents: number
}
export interface DeliveryDetail extends DeliverySummary {
  person: Person
  items: { id: number; product: ProductRef; qty: number; sold: number; returned: number; remaining: number; priceCents: number; commissionBp: number }[]
  /** só dá para desfazer enquanto nada foi vendido nem devolvido */
  canCancel: boolean
}
export interface SettlementDetail extends SettlementSummary {
  person: Person; note: string | null
  lines: { product: ProductRef; sold: number; returned: number; totalCents: number; commissionCents: number }[]
  payments: Payment[]
  /** o que continua com a pessoa e quanto ela deve agora */
  stillHolding: number; balanceCents: number; canCancel: boolean
}

export type SaleSource = 'acerto' | 'direta'
export interface Sale {
  /** 'acerto-12' ou 'direta-7' */
  key: string; source: SaleSource; refId: number; soldOn: string
  person: PersonRef | null; customerName: string | null
  /** só na venda minha */
  method: PaymentMethod | null; note: string | null
  items: { product: ProductRef; qty: number; priceCents: number; totalCents: number }[]
  qty: number; totalCents: number; commissionCents: number; netCents: number; profitCents: number; canceled: boolean
}
export interface SalesPage { sales: Sale[]; nextCursor: string | null; totals: { qty: number; totalCents: number; netCents: number } }

/** netCents = venda - comissão. profitCents = netCents - custo. */
export interface Totals { qty: number; revenueCents: number; commissionCents: number; netCents: number; costCents: number; profitCents: number }
export interface Activity { id: number; kind: string; summary: string; userName: string | null; refType: string | null; refId: number | null; createdAt: string }
export interface Home {
  stock: { home: number; out: number; homeValueCents: number; outValueCents: number; products: number }
  /** quem está com produtos, do maior para o menor */
  holders: { personId: number; name: string; qty: number; valueCents: number; nextDueOn: string | null; overdue: boolean }[]
  month: Totals; lastMonth: Totals
  toReceiveCents: number
  /** acertos atrasados, mais antigo primeiro. qty é tudo que está com a pessoa, como em holders. */
  overdue: { personId: number; name: string; dueOn: string; qty: number }[]
  lowStock: { productId: number; name: string; photoUrl: string | null; stock: number; minStock: number }[]
  recent: Activity[]
  /** para guiar quem está começando */
  steps: { hasProduct: boolean; hasPerson: boolean; hasDelivery: boolean; hasSettlement: boolean }
}
export interface Report {
  from: string; to: string; totals: Totals
  /** mesmo número de dias, logo antes */
  previous: Totals
  receivedCents: number
  /** por dia até 62 dias, por mês ('YYYY-MM') acima disso; sem buracos */
  series: { bucket: string; qty: number; revenueCents: number; netCents: number }[]
  bucketBy: 'day' | 'month'
  products: { product: ProductRef; qty: number; revenueCents: number; profitCents: number }[]
  people: { person: PersonRef; qty: number; revenueCents: number; commissionCents: number; netCents: number }[]
  categories: { category: string; qty: number; revenueCents: number }[]
  directSales: { qty: number; revenueCents: number }
  /** sem vender há 60 dias ou mais, com unidade em casa ou com alguém */
  idle: { product: ProductRef; stock: number; out: number; daysIdle: number; costCents: number }[]
}
