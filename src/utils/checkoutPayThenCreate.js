/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import Taro from '@tarojs/taro'
import api from '@/api'
import { isWxWeb, showToast } from '@/utils'

export const CHECKOUT_WEAPP_SESSION_KEY = 'ecx_checkout_weapp_session'
export const DIANWU_CHECKOUT_SESSION_KEY = 'ecx_dianwu_checkout_session'

export class CheckoutPaymentRedirectError extends Error {
  constructor(message = 'checkout_payment_redirect') {
    super(message)
    this.name = 'CheckoutPaymentRedirectError'
  }
}

export function isPayThenCreateCreateResponse(res) {
  return !!(res && res.order_created === false)
}

export function normalizeH5CreateOrderInfo(res, submitParams = {}) {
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

/** POST /order (trade.create): pay-then-create body is flat; legacy wraps trade_info */
export function normalizeTradeCreateOrderInfo(res, submitParams = {}) {
  if (isPayThenCreateCreateResponse(res)) {
    return normalizeH5CreateOrderInfo(res, submitParams)
  }
  const tradeInfo = res?.trade_info ?? res
  return normalizeH5CreateOrderInfo(tradeInfo, submitParams)
}

export function isCheckoutPendingOrder(orderInfo) {
  return !!(orderInfo?.payThenCreate && !orderInfo?.order_id)
}

export function shouldAttachCheckoutPayloads(orderInfo) {
  if (!orderInfo?.checkout_params || !orderInfo?.checkout_order_data) {
    return false
  }
  if (orderInfo.payThenCreate) {
    return true
  }
  return false
}

export function shouldAttachShopCheckoutPayloads(checkoutSession) {
  return !!(checkoutSession?.checkout_params && checkoutSession?.checkout_order_data)
}

export function buildCashierPaymentQuery(baseQuery = {}, orderInfo = {}, params = {}) {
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

export function buildShopadminPaymentQuery(baseQuery = {}, checkoutSession = {}) {
  if (!shouldAttachShopCheckoutPayloads(checkoutSession)) {
    return baseQuery
  }
  return {
    ...baseQuery,
    checkout_params: checkoutSession.checkout_params,
    checkout_order_data: checkoutSession.checkout_order_data
  }
}

export function mergePaymentOrderId(orderInfo, paymentRes) {
  const fromRes =
    paymentRes?.order_id ||
    paymentRes?.trade_info?.order_id ||
    paymentRes?.order_id_numeric
  if (fromRes == null || fromRes === '') {
    return orderInfo
  }
  return {
    ...orderInfo,
    order_id: String(fromRes),
    payThenCreate: false
  }
}

export async function resolveCheckoutPaymentResponse(res, { params = {}, orderInfo = {}, invokePayment }) {
  if (!res) {
    return res
  }
  if (res.checkout_continue_blocked) {
    showToast(res.message || '上一笔已成交，当前修改因资源不足无法继续')
    throw new CheckoutPaymentRedirectError('checkout_continue_blocked')
  }
  if (!res.need_popup) {
    return res
  }
  const oldOrderId = res.old_order_id
  const { confirm, cancel } = await Taro.showModal({
    title: '提示',
    content: '上一笔订单已支付成功，请选择后续操作',
    cancelText: '查看旧单',
    confirmText: '继续支付'
  })
  if (cancel) {
    const viewRes = await invokePayment({
      checkout_action: 'view_old_order',
      old_order_id: oldOrderId
    })
    const oid = viewRes?.order_id || oldOrderId
    if (oid) {
      Taro.redirectTo({ url: `/subpages/trade/detail?order_id=${oid}` })
    }
    throw new CheckoutPaymentRedirectError('view_old_order')
  }
  if (confirm) {
    const next = await invokePayment({
      checkout_action: 'continue_pay',
      old_order_id: oldOrderId
    })
    return resolveCheckoutPaymentResponse(next, {
      params: {
        ...params,
        checkout_action: 'continue_pay',
        old_order_id: oldOrderId
      },
      orderInfo,
      invokePayment
    })
  }
  throw new CheckoutPaymentRedirectError('popup_dismissed')
}

export function stashCheckoutWeappSession({ params, orderInfo }) {
  try {
    Taro.setStorageSync(CHECKOUT_WEAPP_SESSION_KEY, {
      params,
      orderInfo,
      ts: Date.now()
    })
  } catch (e) {
    console.error('stashCheckoutWeappSession', e)
  }
}

export function loadCheckoutWeappSession() {
  try {
    return Taro.getStorageSync(CHECKOUT_WEAPP_SESSION_KEY) || null
  } catch (e) {
    return null
  }
}

export function clearCheckoutWeappSession() {
  try {
    Taro.removeStorageSync(CHECKOUT_WEAPP_SESSION_KEY)
  } catch (e) {
    /* ignore */
  }
}

export function stashDianwuCheckoutSession(orderId, payloads) {
  if (!orderId || !payloads?.checkout_params || !payloads?.checkout_order_data) {
    return
  }
  try {
    const all = Taro.getStorageSync(DIANWU_CHECKOUT_SESSION_KEY) || {}
    all[String(orderId)] = {
      checkout_params: payloads.checkout_params,
      checkout_order_data: payloads.checkout_order_data
    }
    Taro.setStorageSync(DIANWU_CHECKOUT_SESSION_KEY, all)
  } catch (e) {
    console.error('stashDianwuCheckoutSession', e)
  }
}

export function getDianwuCheckoutSession(orderId) {
  if (!orderId) return null
  try {
    const all = Taro.getStorageSync(DIANWU_CHECKOUT_SESSION_KEY) || {}
    return all[String(orderId)] || null
  } catch (e) {
    return null
  }
}

export function pruneFreightPreviewResponse(orderRes) {
  if (!orderRes || !orderRes.keep_old_snapshot) {
    return orderRes
  }
  const next = { ...orderRes }
  delete next.checkout
  return next
}

export async function startCheckoutPaymentFlow({
  orderInfo,
  submitParams,
  activityType,
  pageType = 'checkout',
  cashierPayment,
  onSuccess,
  source
}) {
  const payParams = { ...submitParams, activityType, pageType }
  const wxJsRedirect =
    submitParams.pay_type == 'wxpayjs' ||
    ((submitParams.pay_type == 'bspay' || submitParams.pay_type == 'adapay') &&
      submitParams.pay_channel == 'wx_pub' &&
      isWxWeb)
  if (wxJsRedirect) {
    const loc = window.location
    let url
    if (orderInfo?.payThenCreate) {
      stashCheckoutWeappSession({ params: payParams, orderInfo })
      const sourceQuery =
        source != null && String(source) !== '' ? `&source=${encodeURIComponent(String(source))}` : ''
      url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?checkout=1${sourceQuery}`
    } else {
      url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?order_id=${orderInfo.order_id}`
    }
    const { redirect_url } = await api.wx.getredirecturl({ url })
    window.location.href = redirect_url
    return
  }
  cashierPayment(payParams, orderInfo, onSuccess)
}