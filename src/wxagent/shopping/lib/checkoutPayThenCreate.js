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
    order_id: res.order_id || res.orderId,
    order_created: false,
    order_type: orderType,
    trade_source_type: orderType,
    pay_type: res.pay_type || submitParams.pay_type,
    total_fee: res.total_fee
  }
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
  if (orderInfo.order_id && query.order_id == null) {
    query.order_id = orderInfo.order_id
  }
  if (orderInfo.payThenCreate) {
    query.order_created = false
    if (orderInfo.total_fee != null && query.total_fee == null) {
      query.total_fee = orderInfo.total_fee
    }
    if (orderInfo.pay_type && !query.pay_type) {
      query.pay_type = orderInfo.pay_type
    }
  } else if (orderInfo.order_created != null && query.order_created == null) {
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

function isCheckoutPendingOrder(orderInfo) {
  return !!(orderInfo && orderInfo.payThenCreate)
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

/**
 * Handle need_popup / checkout_continue_blocked on order_new (submit), not /payment.
 * @param {object} res - POST /order_new response
 * @param {{ submitParams?: object, submitAgain: function, normalize: function }} ctx
 */
async function resolveCheckoutSubmitResponse(res, ctx) {
  ctx = ctx || {}
  var submitParams = ctx.submitParams || {}
  var submitAgain = ctx.submitAgain
  var normalize = ctx.normalize

  if (!res) {
    return null
  }
  if (res.checkout_continue_blocked) {
    if (typeof wx.showToast === 'function') {
      wx.showToast({ title: res.message || '上一笔已成交，当前修改因资源不足无法继续', icon: 'none' })
    }
    return null
  }
  if (!res.need_popup) {
    return normalize(res, submitParams)
  }

  var oldOrderId = res.old_order_id
  var modalRes = await showModal({
    content: '上一笔订单已支付成功，请选择后续操作',
    cancelText: '查看旧单',
    confirmText: '继续支付'
  })

  if (modalRes.cancel) {
    if (oldOrderId != null && oldOrderId !== '') {
      if (typeof wx.navigateTo === 'function') {
        wx.navigateTo({
          url: '/subpages/trade/detail?order_id=' + encodeURIComponent(String(oldOrderId))
        })
      }
    } else if (typeof wx.showToast === 'function') {
      wx.showToast({ title: '无法查看旧单，请稍后重试', icon: 'none' })
    }
    return { need_popup_handled: true, popup_action: 'view_old_order', old_order_id: oldOrderId }
  }

  if (modalRes.confirm) {
    var continuedParams = {}
    var pk
    for (pk in submitParams) {
      if (Object.prototype.hasOwnProperty.call(submitParams, pk)) {
        continuedParams[pk] = submitParams[pk]
      }
    }
    continuedParams.checkout_action = 'continue_pay'
    continuedParams.old_order_id = oldOrderId
    var nextRes = await submitAgain(continuedParams)
    return resolveCheckoutSubmitResponse(nextRes, {
      submitParams: continuedParams,
      submitAgain: submitAgain,
      normalize: normalize
    })
  }

  return { need_popup_handled: true, popup_action: 'dismissed', old_order_id: oldOrderId }
}

module.exports = {
  isPayThenCreateCreateResponse: isPayThenCreateCreateResponse,
  normalizeH5CreateOrderInfo: normalizeH5CreateOrderInfo,
  buildCashierPaymentQuery: buildCashierPaymentQuery,
  mergePaymentOrderId: mergePaymentOrderId,
  isCheckoutPendingOrder: isCheckoutPendingOrder,
  resolveCheckoutSubmitResponse: resolveCheckoutSubmitResponse
}