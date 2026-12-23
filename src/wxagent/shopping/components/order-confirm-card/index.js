/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 原子组件：订单确认卡片。承接 createOrder 的 structuredContent + _meta。
 * 承接 create-then-pay（含 orderId）或 pay-then-create（checkout 载荷、可无 orderId）。
 * 点击「确认支付」-> 上行并指定下一步 payOrder，
 * 由 payOrder 原子接口在客户端运行时调用 wx.requestPayment 拉起微信收银台。
 */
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
    checkout_params: null,
    checkout_order_data: null,
    totalFee: null
  },
  lifetimes: {
    created: function () {
      var self = this
      var modelCtx = wx.modelContext.getContext(this)
      var NotificationType = wx.modelContext.NotificationType
      this._modelCtx = modelCtx
      modelCtx.on(NotificationType.Result, function (data) {
        var result = (data && data.result) || {}
        var sc = result.structuredContent || {}
        var meta = result._meta || {}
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
          checkout_params: sc.checkout_params || null,
          checkout_order_data: sc.checkout_order_data || null,
          totalFee: sc.totalFee != null ? sc.totalFee : null
        })
      })
    }
  },
  methods: {
    onPay: function () {
      var d = this.data
      var canPay =
        d.orderId ||
        (d.checkout_params && d.checkout_order_data)
      if (!this._modelCtx || !canPay) return
      var payArgs = {
        amount: d.amount,
        title: d.title,
        payType: d.payType,
        payChannel: d.payChannel
      }
      if (d.orderId) {
        payArgs.orderId = d.orderId
      }
      if (d.payThenCreate) {
        payArgs.payThenCreate = true
        payArgs.checkout_params = d.checkout_params
        payArgs.checkout_order_data = d.checkout_order_data
        if (d.totalFee != null) {
          payArgs.totalFee = d.totalFee
        }
      }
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
