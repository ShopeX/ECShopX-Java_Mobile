/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { useImmer } from 'use-immer'
import Taro, { getCurrentInstance, requirePlugin, useRouter } from '@tarojs/taro'
import { View } from '@tarojs/components'
import { TRANSFORM_PAYTYPE } from '@/consts'
import { updateUserInfo } from '@/store/slices/user'
import configStore from '@/store'
import { isWeixin, isWeb, isWxWeb, requestAlipayminiPayment, isAPP, showToast } from '@/utils'
import api from '@/api'
import { $t } from '@/i18n'
import {
  buildCashierPaymentQuery,
  CheckoutPaymentRedirectError,
  isCheckoutPendingOrder,
  mergePaymentOrderId,
  resolveCheckoutPaymentResponse,
  stashCheckoutWeappSession
} from '@/utils/checkoutPayThenCreate'

const { store } = configStore()

const initialState = {
  params: '',
  orderInfo: ''
}

export default (props = {}) => {
  // const [state, setState] = useImmer(initialState)
  // const { params, orderInfo } = state
  const cashierResultUrl = `/pages/cart/cashier-result`
  const $instance = getCurrentInstance() || {}
  const currentPath = $instance?.router?.path
  const router = useRouter()
  const callbackRef = useRef()

  const fetchCashierPayment = async (query, params, orderInfo) => {
    const run = async (patch = {}) => {
      const payload = buildCashierPaymentQuery({ ...query, ...patch }, orderInfo, { ...params, ...patch })
      return api.cashier.getPayment(payload)
    }
    let res = await run()
    res = await resolveCheckoutPaymentResponse(res, {
      params,
      orderInfo,
      invokePayment: run
    })
    return res
  }

  const cashierPayment = (params, orderInfo, callbackSuccess) => {
    console.log(`cashierPayment:`, params, orderInfo)
    callbackRef.current = callbackSuccess
    const { pay_type, pay_channel } = params
    switch (pay_type) {
      case 'wxpay':
        weappPay(params, orderInfo)
        break
      case 'adapay':
        if (pay_channel == 'wx_lite') {
          if (isWeixin) {
            weappPay(params, orderInfo)
          } else if (isAPP() || isWeb) {
            // H5非微信浏览器，跳转小程序发起支付
            adapayH5Pay(params, orderInfo)
          }
        } else if (pay_channel == 'wx_pub') {
          wxpayjsPay(params, orderInfo)
        } else if (pay_channel == 'alipay_wap' || pay_channel == 'alipay') {
          adapayAliH5Pay(params, orderInfo)
        }
        break
      case 'bspay':
        if (pay_channel == 'wx_lite') {
          if (isWeixin) {
            weappPay(params, orderInfo)
          } else if (isWeb) {
            // H5非微信浏览器，跳转小程序发起支付
            adapayH5Pay(params, orderInfo)
          }
        } else if (pay_channel == 'wx_pub') {
          wxpayjsPay(params, orderInfo)
        } else if (pay_channel == 'alipay_wap') {
          bspayAliH5Pay(params, orderInfo)
        }
        break
      case 'wxpayh5':
        wxpayh5Pay(params, orderInfo)
        break
      case 'alipayh5':
        alipayh5Pay(params, orderInfo)
        break
      case 'doumen_intl':
        doumenIntlPay(params, orderInfo)
        break
      case 'wxpayjs':
        wxpayjsPay(params, orderInfo)
        break
      case 'wxpayapp':
      case 'alipayapp':
        AppPay(params, orderInfo)
        break
      case 'deposit':
      case 'point':
      case 'prepaid_point':
        depositPay(params, orderInfo)
        break
      case 'alipaymini':
        alipaymini(params, orderInfo)
      case 'offline_pay':
        offlinePay(params, orderInfo)
    }
  }

  // 当前路由是订单详情页
  const isTradeDetaiPage = () => {
    return router?.path?.split('?')[0] == '/subpages/trade/detail'
  }

  // 当前路由是内购
  const isPurchasePage = () => {
    return router?.path?.split('?')[0] == '/subpages/purchase/espier-checkout'
  }

  const paySuccess = async (params, orderInfo) => {
    const { activityType } = params
    const { order_id } = orderInfo
    // 统一通知订单列表：商品详情/结算支付成功也会走到这里（不依赖详情页回调）
    Taro.eventCenter.trigger('onEventOrderStatusChange')
    if (isTradeDetaiPage()) {
      callbackRef.current()
    } else {
      if (params.pageType == 'checkout') {
        // checkout：下单-支付成功需要调用导购绑定接口
        callbackRef.current()
      }
      if (activityType == 'group') {
        Taro.redirectTo({ url: `/marketing/pages/item/group-detail?team_id=${orderInfo.team_id}` })
      } else {
        Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${order_id}` })
      }
    }
    // 更新用户信息
    const _userInfo = await api.member.memberInfo()
    store.dispatch(updateUserInfo(_userInfo))
  }

  const payError = (orderInfo) => {
    if (isCheckoutPendingOrder(orderInfo)) {
      Taro.hideLoading()
      showToast('支付未完成，可在此页重新发起支付')
      return
    }
    const { order_id, trade_source_type } = orderInfo
    // if(isPurchasePage()){
    //   Taro.redirectTo({ url: `/subpage/pages/trade/detail?id=${order_id}` })
    //   return
    // }
    // 社区拼团订单
    if (!isTradeDetaiPage() && router?.path != '/subpages/community/order') {
      if (trade_source_type == 'normal_community') {
        Taro.redirectTo({ url: `/subpages/community/order` })
      } else {
        Taro.redirectTo({ url: `/subpages/trade/detail?order_id=${order_id}` })
      }
    }
  }

  // 微信小程序支付
  const weappPay = async (params, orderInfo) => {
    const { pay_channel, pay_type } = params
    const { order_id, trade_source_type, order_type } = orderInfo
    try {
      Taro.showLoading({ mask: true })
      const weappOrderInfo = await fetchCashierPayment(
        {
          pay_type,
          pay_channel,
          order_id,
          order_type: order_type || trade_source_type
        },
        params,
        orderInfo
      )

      // 是否开启adapay小程序插件
      // if (process.env.APP_ADAPAY == 'true') {
      //   const adapayPlugin = requirePlugin("Adapay");
      //   adapayPlugin.requestPay(weappOrderInfo.expend, () => {
      //     paySuccess(params, orderInfo)
      //   }, (e) => {
      //     console.error('adapayPlugin:', e)
      //     payError(orderInfo)
      //   });
      // } else {
      await Taro.requestPayment(weappOrderInfo)
      paySuccess(params, mergePaymentOrderId(orderInfo, weappOrderInfo))
      // }
    } catch (e) {
      Taro.hideLoading()
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      payError(orderInfo)
    }
  }

  // 支付宝小程序支付
  const alipaymini = async (params, orderInfo) => {
    const { pay_channel, pay_type } = params
    const { order_id, trade_source_type, order_type } = orderInfo
    try {
      const payRes = await fetchCashierPayment(
        {
          pay_type,
          pay_channel,
          order_id,
          order_type: order_type || trade_source_type
        },
        params,
        orderInfo
      )
      const trade_no = payRes?.trade_no
      await requestAlipayminiPayment(trade_no)
      paySuccess(params, mergePaymentOrderId(orderInfo, payRes))
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      payError(orderInfo)
    }
  }

  // 微信H5 JSDK
  const wxpayjsPay = async (params, orderInfo) => {
    const route = router?.params || {}
    const oid = route.order_id || orderInfo?.order_id || route.id
    const { code, source: routeSource } = route

    if (!code) {
      // 微信客户端 code 授权（订单详情页等场景 URL 仅有 order_id，无 code）
      const loc = window.location
      const sourceQuery =
        routeSource != null && String(routeSource) !== ''
          ? `&source=${encodeURIComponent(String(routeSource))}`
          : ''
      let url
      if (orderInfo?.payThenCreate) {
        stashCheckoutWeappSession({ params, orderInfo })
        url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?checkout=1${sourceQuery}`
      } else {
        url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?order_id=${oid}${sourceQuery}`
      }
      const { redirect_url } = await api.wx.getredirecturl({ url })
      window.location.href = redirect_url
      return
    }

    const { open_id } = await api.wx.getOpenid({ code })
    const { pay_channel } = params
    const { pay_type, order_type = 'normal' } = orderInfo
    let query = {
      pay_type,
      pay_channel,
      order_id: oid,
      order_type,
      open_id
    }
    if (params.source) {
      query.source = params.source
    }
    let config
    try {
      config = await fetchCashierPayment(query, params, orderInfo)
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    const { appId, timeStamp, nonceStr, signType, paySign } = config
    const resultOrderId = config?.order_id || oid
    WeixinJSBridge.invoke(
      'getBrandWCPayRequest',
      {
        appId, //公众号名称，由商户传入
        timeStamp, //时间戳，自1970年以来的秒数
        nonceStr, //随机串
        package: config.package,
        signType, //微信签名方式：
        paySign //微信签名
      },
      function (res) {
        console.log(res)
        const loc = window.location
        window.location.href = `${loc.protocol}//${loc.host}${cashierResultUrl}?order_id=${resultOrderId}`
      }
    )
  }

  // 微信H5
  const wxpayh5Pay = async (params, orderInfo) => {
    const refMeta = document.querySelector('meta[name="referrer"]')
    refMeta.setAttribute('content', 'always')
    const { pay_type } = params
    const { order_id, order_type = 'normal' } = orderInfo
    let res
    try {
      res = await fetchCashierPayment(
        {
          pay_type,
          order_id,
          order_type: order_type
        },
        params,
        orderInfo
      )
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    console.log(`wxpayh5Pay res:`, res)
    const loc = window.location
    const paidOrderId = mergePaymentOrderId(orderInfo, res).order_id || order_id
    const redirect_url = `${loc.protocol}//${loc.host}${cashierResultUrl}?order_id=${paidOrderId}`
    if (!res.mweb_url) {
      window.location.replace(redirect_url)
      //积分抵扣了所有金额，订单直接支付完成了
      // window.location.href = redirect_url
    } else {
      window.location.replace(`${res.mweb_url}&redirect_url=${encodeURIComponent(redirect_url)}`)
      // window.location.href = `${res.mweb_url}&redirect_url=${encodeURIComponent(redirect_url)}`
    }
  }

  // APP(微信、支付宝)
  const AppPay = async (params, orderInfo) => {
    console.log('AppPay:', params, orderInfo)
    const { order_id, order_type = 'normal', pay_type } = orderInfo
    const query = {
      order_id,
      pay_type,
      order_type: order_type
    }
    let payRes
    let appPayConfig
    try {
      payRes = await fetchCashierPayment(query, params, orderInfo)
      appPayConfig = payRes?.config
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    const paidOrderId = mergePaymentOrderId(orderInfo, payRes).order_id || order_id
    try {
      await Taro.SAPPPay.payment({
        id: TRANSFORM_PAYTYPE()[pay_type],
        order_params: appPayConfig
      })
      Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${paidOrderId}` })
    } catch (e) {
      console.error(e)
      if (isCheckoutPendingOrder(orderInfo)) {
        payError(orderInfo)
        return
      }
      Taro.redirectTo({ url: `/subpages/trade/detail?order_id=${paidOrderId}` })
    }
  }

  // 支付宝H5
  const alipayh5Pay = async (params, orderInfo) => {
    const { pay_type, pay_channel } = params
    const { order_id, order_type = 'normal' } = orderInfo
    const { protocol, host } = window.location
    let query = {
      order_id,
      pay_type,
      order_type: order_type,
      return_url: `${protocol}//${host}${cashierResultUrl}?order_id=${order_id || ''}`
    }
    if (pay_type == 'adapay' && pay_channel == 'alipay_wap') {
      query['pay_channel'] = pay_channel
    }

    let res
    try {
      res = await fetchCashierPayment(query, params, orderInfo)
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    if (res.pay_status) {
      paySuccess(params, mergePaymentOrderId(orderInfo, res))
      return
    }
    const payment = res.payment
    if (!payment) {
      payError(orderInfo)
      return
    }
    const el = document.createElement('div')
    el.setAttribute('class', 'alipay_submit_div')
    el.innerHTML = payment.replace(/<script>(.*)?<\/script>/, '')
    document.body.appendChild(el)
    document.getElementById('alipay_submit').submit()
  }

  const adapayH5Pay = async (params, orderInfo) => {
    const { order_id } = orderInfo
    const schemaQuery = orderInfo?.payThenCreate ? { checkout: '1' } : { order_id }
    if (orderInfo?.payThenCreate) {
      stashCheckoutWeappSession({ params, orderInfo })
    }
    const { openlink } = await api.cashier.getWeappUrlSchema({
      path: '/pages/cart/cashier-weapp',
      query: schemaQuery,
      env_version: 'release'
    })
    if (!openlink) {
      return showToast($t('3fa1eb08.83284a'))
    }
    console.log('url_link:', openlink)
    if (order_id) {
      Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${order_id}` })
    }
    setTimeout(() => {
      window.location.href = openlink
    }, 1000)
  }

  // 斗门国际支付：跳转外部收银台（仅 H5）
  const doumenIntlPay = async (params, orderInfo) => {
    const { pay_type, pay_channel } = params
    const { order_id, order_type = 'normal' } = orderInfo
    const { protocol, host } = window.location
    let res
    try {
      res = await fetchCashierPayment(
        {
          pay_type,
          pay_channel,
          order_id,
          order_type,
          return_url: `${protocol}//${host}${cashierResultUrl}?order_id=${order_id || ''}`
        },
        params,
        orderInfo
      )
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    if (!res || !res.pay_url) return payError(orderInfo)
    const paidOrderId = mergePaymentOrderId(orderInfo, res).order_id || order_id
    if (paidOrderId) {
      Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${paidOrderId}` })
    }
    window.location.href = res.pay_url
  }

  // 汇付斗拱，支付宝H5
  const bspayAliH5Pay = async (params, orderInfo) => {
    const { pay_type, pay_channel } = params
    const { order_id, orderType = 'normal' } = orderInfo
    const { protocol, host } = window.location
    let query = {
      order_id,
      pay_type,
      order_type: orderType,
      return_url: `${protocol}//${host}${cashierResultUrl}?order_id=${order_id}`
    }
    if (pay_type == 'bspay' && pay_channel == 'alipay_wap') {
      query['pay_channel'] = pay_channel
    }

    let payRes
    try {
      payRes = await fetchCashierPayment(query, params, orderInfo)
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    const { payment } = payRes
    const paidOrderId = mergePaymentOrderId(orderInfo, payRes).order_id || order_id
    if (paidOrderId) {
      Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${paidOrderId}` })
    }
    setTimeout(() => {
      window.location.replace(`alipays://platformapi/startapp?saId=10000007&qrcode=${payment}`)
    }, 1000)
  }

  const adapayAliH5Pay = async (params, orderInfo) => {
    const { pay_type, pay_channel } = params
    const { order_id, order_type = 'normal' } = orderInfo
    const { protocol, host } = window.location
    let query = {
      order_id,
      pay_type,
      order_type
    }
    if (pay_type == 'adapay') {
      query['pay_channel'] = pay_channel
    }
    if (!isAPP()) {
      query['return_url'] = `${protocol}//${host}${cashierResultUrl}?order_id=${order_id}`
    }

    let payRes
    try {
      payRes = await fetchCashierPayment(query, params, orderInfo)
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    const { payment } = payRes
    const paidOrderId = mergePaymentOrderId(orderInfo, payRes).order_id || order_id
    if (paidOrderId) {
      Taro.redirectTo({ url: `${cashierResultUrl}?order_id=${paidOrderId}` })
    }
    setTimeout(() => {
      // window.location.href = payment
      window.location.replace(`alipays://platformapi/startapp?saId=10000007&qrcode=${payment}`)
    }, 1000)
  }

  // 余额/积分支付
  const depositPay = async (params, orderInfo) => {
    const { activityType, pay_type } = params
    const { order_id, team_id, order_type } = orderInfo
    if (pay_type == 'deposit') {
      try {
        const payRes = await fetchCashierPayment(
          {
            pay_type,
            order_id,
            order_type: order_type
          },
          params,
          orderInfo
        )
        paySuccess(params, mergePaymentOrderId(orderInfo, payRes))
      } catch (e) {
        if (e instanceof CheckoutPaymentRedirectError) {
          return
        }
        payError(orderInfo)
      }
    }
    if (pay_type == 'point' || pay_type == 'prepaid_point') {
      if (isTradeDetaiPage() || isCheckoutPendingOrder(orderInfo)) {
        orderPoints(params, orderInfo)
      } else {
        paySuccess(params, orderInfo)
      }
    }
  }

  const orderPoints = async (params, orderInfo) => {
    const { activityType, pay_type } = params
    const { order_id, team_id, order_type } = orderInfo
    try {
      const payRes = await fetchCashierPayment(
        {
          pay_type,
          order_id,
          order_type: order_type
        },
        params,
        orderInfo
      )
      paySuccess(params, mergePaymentOrderId(orderInfo, payRes))
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      const errMsg = e?.message || e?.res?.data?.data?.message || ''
      if (pay_type === 'prepaid_point' && errMsg) {
        showToast(errMsg)
      }
      payError(orderInfo)
    }
  }

  const offlinePay = async (params, orderInfo) => {
    console.log('offlinePay', params, orderInfo, isTradeDetaiPage())
    const { pay_channel, pay_type } = params
    const { order_id, order_type, has_check } = orderInfo
    let payRes
    try {
      payRes = await fetchCashierPayment(
        {
          pay_type,
          pay_channel,
          order_id,
          order_type: order_type
        },
        params,
        orderInfo
      )
    } catch (e) {
      if (e instanceof CheckoutPaymentRedirectError) {
        return
      }
      throw e
    }
    const paidOrderId = mergePaymentOrderId(orderInfo, payRes).order_id || order_id
    if (isTradeDetaiPage()) {
      Taro.navigateTo({
        url: `/pages/cart/offline-transfer?isDetail=true&order_id=${paidOrderId}&has_check=${has_check}`
      })
    } else {
      Taro.redirectTo({ url: '/pages/cart/offline-transfer?order_id=' + paidOrderId })
    }
  }

  return {
    cashierPayment,
    payError
  }
}
