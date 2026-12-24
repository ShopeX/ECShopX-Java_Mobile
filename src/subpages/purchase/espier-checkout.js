/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef, useState } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import Taro, { getCurrentInstance, useRouter } from '@tarojs/taro'
import { SpPage, SpPrice, SpCashier, SpImage, SpPurchaseEnterpriseBar } from '@/components'
import { View, Text, ScrollView } from '@tarojs/components'
import { changeCoupon, changeZitiAddress } from '@/store/slices/cart'
import { updateChooseAddress } from '@/store/slices/user'
import { changeZitiStore } from '@/store/slices/shop'
import {
  isObjectsValue,
  isWeixin,
  pickBy,
  merchantIsvaild,
  showToast,
  isWeb,
  isAPP,
  isWxWeb,
  classNames,
  log,
  VERSION_STANDARD,
  VERSION_B2C,
  VERSION_PLATFORM
} from '@/utils'
import { useAsyncCallback, useLogin, useLocation, useNavigation, usePayment } from '@/hooks'
import { PAYMENT_TYPE, TRANSFORM_PAYTYPE } from '@/consts'
import api from '@/api'
import doc from '@/doc'
import qs from 'qs'
import S from '@/spx'
import CompPurchaseNav from '@/pages/purchase/comps/comp-purchase-nav'
import { useTranslation, $t, ti } from '@/i18n'
import {
  isPurchasePrepaidPoint,
  getPrepaidPaymentLabel
} from '@/subpages/purchase/utils/purchase-mode'
import {
  getMemberTaskShareParams,
  clearMemberTaskShareParams
} from '@/utils/memberTaskShare'
import {
  createOrderAfterSubmitPopup,
  normalizeH5CreateOrderInfo,
  normalizeTradeCreateOrderInfo,
  pruneFreightPreviewResponse,
  startCheckoutPaymentFlow
} from '@/utils/checkoutPayThenCreate'
import checkoutSnapshotRestore from '@/utils/checkoutSnapshotRestore'
import { initialState } from './const'
import SpPurchaseDeliver from './comps/sp-purchase-deliver'
import './espier-checkout.scss'

const { buildCheckoutSnapshotRestore, withCheckoutPreviewParam } = checkoutSnapshotRestore

function PurchaseCheckout(props) {
  const { i18n } = useTranslation()
  const $instance = getCurrentInstance() || {}
  const { updateAddress } = useLocation()
  const { setNavigationBarTitle } = useNavigation()
  const { isLogin, isNewUser, getUserInfoAuth } = useLogin({
    autoLogin: true,
    loginSuccess: () => {
      updateAddress()
    }
  })

  const router = useRouter()

  const { cashierPayment } = usePayment()

  const [enterpriseName, setEnterpriseName] = useState('')
  const [activityInfo, setActivityInfo] = useState({})
  const [state, setState] = useAsyncCallback(initialState)

  const dispatch = useDispatch()
  const pageRef = useRef()
  const deliverRef = useRef()
  const calc = useRef(false)
  const checkoutPreviewReadyRef = useRef(false)
  const { userInfo, address } = useSelector((state) => state.user)
  const { colorPrimary, pointName, entryStoreByLBS } = useSelector((state) => state.sys)
  const { coupon, zitiAddress } = useSelector((state) => state.cart)
  const shop = useSelector((state) => state.shop)
  const {
    purchase_share_info = {},
    curEnterpriseId,
    isDiscountDescriptionEnabled,
    discountDescription,
    priceDisplayConfig = {}
  } = useSelector((state) => state.purchase)
  const { checkout_page = {} } = priceDisplayConfig
  // 价格展示配置可能未下发（如扫码/分享直接进入内购商城时未写入配置），默认展示内购价，与购物车/详情页保持一致
  const { activity_price: enPurCheckoutActivityPrice = true } = checkout_page

  const {
    detailInfo,
    payType,
    payChannel,
    submitLoading,
    totalInfo,
    shoppingGuideData,
    receiptType,
    distributorInfo,
    invoiceTitle,
    packInfo,
    disabledPayment,
    paramsInfo,
    couponInfo,
    remark,
    defalutPaytype,
    isPointOpenModal,
    point_use,
    pointInfo,
    streetCommunityList,
    openStreet,
    openBuilding,
    multiValue,
    multiIndex,
    streetCommunityTxt,
    street,
    community,
    isNeedPackage,
    isPackageOpend,
    isPaymentOpend,
    openCashier,
    buildingNumber,
    houseNumber // 房号
  } = state

  const {
    type,
    order_type = 'normal',
    shop_id: dtid = paramsInfo.distributor_id,
    cart_type = paramsInfo.cart_type,
    seckill_id = null,
    ticket: seckill_ticket,
    pay_type,
    bargain_id, // 砍价活动id
    team_id,
    group_id, // 团购id
    source,
    scene, // 情景值
    goodType,
    ticket = null
  } = $instance?.router?.params || {}

  useEffect(() => {
    setNavigationBarTitle($t('1f08f5b9.dc715b'))
  }, [setNavigationBarTitle, i18n.language])

  useEffect(() => {
    const eid =
      curEnterpriseId || router?.params?.enterprise_id || purchase_share_info?.enterprise_id
    if (!eid) {
      setEnterpriseName('')
      return
    }
    const load = async () => {
      try {
        const data = await api.purchase.getUserEnterprises({
          disabled: 0
        })
        const found = data?.find((x) => x.enterprise_id == eid)
        setEnterpriseName(found?.name || found?.enterprise_name || '')
      } catch (e) {
        setEnterpriseName('')
      }
    }
    load()
  }, [curEnterpriseId, purchase_share_info?.enterprise_id, router?.params?.enterprise_id])

  const isPrepaidPointMode = isPurchasePrepaidPoint(activityInfo)

  useEffect(() => {
    const { activity_id, enterprise_id } = purchase_share_info
    if (!activity_id || !enterprise_id) {
      setActivityInfo({})
      return
    }
    const loadActivity = async () => {
      try {
        const data = await api.purchase.getEmployeeActivitydata({
          activity_id,
          enterprise_id
        })
        setActivityInfo(data || {})
      } catch (e) {
        setActivityInfo({})
      }
    }
    loadActivity()
  }, [purchase_share_info?.activity_id, purchase_share_info?.enterprise_id])

  useEffect(() => {
    if (isPrepaidPointMode) {
      setState((draft) => {
        draft.payType = 'prepaid_point'
        draft.payChannel = 'prepaid_point'
      })
    } else if (!payType && defalutPaytype) {
      setState((draft) => {
        draft.payType = defalutPaytype
        draft.payChannel = defalutPaytype
      })
    }
  }, [isPrepaidPointMode, defalutPaytype])

  useEffect(() => {
    if (isLogin) {
      // tode 此处应有埋点
      return () => {
        dispatch(changeCoupon()) // 清空优惠券信息
        dispatch(changeZitiAddress(null)) // 清空自提地址信息
        // dispatch(updateChooseAddress(null)) // 清空地址信息
        dispatch(changeZitiStore()) // 清空编辑自提列表选中的数据
      }
    }
  }, [isLogin])

  useEffect(() => {
    if (isNewUser && !isWeb) {
      Taro.redirectTo({
        url: `/subpages/member/index`
      })
    }
  }, [isNewUser])

  useEffect(() => {
    console.log('use-effect:', receiptType, payType)
    if (receiptType && payType) {
      calcOrder()
    }
  }, [address, payType, zitiAddress, point_use, receiptType])

  useEffect(() => {
    if (isPackageOpend || openCashier || isPointOpenModal) {
      pageRef.current.pageLock()
    } else {
      pageRef.current.pageUnLock()
    }
  }, [isPackageOpend, openCashier, isPointOpenModal])

  const onSubmitPayChange = async () => {
    if (submitLoading) return

    if (receiptType == 'ziti') {
      if (zitiAddress) {
        await deliverRef.current.validateZitiInfo()
      } else {
        showToast($t('edc703ce.cb8251'))
      }
    }

    // 判断当前店铺关联商户是否被禁用 isVaild：true有效
    const { status: isValid } = await api.distribution.merchantIsvaild({ distributor_id: dtid })
    if (!isValid) {
      showToast($t('edc703ce.f0010a'))
      return
    }
    // // 校验楼号、房号
    // if (openBuilding && !buildingNumber) {
    //   return showToast('请输入楼号')
    // }

    // // 校验楼道，楼号
    // if (openBuilding && !houseNumber) {
    //   return showToast('请输入房号')
    // }

    setState(
      (draft) => {
        draft.submitLoading = true
      },
      async () => {
        if (isWeixin) {
          const templeparams = {
            temp_name: 'yykweishop',
            source_type: receiptType === 'logistics' ? 'logistics_order' : 'ziti_order'
          }
          const { template_id } = await api.user.newWxaMsgTmpl(templeparams)
          Taro.requestSubscribeMessage({
            tmplIds: template_id,
            success: () => {
              handlePay()
            },
            fail: () => {
              handlePay()
            }
          })
        } else {
          handlePay()
        }
      }
    )
  }

  const handlePay = async () => {
    const params = await getParamsInfo()
    console.log('trade params:', params)
    if (payType === 'deposit') {
      // 验证余额额度是否可用
      if (userInfo.deposit < totalInfo.total_fee / 100) {
        const { confirm } = await Taro.showModal({
          content: $t('edc703ce.de4d2f'),
          cancelText: $t('61e2d21a.625fb2'),
          confirmColor: colorPrimary,
          confirmText: $t('edc703ce.e4ff95')
        })
        if (confirm) {
          Taro.navigateTo({
            url: '/others/pages/recharge/index'
          })
        }
        setState((draft) => {
          draft.submitLoading = false
        })
        return
      }

      const { confirm } = await Taro.showModal({
        title: $t('edc703ce.89ac23'),
        content: $t('edc703ce.d9e16c'),
        cancelText: $t('61e2d21a.625fb2'),
        confirmColor: colorPrimary,
        confirmText: $t('61e2d21a.e83a25')
      })
      if (!confirm) {
        setState((draft) => {
          draft.submitLoading = false
        })
        return
      }
    }

    Taro.showLoading({
      title: $t('edc703ce.415038'),
      mask: true
    })

    let orderInfo
    let orderId

    const prepaidParams = {
      ...params,
      pay_type: 'prepaid_point',
      pay_channel: 'prepaid_point'
    }

    if (isPrepaidPointMode) {
      try {
        orderInfo = await createOrderAfterSubmitPopup(
          prepaidParams,
          (p) => api.trade.create(p),
          normalizeTradeCreateOrderInfo
        )
        if (!orderInfo) {
          Taro.hideLoading()
          setState((draft) => {
            draft.submitLoading = false
          })
          return
        }
        orderId = orderInfo.order_id
        clearMemberTaskShareParams()
      } catch (e) {
        Taro.hideLoading()
        const errMsg = e?.message || e?.res?.data?.data?.message || e?.errMsg || ''
        if (errMsg) {
          showToast(errMsg)
        }
        setState((draft) => {
          draft.submitLoading = false
        })
        return
      }
      Taro.hideLoading()
      setState((draft) => {
        draft.submitLoading = false
      })
      if (orderInfo?.payThenCreate) {
        await startCheckoutPaymentFlow({
          orderInfo,
          submitParams: prepaidParams,
          activityType: type,
          cashierPayment
        })
        return
      }
      Taro.redirectTo({ url: `/pages/cart/cashier-result?order_id=${orderId}` })
      return
    }

    if ((isWeb || isAPP()) && payType !== 'deposit' && payType !== 'prepaid_point') {
      try {
        orderInfo = await createOrderAfterSubmitPopup(
          {
            ...params,
            pay_type: isAPP() ? payType : TRANSFORM_PAYTYPE()[payType]
          },
          (p) => api.trade.h5create(p),
          normalizeH5CreateOrderInfo
        )
        if (!orderInfo) {
          setState((draft) => {
            draft.submitLoading = false
          })
          Taro.hideLoading()
          return
        }
        orderId = orderInfo.order_id
        clearMemberTaskShareParams()
      } catch (e) {
        setState((draft) => {
          draft.submitLoading = false
        })
      }
    } else {
      try {
        orderInfo = await createOrderAfterSubmitPopup(
          params,
          (p) => api.trade.create(p),
          normalizeTradeCreateOrderInfo
        )
        if (!orderInfo) {
          setState((draft) => {
            draft.submitLoading = false
          })
          Taro.hideLoading()
          return
        }
        orderId = orderInfo.order_id
        clearMemberTaskShareParams()
      } catch (e) {
        setState((draft) => {
          draft.submitLoading = false
        })
        const errMsg = e?.message || e?.res?.data?.data?.message || ''
        if (errMsg.includes('预充点数不足')) {
          showToast(errMsg)
        }
        return
      }
    }

    Taro.hideLoading()

    setState((draft) => {
      draft.submitLoading = false
    })

    if (!orderInfo?.payThenCreate && (totalInfo?.prescription_status ?? 0) != 0) {
      Taro.redirectTo({
        url: `/subpages/prescription/prescription-information?order_id=${orderId}`
      })
      console.log('我要跳转到新的页面啦:', payType)
      return
    }

    if (
      !orderInfo?.payThenCreate &&
      (payType === 'deposit' || params.pay_type == 'point' || params.pay_type == 'prepaid_point')
    ) {
      Taro.redirectTo({ url: `/pages/cart/cashier-result?order_id=${orderId}` })
      return
    }

    await startCheckoutPaymentFlow({
      orderInfo,
      submitParams: params,
      activityType: type,
      cashierPayment
    })
  }

  const handleSwitchExpress = ({ receipt_type, distributor_info, address_info }) => {
    // const _addressInfo = address_info || addressInfo
    // 切换配送模式
    setState((draft) => {
      draft.receiptType = receipt_type
      draft.distributorInfo = distributor_info
      // draft.addressInfo = _addressInfo
    })

    // 收货地址为空时，需要触发calcOrder
    if (receipt_type == 'logistics' && !address_info) {
      calcOrder()
    }
    // if (address_info) {
    dispatch(updateChooseAddress(address_info))
    // }
  }

  const handleEditZitiClick = async (id) => {
    const params = await getParamsInfo()
    let query = {
      shop_id: id,
      cart_type,
      order_type: params.order_type,
      seckill_id,
      ticket,
      goodType,
      bargain_id: params.bargain_id
    }
    Taro.navigateTo({
      url: `/subpages/store/ziti-list?${qs.stringify(query)}`
    })
  }

  const handlePaymentShow = () => {
    if (isPrepaidPointMode) return
    setState((draft) => {
      // draft.isPaymentOpend = true
      draft.openCashier = true
    })
  }

  const applyCheckoutSnapshotRestore = (orderRes) => {
    const restored = buildCheckoutSnapshotRestore(orderRes)
    if (!restored) {
      return
    }
    if (restored.address) {
      dispatch(updateChooseAddress({ ...(address || {}), ...restored.address }))
    }
    if (restored.zitiAddress) {
      dispatch(changeZitiAddress(restored.zitiAddress))
    }
    if (restored.couponInfo?.coupon_code) {
      dispatch(
        changeCoupon({
          type: 'coupon',
          value: {
            title: restored.couponInfo.title,
            card_id: restored.couponInfo.coupon_id,
            code: restored.couponInfo.coupon_code
          }
        })
      )
    } else {
      dispatch(changeCoupon())
    }
    if (restored.receiptType) {
      deliverRef.current?.setReceiptType?.(restored.receiptType)
    }
    setState((draft) => {
      draft.point_use = restored.point_use
      draft.remark = restored.remark
      if (restored.payType) {
        draft.payType = restored.payType
      }
      if (restored.payChannel) {
        draft.payChannel = restored.payChannel
      }
      if (restored.receiptType) {
        draft.receiptType = restored.receiptType
      }
      draft.couponInfo = restored.couponInfo?.coupon_code
        ? {
            type: 'coupon',
            value: {
              title: restored.couponInfo.title,
              card_id: restored.couponInfo.coupon_id,
              code: restored.couponInfo.coupon_code
            }
          }
        : {}
      draft.invoiceTitle = restored.invoiceTitle
      draft.paramsInfo = {
        ...paramsInfo,
        invoice_type: restored.invoice_type,
        invoice_content: restored.invoice_content || {}
      }
      draft.isNeedPackage = restored.isNeedPackage
      draft.buildingNumber = restored.buildingNumber
      draft.houseNumber = restored.houseNumber
      if (restored.street) {
        draft.street = restored.street
      }
      if (restored.community) {
        draft.community = restored.community
      }
    })
  }

  const calcOrder = async () => {
    Taro.showLoading({ title: '' })
    // calc.current = true
    const cus_parmas = withCheckoutPreviewParam(
      await getParamsInfo(),
      checkoutPreviewReadyRef.current
    )

    const orderRes = pruneFreightPreviewResponse(await api.cart.total(cus_parmas))
    if (orderRes) {
      applyCheckoutSnapshotRestore(orderRes)
      checkoutPreviewReadyRef.current = true
    }
    Taro.hideLoading()
    const {
      items,
      item_fee,
      totalItemNum: items_count,
      member_discount = 0,
      coupon_discount = 0,
      discount_fee = 0,
      freight_fee = 0,
      promotion_discount = 0,
      freight_type,
      freight_point = 0,
      coupon_info,
      total_fee,
      invoice_status,
      extraTips = '',
      // 积分
      deduction,
      item_point,
      point = 0,
      remainpt,
      point_fee = 0,
      point_use,
      user_point = 0,
      max_point = 0,
      is_open_deduct_point,
      deduct_point_rule,
      real_use_point,
      // 是否开启下单填写街道、社区
      is_require_subdistrict: openStreet,
      // 是否开启楼道、楼号
      is_require_building: openBuilding,
      subdistrict_parent_id,
      subdistrict_id,
      receiver_state,
      receiver_city,
      receiver_district,
      item_fee_new,
      market_fee,
      prescription_status
    } = orderRes

    if (coupon_info) {
      const info = {
        type: 'coupon',
        value: {
          title: coupon_info.info,
          card_id: coupon_info.id,
          code: coupon_info.coupon_code,
          discount: coupon_info.discount_fee
        }
      }
      setState((draft) => {
        draft.couponInfo = info
      })
      if (!coupon) {
        dispatch(changeCoupon(info))
      }
    } else {
      setState((draft) => {
        draft.couponInfo = {}
      })
    }

    const total_info = {
      ...totalInfo,
      item_fee_new,
      market_fee,
      item_fee,
      discount_fee,
      member_discount,
      coupon_discount,
      freight_fee,
      total_fee: cus_parmas.pay_type === 'point' ? 0 : total_fee,
      items_count,
      invoice_status, // 是否开启开发票
      point,
      freight_point,
      remainpt, // 总积分
      deduction, // 抵扣
      point_fee, //积分抵扣金额,
      item_point,
      freight_type,
      promotion_discount,
      prescription_status
    }

    const point_info = {
      deduct_point_rule,
      is_open_deduct_point,
      user_point, //用户现有积分
      max_point, //最大可使用积分
      real_use_point,
      point_use
    }

    if (real_use_point && real_use_point < point_use) {
      S?.toast(ti('edc703ce.ee9ca4', [pointName]))
    }

    Taro.hideLoading()
    // console.log('xxx', pickBy(items, doc.checkout.CHECKOUT_GOODS_ITEM))
    setState((draft) => {
      draft.detailInfo = pickBy(items, doc.checkout.CHECKOUT_GOODS_ITEM)
      draft.totalInfo = total_info
      draft.paramsInfo = { ...paramsInfo, ...cus_parmas }
      draft.pointInfo = point_info
    })
    // calc.current = false
    if (extraTips) {
      Taro.showModal({
        content: extraTips,
        confirmText: $t('edc703ce.ce2695'),
        showCancel: false
      })
    }
  }

  const getParamsInfo = async (submitLoading = false) => {
    const { activity_id, enterprise_id } = purchase_share_info
    const { value, activity } = getActivityValue() || {}

    let _activity_id = activity_id
    let _enterprise_id = enterprise_id
    // 订单详情点进来的商品
    if (router?.params.activity_id && router?.params.enterprise_id) {
      _activity_id = router?.params.activity_id
      _enterprise_id = router?.params.enterprise_id
    }

    let ziti_shopid
    let receiver = pickBy(address, doc.checkout.RECEIVER_ADDRESS)
    if (receiptType === 'ziti') {
      // receiver = pickBy(distributorInfo, doc.checkout.ZITI_ADDRESS)
      const { pickerTime, pickerName, pickerPhone } = await deliverRef.current.getZitiInfo()

      receiver = {
        receiver_name: pickerName,
        receiver_mobile: pickerPhone,
        pickup_date: pickerTime.date,
        pickup_time: pickerTime.time,
        pickup_location: zitiAddress?.id
      }
      // if (shop.zitiShop) {
      //   const { distributor_id } = shop.zitiShop
      //   ziti_shopid = distributor_id
      //   receiver = pickBy(shop.zitiShop, doc.checkout.ZITI_ADDRESS)
      // }
    }
    let cus_parmas = {
      ...paramsInfo,
      ...activity,
      ...receiver,
      receipt_type: receiptType,
      cart_type,
      order_type: bargain_id ? 'bargain' : value,
      promotion: 'normal',
      isNostores: entryStoreByLBS ? 0 : 1, // 这个传参需要和后端在确定一下
      point_use,
      pay_type: isPrepaidPointMode
        ? 'prepaid_point'
        : point_use > 0 && totalInfo.total_fee == 0
        ? 'point'
        : payType,
      distributor_id: receiptType === 'ziti' && ziti_shopid ? ziti_shopid : dtid,
      activity_id: _activity_id,
      enterprise_id: _enterprise_id
    }

    if (receiptType === 'ziti') {
      delete cus_parmas.receiver_zip
    }

    // 积分不开票
    if (payType === 'point') {
      delete cus_parmas.invoice_type
      delete cus_parmas.invoice_content
      delete cus_parmas.point_use
    }

    if (VERSION_PLATFORM) {
      delete cus_parmas.isNostores
    }

    const { packName, packDes } = packInfo
    cus_parmas.pack = isNeedPackage ? { packName, packDes } : undefined
    if (bargain_id) {
      cus_parmas.bargain_id = bargain_id
    }
    // if (submitLoading) {
    // 提交时候获取参数 把留言信息传进去
    cus_parmas.remark = remark
    // cus_parmas.pay_type = totalInfo.freight_type === 'point' ? 'point' : payType
    cus_parmas.pay_channel = isPrepaidPointMode ? 'prepaid_point' : payChannel
    // }

    // 分享好友下单归因（落地缓存）
    const memberTaskShare = getMemberTaskShareParams()
    if (memberTaskShare) {
      Object.assign(cus_parmas, memberTaskShare)
    }

    return cus_parmas
  }

  const getActivityValue = () => {
    let value = ''
    let activity = {}
    switch (type) {
      case 'group':
        value = 'normal_groups'
        activity = Object.assign(activity, { bargain_id: group_id })
        if (team_id) {
          activity = Object.assign(activity, { team_id })
        }
        break
      case 'seckill':
        value = 'normal_seckill'
        activity = Object.assign(activity, { seckill_id, seckill_ticket })
        break
      case 'normal':
        value = 'normal'
        activity = {}
        break
      default:
        value = 'normal_employee_purchase'
        activity = {}
    }
    return {
      value,
      activity
    }
  }

  const orderSubmitDisabled = () => {
    if (receiptType == 'ziti') {
      return !zitiAddress
    } else {
      return !address
    }
    // receiptType !== 'ziti' && !isObjectsValue(address)
  }

  const renderFooter = () => (
    <View className='page-espier-checkout__toolbar'>
      <View className='page-espier-checkout__toolbar-sum'>
        <Text className='page-espier-checkout__toolbar-count'>
          {ti('a0f401f3.59594a', [totalInfo.items_count || 0])}
        </Text>
        <View className='page-espier-checkout__toolbar-total'>
          <Text className='page-espier-checkout__toolbar-label'>{$t('f9ef9536.7b2864')}</Text>
          <SpPrice
            unit='cent'
            className='page-espier-checkout__toolbar-price'
            value={totalInfo.total_fee}
            size={40}
            weight={600}
            pointMode={isPrepaidPointMode}
          />
        </View>
      </View>
      <View
        className={classNames('page-espier-checkout__toolbar-btn', {
          'page-espier-checkout__toolbar-btn--disabled': orderSubmitDisabled() || submitLoading
        })}
        onClick={!orderSubmitDisabled() && !submitLoading ? onSubmitPayChange : undefined}
      >
        <Text className='page-espier-checkout__toolbar-btn-txt'>
          {submitLoading ? $t('1f08f5b9.93134e') : $t('edc703ce.c3898c')}
        </Text>
      </View>
    </View>
  )

  const payMethodLabel = isPrepaidPointMode
    ? getPrepaidPaymentLabel(activityInfo)
    : payChannel
    ? PAYMENT_TYPE()[payChannel]
    : $t('edc703ce.a49dc0')

  return (
    <SpPage
      ref={pageRef}
      className='page-espier-checkout'
      title={$t('edc703ce.337fd5')}
      pageConfig={{ navigateBackgroundColor: '#ffffff' }}
      renderNavigation={(navProps) => <CompPurchaseNav {...navProps} />}
      renderFooter={renderFooter()}
      footerHeight={160}
    >
      <View className='page-espier-checkout__scroll'>
        <SpPurchaseEnterpriseBar
          name={enterpriseName}
          showMore={false}
          showSearch={false}
          rightExtra={
            isDiscountDescriptionEnabled && discountDescription ? (
              <View className='page-espier-checkout__policy'>
                <Text className='iconfont icon-info page-espier-checkout__policy-icon' />
                <Text className='page-espier-checkout__policy-txt'>{discountDescription}</Text>
              </View>
            ) : null
          }
        />

        <View className='page-espier-checkout__deliver-wrap'>
          <SpPurchaseDeliver
            ref={deliverRef}
            distributor_id={dtid}
            address={address}
            onChange={handleSwitchExpress}
            onEidtZiti={handleEditZitiClick}
          />
        </View>

        <View className='page-espier-checkout__card page-espier-checkout__goods'>
          <View className='page-espier-checkout__card-head'>
            <Text className='page-espier-checkout__card-title'>{$t('1f08f5b9.b433e6')}</Text>
            <Text className='page-espier-checkout__card-sub'>
              {ti('a0f401f3.59594a', [totalInfo.items_count || 0])}
            </Text>
          </View>
          <View className='page-espier-checkout__goods-list'>
            {detailInfo.map((item, idx) => (
              <View className='page-espier-checkout__goods-row' key={`g-${idx}`}>
                <SpImage
                  className='page-espier-checkout__goods-img'
                  src={item.img}
                  width={92}
                  height={93}
                  mode='aspectFill'
                />
                <View className='page-espier-checkout__goods-meta'>
                  <Text className='page-espier-checkout__goods-name'>{item.itemName}</Text>
                  {item.itemSpecDesc ? (
                    <Text className='page-espier-checkout__goods-spec'>{item.itemSpecDesc}</Text>
                  ) : null}
                  <View className='page-espier-checkout__goods-ft'>
                    <View className='page-espier-checkout__goods-price'>
                      {enPurCheckoutActivityPrice ? (
                        <View className='page-espier-checkout__goods-price-act'>
                          <SpPrice
                            className='page-espier-checkout__goods-price-current'
                            value={item.price}
                            weight={600}
                            pointMode={isPrepaidPointMode}
                          />
                          {Number(item.salePrice) > 0 ? (
                            <SpPrice
                              className='page-espier-checkout__goods-price-through'
                              value={item.salePrice}
                              size={24}
                              weight={400}
                              lineThrough
                              pointMode={isPrepaidPointMode}
                            />
                          ) : null}
                        </View>
                      ) : (
                        <SpPrice
                          className='page-espier-checkout__goods-price-current'
                          value={
                            item.salePrice != null && !Number.isNaN(Number(item.salePrice))
                              ? item.salePrice
                              : item.price
                          }
                          weight={600}
                          pointMode={isPrepaidPointMode}
                        />
                      )}
                    </View>
                    <Text className='page-espier-checkout__goods-num'>x{item.num}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>

        {!bargain_id && (
          <View
            className='page-espier-checkout__card page-espier-checkout__pay'
            onClick={isPrepaidPointMode ? undefined : handlePaymentShow}
          >
            <View className='page-espier-checkout__pay-row'>
              <Text className='page-espier-checkout__card-title page-espier-checkout__pay-title'>
                {$t('250b375e.0c9d2b')}
              </Text>
              <View className='page-espier-checkout__pay-bd'>
                {totalInfo.deduction && !isPrepaidPointMode ? (
                  <Text className='page-espier-checkout__pay-point'>
                    {ti('edc703ce.dfb3e1', [`${totalInfo.remainpt}${pointName}`])}
                  </Text>
                ) : null}
                <Text className='page-espier-checkout__pay-val'>{payMethodLabel}</Text>
                {!isPrepaidPointMode && (
                  <Text className='iconfont icon-arrowRight page-espier-checkout__pay-arrow' />
                )}
              </View>
            </View>
            {totalInfo.deduction && !isPrepaidPointMode ? (
              <View className='page-espier-checkout__pay-extra'>
                {ti('9c730348.c72db2', [totalInfo.point, pointName])}
                <SpPrice unit='cent' value={totalInfo.deduction} />
                {$t('1f08f5b9.93cdb0')}
                <SpPrice unit='cent' value={totalInfo.freight_fee} />
              </View>
            ) : null}
          </View>
        )}

        <View className='page-espier-checkout__card page-espier-checkout__order'>
          <Text className='page-espier-checkout__card-title page-espier-checkout__order-hd'>
            {$t('250b375e.a6d10d')}
          </Text>
          <View className='page-espier-checkout__order-row'>
            <Text className='page-espier-checkout__order-k'>{$t('1f08f5b9.06612d')}</Text>
            <Text className='page-espier-checkout__order-v'>{totalInfo.items_count || 0}</Text>
          </View>
          <View className='page-espier-checkout__order-row'>
            <Text className='page-espier-checkout__order-k'>{$t('b1a8838b.5fd62d')}</Text>
            <SpPrice
              unit='cent'
              className='page-espier-checkout__order-v'
              value={totalInfo.item_fee_new}
              pointMode={isPrepaidPointMode}
            />
          </View>
          <View className='page-espier-checkout__order-row'>
            <Text className='page-espier-checkout__order-k'>{$t('a0f401f3.5b921a')}</Text>
            <SpPrice
              unit='cent'
              className='page-espier-checkout__order-v'
              value={totalInfo.discount_fee}
              pointMode={isPrepaidPointMode}
            />
          </View>
          <View className='page-espier-checkout__order-row'>
            <Text className='page-espier-checkout__order-k'>{$t('250b375e.9a935b')}</Text>
            <SpPrice
              unit='cent'
              className='page-espier-checkout__order-v'
              value={totalInfo.freight_fee}
              pointMode={isPrepaidPointMode}
            />
          </View>
          {(VERSION_STANDARD || VERSION_B2C || (VERSION_PLATFORM && dtid == 0)) &&
            pointInfo?.is_open_deduct_point && (
              <View className='page-espier-checkout__order-row'>
                <Text className='page-espier-checkout__order-k'>
                  {ti('edc703ce.74dcf4', [pointName])}
                </Text>
                <SpPrice
                  unit='cent'
                  primary
                  className='page-espier-checkout__order-v'
                  value={0 - (totalInfo.point_fee || 0)}
                />
              </View>
            )}
        </View>

        {isObjectsValue(shoppingGuideData) && (
          <View className='page-espier-checkout__guide'>
            {ti('edc703ce.a4919d', [shoppingGuideData.store_name, shoppingGuideData.name])}
          </View>
        )}

        {(totalInfo?.prescription_status ?? 0) != 0 && (
          <View className='page-espier-checkout__rx-tip'>{$t('71426282.417975')}</View>
        )}
      </View>

      {!isPrepaidPointMode && (
        <SpCashier
          isOpened={openCashier}
          paymentAmount={totalInfo.freight_fee}
          isPurchase
          value={payChannel}
          onClose={() => {
            setState((draft) => {
              draft.openCashier = false
            })
          }}
          onChange={(value) => {
            setState((draft) => {
              draft.payType = value?.paymentCode
              draft.payChannel = value?.paymentChannel
            })
          }}
        />
      )}
    </SpPage>
  )
}

PurchaseCheckout.options = {
  addGlobalClass: true
}
export default PurchaseCheckout
