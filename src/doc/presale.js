/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import { pickBy, formatDateTime } from '@/utils'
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
  statusBadge: ({ status_badge }) => status_badge || '',
  canPayTail: ({ can_pay_tail }) => can_pay_tail === true || can_pay_tail === 1,
  balancePayRangeText: 'balance_pay_time_text',
  depositPayableCents: 'presale_deposit_fee',
  tailPayableCents: 'presale_tail_fee',
  currentPayableCents: 'presale_payable_fee',
  currentPayable: ({ presale_payable_fee }) => centsToYuan(presale_payable_fee),
  hasCurrentPayable: ({ presale_payable_fee }) => {
    const n = Number(presale_payable_fee)
    return Number.isFinite(n) && n > 0
  }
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

function isTailFlowKey(key) {
  return key === 'tail' || key === 'balance'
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

/**
 * 订单流程步骤：接口以 progress.stages + progress.current 为准，
 * 少了「发货/自提」时补齐，和设计稿三步保持一致。
 */
function buildPresaleFlowSteps(detail = {}) {
  if (detail.is_presale !== true) return []
  const progress = detail.progress || {}
  const tailWindowText = resolveTailWindowText(detail)
  const current = progress.current

  const apiStages = Array.isArray(progress.stages)
    ? progress.stages.map((stage) => (typeof stage === 'string' ? stage : stage?.key || '')).filter(Boolean)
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
    let status = 'pending'
    if (current) {
      if (key === current) status = 'active'
      else if (currentIndex >= 0 && index < currentIndex) status = 'done'
    }
    return {
      key,
      title: '',
      titleI18nKey: PRESALE_FLOW_NODE_I18N[key] || '',
      desc: isTailFlowKey(key) ? tailWindowText : '',
      status
    }
  })
}

function formatPresaleTailWindowText(tailWindow) {
  if (!tailWindow || typeof tailWindow !== 'object') return ''
  const start = tailWindow.tail_start ?? tailWindow.start
  const end = tailWindow.tail_end ?? tailWindow.end
  if (!start && !end) return ''
  const startText = start ? formatDateTime(Number(start) * 1000) : ''
  const endText = end ? formatDateTime(Number(end) * 1000) : ''
  if (startText && endText) return `${startText} - ${endText}`
  return startText || endText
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
  const payNode =
    detail.progress?.current ||
    detail.presale_pay_node ||
    detail.pay_node ||
    detail.current_pay_node ||
    'deposit'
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

  return {
    ...base,
    is_presale_order: true,
    order_class: base.order_class || 'presale',
    presale_type: detail.presale_type || base.presale_type,
    presale_pay_node: payNode,
    can_pay_tail: canPayTail,
    flow_steps: buildPresaleFlowSteps(detail),
    status_badge: statusBadge,
    balance_pay_time_text: resolveTailWindowText(detail) || base.balance_pay_time_text,
    presale_deposit_fee: detail.presale_deposit_fee ?? base.presale_deposit_fee,
    presale_tail_fee: detail.presale_tail_fee ?? base.presale_tail_fee,
    presale_payable_fee: detail.presale_payable_fee ?? base.presale_payable_fee,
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
