/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 订单确认卡片支付：先付后建渠道支付失败后禁止用同一预留号重试 /payment，须重新 createOrder。
 */

var blockedReservedOrderIds = {}
var blockedListeners = []

function markPayThenCreatePayBlocked(orderId) {
  if (orderId == null || orderId === '') return
  var key = String(orderId)
  blockedReservedOrderIds[key] = true
  for (var i = 0; i < blockedListeners.length; i++) {
    try {
      blockedListeners[i](key)
    } catch (e) {
      /* ignore listener errors */
    }
  }
}

function clearPayThenCreatePayBlocked(orderId) {
  if (orderId == null || orderId === '') return
  delete blockedReservedOrderIds[String(orderId)]
}

function isPayThenCreatePayBlocked(orderId, payThenCreate) {
  if (!payThenCreate || orderId == null || orderId === '') return false
  return !!blockedReservedOrderIds[String(orderId)]
}

function onPayThenCreatePayBlocked(listener) {
  if (typeof listener === 'function') {
    blockedListeners.push(listener)
  }
}

function buildPayOrderArguments(cardData) {
  cardData = cardData || {}
  var payArgs = {
    orderId: cardData.orderId,
    amount: cardData.amount,
    title: cardData.title,
    payType: cardData.payType,
    payChannel: cardData.payChannel
  }
  if (cardData.payThenCreate) {
    payArgs.payThenCreate = true
    payArgs.order_created = false
    if (cardData.totalFee != null) {
      payArgs.totalFee = cardData.totalFee
    }
  }
  return payArgs
}

function canInvokePayOrderOnCard(cardData) {
  cardData = cardData || {}
  if (!cardData.orderId) return false
  if (isPayThenCreatePayBlocked(cardData.orderId, cardData.payThenCreate)) {
    return false
  }
  return true
}

function checkoutPayBlockedForCard(cardData) {
  cardData = cardData || {}
  return isPayThenCreatePayBlocked(cardData.orderId, cardData.payThenCreate)
}

/** 测试用：重置模块状态 */
function _resetPayThenCreatePayBlocksForTest() {
  blockedReservedOrderIds = {}
  blockedListeners = []
}

module.exports = {
  markPayThenCreatePayBlocked: markPayThenCreatePayBlocked,
  clearPayThenCreatePayBlocked: clearPayThenCreatePayBlocked,
  isPayThenCreatePayBlocked: isPayThenCreatePayBlocked,
  onPayThenCreatePayBlocked: onPayThenCreatePayBlocked,
  buildPayOrderArguments: buildPayOrderArguments,
  canInvokePayOrderOnCard: canInvokePayOrderOnCard,
  checkoutPayBlockedForCard: checkoutPayBlockedForCard,
  _resetPayThenCreatePayBlocksForTest: _resetPayThenCreatePayBlocksForTest
}