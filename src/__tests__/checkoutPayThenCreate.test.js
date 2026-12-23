/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'src/utils/checkoutPayThenCreate.js'),
  'utf8'
)

// Pure helpers mirrored from checkoutPayThenCreate.js (avoids loading Taro in Jest).
function isPayThenCreateCreateResponse(res) {
  return !!(res && res.order_created === false)
}

function normalizeH5CreateOrderInfo(res, submitParams = {}) {
  if (!isPayThenCreateCreateResponse(res)) {
    return res
  }
  const orderType = res.order_type || submitParams.order_type || 'normal'
  return {
    ...res,
    payThenCreate: true,
    order_type: orderType,
    trade_source_type: orderType,
    pay_type: res.pay_type || submitParams.pay_type,
    total_fee: res.total_fee
  }
}

function normalizeTradeCreateOrderInfo(res, submitParams = {}) {
  if (isPayThenCreateCreateResponse(res)) {
    return normalizeH5CreateOrderInfo(res, submitParams)
  }
  const tradeInfo = res?.trade_info ?? res
  return normalizeH5CreateOrderInfo(tradeInfo, submitParams)
}

function shouldAttachCheckoutPayloads(orderInfo) {
  if (!orderInfo?.checkout_params || !orderInfo?.checkout_order_data) {
    return false
  }
  if (orderInfo.payThenCreate) {
    return true
  }
  return false
}

function buildCashierPaymentQuery(baseQuery = {}, orderInfo = {}, params = {}) {
  const query = { ...baseQuery }
  if (shouldAttachCheckoutPayloads(orderInfo)) {
    query.checkout_params = orderInfo.checkout_params
    query.checkout_order_data = orderInfo.checkout_order_data
    if (orderInfo.total_fee != null && query.total_fee == null) {
      query.total_fee = orderInfo.total_fee
    }
    if (orderInfo.pay_type && !query.pay_type) {
      query.pay_type = orderInfo.pay_type
    }
    if (params.pay_fee != null) {
      query.pay_fee = params.pay_fee
    }
    if (params.checkout_action) {
      query.checkout_action = params.checkout_action
    }
    if (params.old_order_id) {
      query.old_order_id = params.old_order_id
    }
    if (!orderInfo.order_id) {
      delete query.order_id
    }
  }
  return query
}

function shouldAttachShopCheckoutPayloads(checkoutSession) {
  return !!(checkoutSession?.checkout_params && checkoutSession?.checkout_order_data)
}

function buildShopadminPaymentQuery(baseQuery = {}, checkoutSession = {}) {
  if (!shouldAttachShopCheckoutPayloads(checkoutSession)) {
    return baseQuery
  }
  return {
    ...baseQuery,
    checkout_params: checkoutSession.checkout_params,
    checkout_order_data: checkoutSession.checkout_order_data
  }
}

function pruneFreightPreviewResponse(orderRes) {
  if (!orderRes || !orderRes.keep_old_snapshot) {
    return orderRes
  }
  const next = { ...orderRes }
  delete next.checkout
  return next
}

describe('checkoutPayThenCreate', () => {
  test('source defines trade.create normalization and freight prune', () => {
    expect(source).toMatch(/export function normalizeTradeCreateOrderInfo/)
    expect(source).toMatch(/export function pruneFreightPreviewResponse/)
    expect(source).toMatch(/delete next\.checkout/)
  })

  test('detects pay-then-create create response', () => {
    expect(isPayThenCreateCreateResponse({ order_created: false })).toBe(true)
    expect(isPayThenCreateCreateResponse({ order_created: true })).toBe(false)
  })

  test('normalizes h5 create payload for payment hook', () => {
    const info = normalizeH5CreateOrderInfo(
      {
        order_created: false,
        checkout_params: { a: 1 },
        checkout_order_data: { b: 2 },
        total_fee: 100,
        pay_type: 'wxpay'
      },
      { order_type: 'normal' }
    )
    expect(info.payThenCreate).toBe(true)
    expect(info.checkout_params).toEqual({ a: 1 })
    expect(shouldAttachCheckoutPayloads(info)).toBe(true)
  })

  test('normalizeTradeCreateOrderInfo unwraps legacy trade_info', () => {
    const info = normalizeTradeCreateOrderInfo(
      { trade_info: { order_id: '9', pay_type: 'wxpay' } },
      { order_type: 'normal' }
    )
    expect(info.order_id).toBe('9')
    expect(info.payThenCreate).toBeUndefined()
  })

  test('normalizeTradeCreateOrderInfo handles flat pay-then-create body', () => {
    const info = normalizeTradeCreateOrderInfo(
      {
        order_created: false,
        checkout_params: { a: 1 },
        checkout_order_data: { b: 2 },
        order_type: 'normal_community'
      },
      { order_type: 'normal_community' }
    )
    expect(info.payThenCreate).toBe(true)
    expect(info.trade_source_type).toBe('normal_community')
  })

  test('does not attach checkout payloads for formal orders', () => {
    expect(
      shouldAttachCheckoutPayloads({
        checkout_params: {},
        checkout_order_data: {},
        order_id: '1'
      })
    ).toBe(false)
  })

  test('buildCashierPaymentQuery omits order_id for pending checkout', () => {
    const q = buildCashierPaymentQuery(
      { pay_type: 'wxpay', order_id: '999' },
      {
        payThenCreate: true,
        checkout_params: { x: 1 },
        checkout_order_data: { y: 2 },
        total_fee: 50
      },
      {}
    )
    expect(q.checkout_params).toEqual({ x: 1 })
    expect(q.order_id).toBeUndefined()
    expect(q.total_fee).toBe(50)
  })

  test('buildShopadminPaymentQuery merges dianwu session', () => {
    const q = buildShopadminPaymentQuery(
      { order_id: '42', pay_type: 'pos' },
      { checkout_params: { p: 1 }, checkout_order_data: { d: 2 } }
    )
    expect(q.order_id).toBe('42')
    expect(q.checkout_params).toEqual({ p: 1 })
  })

  test('AppPay hoists payRes for mergePaymentOrderId after payment fetch', () => {
    const paymentSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/hooks/usePayment.js'),
      'utf8'
    )
    const appPayBlock = paymentSource.match(
      /const AppPay = async[\s\S]*?(?=\n  \/\/ 支付宝H5)/
    )?.[0]
    expect(appPayBlock).toBeTruthy()
    expect(appPayBlock).toMatch(/let payRes/)
    expect(appPayBlock).toMatch(/payRes = await fetchCashierPayment/)
    expect(appPayBlock).toMatch(/mergePaymentOrderId\(orderInfo, payRes\)/)
    expect(appPayBlock).not.toMatch(/const payRes = await fetchCashierPayment/)
  })

  test('pruneFreightPreviewResponse strips checkout blob when keeping cart', () => {
    const res = pruneFreightPreviewResponse({
      keep_old_snapshot: true,
      checkout: { items: [] },
      total_fee: 1
    })
    expect(res.checkout).toBeUndefined()
    expect(res.total_fee).toBe(1)
  })
})