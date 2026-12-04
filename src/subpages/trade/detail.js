/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef, useCallback } from 'react'
import { useSelector } from 'react-redux'
import { useImmer } from 'use-immer'
import Taro, { useDidShow, useDidHide, useRouter } from '@tarojs/taro'
import api from '@/api'
import doc from '@/doc'
import { AtButton, AtCountdown, AtFloatLayout } from 'taro-ui'
import { View, Text, ScrollView } from '@tarojs/components'
import { SpPage, SpCell, SpPrice, SpTradeItem, SpImage, SpCashier, SpRecommend, SpSkuSelect } from '@/components'
import { ORDER_STATUS_INFO, PAYMENT_TYPE, ORDER_DADA_STATUS, SG_ROUTER_PARAMS } from '@/consts'
import dayjs from 'dayjs'
import { usePayment, useNavigation, collectMainItemIds, normalizeRecommendItems, resolveRecommendDistributorId } from '@/hooks'
import { useTranslation, $t, ti, i18n } from '@/i18n'
import {
  pickBy,
  copyText,
  showToast,
  isArray,
  getCurrencySymbol,
  getDistributorId,
  getPresaleTagI18nKey
} from '@/utils'
import S from '@/spx'
import FloatSalesperson from '@/subpages/store/comps/float-salesperson'
import {
  isEmployeePurchasePrepaidOrder,
  getPrepaidPaymentLabel
} from '@/subpages/purchase/utils/purchase-mode'
import tradeHooks from './hooks'
import CompTradeCancel from './comps/comp-tradecancel'
import CompWriteOffCode from './comps/comp-writeoff-code'
import CompTrackDetail from './comps/comp-track-detail'
import CompPresaleFlow from './comps/comp-presale-flow'
import './detail.scss'

const initialState = {
  info: null,
  tradeInfo: null,
  cancelData: null,
  distirbutorInfo: null,
  loading: true,
  openCashier: false,
  openCancelTrade: false,
  openWriteOffCode: false,
  webSocketOpenFlag: false,
  openTrackDetail: false,
  trackDetailList: [],
  squareRoot: false, //待开方
  supplement: false, //待补充
  prescriptionUrl: '',
  prescriptionStatus: false,
  openingTime: 'squareRoots',
  recommendList: [],
  skuPanelOpen: false,
  skuInfo: null
}

// 自提核销状态轮询：5s 一次，最长 30 分钟（用户停留过久不再空跑）
const ZITI_POLL_INTERVAL = 5000
const ZITI_POLL_TIMEOUT = 30 * 60 * 1000
// websocket 重连上限，Java 后端无该推送服务时避免无限重连
const WS_MAX_RETRY = 3
function TradeDetail(props) {
  useTranslation()
  const { setNavigationBarTitle } = useNavigation()
  const [state, setState] = useImmer(initialState)
  const {
    info,
    tradeInfo,
    cancelData,
    distirbutorInfo,
    loading,
    openCashier,
    openCancelTrade,
    openWriteOffCode,
    webSocketOpenFlag,
    openTrackDetail,
    trackDetailList,
    squareRoot,
    supplement,
    prescriptionUrl,
    prescriptionStatus,
    openingTime,
    recommendList,
    skuPanelOpen,
    skuInfo
  } = state
  const { priceSetting, pointName } = useSelector((state) => state.sys)
  const { userInfo } = useSelector((state) => state.user)
  console.log('userInfo:', userInfo)

  const {
    order_page: { market_price: enMarketPrice }
  } = priceSetting
  const { tradeActionBtns, getTradeAction, getItemAction } = tradeHooks()
  const { cashierPayment } = usePayment()
  const router = useRouter()
  const websocketRef = useRef(null)
  const zitiPollRef = useRef(null)
  const wsRetryRef = useRef(0)
  const isFirstShow = useRef(true)

  const isMounted = useRef(true) // 添加组件挂载状态标志

  // 首次显示由挂载 useEffect 请求；从其他页面返回或切回前台时重新拉取，
  // fetch 内部会根据订单状态决定是否继续开核销轮询
  useDidShow(() => {
    if (isFirstShow.current) {
      isFirstShow.current = false
      return
    }
    fetch()
  })

  // 页面不可见时暂停轮询，避免后台空跑
  useDidHide(() => stopZitiPoll())

  useEffect(() => {
    const syncTitle = () => setNavigationBarTitle($t('3d2de2c2.8054f7'))
    syncTitle()
    i18n.on('languageChanged', syncTitle)
    return () => i18n.off('languageChanged', syncTitle)
  }, [setNavigationBarTitle])

  useEffect(() => {
    fetch()

    isMounted.current = true // 组件挂载时设置为true

    // 提交售后事件
    Taro.eventCenter.on('onEventAfterSalesApply', () => {
      fetch()
    })
    // 撤销售后事件
    Taro.eventCenter.on('onEventAfterSalesCancel', () => {
      fetch()
    })
    //线下转账
    Taro.eventCenter.on('onEventOfflineApply', () => {
      fetch()
      setTimeout(() => {
        Taro.eventCenter.trigger('onEventOrderStatusChange')
      }, 200)
    })

    // 发票状态变更
    Taro.eventCenter.on('onEventInvoiceStatusChange', () => {
      fetch()
    })

    return () => {
      Taro.eventCenter.off('onEventAfterSalesApply')
      Taro.eventCenter.off('onEventAfterSalesCancel')
      Taro.eventCenter.off('onEventOfflineApply')
      Taro.eventCenter.off('onEventInvoiceStatusChange')

      stopZitiPoll()
      websocketRef.current?.close?.()
      websocketRef.current = null

      isMounted.current = false // 组件卸载时设置为false
    }
  }, [openingTime])

  const fetch = async () => {
    const { order_id } = await parameter()
    const { distributor, orderInfo, tradeInfo, cancelData, presaleDetail } =
      await api.trade.detail(order_id)
    const mergedOrderInfo = doc.presale.mergePresaleDetailForOrder(orderInfo, presaleDetail)
    const _orderInfo = pickBy(mergedOrderInfo, doc.trade.TRADE_ITEM)
    // 自提订单未核销：websocket 仅在 PHP 侧有推送服务，Java 侧用轮询兜底
    if (_orderInfo.receiptType == 'ziti' && _orderInfo.zitiStatus == 'PENDING') {
      onWebSocket()
      startZitiPoll(order_id)
    } else {
      stopZitiPoll()
    }
    setState((draft) => {
      draft.info = _orderInfo
      draft.tradeInfo = tradeInfo
      draft.cancelData = isArray(cancelData) ? null : cancelData
      draft.distirbutorInfo = distributor
      draft.loading = false
      draft.squareRoot =
        _orderInfo.orderStatus == 'NOTPAY' &&
        _orderInfo.prescriptionStatus == 1 &&
        _orderInfo?.diagnosisData?.id
      draft.supplement =
        _orderInfo.orderStatus == 'NOTPAY' &&
        _orderInfo.prescriptionStatus == 1 &&
        isArray(_orderInfo?.diagnosisData)
    })
    getRecommendList(_orderInfo, distributor || orderInfo)
  }

  const stopZitiPoll = () => {
    if (zitiPollRef.current) {
      clearTimeout(zitiPollRef.current)
      zitiPollRef.current = null
    }
  }

  // 自提核销轮询：用 setTimeout 链式调度，等上一轮结束后再约下一次，避免请求叠跑
  const startZitiPoll = (orderId) => {
    stopZitiPoll()
    const startedAt = Date.now()
    const schedule = () => {
      zitiPollRef.current = setTimeout(async () => {
        zitiPollRef.current = null
        if (Date.now() - startedAt > ZITI_POLL_TIMEOUT || !isMounted.current) {
          return
        }
        let shouldContinue = true
        try {
          const { orderInfo } = await api.trade.detail(orderId, { showError: false })
          if (!orderInfo) {
            // 空响应：继续等下一轮
          } else {
            const _orderInfo = pickBy(orderInfo, doc.trade.TRADE_ITEM)
            // 接口返回缺少 zitiStatus 时不做判断，避免误判为已核销
            if (!_orderInfo?.zitiStatus) {
              // keep polling
            } else if (_orderInfo.zitiStatus === 'PENDING' && _orderInfo.orderStatus === 'PAYED') {
              // 仍待核销
            } else {
              shouldContinue = false
              // 已核销：关掉提货码面板并提示；订单被关闭/取消等其它变化只刷新页面
              if (_orderInfo.zitiStatus === 'DONE') {
                setState((draft) => {
                  draft.openWriteOffCode = false
                })
                showToast($t('34d31722.065407'))
              }
              await fetch()
              Taro.eventCenter.trigger('onEventOrderStatusChange')
            }
          }
        } catch (e) {
          // 轮询失败静默处理，等待下一轮
        }
        if (shouldContinue && isMounted.current && Date.now() - startedAt <= ZITI_POLL_TIMEOUT) {
          schedule()
        }
      }, ZITI_POLL_INTERVAL)
    }
    schedule()
  }

  const getRecommendList = async (orderInfo, distributor) => {
    const mainItemIds = collectMainItemIds((orderInfo?.items || []).map((item) => item.itemId || item.item_id))
    if (!mainItemIds.length) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    const distributor_id = resolveRecommendDistributorId(
      orderInfo?.distributorId || distributor?.distributor_id || distributor?.distributorId
    )
    if (distributor_id === null) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    try {
      const body = {
        scene: 'order_detail',
        main_item_ids: mainItemIds,
        exclude_item_ids: mainItemIds,
        showError: false
      }
      if (distributor_id !== undefined) {
        body.distributor_id = distributor_id
      }
      const { items } = await api.goodsRecommend.match(body)
      setState((draft) => {
        draft.recommendList = normalizeRecommendItems(items)
      })
    } catch (e) {
      setState((draft) => {
        draft.recommendList = []
      })
    }
  }

  const handleRecommendAdd = async (goods) => {
    const itemId = goods?.itemId || goods?.item_id || goods?.raw?.item_id
    if (!itemId) return
    Taro.showLoading({ title: '' })
    try {
      const itemDetail = await api.item.detail(itemId, {
        showError: false,
        distributor_id:
          goods?.distributorId ||
          goods?.distributor_id ||
          info?.distributorId ||
          distirbutorInfo?.distributor_id ||
          distirbutorInfo?.distributorId ||
          getDistributorId()
      })
      setState((draft) => {
        draft.skuInfo = pickBy(itemDetail, doc.goods.GOODS_INFO)
        draft.skuPanelOpen = true
      })
    } catch (e) {
      showToast(e?.message || $t('71426282.4d3179'))
    } finally {
      Taro.hideLoading()
    }
  }

  const onWebSocket = async () => {
    if (!websocketRef.current) {
      websocketRef.current = await Taro.connectSocket({
        url: process.env.APP_WEBSOCKET,
        header: {
          'content-type': 'application/json',
          'authorization': `Bearer ${S.getAuthToken()}`,
          'guard': 'h5api',
          'x-wxapp-sockettype': 'orderzitimsg'
        },
        method: 'GET'
      })
      websocketRef.current.onOpen(() => {
        console.log('websocket start success')
        wsRetryRef.current = 0
      })
      websocketRef.current.onError((err) => {
        console.log('websocket start err: ', err)
        websocketRef.current = null
        // Java 后端没有 orderzitimsg 推送，重连做退避 + 次数上限，兜底交给轮询
        if (isMounted.current && wsRetryRef.current < WS_MAX_RETRY) {
          wsRetryRef.current += 1
          setTimeout(() => {
            onWebSocket()
          }, 1000 * wsRetryRef.current)
        }
      })
      websocketRef.current.onMessage((res) => {
        const { status } = JSON.parse(res.data)
        if (status == 'success') {
          stopZitiPoll()
          showToast($t('34d31722.065407'))
          setTimeout(() => {
            fetch()
            Taro.eventCenter.trigger('onEventOrderStatusChange')
          }, 200)
        }
      })
      websocketRef.current.onOpen(() => {
        console.log('websocket start success')
      })
      websocketRef.current.onClose(() => {
        websocketRef.current = null
      })
    }
  }

  const hanldeCopy = async (val) => {
    await copyText(val)
    showToast($t('34d31722.20a495'))
  }

  const handleClickItem = async ({ key, action }) => {
    if (key == 'logistics') {
      Taro.navigateTo({
        url: '/subpages/trade/delivery-info?delivery_id=' + info.delivery_id
      })
    }
  }

  const handleClickAction = async ({ key, action }) => {
    if (key == 'pay') {
      if (isEmployeePurchasePrepaidOrder(info)) {
        onHandlerPayOrder({ paymentCode: 'prepaid_point', paymentChannel: 'prepaid_point' })
        return
      }
      setState((draft) => {
        draft.openCashier = true
      })
    } else if (key == 'cancel') {
      setState((draft) => {
        draft.openCancelTrade = true
      })
    } else if (key == 'confirm') {
      const { confirm } = await Taro.showModal({
        content: $t('34d31722.c4c6f2'),
        cancelText: $t('34d31722.625fb2'),
        confirmText: $t('34d31722.38cf16')
      })
      if (confirm) {
        await api.trade.confirm(info.orderId)
        fetch()
        setTimeout(() => {
          Taro.eventCenter.trigger('onEventOrderStatusChange')
        }, 200)
      }
    } else if (key == 'writeOff') {
      setState((draft) => {
        draft.openWriteOffCode = true
      })
    } else if (key == 'track') {
      handleTrackDetail()
    } else {
      action(info)
    }
  }

  const onClickItem = ({ itemId, distributorId, activityId, orderClass }) => {
    if (orderClass == 'employee_purchase') {
      //内购不让跳商品详情
      //  Taro.navigateTo({
      //   url: `/subpages/purchase/espier-detail?id=${itemId}&dtid=${
      //     distributorId || 0
      //   }&activity_id=${activityId}&enterprise_id=${info.enterpriseId}`
      // })
    } else if (orderClass == 'pointsmall') {
      Taro.navigateTo({
        url: `/subpages/pointshop/espier-detail?id=${itemId}&dtid=${
          distributorId || 0
        }&activity_id=${activityId}&enterprise_id=${info.enterpriseId}`
      })
    } else {
      Taro.navigateTo({
        url: `/subpages/item/espier-detail?id=${itemId}&dtid=${distributorId}&_original=1`
      })
    }
  }

  // 订单支付
  const onHandlerPayOrder = ({ paymentCode: payType, paymentChannel }) => {
    const { activityType, orderId, orderType, offlinePayCheckStatus } = info
    if (isEmployeePurchasePrepaidOrder(info)) {
      const params = {
        activityType,
        pay_channel: 'prepaid_point',
        pay_type: 'prepaid_point'
      }
      const orderInfo = {
        order_id: orderId,
        order_type: orderType,
        pay_type: 'prepaid_point',
        has_check: ![null, undefined].includes(offlinePayCheckStatus)
      }
      cashierPayment(params, orderInfo, () => {
        fetch()
        setTimeout(() => {
          Taro.eventCenter.trigger('onEventOrderStatusChange')
        }, 200)
        Taro.hideLoading()
      })
      return
    }
    const params = {
      activityType: activityType,
      pay_channel: paymentChannel,
      pay_type: payType
    }
    const orderInfo = {
      order_id: orderId,
      order_type: orderType,
      pay_type: payType,
      has_check: ![null, undefined].includes(offlinePayCheckStatus)
    }
    cashierPayment(params, orderInfo, () => {
      fetch()
      setTimeout(() => {
        Taro.eventCenter.trigger('onEventOrderStatusChange')
      }, 200)
      Taro.hideLoading()
    })
  }

  const onCandelTrade = async ({ reason, otherReason }) => {
    setState((draft) => {
      draft.openCancelTrade = false
    })
    const { orderId } = info
    const params = {
      order_id: orderId,
      cancel_reason: reason,
      other_reason: otherReason
    }
    await api.trade.cancel(params)
    fetch()
    setTimeout(() => {
      Taro.eventCenter.trigger('onEventOrderStatusChange')
    }, 200)
  }

  const onCancelTradeTimeUp = () => {
    fetch()
    setTimeout(() => {
      Taro.eventCenter.trigger('onEventOrderStatusChange')
    }, 200)
  }

  const getTradeStatusIcon = () => {
    if (info.receiptType == 'dada') {
      // 达达同城配，订单状态单独处理
      return `${ORDER_DADA_STATUS()[info.dada?.dadaStatus]?.icon}.png` || ''
    }

    if (squareRoot) {
      return 'square-root.png'
    }

    if (supplement) {
      return 'prescription.png'
    }

    if (info.cancelStatus == 'WAIT_PROCESS') {
      return 'order_dengdai.png'
    }
    return `${ORDER_STATUS_INFO()[info.orderStatus]?.icon}.png`
  }

  const getTradeStatusDesc = () => {
    if (info.receiptType == 'dada') {
      // 达达同城配，订单状态单独处理
      return ORDER_DADA_STATUS()[info.dada?.dadaStatus]?.msg
    } else if (squareRoot) {
      return $t('34d31722.81d6cc')
    } else if (supplement) {
      return $t('34d31722.0f4547')
    } else if (info.deliveryStatus == 'PARTAIL') {
      return $t('34d31722.ebbce2')
    } else if (info.cancelStatus == 'WAIT_PROCESS') {
      return $t('34d31722.b4814f')
    } else if (info.zitiStatus == 'PENDING' && info.orderStatus == 'PAYED') {
      return $t('34d31722.06ec9f')
    } else if (
      info.orderStatus == 'NOTPAY' &&
      info.payType == 'offline_pay' &&
      info.offlinePayCheckStatus == '0'
    ) {
      //展示线下审核的一些状态 0 待处理;1 已审核;2 已拒绝;9 已取消
      return $t('34d31722.e92d29')
    } else if (info.statusBadge) {
      return info.statusBadge
    } else {
      return ORDER_STATUS_INFO()[info.orderStatus]?.msg
    }
  }

  /**
   * 预售订单「待发货」预计发货时间：presaleDetail.shipping.estimated_ship_at
   * 未付款、已发货（含部分发货）、自提/同城配订单不展示
   */
  const getEstimatedShipText = () => {
    if (!info?.presale?.isPresaleOrder) return ''
    const estimatedShipAt = Number(info?.presale?.estimatedShipAt) || 0
    if (estimatedShipAt <= 0) return ''
    if (info.orderStatus !== 'PAYED') return ''
    if (info.deliveryStatus === 'DONE' || info.deliveryStatus === 'PARTAIL') return ''
    if (info.cancelStatus === 'WAIT_PROCESS') return ''
    if (info.receiptType === 'ziti' || info.receiptType === 'dada') return ''
    const date = new Date(estimatedShipAt)
    return ti('c10653e1.a0010f', [ti('10293ac1.b5ed77', [date.getMonth() + 1, date.getDate()])])
  }

  const handleCallPhone = (phone) => {
    if (phone) {
      Taro.makePhoneCall({
        phoneNumber: phone
      })
    }
  }

  const renderActionButton = () => {
    //  info.cancelStatus
    // 【WAIT_PROCESS】订单申请取消中
    // 【SUCCESS】订单申请取消成功
    if (info) {
      const btns = getTradeAction(info)
      // 订单详情页不展示评价入口
      const evaluateIndex = btns.findIndex((item) => item.key === 'evaluate')
      if (evaluateIndex > -1) {
        btns.splice(evaluateIndex, 1)
      }

      // 自提订单
      if (
        info.receiptType == 'ziti' &&
        info.orderStatus == 'PAYED' &&
        info.zitiStatus == 'PENDING'
      ) {
        btns.unshift(tradeActionBtns.WRITE_OFF)
      }

      if (btns.length > 0) {
        return (
          <View className='action-button-wrap'>
            {btns.map((btn) => (
              <AtButton
                circle
                className={`btn-${btn.btnStatus}`}
                onClick={handleClickAction.bind(this, btn)}
              >
                {btn.title}
              </AtButton>
            ))}
          </View>
        )
      } else {
        return null
      }
    } else {
      return null
    }
  }

  const parameter = async () => {
    const storedData = Taro.getStorageSync(SG_ROUTER_PARAMS)
    // const routeParams = await entryLaunch.getRouteParams()
    // return routeParams && routeParams.order_id ? routeParams : storedData
    const order_id = router?.params?.order_id
    return order_id ? { order_id } : storedData
  }

  const handleCallOpreator = () => {
    Taro.makePhoneCall({
      phoneNumber: info.selfDeliveryOperatorMobile
    })
  }

  const handleTrackDetail = async () => {
    const { orderId } = info
    const res = await api.trade.getTrackerpull({ order_id: orderId })
    console.log(res)

    setState((v) => {
      v.openTrackDetail = true
      v.trackDetailList = res
    })
  }

  const handlOfflineDetail = () => {
    Taro.navigateTo({
      url: `/pages/cart/offline-transfer?isDetail=true&order_id=${info?.orderId}&has_check=true&onlyView=true`
    })
  }

  const isShowCancleTime = () => {
    if (info?.orderStatus == 'NOTPAY') {
      if (info.offlinePayCheckStatus == '0' && info?.orderStatus == 'NOTPAY') {
        return false
      } else {
        return true
      }
    } else {
      return false
    }
  }

  const onSupplement = () => {
    Taro.redirectTo({
      url: `/subpages/prescription/prescription-information?order_id=${info?.orderId}`
    })
  }

  const dstFilePath = (url) => {
    setState((v) => {
      v.prescriptionStatus = true
      v.prescriptionUrl = url
    })
  }

  const handleClose = () => {
    setState((v) => {
      v.prescriptionStatus = false
    })
  }

  const openingTimeUp = () => {
    setState((v) => {
      v.openingTime = supplement
    })
  }

  const renderMarketPrice = useCallback(() => {
    const marketPrice = info?.items?.reduce((total, item) => {
      const salePrice = item?.salePrice || 0
      const num = item?.num || 1
      return total + salePrice * num
    }, 0)
    return <SpPrice unit='cent' value={marketPrice} size={28} />
  }, [info?.items])
  const markDownDiscount = info?.discountInfo?.find((i) => i?.type === 'mark_down')
  const isPrepaidPurchaseOrder = isEmployeePurchasePrepaidOrder(info)
  const employeePurchaseTag =
    info?.employeePurchaseTag ||
    (info?.orderClass === 'employee_purchase' ? $t('c2581d4c.6fb7d0') : '')

  const renderPurchasePrice = (value, extraProps = {}) => {
    if (isPrepaidPurchaseOrder) {
      return <SpPrice value={value} size={28} pointMode {...extraProps} />
    }
    return <SpPrice value={value} size={28} {...extraProps} />
  }

  const isPresaleOrder = Boolean(info?.presale?.isPresaleOrder)
  const presalePayNode = info?.presale?.payNode || ''
  // 全款预售没有分批支付流程，不展示顶部步骤卡
  const isFullPresaleOrder = isPresaleOrder && info?.presale?.presaleMode === 'full'
  // 支付节点：定金/尾款金额统一以 presaleDetail.nodes 为准
  const presaleNodes = info?.presale?.nodes || []
  const presaleDepositNode =
    info?.presale?.depositNode || presaleNodes.find((n) => n.key === 'deposit') || null
  const presaleTailNode =
    info?.presale?.tailNode || presaleNodes.find((n) => n.key === 'tail') || null
  const presaleCurrentNode =
    info?.presale?.currentNode ||
    presaleNodes.find((n) => n.key === (presalePayNode || 'deposit')) ||
    null
  // 待付尾款：头部展示支付时间区间，价格区展示「定金（已付）/尾款」
  const isTailPayStage =
    isPresaleOrder && presalePayNode === 'tail' && info?.orderStatus === 'NOTPAY'

  // 取消弹窗的预售退款说明（ECX-11636）：金额与能否退仍以服务端为准
  const presaleCancelTip = (() => {
    if (!isPresaleOrder || isFullPresaleOrder) return ''
    const refundable = info?.presale?.depositRefundable === true
    if (info?.orderStatus === 'NOTPAY') {
      if (presalePayNode === 'deposit') return ''
      if (presalePayNode !== 'tail') return ''
      const tailPayState = info?.presale?.tailPayState || ''
      // 未进尾款期：按退款矩阵一律退定金
      if (tailPayState === 'before') return $t('c10653e1.a00130')
      if (tailPayState === 'after') return ''
      return refundable ? $t('c10653e1.a00130') : $t('c10653e1.a00131')
    }
    if (info?.orderStatus === 'PAYED') {
      return refundable ? $t('c10653e1.a00132') : $t('c10653e1.a00133')
    }
    return ''
  })()
  // 定金（已付）：节点总额含积分/储值抵扣，与「合计」口径一致
  const presaleDepositCents =
    Number(info?.presale?.depositAmountCents ?? presaleDepositNode?.amount) || 0
  const presaleTailCents = Number(info?.presale?.tailAmountCents ?? presaleTailNode?.amount) || 0
  // 「发货/自提」步骤没有后端节点，阶段统一按订单状态判断（待发货时不要因为
  // presaleDetail.progress.current = delivery_or_ziti 而误判为已发货）
  const presaleShipped = info?.orderStatus === 'WAIT_BUYER_CONFIRM' || info?.orderStatus === 'DONE'
  const presaleShipStepDesc = (() => {
    const isSelfPickup = info?.receiptType === 'ziti' || info?.zitiStatus === 'DONE'
    if (presaleShipped) {
      return isSelfPickup ? $t('c10653e1.a00123') : $t('403c9269.355409')
    }
    // 待发货：显示「待发货」/「待自提」；待付定金、待付尾款阶段留空
    if (info?.orderStatus === 'PAYED') {
      return isSelfPickup ? $t('d83fd06f.25d532') : $t('403c9269.d8476e')
    }
    return ''
  })()
  const presaleShipStepStatus = presaleShipped ? 'done' : 'pending'
  const presaleFlowSteps = (info?.flowSteps || []).map((step) => {
    const isDepositStep = step?.key === 'deposit'
    const isTailStep = step?.key === 'tail' || step?.key === 'balance'
    const isShipStep = step?.key === 'ship' || step?.key === 'delivery'
    const node = isDepositStep ? presaleDepositNode : isTailStep ? presaleTailNode : null
    // 已付金额取节点总额（含积分/储值抵扣），与「合计」口径一致
    const paidCents = isDepositStep ? presaleDepositCents : isTailStep ? presaleTailCents : 0
    const paid =
      Boolean(node?.paid) ||
      step?.payStatus === 'PAYED' ||
      (isDepositStep &&
        (step?.status === 'done' || info?.presale?.depositPaid === true || presalePayNode === 'tail'))
    return {
      ...step,
      // 发货/自提步骤的完成态只看订单状态，不看进度节点
      status: isShipStep ? presaleShipStepStatus : step?.status,
      desc:
        paid && paidCents > 0
          ? ti('34d31722.0e1294', [(paidCents / 100).toFixed(2)])
          : (isShipStep && presaleShipStepDesc) || step?.desc || ''
    }
  })

  const renderPresalePriceCell = (title, cents) => (
    <SpCell title={title} value={<SpPrice unit='cent' value={Number(cents) || 0} size={28} />} />
  )

  /**
   * 定金预售订单：合计下方固定展示定金 + 尾款两个金额（现金实付，相加等于合计），
   * 已支付的节点带「（已付）」。待付定金/待付尾款阶段上方已有节点明细，不重复展示。
   */
  const renderPresalePaidPriceRows = () => {
    if (!isPresaleOrder || isFullPresaleOrder) return null
    if (info?.orderStatus === 'NOTPAY') return null
    const depositCash = Number(info?.presale?.depositPayableCents) || 0
    const tailCash = Number(info?.presale?.tailPayableCents) || 0
    if (depositCash <= 0 && tailCash <= 0) return null
    const rows = []
    if (depositCash > 0) {
      rows.push(
        renderPresalePriceCell(
          info?.presale?.depositPaid === true ? $t('34d31722.a26182') : $t('c10653e1.a0011d'),
          depositCash
        )
      )
    }
    if (tailCash > 0) {
      rows.push(
        renderPresalePriceCell(
          info?.presale?.tailPaid === true ? $t('c10653e1.a00122') : $t('34d31722.ef2eb5'),
          tailCash
        )
      )
    }
    return <View className='trade-price-presale'>{rows}</View>
  }

  /** 预售价格区：定金/尾款如实按节点展示总额、积分/储值抵扣、现金实付 */
  const renderPresalePriceRows = () => {
    if (!isPresaleOrder || isFullPresaleOrder || info?.orderStatus !== 'NOTPAY') return null
    const node = isTailPayStage ? presaleTailNode : presaleCurrentNode || presaleDepositNode
    if (!node) {
      // 节点缺失时回退原平铺字段
      if (isTailPayStage) {
        return (
          <View className='trade-price-presale'>
            {presaleDepositCents > 0
              ? renderPresalePriceCell($t('34d31722.a26182'), presaleDepositCents)
              : null}
            {presaleTailCents > 0
              ? renderPresalePriceCell($t('34d31722.ef2eb5'), presaleTailCents)
              : null}
          </View>
        )
      }
      const flatCurrent = Number(info?.presale?.currentPayableCents) || 0
      return flatCurrent > 0 ? renderPresalePriceCell($t('c10653e1.a00118'), flatCurrent) : null
    }

    const pointFee = Number(node.pointFee) || 0
    const storedFee = Number(node.storedFee) || 0
    const amount = Number(node.amount) || 0
    const cashPayable = Number(node.cashPayable) || 0
    const hasDeduction = pointFee > 0 || storedFee > 0

    if (isTailPayStage) {
      return (
        <View className='trade-price-presale'>
          {presaleDepositCents > 0
            ? renderPresalePriceCell($t('34d31722.a26182'), presaleDepositCents)
            : null}
          {hasDeduction && presaleTailCents > 0
            ? renderPresalePriceCell($t('34d31722.ef2eb5'), presaleTailCents)
            : null}
          {pointFee > 0 ? renderPresalePriceCell($t('34d31722.d443a9'), pointFee) : null}
          {storedFee > 0 ? renderPresalePriceCell($t('c10653e1.a0011f'), storedFee) : null}
          {cashPayable > 0
            ? renderPresalePriceCell(
                hasDeduction ? $t('c10653e1.a0011e') : $t('34d31722.ef2eb5'),
                cashPayable
              )
            : null}
        </View>
      )
    }

    return (
      <View className='trade-price-presale'>
        {hasDeduction && amount > 0 ? renderPresalePriceCell($t('c10653e1.a0011d'), amount) : null}
        {pointFee > 0 ? renderPresalePriceCell($t('34d31722.d443a9'), pointFee) : null}
        {storedFee > 0 ? renderPresalePriceCell($t('c10653e1.a0011f'), storedFee) : null}
        {cashPayable > 0 ? renderPresalePriceCell($t('c10653e1.a00118'), cashPayable) : null}
      </View>
    )
  }

  const estimatedShipText = getEstimatedShipText()

  return (
    <SpPage
      className='page-trade-detail'
      loading={loading}
      scrollToTopBtn
      renderFooter={renderActionButton()}
      renderFloat={<FloatSalesperson />}
    >
      {info && (
        <ScrollView className='trade-detail-scroll' scrollY>
          <View className='trade-status'>
            {info?.flowSteps?.length > 0 && !isFullPresaleOrder ? (
              <CompPresaleFlow steps={presaleFlowSteps} />
            ) : null}
            {info && (
              <View className='trade-status-desc'>
                <View className='trade-status-desc-box'>
                  <SpImage src={getTradeStatusIcon()} width={50} height={50} />
                  <Text className='status-desc'>{getTradeStatusDesc()}</Text>
                </View>
                {estimatedShipText && (
                  <View className='trade-status-ship'>
                    <Text className='trade-status-ship-text'>{estimatedShipText}</Text>
                  </View>
                )}
                {supplement && (
                  <View className='trade-status-desc-name' onClick={onSupplement}>
                    <Text className='iconfont icon-bianji1'></Text>
                    {$t('34d31722.01f467')}
                  </View>
                )}

                {info?.selfDeliveryOperatorName && info?.selfDeliveryOperatorMobile && (
                  <View className='deliver-opreator'>
                    <View className='deliver-opreator-name'>
                      {ti('34d31722.da3446', [info?.selfDeliveryOperatorName])}
                    </View>
                    <View>
                      <Text className='deliver-opreator-phone' onClick={handleCallOpreator}>
                        {$t('34d31722.b0ccf0')}
                      </Text>
                    </View>
                    <View>
                      <Text className='deliver-opreator-phone' onClick={handleTrackDetail}>
                        {$t('34d31722.01fe4f')}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            )}
            {!!info?.selfDeliveryTime && (
              <View className='self-delivery-time'>
                <SpCell title={$t('34d31722.175c36')} value={info?.selfDeliveryTime} />
              </View>
            )}

            {isShowCancleTime() && !isTailPayStage && (
              <View className='order-cancel-time'>
                <AtCountdown
                  format={{
                    day: $t('34d31722.249aba'),
                    hours: $t('34d31722.609b5f'),
                    minutes: $t('34d31722.daf783'),
                    seconds: $t('34d31722.0c1fec')
                  }}
                  isShowDay={info.autoCancelSeconds > 86400}
                  isShowHour={info.autoCancelSeconds >= 3600}
                  seconds={info.autoCancelSeconds}
                  onTimeUp={onCancelTradeTimeUp}
                />
                <Text className='order-cancel-time__text'>{$t('34d31722.a66777')}</Text>
              </View>
            )}

            {isTailPayStage && info?.presale?.balancePayRangeText ? (
              <View className='order-pay-time'>
                <Text className='order-pay-time__label'>{$t('34d31722.ca25d2')}</Text>
                <Text className='order-pay-time__value'>{info.presale.balancePayRangeText}</Text>
              </View>
            ) : null}
          </View>

          {info?.prescriptionStatus > 0 && (
            <View className='information'>
              <View className='title'>
                <Text className='title-num'>1</Text>
                <Text className='title-text'>{$t('34d31722.5b6e02')}</Text>
              </View>
              <View className='titled'>-----</View>
              <View className='titled'>
                <Text
                  className={
                    squareRoot || info.prescriptionStatus == 2 ? 'title-num' : 'titled-num'
                  }
                >
                  2
                </Text>
                <Text className={squareRoot || info.prescriptionStatus == 2 ? 'title-text' : ''}>
                  {$t('34d31722.6b871f')}
                </Text>
              </View>
              <View className='titled'>-----</View>
              <View className='titled'>
                <Text className={info.prescriptionStatus == 2 ? 'title-num' : 'titled-num'}>3</Text>
                <Text className={info.prescriptionStatus == 2 ? 'title-text' : ''}>
                  {$t('34d31722.6536f5')}
                </Text>
              </View>
            </View>
          )}
          {squareRoot && !supplement && (
            <View className='opening-time'>
              <View className='opening-time-title'>{$t('34d31722.35d92e')}</View>
              <View className='opening-time-content'>
                <AtCountdown
                  format={{
                    hours: $t('34d31722.609b5f'),
                    minutes: $t('34d31722.daf783'),
                    seconds: $t('34d31722.0c1fec')
                  }}
                  seconds={10}
                  onTimeUp={openingTimeUp}
                />
              </View>
            </View>
          )}

          {
            // 普通快递
            info?.receiptType == 'logistics' && (
              <View className='block-container address-info'>
                <Text className='iconfont icon-spiritling-dingwei address-info__pin' />
                <View className='receiver-address'>
                  <View className='name-mobile'>
                    <Text className='name'>{info?.receiverName}</Text>
                    <Text className='mobile'>{info?.receiverMobile}</Text>
                  </View>
                  <View className='detail-address'>
                    {`${info?.receiverState}${info?.receiverCity}${info?.receiverDistrict}${info?.receiverAddress}`}
                  </View>
                </View>
              </View>
            )
          }
          {
            // 门店自提
            info?.receiptType == 'ziti' && (
              <View className='block-container ziti-info'>
                <View>
                  <Text className='label'>{$t('34d31722.73c4b2')}</Text>
                  <Text className='value'>
                    {info?.zitiInfo?.name || distirbutorInfo?.store_name}
                  </Text>
                </View>
                <View>
                  <Text className='label'>{$t('34d31722.047df3')}</Text>
                  {info?.zitiInfo ? (
                    <Text className='value'>{`${info?.zitiInfo?.province ?? ''}${
                      info?.zitiInfo?.city ?? ''
                    }${info?.zitiInfo?.area ?? ''}${info?.zitiInfo?.address ?? ''}`}</Text>
                  ) : (
                    <Text className='value'>{distirbutorInfo?.store_address ?? ''}</Text>
                  )}
                </View>
                <View>
                  <Text className='label'>{$t('34d31722.733e3f')}</Text>
                  <Text className='value'>
                    {info?.zitiInfo?.contract_phone ?? distirbutorInfo?.phone ?? ''}
                  </Text>
                  <Text
                    className='iconfont icon-dianhua'
                    onClick={() => {
                      handleCallPhone(
                        info?.zitiInfo?.contract_phone ?? distirbutorInfo?.phone ?? ''
                      )
                    }}
                  />
                </View>
                <View>
                  <Text className='label'>{$t('34d31722.6f1246')}</Text>
                  <Text className='value'>{info.receiverName || userInfo?.username || ''}</Text>
                </View>
                <View>
                  <Text className='label'>{$t('34d31722.a7e362')}</Text>
                  {info?.zitiInfo ? (
                    <Text className='value'>{`${info?.zitiInfo?.pickup_date ?? ''} ${
                      info?.zitiInfo?.pickup_time?.[0] ?? ''
                    }-${info?.zitiInfo?.pickup_time?.[1] ?? ''}`}</Text>
                  ) : (
                    <Text className='value'>{`${
                      dayjs(info?.deliveryTime * 1000).format('YYYY-MM-DD HH:mm:ss') ?? ''
                    }`}</Text>
                  )}
                </View>
                <View>
                  <Text className='label'>{$t('34d31722.2f0256')}</Text>
                  <Text className='value'>{info.receiverMobile || tradeInfo?.mobile || ''}</Text>
                </View>
              </View>
            )
          }
          {
            // 达达同城配，骑手已接单、配送中
            info?.receiptType == 'dada' &&
              info.dada.dadaStatus > 1 &&
              info.dada.dadaStatus !== 5 && (
                <View className='block-container dada-qishou-info'>
                  <View className='qishou'>
                    <SpImage src='qishi.png' width={80} height={80} />
                    <Text className='qishou-name'>{ti('34d31722.635684', [info.dada.dmName])}</Text>
                    <Text
                      className='iconfont icon-dianhua'
                      onClick={() => {
                        handleCallPhone(info.dada.dmMobile)
                      }}
                    />
                  </View>
                  <View className='dada-desc'>{$t('34d31722.2c785f')}</View>
                </View>
              )
          }
          {
            // 达达同城配
            info?.receiptType == 'dada' && (
              <View className='block-container store-receive-address'>
                <View className='store-address'>
                  <Text className='iconfont icon-shouhuodizhi-duoduan' />
                  <View className='store-address-detail'>
                    <View className='store-name'>{`${distirbutorInfo?.store_name}`}</View>
                    <View className='store-address-desc'>{`${distirbutorInfo?.store_address}`}</View>
                    <View className='store-hour-phone'>
                      <View className='hour'>
                        <Text className='label'>{$t('34d31722.1d6d33')}</Text>
                        <Text className='value'>{distirbutorInfo?.hour}</Text>
                      </View>
                      <View className='phone'>
                        <Text className='label'>{$t('34d31722.4e69c9')}</Text>
                        <Text className='value'>{distirbutorInfo?.phone}</Text>
                        <Text
                          className='iconfont icon-dianhua'
                          onClick={() => {
                            handleCallPhone(distirbutorInfo?.phone)
                          }}
                        />
                      </View>
                    </View>
                  </View>
                </View>
                <View className='receive-address'>
                  <Text className='iconfont icon-shouhuodizhi-duoduan' />
                  <View className='receive-address-detail'>
                    <View className='address-desc'>{`${info.receiverState}${info.receiverCity}${info.receiverDistrict}${info.receiverAddress}`}</View>
                    <View className='receive-name-mobile'>
                      <Text className='name'>{info.receiverName}</Text>
                      <Text className='mobile'>{info.receiverMobile}</Text>
                    </View>
                  </View>
                </View>
              </View>
            )
          }
          <View className='block-container'>
            {employeePurchaseTag ? (
              <View className='trade-purchase-tag'>{employeePurchaseTag}</View>
            ) : null}
            <View className='trade-goods'>
              {info?.items?.map((goods, goodsIndex) => (
                <View className='trade-goods-item' key={goodsIndex}>
                  <SpTradeItem
                    info={{
                      ...goods,
                      orderClass: info.orderClass
                    }}
                    presaleTag={
                      info?.presale?.isPresaleOrder
                        ? $t(getPresaleTagI18nKey(info.presale.presaleMode))
                        : ''
                    }
                    pointMode={isPrepaidPurchaseOrder}
                    onClick={onClickItem}
                  />
                  {/* {renderItemActions(goods)} */}
                </View>
              ))}
            </View>
            {info && (
              <View className='trade-price-info'>
                {enMarketPrice && info?.marketFee > 0 && (
                  <SpCell title={$t('34d31722.1afdfe')} value={renderMarketPrice()} />
                )}
                <SpCell
                  title={$t('34d31722.4df53f')}
                  value={(() => {
                    if (info?.orderClass === 'pointsmall') {
                      return `${pointName} ${info?.itemPoint}${
                        info?.itemFee
                          ? `+${
                              info?.freightType == 'point'
                                ? `${pointName} ${info?.freightFee * 100}`
                                : `${getCurrencySymbol()}${Number(info?.itemFee).toFixed(2)}`
                            }`
                          : ''
                      }`
                    } else {
                      return renderPurchasePrice(info?.itemFee)
                    }
                  })()}
                />
                <SpCell
                  title={$t('34d31722.9a935b')}
                  value={
                    info?.freightType == 'point'
                      ? `${pointName} ${info?.freightFee * 100}`
                      : renderPurchasePrice(info?.freightFee)
                  }
                />
                <SpCell
                  title={$t('34d31722.252caa')}
                  value={renderPurchasePrice(info?.promotionDiscount)}
                />
                {markDownDiscount?.discount_fee > 0 && (
                  <SpCell
                    title={$t('34d31722.aa448f')}
                    value={renderPurchasePrice(markDownDiscount?.discount_fee)}
                  />
                )}
                <SpCell
                  title={$t('34d31722.2f3635')}
                  value={renderPurchasePrice(info?.couponDiscount)}
                />
                <SpCell
                  title={$t('34d31722.0c9d2b')}
                  value={(() => {
                    return (
                      <View className='pay-way'>
                        {info?.offlinePayCheckStatus == 1 && (
                          <View className='pay-way-detail' onClick={handlOfflineDetail}>
                            {$t('34d31722.a1db7d')}
                          </View>
                        )}
                        {info?.payType == 'offline_pay'
                          ? info?.offlinePayName
                          : isPrepaidPurchaseOrder
                          ? getPrepaidPaymentLabel(info)
                          : PAYMENT_TYPE()[info?.payType] || ''}
                      </View>
                    )
                  })()}
                />
                {info?.pointFee > 0 && (
                  <SpCell
                    title={$t('34d31722.d443a9')}
                    value={(() => {
                      return renderPurchasePrice(info?.pointFee)
                    })()}
                  />
                )}
                {renderPresalePriceRows()}
                <SpCell
                  className='trade-price-total'
                  title={isPresaleOrder ? $t('7187dbd0.450efd') : $t('34d31722.c8b8ba')}
                  value={(() => {
                    if (info?.orderClass === 'pointsmall') {
                      return `${pointName} ${info?.point}${
                        info?.totalFee > 0
                          ? `+${getCurrencySymbol()}${Number(info?.totalFee).toFixed(2)}`
                          : ''
                      }`
                    } else {
                      return renderPurchasePrice(info?.totalFee)
                    }
                  })()}
                />
                {renderPresalePaidPriceRows()}
              </View>
            )}
          </View>
          {/* <View className='block-container'>
        </View> */}

          {info?.prescriptionStatus > 0 && !supplement && (
            <View className='block-container order-info'>
              <View className='block-container-label'>{$t('34d31722.bf3412')}</View>
              {info?.diagnosisData?.doctor_name && (
                <SpCell
                  title={$t('34d31722.ce19e6')}
                  value={(() => {
                    return <View>{info?.diagnosisData?.doctor_name}</View>
                  })()}
                />
              )}
              {info?.diagnosisData?.location_url && (
                <SpCell
                  title={$t('34d31722.25255b')}
                  value={(() => {
                    return (
                      <View
                        className='block-container-link'
                        onClick={() => {
                          const webviewSrc = encodeURIComponent(info?.diagnosisData?.location_url)
                          Taro.redirectTo({
                            url: `/pages/webview?url=${webviewSrc}`
                          })
                        }}
                      >
                        {$t('34d31722.607e7a')} <Text className='iconfont icon-qianwang-01' />
                      </View>
                    )
                  })()}
                />
              )}
              {info?.prescriptionData?.audit_apothecary_name && (
                <SpCell
                  title={$t('34d31722.d51303')}
                  value={(() => {
                    return <View>{info?.prescriptionData?.audit_apothecary_name}</View>
                  })()}
                />
              )}
              {info?.prescriptionData?.dst_file_path && (
                <SpCell
                  title={$t('34d31722.49e410')}
                  value={(() => {
                    return (
                      <View
                        className='block-container-link'
                        onClick={() => dstFilePath(info?.prescriptionData?.dst_file_path)}
                      >
                        {$t('34d31722.607e7a')} <Text className='iconfont icon-qianwang-01' />
                      </View>
                    )
                  })()}
                />
              )}
            </View>
          )}

          {info && (
            <View className='block-container order-info'>
              <View className='block-container-label'>{$t('34d31722.a6d10d')}</View>
              <SpCell
                title={$t('34d31722.3e8657')}
                value={
                  <View class='flex flex-align-center'>
                    {info?.orderId}
                    <Text className='btn-copy' onClick={hanldeCopy.bind(this, info?.orderId)}>
                      {$t('34d31722.79d3ab')}
                    </Text>
                  </View>
                }
              />
              <SpCell title={$t('34d31722.2240cc')} value={info?.createdTime} />
              <SpCell title={$t('34d31722.590c95')} value={tradeInfo?.payDate} />
              {info?.distributorName ? (
                <SpCell title={$t('a7da9234.4ca010')} value={info?.distributorName} />
              ) : null}
              {info?.invoice && (
                <SpCell
                  title={$t('34d31722.714483')}
                  value={
                    <View>
                      <View>{info?.invoice.content}</View>
                      <View>{info?.invoice.registration_number}</View>
                    </View>
                  }
                />
              )}
              {cancelData && (
                <SpCell title={$t('34d31722.4a3df6')} value={cancelData?.cancel_reason} />
              )}
            </View>
          )}
          <View className='padding-view'></View>
          {/* 为你推荐：订单详情双列 + 加购（Figma 42:484 / 44:628） */}
          {recommendList?.length > 0 && (
            <SpRecommend
              className='recommend-block'
              info={recommendList}
              columns={2}
              showAdd
              onAdd={handleRecommendAdd}
            />
          )}
        </ScrollView>
      )}

      {info?.orderStatus === 'NOTPAY' && !isPrepaidPurchaseOrder && (
        <SpCashier
          isPurchase={info?.orderClass == 'employee_purchase'}
          defaultVal={info?.payChannel}
          isOpened={openCashier}
          value={info?.payChannel}
          onClose={() => {
            setState((draft) => {
              draft.openCashier = false
            })
          }}
          onChange={(value, confirm) => {
            setState((draft) => {
              console.log(`SpCashier:`, value)

              if (value && confirm) {
                onHandlerPayOrder(value)
              }
            })
          }}
        />
      )}

      <CompTradeCancel
        isOpened={openCancelTrade}
        tip={presaleCancelTip}
        onClose={() => {
          setState((draft) => {
            draft.openCancelTrade = false
          })
        }}
        onConfirm={onCandelTrade}
      />

      <CompWriteOffCode
        isOpened={openWriteOffCode}
        onClose={() => {
          setState((draft) => {
            draft.openWriteOffCode = false
          })
        }}
      />

      <CompTrackDetail
        selfDeliveryOperatorName={info?.selfDeliveryOperatorName}
        selfDeliveryOperatorMobile={info?.selfDeliveryOperatorMobile}
        trackDetailList={trackDetailList}
        isOpened={openTrackDetail}
        onClose={() => {
          setState((draft) => {
            draft.openTrackDetail = false
          })
        }}
      />

      <AtFloatLayout
        title={$t('34d31722.49e410')}
        isOpened={prescriptionStatus}
        onClose={handleClose}
      >
        <View className='long-press'>{$t('34d31722.afeae3')}</View>
        <SpImage
          src={prescriptionUrl}
          onClick={() => {
            Taro.previewImage({
              urls: prescriptionUrl
            })
          }}
        ></SpImage>
      </AtFloatLayout>

      <SpSkuSelect
        open={skuPanelOpen}
        type='addcart'
        info={skuInfo}
        onClose={() => {
          setState((draft) => {
            draft.skuPanelOpen = false
            draft.skuInfo = null
          })
        }}
      />
    </SpPage>
  )
}

TradeDetail.options = {
  addGlobalClass: true
}

export default TradeDetail
