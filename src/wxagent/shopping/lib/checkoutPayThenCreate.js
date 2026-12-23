/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * Pay-then-create helpers for wxagent (mirrors src/utils/checkoutPayThenCreate.js, no Taro).
 */

function isPayThenCreateCreateResponse(res) {
  return !!(res && res.order_created === false)
}

function normalizeH5CreateOrderInfo(res, submitParams) {
  submitParams = submitParams || {}
  if (!isPayThenCreateCreateResponse(res)) {
    return res
  }
  var orderType = res.order_type || submitParams.order_type || 'normal'
  return {
    payThenCreate: true,
    order_type: orderType,
    trade_source_type: orderType,
    pay_type: res.pay_type || submitParams.pay_type,
    total_fee: res.total_fee,
    checkout_params: res.checkout_params,
    checkout_order_data: res.checkout_order_data
  }
}

function shouldAttachCheckoutPayloads(orderInfo) {
  if (!orderInfo || !orderInfo.checkout_params || !orderInfo.checkout_order_data) {
    return false
  }
  return !!orderInfo.payThenCreate
}

function buildCashierPaymentQuery(baseQuery, orderInfo, params) {
  baseQuery = baseQuery || {}
  orderInfo = orderInfo || {}
  params = params || {}
  var query = {}
  var k
  for (k in baseQuery) {
    if (Object.prototype.hasOwnProperty.call(baseQuery, k)) {
      query[k] = baseQuery[k]
    }
  }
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

function mergePaymentOrderId(orderInfo, paymentRes) {
  orderInfo = orderInfo || {}
  paymentRes = paymentRes || {}
  var fromRes =
    paymentRes.order_id ||
    (paymentRes.trade_info && paymentRes.trade_info.order_id) ||
    paymentRes.order_id_numeric
  if (fromRes == null || fromRes === '') {
    return orderInfo
  }
  var next = {}
  var key
  for (key in orderInfo) {
    if (Object.prototype.hasOwnProperty.call(orderInfo, key)) {
      next[key] = orderInfo[key]
    }
  }
  next.order_id = String(fromRes)
  next.payThenCreate = false
  return next
}

function showModal(opts) {
  return new Promise(function (resolve) {
    var modalOpts = {
      title: opts.title || '提示',
      content: opts.content || '',
      cancelText: opts.cancelText || '取消',
      confirmText: opts.confirmText || '确定',
      success: function (res) {
        resolve(res)
      },
      fail: function () {
        resolve({ confirm: false, cancel: true })
      }
    }
    if (opts.showCancel === false) {
      modalOpts.showCancel = false
    }
    wx.showModal(modalOpts)
  })
}

function CheckoutPaymentRedirectError(message) {
  this.name = 'CheckoutPaymentRedirectError'
  this.message = message || 'checkout_payment_redirect'
}
CheckoutPaymentRedirectError.prototype = Object.create(Error.prototype)
CheckoutPaymentRedirectError.prototype.constructor = CheckoutPaymentRedirectError

/**
 * @param {object} res - POST /payment response
 * @param {{ orderInfo?: object, invokePayment: function }} ctx
 */
async function resolveCheckoutPaymentResponse(res, ctx) {
  ctx = ctx || {}
  if (!res) {
    return res
  }
  if (res.checkout_continue_blocked) {
    await showModal({
      title: '提示',
      content: res.message || '上一笔已成交，当前修改因资源不足无法继续',
      showCancel: false,
      confirmText: '知道了'
    })
    throw new CheckoutPaymentRedirectError('checkout_continue_blocked')
  }
  if (!res.need_popup) {
    return res
  }
  var oldOrderId = res.old_order_id
  var modalRes = await showModal({
    content: '上一笔订单已支付成功，请选择后续操作',
    cancelText: '查看旧单',
    confirmText: '继续支付'
  })
  if (modalRes.cancel) {
    var viewRes = await ctx.invokePayment({
      checkout_action: 'view_old_order',
      old_order_id: oldOrderId
    })
    var oid = (viewRes && viewRes.order_id) || oldOrderId
    if (oid && typeof wx.navigateTo === 'function') {
      wx.navigateTo({ url: '/subpages/trade/detail?order_id=' + encodeURIComponent(String(oid)) })
    }
    throw new CheckoutPaymentRedirectError('view_old_order')
  }
  if (modalRes.confirm) {
    var next = await ctx.invokePayment({
      checkout_action: 'continue_pay',
      old_order_id: oldOrderId
    })
    return resolveCheckoutPaymentResponse(next, ctx)
  }
  throw new CheckoutPaymentRedirectError('popup_dismissed')
}

module.exports = {
  isPayThenCreateCreateResponse: isPayThenCreateCreateResponse,
  normalizeH5CreateOrderInfo: normalizeH5CreateOrderInfo,
  shouldAttachCheckoutPayloads: shouldAttachCheckoutPayloads,
  buildCashierPaymentQuery: buildCashierPaymentQuery,
  mergePaymentOrderId: mergePaymentOrderId,
  resolveCheckoutPaymentResponse: resolveCheckoutPaymentResponse,
  CheckoutPaymentRedirectError: CheckoutPaymentRedirectError
}