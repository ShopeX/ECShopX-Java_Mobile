/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 原子组件：订单确认卡片。承接 createOrder 的 structuredContent + _meta。
 * 先建后付传正式 orderId；先付后建传预留 orderId + payThenCreate + order_created=false。
 * 先付后建渠道支付失败/取消后禁用重复支付，须重新 createOrder 再付。
 * 点击「确认支付」-> 上行并指定下一步 payOrder，
 * 由 payOrder 原子接口在客户端运行时调用 wx.requestPayment 拉起微信收银台。
 */
var orderConfirmPay = require('../../lib/orderConfirmCardPay')

Component({
  data: {
    orderId: '',
    title: '',
    image: '',
    num: 1,
    amount: null,
    addressText: '',
    payType: '',
    payChannel: '',
    payThenCreate: false,
    order_created: null,
    totalFee: null,
    need_popup: false,
    old_order_id: '',
    popup_action: '',
    checkoutPayBlocked: false
  },
  lifetimes: {
    created: function () {
      var self = this
      var modelCtx = wx.modelContext.getContext(this)
      var NotificationType = wx.modelContext.NotificationType
      this._modelCtx = modelCtx
      orderConfirmPay.onPayThenCreatePayBlocked(function (orderId) {
        if (String(self.data.orderId) === String(orderId) && self.data.payThenCreate) {
          self.setData({ checkoutPayBlocked: true })
        }
      })
      modelCtx.on(NotificationType.Result, function (data) {
        var result = (data && data.result) || {}
        var sc = result.structuredContent || {}
        var meta = result._meta || {}
        orderConfirmPay.clearPayThenCreatePayBlocked(sc.orderId)
        self.setData({
          orderId: sc.orderId || '',
          title: sc.title || '',
          image: meta.image || '',
          num: sc.num || 1,
          amount: sc.amount != null ? sc.amount : null,
          addressText: sc.addressText || '',
          payType: meta.payType || '',
          payChannel: meta.payChannel || '',
          payThenCreate: !!sc.payThenCreate,
          order_created: sc.order_created != null ? sc.order_created : null,
          totalFee: sc.totalFee != null ? sc.totalFee : null,
          need_popup: !!sc.need_popup,
          old_order_id: sc.old_order_id || '',
          popup_action: sc.popup_action || '',
          checkoutPayBlocked: false
        })
      })
    }
  },
  methods: {
    onPay: function () {
      var d = this.data
      if (!this._modelCtx || !d.orderId) return
      if (!orderConfirmPay.canInvokePayOrderOnCard(d)) {
        if (wx && wx.showToast) {
          wx.showToast({
            title: '请先重新提交订单',
            icon: 'none'
          })
        }
        this._modelCtx.sendFollowUpMessage({
          content: [
            {
              type: 'text',
              text:
                '支付未完成，当前预留订单号已不可再次支付。请重新调用 createOrder 提交结算后再发起支付。'
            }
          ]
        })
        return
      }
      var payArgs = orderConfirmPay.buildPayOrderArguments(d)
      this._modelCtx.sendFollowUpMessage({
        content: [
          { type: 'text', text: '确认支付' },
          {
            type: 'api/call',
            data: {
              name: 'payOrder',
              arguments: payArgs
            }
          }
        ]
      })
    }
  }
})