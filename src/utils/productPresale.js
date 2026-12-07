/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
const DEPOSIT_TYPE_ALIASES = new Set([
  'deposit',
  'deposit_presale',
  '1',
  'deposit_presale_type'
])

const FULL_TYPE_ALIASES = new Set(['full', 'full_presale', '2', 'full_presale_type'])

function pickObject(source, keys) {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    const value = source[key]
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value
    }
  }
  return {}
}

function toBool(value) {
  if (value === true || value === 1 || value === '1') return true
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    return normalized === 'true' || normalized === 'yes'
  }
  return false
}

/** 定金是否可退：接口 0/false 为不可退，缺省视为可退 */
function resolveDepositRefundable(value) {
  if (value === false || value === 0 || value === '0') return false
  return true
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function toTimestamp(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') {
    return value > 1e12 ? value : value * 1000
  }
  const text = String(value).trim()
  if (!text) return null
  const asNum = Number(text)
  if (Number.isFinite(asNum)) {
    return asNum > 1e12 ? asNum : asNum * 1000
  }
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function normalizePresaleMode(raw) {
  const text = raw != null ? String(raw).trim().toLowerCase() : ''
  if (!text) return null
  if (DEPOSIT_TYPE_ALIASES.has(text)) return 'deposit'
  if (FULL_TYPE_ALIASES.has(text)) return 'full'
  if (text.includes('deposit') || text.includes('定金')) return 'deposit'
  if (text.includes('full') || text.includes('全款')) return 'full'
  return null
}

/** 接口增量：仅读取商品上的 `presale` 对象 */
export function extractItemPresale(payload) {
  if (!payload || typeof payload !== 'object') return null
  const presale = payload.presale
  if (!presale || typeof presale !== 'object' || Array.isArray(presale)) {
    return null
  }
  return presale
}

/** 用户端列表/商详：是否按预售展示（以 `is_presale` 为准） */
export function isPresaleItemActive(presale) {
  if (!presale) return false
  return toBool(presale.is_presale)
}

export function getPresaleTagI18nKey(mode) {
  return mode === 'deposit' ? 'c10653e1.a00101' : 'c10653e1.a00102'
}

/**
 * 列表/商详等价格区：预售商品不展示会员体系价（会员/VIP/SVIP）
 * 主价仍用 doc 映射的销售价 info.price（含门店场景由接口字段决定）
 */
export function isPresaleGoodsForPriceDisplay(info) {
  if (!info || typeof info !== 'object') return false
  if (info.presaleFlag === true) return true
  if (info.presale?.presaleView?.isPresale) return true
  if (toBool(info.is_presale)) return true
  const apiPresale = extractItemPresale(info)
  return isPresaleItemActive(apiPresale)
}

function pickPresalePayStart(presale) {
  if (!presale) return null
  return (
    presale.deposit_start ??
    presale.window_start ??
    presale.presale_sale_start ??
    presale.pay_start_time
  )
}

function pickPresalePayEnd(presale) {
  if (!presale) return null
  return presale.deposit_end ?? presale.window_end ?? presale.presale_end ?? presale.pay_end_time
}

function extractItemPresaleInfo(payload) {
  if (!payload || typeof payload !== 'object') return null
  const root = payload
  const nested = pickObject(root, [
    'presale_info',
    'presaleInfo',
    'product_presale',
    'productPresale',
    'presale'
  ])
  const info = { ...nested, ...root }

  // 是否预售只看 is_presale，其它标记字段（enabled / isPresale / presale_flag）一律不认
  if (!toBool(info.is_presale)) {
    return null
  }

  return info
}

function resolvePresalePayPhase(payStartAt, payEndAt, nowMs = Date.now()) {
  if (payStartAt != null && nowMs < payStartAt) return 'not_started'
  if (payEndAt != null && nowMs > payEndAt) return 'ended'
  return 'active'
}

export function resolveProductPresaleView(payload, nowMs = Date.now()) {
  const empty = {
    isPresale: false,
    mode: 'deposit',
    payPhase: 'active',
    depositAmountCents: 0,
    tailAmountCents: 0,
    payStartAt: null,
    payEndAt: null,
    balanceStartAt: null,
    balanceEndAt: null,
    deliveryText: '',
    ruleContent: '',
    depositRefundable: true,
    showDepositNonRefundableNote: false
  }

  const apiPresale = extractItemPresale(payload)
  if (apiPresale) {
    if (!isPresaleItemActive(apiPresale)) return empty
    const mode = normalizePresaleMode(apiPresale.presale_type)
    if (!mode) return empty

    const payStartAt = toTimestamp(pickPresalePayStart(apiPresale))
    const payEndAt = toTimestamp(pickPresalePayEnd(apiPresale))
    let payPhase = resolvePresalePayPhase(payStartAt, payEndAt, nowMs)
    if (apiPresale.end_status && apiPresale.end_status !== 'running') {
      payPhase = 'ended'
    }

    // 商详/列表定金：presale_deposit_fee（分）；尾款：presale_tail_fee（分）
    const depositAmountCents = Math.max(0, toNumber(apiPresale.presale_deposit_fee) ?? 0)
    const tailAmountCents = Math.max(0, toNumber(apiPresale.presale_tail_fee) ?? 0)
    const deliveryText = resolvePresaleDeliveryText(apiPresale)

    const ruleContent = String(apiPresale.rule_content ?? apiPresale.refund_rule ?? '').trim()
    const depositRefundable = resolveDepositRefundable(apiPresale.deposit_refundable)

    return {
      isPresale: true,
      mode,
      payPhase,
      depositAmountCents,
      tailAmountCents,
      payStartAt,
      payEndAt,
      balanceStartAt: toTimestamp(apiPresale.tail_start ?? apiPresale.balance_start_time),
      balanceEndAt: toTimestamp(apiPresale.tail_end ?? apiPresale.balance_end_time),
      deliveryText,
      ruleContent,
      depositRefundable,
      showDepositNonRefundableNote: mode === 'deposit' && !depositRefundable
    }
  }

  const info = extractItemPresaleInfo(payload)
  if (!info) return empty

  const mode =
    normalizePresaleMode(info.type ?? info.presale_type) ??
    normalizePresaleMode(payload?.presale_type) ??
    'deposit'

  const payStartAt = toTimestamp(info.pay_start_time)
  const payEndAt = toTimestamp(info.pay_end_time)
  const payPhase = resolvePresalePayPhase(payStartAt, payEndAt, nowMs)

  const depositAmountCents = Math.max(0, toNumber(info.presale_deposit_fee) ?? 0)
  const tailAmountCents = Math.max(0, toNumber(info.presale_tail_fee) ?? 0)

  const deliveryText = resolvePresaleDeliveryText(info)

  const ruleContent = String(info.rule_content ?? info.refund_rule ?? '').trim()
  const depositRefundable = resolveDepositRefundable(info.deposit_refundable)

  return {
    isPresale: true,
    mode,
    payPhase,
    depositAmountCents,
    tailAmountCents,
    payStartAt,
    payEndAt,
    balanceStartAt: toTimestamp(info.balance_start_time),
    balanceEndAt: toTimestamp(info.balance_end_time),
    deliveryText,
    ruleContent,
    depositRefundable,
    showDepositNonRefundableNote: mode === 'deposit' && !depositRefundable
  }
}

function formatPresaleShipDate(timestampMs, locale = 'zh-CN') {
  if (timestampMs == null) return ''
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    }).format(new Date(timestampMs))
  } catch {
    return new Date(timestampMs).toLocaleDateString()
  }
}

function resolvePresaleDeliveryText(presale, locale = 'zh-CN') {
  if (!presale || typeof presale !== 'object') return ''

  const shipRule = presale.ship_rule ?? presale.shipRule
  if (shipRule === 'specified_date' && presale.ship_date != null) {
    const ms = toTimestamp(presale.ship_date)
    if (ms != null) {
      return formatPresaleShipDate(ms, locale)
    }
  }

  return String(
    presale.deliver_time_text ??
      presale.estimated_delivery_time ??
      presale.deliver_time ??
      presale.estimated_ship_time ??
      presale.ship_time_text ??
      ''
  ).trim()
}

function formatPresaleDateTime(timestampMs, locale = 'zh-CN') {
  if (timestampMs == null) return ''
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(timestampMs))
  } catch {
    return new Date(timestampMs).toLocaleString()
  }
}

export function formatPresaleRange(startMs, endMs, locale = 'zh-CN') {
  const start = formatPresaleDateTime(startMs, locale)
  const end = formatPresaleDateTime(endMs, locale)
  if (start && end) return `${start} ～ ${end}`
  return start || end
}

export function buildPresaleBannerText(view, t, ti, locale = 'zh-CN') {
  if (!view?.isPresale) return ''
  if (view.payPhase === 'not_started') {
    if (!view.payStartAt) return t('c10653e1.a0010a')
    return ti('c10653e1.a0010b', [formatPresaleDateTime(view.payStartAt, locale)])
  }
  if (view.payPhase === 'ended') return t('c10653e1.a0010c')
  if (view.payEndAt) {
    return ti('c10653e1.a0010d', [formatPresaleDateTime(view.payEndAt, locale)])
  }
  return t('c10653e1.a0010e')
}
