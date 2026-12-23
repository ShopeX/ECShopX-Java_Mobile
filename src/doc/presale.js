/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import { pickBy } from '@/utils'
import { availableStock } from '@/utils/availableStore'
import { ti } from '@/i18n'
import {
  extractItemPresale,
  isPresaleItemActive,
  normalizePresaleMode,
  resolveProductPresaleView
} from '@/utils/productPresale'

/** 列表卡片 / 商详：是否预售 */
const presaleFlag = (raw) =>
  isPresaleItemActive(extractItemPresale(raw)) || Boolean(raw?.is_presale)

export const WGT_GOODS_PRESALE = {
  presaleFlag,
  presale: (raw) => parseListCardPresale(raw)
}

export const DETAIL_GOODS_PRESALE = {
  presaleFlag,
  presale: (raw) => parseDetailPresale(raw)
}

/** 结算 cart.total 预售字段 */
const CHECKOUT_PRESALE = {
  isPresaleCheckout: ({ is_presale }) => Boolean(is_presale),
  presaleMode: ({ presale_type }) => normalizePresaleMode(presale_type) || 'deposit',
  /** 接口原始预售类型，未识别时为 null，不用定金兜底 */
  presaleType: ({ presale_type }) => normalizePresaleMode(presale_type),
  payNode: ({ presale_pay_node }) => presale_pay_node || 'deposit',
  depositPayableCents: 'presale_deposit_fee',
  tailPayableCents: 'presale_tail_fee',
  presalePayableCents: 'presale_payable_fee',
  ruleContent: ({ presale_rule_content }) => String(presale_rule_content ?? '').trim(),
  presaleAgreedRequired: ({ presale_agreed_required }) => presale_agreed_required !== false
}

/** 订单（列表 / 详情）预售字段 */
const ORDER_PRESALE = {
  isPresaleOrder: ({ is_presale_order }) => Boolean(is_presale_order),
  presaleMode: ({ presale_type }) => normalizePresaleMode(presale_type) || 'deposit',
  payNode: ({ presale_pay_node }) => presale_pay_node || '',
  /** 定金是否可退（快照）；缺省按不可退 */
  depositRefundable: ({ deposit_refundable }) => deposit_refundable === true,
  statusBadge: ({ status_badge }) => status_badge || '',
  canPayTail: ({ can_pay_tail }) => can_pay_tail === true || can_pay_tail === 1,
  balancePayRangeText: 'balance_pay_time_text',
  /** 尾款支付时间窗（毫秒）与所处阶段：before / in / after / '' */
  tailPayStartAt: 'tail_pay_window_start',
  tailPayEndAt: 'tail_pay_window_end',
  tailPayState: 'tail_pay_state',
  /** 支付节点（presaleDetail.nodes 归一化结果，定金/尾款金额以此为准） */
  nodes: ({ presale_nodes }) => (Array.isArray(presale_nodes) ? presale_nodes : []),
  /** 预计发货时间（毫秒）与状态：presaleDetail.shipping */
  estimatedShipAt: 'presale_estimated_ship_at',
  estimatedShipStatus: 'presale_estimated_ship_status',
  shipRule: 'presale_ship_rule',
  depositNode: ({ presale_nodes }) => findPresaleNode(presale_nodes, 'deposit'),
  tailNode: ({ presale_nodes }) => findPresaleNode(presale_nodes, 'tail'),
  currentNode: ({ presale_nodes, presale_pay_node }) =>
    findPresaleNode(presale_nodes, presale_pay_node || 'deposit'),
  /** 定金节点总额（含积分/储值抵扣） */
  depositAmountCents: 'presale_deposit_amount',
  /** 定金节点现金/储值实付（发起支付对齐这个） */
  depositPayableCents: 'presale_deposit_fee',
  depositPointFeeCents: 'presale_deposit_point_fee',
  depositStoredFeeCents: 'presale_deposit_stored_fee',
  depositPaid: ({ presale_deposit_paid }) => Boolean(presale_deposit_paid),
  tailPaid: ({ presale_tail_paid }) => Boolean(presale_tail_paid),
  /** 尾款节点总额 / 实付 */
  tailAmountCents: 'presale_tail_amount',
  tailPayableCents: 'presale_tail_fee',
  tailPointFeeCents: 'presale_tail_point_fee',
  tailStoredFeeCents: 'presale_tail_stored_fee',
  currentPayableCents: 'presale_payable_fee',
  currentPayable: ({ presale_payable_fee }) => centsToYuan(presale_payable_fee),
  hasCurrentPayable: ({ presale_payable_fee }) => {
    const n = Number(presale_payable_fee)
    return Number.isFinite(n) && n > 0
  }
}

/** 按归一化 key 取节点 */
function findPresaleNode(nodes, key) {
  if (!Array.isArray(nodes) || !key) return null
  const target = normalizePresaleNodeType(key) || key
  return nodes.find((node) => node?.key === target) || null
}

function centsToYuan(v) {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n / 100 : null
}

/** 列表项 / 详情：解析 presaleDetail 块（同级对象或平铺在行上） */
function resolvePresaleDetailBlock(row = {}) {
  if (
    row?.presaleDetail &&
    typeof row.presaleDetail === 'object' &&
    row.presaleDetail.is_presale === true
  ) {
    return row.presaleDetail
  }
  if (row?.is_presale === true) {
    return row
  }
  return null
}

/** 订单列表：逐条合并预售块后再 pickBy TRADE_ITEM */
export function mapTradeListWithPresale(list = []) {
  if (!Array.isArray(list)) return []
  return list.map((row) => {
    const detail = resolvePresaleDetailBlock(row)
    if (!detail) return row
    const base =
      row.presaleDetail && typeof row.presaleDetail === 'object'
        ? { ...row, presaleDetail: undefined }
        : row
    return mergePresaleDetailForOrder(base, detail)
  })
}

/** 节点 key → i18n（接口只给 key，不给 title） */
export const PRESALE_FLOW_NODE_I18N = {
  deposit: 'c10653e1.a00103',
  tail: 'c10653e1.a00104',
  balance: 'c10653e1.a00104',
  ship: 'c10653e1.a00105',
  delivery: 'c10653e1.a00105',
  full: 'c10653e1.a00106',
  prepare: 'c10653e1.a00107'
}

const SHIP_FLOW_KEYS = ['ship', 'delivery', 'deliver', 'self_pickup', 'selfpick']

/** 支付节点金额字段（单位：分），兼容后端命名差异 */
const PRESALE_NODE_FIELDS = {
  amount: ['amount', 'node_amount', 'node_fee', 'total_fee'],
  pointFee: ['point_fee', 'pointFee', 'point_deduction'],
  storedFee: ['deposit_fee', 'depositFee', 'stored_fee', 'balance_fee'],
  cashPayable: ['cash_payable', 'cashPayable', 'payable_fee', 'payable']
}

/** 取数值（分）；字段缺失返回 null，便于逐级兼容 */
function pickCents(obj, fields = []) {
  for (const field of fields) {
    const value = obj?.[field]
    if (value === undefined || value === null || value === '') continue
    const num = Number(value)
    if (Number.isFinite(num)) return Math.round(num)
  }
  return null
}

/**
 * 节点类型归一化：接口用 node_type，另有 nodeType / type / key 等别名；
 * tail / balance 视为同一阶段。
 */
export function normalizePresaleNodeType(raw) {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (!key) return ''
  if (
    key === 'deposit' ||
    key.includes('deposit') ||
    key.includes('定金') ||
    key.includes('advance')
  ) {
    return 'deposit'
  }
  if (
    key === 'tail' ||
    key === 'balance' ||
    key.includes('tail') ||
    key.includes('balance') ||
    key.includes('尾款') ||
    key.includes('rest')
  ) {
    return 'tail'
  }
  if (SHIP_FLOW_KEYS.includes(key) || key.includes('ship') || key.includes('deliver')) {
    return 'ship'
  }
  if (key === 'full' || key.includes('full') || key.includes('全款')) {
    return 'full'
  }
  if (key === 'prepare' || key.includes('prepare') || key.includes('备货')) {
    return 'prepare'
  }
  return key
}

/** 单个支付节点：amount 总额，cashPayable 为现金/储值实付 */
export function parsePresaleNode(node = {}, index = 0) {
  if (!node || typeof node !== 'object') return null
  const key = normalizePresaleNodeType(
    node.node_type ?? node.nodeType ?? node.type ?? node.key ?? node.node_key ?? node.stage
  )
  if (!key) return null

  const amount = pickCents(node, PRESALE_NODE_FIELDS.amount)
  const pointFee = pickCents(node, PRESALE_NODE_FIELDS.pointFee) || 0
  const storedFee = pickCents(node, PRESALE_NODE_FIELDS.storedFee) || 0
  const cashRaw = pickCents(node, PRESALE_NODE_FIELDS.cashPayable)
  const cashPayable = cashRaw != null ? cashRaw : Math.max((amount || 0) - pointFee - storedFee, 0)
  const payStatus = String(node.pay_status ?? node.payStatus ?? '').toUpperCase()
  const paid =
    payStatus === 'PAYED' ||
    payStatus === 'PAID' ||
    payStatus === 'SUCCESS' ||
    node.paid === true ||
    node.paid === 1
  const windowText = formatPresaleTailWindowText({
    tail_start: node.tail_start ?? node.tailStart,
    tail_end: node.tail_end ?? node.tailEnd
  })

  return {
    key,
    index,
    rawKey: String(node.node_type ?? node.type ?? key),
    titleI18nKey: PRESALE_FLOW_NODE_I18N[key] || '',
    amount: amount == null ? 0 : amount,
    pointFee,
    storedFee,
    cashPayable,
    payStatus,
    paid,
    windowText
  }
}

/** 老接口只有平铺金额时，合成节点，保证视图层统一按 nodes 消费 */
function buildFallbackPresaleNodes(detail = {}) {
  const nodes = []
  const depositCash = pickCents(detail, ['presale_deposit_fee', 'deposit_fee'])
  const depositAmount = pickCents(detail, ['presale_deposit_amount'])
  const depositPoint = pickCents(detail, ['presale_deposit_point_fee']) || 0
  const depositStored = pickCents(detail, ['presale_deposit_stored_fee']) || 0
  const tailCash = pickCents(detail, ['presale_tail_fee'])
  const tailAmount = pickCents(detail, ['presale_tail_amount'])
  const currentKey = normalizePresaleNodeType(detail?.progress?.current || detail?.presale_pay_node)
  const depositPaid = detail?.deposit_pay_status
    ? String(detail.deposit_pay_status).toUpperCase() !== 'NOTPAY'
    : currentKey === 'tail'
  const payStatusOf = (paid) => (paid ? 'PAYED' : 'NOTPAY')

  if (depositCash != null || depositAmount != null) {
    const amount =
      depositAmount != null ? depositAmount : (depositCash || 0) + depositPoint + depositStored
    nodes.push({
      key: 'deposit',
      index: 0,
      rawKey: 'deposit',
      titleI18nKey: PRESALE_FLOW_NODE_I18N.deposit,
      amount,
      pointFee: depositPoint,
      storedFee: depositStored,
      cashPayable:
        depositCash != null ? depositCash : Math.max(amount - depositPoint - depositStored, 0),
      payStatus: payStatusOf(depositPaid),
      paid: depositPaid,
      windowText: ''
    })
  }
  if (tailCash != null || tailAmount != null) {
    const amount = tailAmount != null ? tailAmount : tailCash || 0
    nodes.push({
      key: 'tail',
      index: nodes.length,
      rawKey: 'tail',
      titleI18nKey: PRESALE_FLOW_NODE_I18N.tail,
      amount,
      pointFee: pickCents(detail, ['presale_tail_point_fee']) || 0,
      storedFee: pickCents(detail, ['presale_tail_stored_fee']) || 0,
      cashPayable: tailCash != null ? tailCash : amount,
      payStatus: payStatusOf(false),
      paid: false,
      windowText: ''
    })
  }
  return nodes
}

/** presaleDetail.nodes → 归一化节点列表（缺失时用平铺字段合成） */
export function parsePresaleNodes(detail = {}) {
  const rawNodes = Array.isArray(detail?.nodes)
    ? detail.nodes
    : Array.isArray(detail?.pay_nodes)
    ? detail.pay_nodes
    : Array.isArray(detail?.node_list)
    ? detail.node_list
    : []
  const nodes = rawNodes.map((node, index) => parsePresaleNode(node, index)).filter(Boolean)
  return nodes.length ? nodes : buildFallbackPresaleNodes(detail)
}

/** 节点视图模型：nodes + 定金/尾款/当前节点 */
export function buildPresaleNodeModel(detail = {}) {
  const nodes = parsePresaleNodes(detail)
  const currentKey = normalizePresaleNodeType(detail?.progress?.current || detail?.presale_pay_node)
  return {
    nodes,
    deposit: nodes.find((node) => node.key === 'deposit') || null,
    tail: nodes.find((node) => node.key === 'tail') || null,
    full: nodes.find((node) => node.key === 'full') || null,
    current: nodes.find((node) => node.key === currentKey) || null
  }
}

/** 尾款支付时间文案：tail_window 优先，兼容平铺的 presale_tail_start/end */
function resolveTailWindowText(detail = {}) {
  const text = formatPresaleTailWindowText(detail.tail_window)
  if (text) return text
  if (!detail.presale_tail_start && !detail.presale_tail_end) return ''
  return formatPresaleTailWindowText({
    tail_start: detail.presale_tail_start,
    tail_end: detail.presale_tail_end
  })
}

/** 尾款支付窗口（毫秒）：tail_window 优先，兼容平铺的 presale_tail_start/end */
export function resolvePresaleTailWindow(detail = {}) {
  const window = detail.tail_window && typeof detail.tail_window === 'object' ? detail.tail_window : {}
  const start = Number(window.tail_start ?? window.start ?? detail.presale_tail_start)
  const end = Number(window.tail_end ?? window.end ?? detail.presale_tail_end)
  return {
    startAt: Number.isFinite(start) && start > 0 ? start * 1000 : 0,
    endAt: Number.isFinite(end) && end > 0 ? end * 1000 : 0
  }
}

/**
 * 尾款支付阶段：before（未开始）/ in（可支付）/ after（已结束）/ ''（接口未给时间窗）
 * 时间窗字段缺失时返回 ''，按钮逻辑保持原样由接口 can_pay_tail 控制。
 */
export function resolvePresaleTailPayState(tailWindow = {}, now = Date.now()) {
  const { startAt = 0, endAt = 0 } = tailWindow || {}
  if (!startAt && !endAt) return ''
  if (startAt && now < startAt) return 'before'
  if (endAt && now > endAt) return 'after'
  return 'in'
}

/**
 * 订单流程步骤：接口以 progress.stages + progress.current 为准，
 * 少了「发货/自提」时补齐，和设计稿三步保持一致。
 */
function buildPresaleFlowSteps(detail = {}, nodeModel = null) {
  if (detail.is_presale !== true) return []
  const progress = detail.progress || {}
  const current = normalizePresaleNodeType(progress.current)
  const nodes = nodeModel?.nodes || parsePresaleNodes(detail)
  const nodeByKey = new Map(nodes.map((node) => [node.key, node]))

  const apiStages = Array.isArray(progress.stages)
    ? progress.stages
        .map((stage) => (typeof stage === 'string' ? stage : stage?.key || ''))
        .map((key) => normalizePresaleNodeType(key))
        .filter(Boolean)
    : []
  const defaultStages =
    normalizePresaleMode(detail.presale_type) === 'full'
      ? ['full', 'prepare', 'ship']
      : ['deposit', 'tail', 'ship']
  let stages = apiStages.length > 0 ? apiStages : defaultStages
  if (apiStages.length > 0 && !stages.some((key) => SHIP_FLOW_KEYS.includes(key))) {
    stages = [...stages, 'ship']
  }

  const currentIndex = stages.indexOf(current)
  return stages.map((key, index) => {
    const node = nodeByKey.get(normalizePresaleNodeType(key)) || null
    let status = 'pending'
    if (current) {
      if (key === current) status = 'active'
      else if (currentIndex >= 0 && index < currentIndex) status = 'done'
    }
    // 节点自身已支付：优先于「当前阶段」推导
    if (node?.paid) status = 'done'
    if (node && node.key === current && !node.paid && status === 'done') status = 'active'

    return {
      key,
      title: '',
      titleI18nKey: PRESALE_FLOW_NODE_I18N[key] || '',
      // 尾款支付时间只在头部状态栏展示，流程卡步骤不带时间区间
      desc: '',
      status,
      nodeKey: node?.key || '',
      payStatus: node?.payStatus || '',
      amountCents: node?.amount ?? 0,
      cashPayableCents: node?.cashPayable ?? 0
    }
  })
}

/** 时间窗展示格式：12月30日 12:00:00（不展示年份），月日文案走 i18n */
function formatPresaleWindowMoment(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value <= 0) return ''
  const date = new Date(value * 1000)
  const monthDay = ti('10293ac1.b5ed77', [date.getMonth() + 1, date.getDate()])
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  const second = String(date.getSeconds()).padStart(2, '0')
  return `${monthDay} ${hour}:${minute}:${second}`
}

function formatPresaleTailWindowText(tailWindow) {
  if (!tailWindow || typeof tailWindow !== 'object') return ''
  const start = tailWindow.tail_start ?? tailWindow.start
  const end = tailWindow.tail_end ?? tailWindow.end
  if (!start && !end) return ''
  const startText = formatPresaleWindowMoment(start)
  const endText = formatPresaleWindowMoment(end)
  if (startText && endText) return `${startText} ～ ${endText}`
  return startText || endText
}

/**
 * 预售发货信息：presaleDetail.shipping → 预计发货时间
 * 接口给秒级时间戳（estimated_ship_at，备选 ship_date），统一转毫秒供页面格式化
 */
export function resolvePresaleShipping(detail = {}) {
  const shipping = detail?.shipping && typeof detail.shipping === 'object' ? detail.shipping : {}
  const candidates = [
    shipping.estimated_ship_at,
    shipping.ship_date,
    detail?.estimated_ship_at,
    detail?.ship_date
  ]
  let estimatedShipAt = 0
  for (const raw of candidates) {
    const seconds = Number(raw)
    if (Number.isFinite(seconds) && seconds > 0) {
      estimatedShipAt = seconds * 1000
      break
    }
  }
  return {
    estimatedShipAt,
    estimatedShipStatus: String(
      shipping.estimated_ship_status ?? detail?.estimated_ship_status ?? ''
    ).trim(),
    shipRule: String(shipping.ship_rule ?? detail?.ship_rule ?? '').trim()
  }
}

/**
 * 订单详情：presaleDetail 与 orderInfo 同级时，合并为 TRADE_ITEM pickBy 可消费的扁平字段
 */
export function mergePresaleDetailForOrder(orderInfo = {}, presaleDetail) {
  const detail = presaleDetail ?? resolvePresaleDetailBlock(orderInfo)
  if (!detail || detail.is_presale !== true) {
    return orderInfo || {}
  }
  const base = orderInfo || {}
  const nodeModel = buildPresaleNodeModel(detail)
  const { deposit: depositNode, tail: tailNode, current: currentNode } = nodeModel
  const payNode =
    normalizePresaleNodeType(detail.progress?.current) ||
    normalizePresaleNodeType(detail.presale_pay_node) ||
    normalizePresaleNodeType(detail.pay_node) ||
    normalizePresaleNodeType(detail.current_pay_node) ||
    (depositNode ? 'deposit' : 'deposit')
  const payStatus = detail.pay_status || base.pay_status
  const orderStatus = detail.order_status || base.order_status
  const canPayTail =
    detail.can_pay_tail === true ||
    detail.can_pay_tail === 1 ||
    (payNode === 'tail' && (payStatus === 'NOTPAY' || orderStatus === 'NOTPAY'))
  const statusBadge =
    detail.status_badge ||
    detail.status_text ||
    detail.order_status_msg ||
    base.status_badge ||
    base.order_status_msg ||
    ''

  let invoiceAble = base.invoice_able
  if (detail.invoice?.invoice_request_status === 'DISABLED_TAIL_UNPAID') {
    invoiceAble = 0
  }

  // 金额优先取节点；节点缺失时回退平铺字段
  const depositAmount = depositNode?.amount ?? pickCents(detail, ['presale_deposit_amount']) ?? 0
  const depositCash =
    depositNode?.cashPayable ?? pickCents(detail, ['presale_deposit_fee']) ?? depositAmount
  const depositPointFee =
    depositNode?.pointFee ?? pickCents(detail, ['presale_deposit_point_fee']) ?? 0
  const depositStoredFee =
    depositNode?.storedFee ?? pickCents(detail, ['presale_deposit_stored_fee']) ?? 0
  const depositPaid = Boolean(depositNode?.paid)

  const tailAmount = tailNode?.amount ?? pickCents(detail, ['presale_tail_amount']) ?? 0
  const tailCash = tailNode?.cashPayable ?? pickCents(detail, ['presale_tail_fee']) ?? 0
  const tailPointFee = tailNode?.pointFee ?? pickCents(detail, ['presale_tail_point_fee']) ?? 0
  const tailStoredFee = tailNode?.storedFee ?? pickCents(detail, ['presale_tail_stored_fee']) ?? 0

  const currentPayable =
    currentNode?.cashPayable ??
    pickCents(detail, ['presale_payable_fee']) ??
    (payNode === 'tail' ? tailCash : depositCash)
  // 尾款支付时间窗：后端只给秒级时间戳，这里转毫秒并算出当前所处阶段
  const tailWindow = resolvePresaleTailWindow(detail)
  const tailPayState = resolvePresaleTailPayState(tailWindow)
  // 预计发货时间：待发货页展示「预计 X月X日 发货」
  const shipping = resolvePresaleShipping(detail)

  return {
    ...base,
    is_presale_order: true,
    order_class: base.order_class || 'presale',
    presale_type: detail.presale_type || base.presale_type,
    presale_pay_node: payNode,
    deposit_refundable: detail.deposit_refundable === true,
    can_pay_tail: canPayTail,
    flow_steps: buildPresaleFlowSteps(detail, nodeModel),
    status_badge: statusBadge,
    balance_pay_time_text:
      resolveTailWindowText(detail) || nodeModel.tail?.windowText || base.balance_pay_time_text,
    tail_pay_window_start: tailWindow.startAt,
    tail_pay_window_end: tailWindow.endAt,
    tail_pay_state: tailPayState,
    presale_nodes: nodeModel.nodes,
    presale_deposit_amount: depositAmount,
    presale_deposit_fee: depositCash,
    presale_deposit_point_fee: depositPointFee,
    presale_deposit_stored_fee: depositStoredFee,
    presale_deposit_paid: depositPaid,
    presale_tail_paid: Boolean(tailNode?.paid),
    presale_tail_amount: tailAmount,
    presale_tail_fee: tailCash,
    presale_tail_point_fee: tailPointFee,
    presale_tail_stored_fee: tailStoredFee,
    presale_payable_fee: currentPayable,
    presale_estimated_ship_at: shipping.estimatedShipAt,
    presale_estimated_ship_status: shipping.estimatedShipStatus,
    presale_ship_rule: shipping.shipRule,
    invoice_able: invoiceAble
  }
}

/** 商品列表卡片：只产出卡片需要的标记与视图 */
function parseListCardPresale(raw) {
  const apiPresale = extractItemPresale(raw)
  const view = resolveProductPresaleView(raw)
  if (!isPresaleItemActive(apiPresale) && !view.isPresale) return null

  const mode = normalizePresaleMode(apiPresale?.presale_type) || view.mode
  return {
    presaleView: view,
    tagType: mode === 'deposit' ? 'deposit' : 'full'
  }
}

/** 商品详情：只产出视图（其它字段由 presaleView 提供，避免重复） */
function parseDetailPresale(raw) {
  const view = resolveProductPresaleView(raw)
  return {
    presaleView: view,
    isPresale: view.isPresale
  }
}

function pickPresaleStock(stock, presaleStock) {
  return presaleStock != null && presaleStock !== '' ? Number(presaleStock) : stock
}

function pickFrozen(primary, fallback) {
  if (primary != null && primary !== '') return primary
  return fallback
}

/** 列表/挂件：预售用预售账面减冻结；普通/活动商品用 store - store_frozen */
export function pickListStore(raw) {
  if (!presaleFlag(raw)) return availableStock(raw.store, raw.store_frozen)
  const presale = extractItemPresale(raw)
  const total = presale?.presale_stock_total
  const frozenTotal = pickFrozen(presale?.presale_stock_frozen_total, raw?.presale_stock_frozen_total)
  if (total != null && total !== '') return availableStock(total, frozenTotal)
  const ps = presale?.presale_stock ?? raw.presale_stock
  const frozen = pickFrozen(presale?.presale_stock_frozen, raw?.presale_stock_frozen)
  return availableStock(pickPresaleStock(raw.store, ps), frozen ?? raw.store_frozen)
}

/** 商详根级 store：预售用预售可用库存，普通商品用可用库存 */
export function pickDetailStore(raw) {
  if (!presaleFlag(raw)) return availableStock(raw.store, raw.store_frozen)
  const presale = extractItemPresale(raw)
  const ps = presale?.presale_stock ?? raw.presale_stock
  const frozen = pickFrozen(presale?.presale_stock_frozen, raw?.presale_stock_frozen)
  return availableStock(pickPresaleStock(raw.store, ps), frozen ?? raw.store_frozen)
}

/** 商详 SKU 行 store */
export function pickSpecStore(raw, row) {
  if (!presaleFlag(raw)) return availableStock(row.store, row.store_frozen)
  return availableStock(
    pickPresaleStock(row.store, row.presale_stock),
    row.presale_stock_frozen ?? row.store_frozen
  )
}

export function parseCheckoutPresale(orderRes) {
  if (!orderRes || typeof orderRes !== 'object') {
    return {
      isPresaleCheckout: false,
      payNode: 'deposit',
      presaleAgreedRequired: false
    }
  }
  return pickBy(orderRes, CHECKOUT_PRESALE)
}

export function parseOrderPresale(orderRes) {
  if (!orderRes || typeof orderRes !== 'object') return { isPresaleOrder: false }
  return pickBy(orderRes, ORDER_PRESALE)
}

/**
 * 线下转账：展示/提交金额（分）。
 * 预售订单按当前支付节点取 presale_payable_fee（定金/尾款由后端与 merge 逻辑归一）；
 * 非预售仍用 total_fee。
 */
export function resolveOrderOfflinePayFeeCents(orderInfo = {}, presaleDetail) {
  const merged = mergePresaleDetailForOrder(orderInfo, presaleDetail)
  const presale = parseOrderPresale(merged)
  const hasPresaleType = Boolean(normalizePresaleMode(merged.presale_type))
  const isPresale =
    presale.isPresaleOrder ||
    Boolean(merged.is_presale) ||
    merged.order_class === 'presale' ||
    hasPresaleType

  if (isPresale) {
    const payable = Number(merged.presale_payable_fee ?? presale.currentPayableCents)
    if (Number.isFinite(payable) && payable >= 0) {
      return Math.round(payable)
    }
  }

  const total = Number(merged.total_fee ?? orderInfo?.total_fee)
  return Number.isFinite(total) ? Math.round(total) : 0
}
