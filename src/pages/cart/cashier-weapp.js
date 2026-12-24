/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import { useImmer } from 'use-immer'
import Taro, { getCurrentInstance } from '@tarojs/taro'
import api from '@/api'
import { View, Text } from '@tarojs/components'
import { AtButton } from 'taro-ui'
import { usePayment, CHECKOUT_WEAPP_PAY_BLOCKED_EVENT } from '@/hooks'
import { SpPrice, SpCell } from '@/components'
import dayjs from 'dayjs'
import { isWxWeb, isWeixin, showToast } from '@/utils'
import {
  clearCheckoutWeappSession,
  loadCheckoutWeappSession
} from '@/utils/checkoutPayThenCreate'
import { useTranslation, $t } from '@/i18n'
import './cashier-weapp.scss'

const initialState = {
  price: 0,
  order_id: '',
  create_time: '',
  params: {},
  orderInfo: {}
}
function CashierWeApp(props) {
  const { i18n } = useTranslation()
  const $instance = getCurrentInstance() || {}
  const [state, setState] = useImmer(initialState)
  const { price, order_id, create_time, params, orderInfo } = state

  const { cashierPayment } = usePayment()
  const [checkoutPayBlocked, setCheckoutPayBlocked] = React.useState(false)

  useEffect(() => {
    const onBlocked = () => setCheckoutPayBlocked(true)
    Taro.eventCenter.on(CHECKOUT_WEAPP_PAY_BLOCKED_EVENT, onBlocked)
    return () => Taro.eventCenter.off(CHECKOUT_WEAPP_PAY_BLOCKED_EVENT, onBlocked)
  }, [])

  useEffect(() => {
    Taro.setNavigationBarTitle({ title: $t('30644393.9cfc7d') })
    const onLang = () => Taro.setNavigationBarTitle({ title: $t('30644393.9cfc7d') })
    i18n.on('languageChanged', onLang)
    return () => i18n.off('languageChanged', onLang)
  }, [i18n])

  useEffect(() => {
    const route = $instance?.router?.params || {}
    if (
      route.checkout === '1' ||
      route.order_created === 'false' ||
      route.order_created === '0' ||
      route.order_id
    ) {
      fetch()
    }
  }, [])

  const isPendingCheckoutRoute = (route) => {
    const { checkout, order_created } = route
    return (
      checkout === '1' ||
      checkout === 1 ||
      order_created === 'false' ||
      order_created === '0' ||
      order_created === false
    )
  }

  const fetch = async () => {
    const route = $instance?.router?.params || {}
    const { order_id: routeOrderId, code, source, checkout } = route
    const isCheckoutFlow = isPendingCheckoutRoute(route)

    if (isCheckoutFlow) {
      const session = loadCheckoutWeappSession()
      let sessionOrderInfo = session?.orderInfo
      let sessionParams = session?.params || {}

      if (sessionOrderInfo) {
        /* prefer local session for display amounts */
      } else if (routeOrderId) {
        try {
          const cashier = await api.cashier.getCheckoutCashier(routeOrderId)
          sessionOrderInfo = {
            order_id: cashier.order_id || routeOrderId,
            payThenCreate: true,
            total_fee: cashier.total_fee,
            pay_type: cashier.pay_type
          }
        } catch (e) {
          showCheckoutSessionMissing()
          return
        }
      } else {
        showCheckoutSessionMissing()
        return
      }

      const totalFee = sessionOrderInfo.total_fee || 0
      const payType = sessionOrderInfo.pay_type || sessionParams?.pay_type
      const reservedOrderId = sessionOrderInfo.order_id || routeOrderId || ''
      const payParams = {
        activityType: sessionParams?.activityType,
        pay_channel: isWeixin ? 'wx_lite' : sessionParams?.pay_channel,
        pay_type: payType,
        pageType: sessionParams?.pageType || 'checkout',
        source: source || sessionParams?.source
      }
      if (isWxWeb && !code) {
        const loc = window.location
        const sourceQuery =
          source != null && String(source) !== '' ? `&source=${encodeURIComponent(String(source))}` : ''
        const oidQuery = reservedOrderId
          ? `order_id=${encodeURIComponent(String(reservedOrderId))}&order_created=false`
          : checkout === '1' || checkout === 1
            ? 'checkout=1'
            : 'order_created=false'
        const url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?${oidQuery}${sourceQuery}`
        const { redirect_url } = await api.wx.getredirecturl({ url })
        window.location.href = redirect_url
        return
      }
      setState((draft) => {
        draft.price = Number(totalFee) / 100
        draft.order_id = reservedOrderId
        draft.create_time = dayjs().format('YYYY-MM-DD HH:mm:ss')
        draft.params = payParams
        draft.orderInfo = sessionOrderInfo.payThenCreate
          ? sessionOrderInfo
          : { ...sessionOrderInfo, payThenCreate: true }
      })
      return
    }

    if (!routeOrderId) {
      return
    }

    if (isWxWeb && !code) {
      const loc = window.location
      const url = `${loc.protocol}//${loc.host}/pages/cart/cashier-weapp?order_id=${routeOrderId}&source=${source}`
      const { redirect_url } = await api.wx.getredirecturl({ url })
      window.location.href = redirect_url
      return
    }
    const orderDetail = await api.cashier.getOrderDetail(routeOrderId)
    const { activity_type, order_type, pay_type, total_fee, create_time, pay_channel } =
      orderDetail.orderInfo
    const payParams = {
      activityType: activity_type,
      pay_channel: isWeixin ? 'wx_lite' : pay_channel == 'wx_qr' ? 'wx_pub' : pay_channel,
      pay_type: pay_type
    }
    const normalizedOrderInfo = {
      order_id: routeOrderId,
      order_type: order_type,
      pay_type
    }

    setState((draft) => {
      draft.price = total_fee / 100
      draft.order_id = routeOrderId
      draft.create_time = dayjs(create_time * 1000).format('YYYY-MM-DD HH:mm:ss')
      draft.params = payParams
      draft.orderInfo = normalizedOrderInfo
    })
  }

  const showCheckoutSessionMissing = () => {
    Taro.showModal({
      content: '支付会话已失效，请返回结算页重新下单',
      showCancel: false,
      success: () => {
        Taro.navigateBack({ delta: 1 })
      }
    })
  }

  const handlePay = async () => {
    if (orderInfo?.payThenCreate && checkoutPayBlocked) {
      showToast('请返回结算页重新提交后再支付')
      clearCheckoutWeappSession()
      Taro.navigateBack({ delta: 1 })
      return
    }
    const route = $instance?.router?.params || {}
    const { source } = route
    let _params = { ...params }
    if (source) {
      _params.source = source
    }
    cashierPayment(_params, orderInfo, () => {
      clearCheckoutWeappSession()
    })
  }
  return (
    <View className='cashier-weapp'>
      <View className='cashier-hd'>
        <Text className='iconfont icon-weixinzhifu'></Text>
        <Text className='title'>{$t('30644393.9cfc7d')}</Text>
      </View>
      <View className='pay-price'>
        <SpPrice value={price} size={60} />
      </View>
      <View className='trade-info'>
        <SpCell title={$t('30644393.2240cc')} value={create_time} />
        {order_id ? <SpCell title={$t('30644393.1e8dc2')} value={order_id} /> : null}
      </View>
      <View className='btn-wrap'>
        <AtButton onClick={handlePay}>{$t('30644393.747349')}</AtButton>
      </View>
    </View>
  )
}

CashierWeApp.options = {
  addGlobalClass: true
}

export default CashierWeApp