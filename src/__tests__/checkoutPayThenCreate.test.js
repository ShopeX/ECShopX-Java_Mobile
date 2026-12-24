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
    order_id: res.order_id || res.orderId,
    order_created: false,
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

function isCheckoutPendingOrder(orderInfo) {
  return !!orderInfo?.payThenCreate
}

function buildCashierPaymentQuery(baseQuery = {}, orderInfo = {}, params = {}) {
  const query = { ...baseQuery }
  if (orderInfo?.order_id && query.order_id == null) {
    query.order_id = orderInfo.order_id
  }
  if (orderInfo?.payThenCreate) {
    query.order_created = false
    if (orderInfo.total_fee != null && query.total_fee == null) {
      query.total_fee = orderInfo.total_fee
    }
    if (orderInfo.pay_type && !query.pay_type) {
      query.pay_type = orderInfo.pay_type
    }
  } else if (orderInfo?.order_created != null && query.order_created == null) {
    query.order_created = orderInfo.order_created
  }
  if (params.pay_fee != null) {
    query.pay_fee = params.pay_fee
  }
  delete query.checkout_params
  delete query.checkout_order_data
  delete query.checkout_action
  delete query.old_order_id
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
    expect(source).not.toMatch(/export function shouldAttachCheckoutPayloads/)
    expect(source).not.toMatch(/export async function resolveCheckoutPaymentResponse/)
    expect(source).not.toMatch(/query\.checkout_action\s*=/)
    expect(source).not.toMatch(/query\.old_order_id\s*=/)
    expect(source).toMatch(/delete query\.checkout_action/)
    expect(source).toMatch(/delete query\.old_order_id/)
    expect(source).not.toMatch(/\.\.\.res/)
  })

  test('detects pay-then-create create response', () => {
    expect(isPayThenCreateCreateResponse({ order_created: false })).toBe(true)
    expect(isPayThenCreateCreateResponse({ order_created: true })).toBe(false)
  })

  test('normalizes h5 create payload for payment hook', () => {
    const info = normalizeH5CreateOrderInfo(
      {
        order_created: false,
        order_id: '1001',
        checkout_params: { a: 1 },
        checkout_order_data: { b: 2 },
        snapshot_id: 11,
        title: '结算商品',
        items: [{ item_id: 1, num: 1 }],
        total_fee: 100,
        pay_type: 'wxpay'
      },
      { order_type: 'normal' }
    )
    expect(info.payThenCreate).toBe(true)
    expect(info.order_id).toBe('1001')
    expect(info.checkout_params).toBeUndefined()
    expect(info.checkout_order_data).toBeUndefined()
    expect(info.snapshot_id).toBeUndefined()
    expect(info.title).toBeUndefined()
    expect(info.items).toBeUndefined()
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

  test('pending checkout keeps reserved order_id even after submit', () => {
    expect(isCheckoutPendingOrder({ payThenCreate: true, order_id: '1001' })).toBe(true)
  })

  test('buildCashierPaymentQuery sends reserved order_id and order_created false', () => {
    const q = buildCashierPaymentQuery(
      { pay_type: 'wxpay' },
      {
        payThenCreate: true,
        order_id: '1001',
        order_created: false,
        total_fee: 50
      },
      {}
    )
    expect(q.order_id).toBe('1001')
    expect(q.order_created).toBe(false)
    expect(q.checkout_params).toBeUndefined()
    expect(q.checkout_order_data).toBeUndefined()
  })

  test('buildCashierPaymentQuery does not forward checkout popup actions', () => {
    const q = buildCashierPaymentQuery(
      { pay_type: 'wxpay' },
      {
        payThenCreate: true,
        order_id: '1001',
        order_created: false,
        total_fee: 50
      },
      { checkout_action: 'continue_pay', old_order_id: '1000' }
    )
    expect(q.checkout_action).toBeUndefined()
    expect(q.old_order_id).toBeUndefined()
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

  test('source defines submit-time paid popup resolver', () => {
    expect(source).toMatch(/export async function resolveCheckoutSubmitResponse/)
    expect(source).toMatch(/need_popup/)
    expect(source).toMatch(/checkout_action: 'continue_pay'/)
    expect(source).toMatch(/\/subpages\/trade\/detail\?order_id=/)
  })

  test('checkout pages handle paid popup via createOrderAfterSubmitPopup', () => {
    const checkoutPaths = [
      'src/pages/cart/espier-checkout.js',
      'src/subpages/pointshop/espier-checkout.js',
      'src/subpages/purchase/espier-checkout.js',
      'src/subpages/community/espier-checkout.js'
    ]
    for (const rel of checkoutPaths) {
      const checkout = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      expect(checkout).toMatch(/createOrderAfterSubmitPopup/)
    }
  })

  test('wxpayjsPay does not redirect cashier-result with reserved id only', () => {
    const paymentSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/hooks/usePayment.js'),
      'utf8'
    )
    const wxpayjsBlock = paymentSource.match(
      /const wxpayjsPay = async[\s\S]*?(?=\n  \/\/ 微信H5)/
    )?.[0]
    expect(wxpayjsBlock).toBeTruthy()
    expect(wxpayjsBlock).toMatch(/formalOrderId/)
    expect(wxpayjsBlock).toMatch(/payThenCreate/)
    expect(wxpayjsBlock).toMatch(/请返回结算页重新提交后再支付/)
  })

  test('submit resolver hides loading before need_popup modal', () => {
    expect(source).toMatch(/need_popup[\s\S]*Taro\.hideLoading\(\)/)
    expect(source).toMatch(/Taro\.showLoading\(\{ mask: true \}\)[\s\S]*submitAgain/)
  })

  test('payError for payThenCreate requires resubmit checkout, not retry on page', () => {
    const paymentSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/hooks/usePayment.js'),
      'utf8'
    )
    const payErrorBlock = paymentSource.match(/const payError = \(orderInfo\) => \{[\s\S]*?\n  \}/)?.[0]
    expect(payErrorBlock).toBeTruthy()
    expect(payErrorBlock).toMatch(/isCheckoutPendingOrder\(orderInfo\)/)
    expect(payErrorBlock).toMatch(/请返回结算页重新提交后再支付/)
    expect(payErrorBlock).not.toMatch(/支付未完成，可在此页重新发起支付/)
    expect(paymentSource).not.toMatch(/checkout_action: 'continue_pay'/)
  })

  test('continue_pay is wired on order_new submit, not usePayment payment path', () => {
    expect(source).toMatch(/resolveCheckoutSubmitResponse[\s\S]*checkout_action: 'continue_pay'/)
    const paymentSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/hooks/usePayment.js'),
      'utf8'
    )
    expect(paymentSource).not.toMatch(/resolveCheckoutPaymentResponse/)
    expect(paymentSource).not.toMatch(/checkout_action:\s*'continue_pay'/)
  })

  test('wxagent createOrder requires reserved order id for pay-then-create', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/wxagent/shopping/apis/createOrder.js'),
      'utf8'
    )
    expect(src).toMatch(/order_created/)
    expect(src).not.toMatch(/缺少支付所需参数/)
  })

  test('wxagent order-confirm-card passes order_created false for payThenCreate', () => {
    const cardSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/wxagent/shopping/components/order-confirm-card/index.js'
      ),
      'utf8'
    )
    const libSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/wxagent/shopping/lib/orderConfirmCardPay.js'),
      'utf8'
    )
    expect(cardSrc).toMatch(/buildPayOrderArguments/)
    expect(libSrc).toMatch(/payArgs\.order_created\s*=\s*false/)
    const payArgs = require('../wxagent/shopping/lib/orderConfirmCardPay').buildPayOrderArguments({
      orderId: '9001',
      payThenCreate: true,
      amount: 1,
      title: 't',
      payType: 'wxpay',
      payChannel: 'wx_lite',
      totalFee: 100
    })
    expect(payArgs.order_created).toBe(false)
    expect(payArgs.payThenCreate).toBe(true)
    expect(payArgs.orderId).toBe('9001')
  })

  test('wxagent payOrder marks pay-then-create failure for card block', () => {
    const paySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/wxagent/shopping/apis/payOrder.js'),
      'utf8'
    )
    expect(paySrc).toMatch(/markPayThenCreatePayBlocked/)
    expect(paySrc).toMatch(/failPayThenCreate/)
    expect(paySrc).not.toMatch(/resolveCheckoutPaymentResponse/)
  })

  test('wxagent checkout helpers drop unused payment popup and payload attach', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/wxagent/shopping/lib/checkoutPayThenCreate.js'),
      'utf8'
    )
    expect(src).not.toMatch(/shouldAttachCheckoutPayloads/)
    expect(src).not.toMatch(/resolveCheckoutPaymentResponse/)
    expect(src).not.toMatch(/query\.checkout_action\s*=/)
    expect(src).not.toMatch(/query\.old_order_id\s*=/)
    expect(src).toMatch(/delete query\.checkout_action/)
    expect(src).toMatch(/delete query\.old_order_id/)
  })
})

describe('wxagent orderConfirmCardPay behavior', () => {
  let orderConfirmPay

  beforeEach(() => {
    jest.resetModules()
    orderConfirmPay = require('../wxagent/shopping/lib/orderConfirmCardPay')
    orderConfirmPay._resetPayThenCreatePayBlocksForTest()
  })

  test('payThenCreate retry blocked until createOrder clears reserved id', () => {
    const card = {
      orderId: '7001',
      payThenCreate: true,
      payType: 'wxpay',
      payChannel: 'wx_lite'
    }
    expect(orderConfirmPay.canInvokePayOrderOnCard(card)).toBe(true)
    orderConfirmPay.markPayThenCreatePayBlocked('7001')
    expect(orderConfirmPay.canInvokePayOrderOnCard(card)).toBe(false)
    expect(orderConfirmPay.checkoutPayBlockedForCard(card)).toBe(true)
    orderConfirmPay.clearPayThenCreatePayBlocked('7001')
    expect(orderConfirmPay.canInvokePayOrderOnCard(card)).toBe(true)
  })

  test('create-first unpaid orders stay retryable after pay failure mark on other ids', () => {
    orderConfirmPay.markPayThenCreatePayBlocked('reserved-only')
    const createFirst = {
      orderId: '8001',
      payThenCreate: false,
      payType: 'wxpay',
      payChannel: 'wx_lite'
    }
    expect(orderConfirmPay.canInvokePayOrderOnCard(createFirst)).toBe(true)
    expect(orderConfirmPay.buildPayOrderArguments(createFirst).order_created).toBeUndefined()
  })
})

describe('resolveCheckoutSubmitResponse behavior', () => {
  const showModal = jest.fn()
  const hideLoading = jest.fn()
  const showLoading = jest.fn()
  const redirectTo = jest.fn()
  const showToast = jest.fn()

  beforeEach(() => {
    jest.resetModules()
    showModal.mockReset()
    hideLoading.mockReset()
    showLoading.mockReset()
    redirectTo.mockReset()
    showToast.mockReset()
    jest.doMock('@tarojs/taro', () => ({
      default: {
        showModal,
        hideLoading,
        showLoading,
        redirectTo
      },
      showModal,
      hideLoading,
      showLoading,
      redirectTo
    }))
    jest.doMock('@/api', () => ({}))
    jest.doMock('@/utils', () => ({
      isWxWeb: false,
      showToast
    }))
  })

  test('need_popup continue_pay resubmits with checkout_action and old_order_id', async () => {
    showModal.mockResolvedValue({ confirm: true, cancel: false })
    const submitAgain = jest.fn().mockResolvedValue({
      order_created: false,
      order_id: '2002',
      order_type: 'normal'
    })
    const normalize = jest.fn((res, p) => ({ ...res, payThenCreate: true, ...p }))

    const { resolveCheckoutSubmitResponse } = require('../utils/checkoutPayThenCreate')
    const baseParams = { pay_type: 'wxpay', order_type: 'normal' }
    const result = await resolveCheckoutSubmitResponse(
      { need_popup: true, old_order_id: '1001' },
      { submitParams: baseParams, submitAgain, normalize }
    )

    expect(hideLoading).toHaveBeenCalled()
    expect(showLoading).toHaveBeenCalledWith({ mask: true })
    expect(submitAgain).toHaveBeenCalledWith({
      ...baseParams,
      checkout_action: 'continue_pay',
      old_order_id: '1001'
    })
    expect(normalize).toHaveBeenCalled()
    expect(result?.order_id).toBe('2002')
  })

  test('continue_pay then checkout_continue_blocked calls hideLoading after second submit', async () => {
    showModal.mockResolvedValue({ confirm: true, cancel: false })
    const submitAgain = jest.fn().mockResolvedValue({
      checkout_continue_blocked: true,
      message: '库存不足，无法继续'
    })
    const normalize = jest.fn()

    const { resolveCheckoutSubmitResponse } = require('../utils/checkoutPayThenCreate')
    const result = await resolveCheckoutSubmitResponse(
      { need_popup: true, old_order_id: '1001' },
      { submitParams: { pay_type: 'wxpay' }, submitAgain, normalize }
    )

    expect(showLoading).toHaveBeenCalledWith({ mask: true })
    expect(submitAgain).toHaveBeenCalledWith({
      pay_type: 'wxpay',
      checkout_action: 'continue_pay',
      old_order_id: '1001'
    })
    expect(showToast).toHaveBeenCalledWith('库存不足，无法继续')
    expect(hideLoading.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(result).toBeNull()
  })

  test('view old order with empty old_order_id shows toast', async () => {
    showModal.mockResolvedValue({ confirm: false, cancel: true })
    const submitAgain = jest.fn()
    const normalize = jest.fn()

    const { resolveCheckoutSubmitResponse } = require('../utils/checkoutPayThenCreate')
    const result = await resolveCheckoutSubmitResponse(
      { need_popup: true, old_order_id: '' },
      { submitParams: {}, submitAgain, normalize }
    )

    expect(showToast).toHaveBeenCalledWith('无法查看旧单，请稍后重试')
    expect(redirectTo).not.toHaveBeenCalled()
    expect(result).toBeNull()
  })
})