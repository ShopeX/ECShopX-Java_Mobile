/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import Taro from '@tarojs/taro'
import api from '@/api'
import { isWxWeb, showToast } from '@/utils'

export const CHECKOUT_WEAPP_SESSION_KEY = 'ecx_checkout_weapp_session'
export const DIANWU_CHECKOUT_SESSION_KEY = 'ecx_dianwu_checkout_session'

export function isPayThenCreateCreateResponse(res) {
  return !!(res && res.order_created === false)
}

export function normalizeH5CreateOrderInfo(res, submitParams = {}) {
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

/** POST /order (trade.create): pay-then-create body is flat; legacy wraps trade_info */
export function normalizeTradeCreateOrderInfo(res, submitParams = {}) {
  if (isPayThenCreateCreateResponse(res)) {
    return normalizeH5CreateOrderInfo(res, submitParams)
  }
  const tradeInfo = res?.trade_info ?? res
  return normalizeH5CreateOrderInfo(tradeInfo, submitParams)
}

export function isCheckoutPendingOrder(orderInfo) {
  return !!orderInfo?.payThenCreate
}

export function shouldAttachShopCheckoutPayloads(checkoutSession) {
  return !!(checkoutSession?.checkout_params && checkoutSession?.checkout_order_data)
}

export function buildCashierPaymentQuery(baseQuery = {}, orderInfo = {}, params = {}) {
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

/** Handle need_popup / checkout_continue_blocked on order_new (submit), not /payment */
export async function resolveCheckoutSubmitResponse(
  res,
  { submitParams = {}, submitAgain, normalize }
) {
  if (!res) {
    Taro.hideLoading()
    return null
  }
  if (res.checkout_continue_blocked) {
    showToast(res.message || '上一笔已成交，当前修改因资源不足无法继续')
    Taro.hideLoading()
    return null
  }
  if (!res.need_popup) {
    return normalize(res, submitParams)
  }
  Taro.hideLoading()
  const oldOrderId = res.old_order_id
  const { confirm, cancel } = await Taro.showModal({
    title: '提示',
    content: '上一笔订单已支付成功，请选择后续操作',
    cancelText: '查看旧单',
    confirmText: '继续支付'
  })
  if (cancel) {
    Taro.hideLoading()
    if (oldOrderId != null && oldOrderId !== '') {
      Taro.redirectTo({ url: `/subpages/trade/detail?order_id=${oldOrderId}` })
    } else {
      showToast('无法查看旧单，请稍后重试')
    }
    return null
  }
  if (confirm) {
    const continuedParams = {
      ...submitParams,
      checkout_action: 'continue_pay',
      old_order_id: oldOrderId
    }
    Taro.showLoading({ mask: true })
    const nextRes = await submitAgain(continuedParams)
    const continued = await resolveCheckoutSubmitResponse(nextRes, {
      submitParams: continuedParams,
      submitAgain,
      normalize
    })
    if (continued == null) {
      Taro.hideLoading()
    }
    return continued
  }
  Taro.hideLoading()
  return null
}

export async function createOrderAfterSubmitPopup(submitParams, createOrder, normalize) {
  const res = await createOrder(submitParams)
  return resolveCheckoutSubmitResponse(res, {
    submitParams,
    submitAgain: createOrder,
    normalize
  })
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
      url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?order_id=${orderInfo.order_id}&order_created=false${sourceQuery}`
    } else {
      url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?order_id=${orderInfo.order_id}`
    }
    const { redirect_url } = await api.wx.getredirecturl({ url })
    window.location.href = redirect_url
    return
  }
  cashierPayment(payParams, orderInfo, onSuccess)
}