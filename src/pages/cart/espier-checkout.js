/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import Taro, { getCurrentInstance } from '@tarojs/taro'
import { AtButton } from 'taro-ui'
import {
  SpPage,
  SpPrice,
  SpCell,
  SpPayMethodList,
  SpGoodsCell,
  SpDeliver,
  SpRecommend,
  SpSkuSelect,
  SpInput as AtInput,
  SpCheckboxNew
} from '@/components'
import { View, Text, Picker } from '@tarojs/components'
import { changeCoupon, changeZitiAddress } from '@/store/slices/cart'
import { updateChooseAddress } from '@/store/slices/user'
import { changeZitiStore } from '@/store/slices/shop'
import {
  isObjectsValue,
  isWeixin,
  pickBy,
  authSetting,
  showToast,
  isWeb,
  isWxWeb,
  log,
  isEmpty,
  classNames,
  VERSION_STANDARD,
  VERSION_B2C,
  VERSION_PLATFORM,
  getDistributorId
} from '@/utils'
import entryLaunch from '@/utils/entryLaunch'
import {
  getMemberTaskShareParams,
  clearMemberTaskShareParams
} from '@/utils/memberTaskShare'
import {
  useAsyncCallback,
  useLogin,
  usePayment,
  useLocation,
  usePaymentList,
  collectMainItemIds,
  normalizeRecommendItems,
  resolveRecommendDistributorId
} from '@/hooks'
import { SG_GUIDE_PARAMS } from '@/consts'
import _cloneDeep from 'lodash/cloneDeep'
import api from '@/api'
import doc from '@/doc'
import qs from 'qs'
import S from '@/spx'
import { useTranslation, $t, ti } from '@/i18n'

import {
  createOrderAfterSubmitPopup,
  normalizeH5CreateOrderInfo,
  pruneFreightPreviewResponse,
  startCheckoutPaymentFlow
} from '@/utils/checkoutPayThenCreate'
import checkoutSnapshotRestore from '@/utils/checkoutSnapshotRestore'
import { initialState } from './const'

const { buildCheckoutSnapshotRestore, withCheckoutPreviewParam } = checkoutSnapshotRestore
import CompSelectPackage from './comps/comp-selectpackage'
import CompPointUse from './comps/comp-pointuse'

import './espier-checkout.scss'

/** 同城配：比较收货城市与店铺城市（去空白、去末尾「市」减少格式差异） */
function normalizeCheckoutCity(name) {
  if (name == null || name === '') return ''
  return String(name)
    .trim()
    .replace(/市\s*$/u, '')
}

function getShopCityFromShopInfo(shopInfo) {
  if (!shopInfo || typeof shopInfo !== 'object') return ''
  const raw =
    shopInfo.city != null && String(shopInfo.city).trim() !== ''
      ? shopInfo.city
      : shopInfo.regions?.[1]
  return raw != null ? String(raw) : ''
}

/** 根据配送方式取对应的最大可用积分上限：自提/同城配/普通快递分别使用各自字段 */
function getMaxPointByReceiptType(receiptType, maxPoint, maxPointZiti, maxPointMerchant) {
  if (receiptType === 'ziti') return maxPointZiti
  if (receiptType === 'dada' || receiptType === 'merchant') return maxPointMerchant
  return maxPoint
}

/** 余额支付校验/底栏实付：预售优先 presale_payable_fee（分），否则 total_fee */
function resolveCheckoutPayableCents(presaleCheckout, totalFeeCents) {
  if (!presaleCheckout?.isPresaleCheckout) {
    return totalFeeCents
  }
  if (presaleCheckout.presalePayableCents != null) {
    const n = Number(presaleCheckout.presalePayableCents)
    if (Number.isFinite(n)) {
      return n
    }
  }
  const isTailCheckout = presaleCheckout.payNode === 'tail'
  const isDepositCheckout =
    presaleCheckout.presaleMode === 'deposit' && presaleCheckout.payNode !== 'tail'
  if (isTailCheckout && presaleCheckout.tailPayableCents != null) {
    return presaleCheckout.tailPayableCents
  }
  if (isDepositCheckout && presaleCheckout.depositPayableCents != null) {
    return presaleCheckout.depositPayableCents
  }
  return totalFeeCents
}

function CartCheckout(props) {
  const { i18n } = useTranslation()
  const $instance = getCurrentInstance() || {}
  const { updateAddress } = useLocation()
  const { isLogin, getUserInfoAuth } = useLogin({
    autoLogin: true,
    loginSuccess: () => {
      updateAddress()
    }
  })

  const { cashierPayment } = usePayment()

  const [state, setState] = useAsyncCallback(initialState)

  const dispatch = useDispatch()
  const pageRef = useRef()
  const calc = useRef(false)
  const deliverRef = useRef()
  /** 用户切换配送方式后，取消确认时回退配送方式 */
  const receiptSwitchPendingRef = useRef(false)
  const previousReceiptTypeRef = useRef('')
  const isRevertingReceiptRef = useRef(false)
  /** 已确认过的库存调整指纹，避免同配送方式重复弹窗 */
  const storeAdjustAckKeyRef = useRef('')
  /** 已确认过的赠品库存提示指纹（与主品弹窗分离） */
  const giftStoreAdjustAckKeyRef = useRef('')
  /** 结算重算序号：切换配送/地址并发时只采纳最后一次结果，避免旧请求吞掉弹窗 */
  const calcSeqRef = useRef(0)
  /** 当前结算行快照（供推荐 match 等） */
  const checkoutLineItemsRef = useRef([])
  /** 结算页推荐加购：getFreightFee 传 recommend_item_id:[{item_id,num}] */
  const recommendItemsRef = useRef([])
  /** 进页恢复完成后，结算页内调整才带 preview=1 */
  const checkoutPreviewReadyRef = useRef(false)
  const { userInfo, address } = useSelector((state) => state.user)
  const { colorPrimary, pointName } = useSelector((state) => state.sys)
  const { coupon, zitiAddress } = useSelector((state) => state.cart)
  const shop = useSelector((state) => state.shop)

  const {
    detailInfo,
    payType,
    payChannel,
    paymentName,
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
    buildingNumber,
    houseNumber, // 房号
    routerParams, // 路由参数
    deliveryTimeList, //自配送时间
    salespersonInfo, // 业务员信息
    pointPayFirst,
    isFirstCalc, //开启优先积分第一次需要填充积分抵扣
    presaleCheckout,
    presaleAgreed,
    recommendList,
    skuPanelOpen,
    skuInfo
  } = state

  const {
    type = routerParams.type,
    shop_type = routerParams.shop_type,
    order_type = 'normal',
    shop_id = routerParams.shop_id,
    cart_type = routerParams.cart_type,
    seckill_id = routerParams.seckill_id,
    ticket = routerParams.ticket,
    pay_type,
    bargain_id = routerParams.bargain_id, // 砍价活动id
    team_id = routerParams.team_id,
    group_id = routerParams.group_id, // 团购id
    source = routerParams.source,
    scene, // 情景值
    goodType = routerParams.goodType,
    launchScene = routerParams.launchScene
  } = $instance?.router?.params || {}
  const isLaunchScene = launchScene == 1 ? true : false

  // 支付方式列表：砍价等不展示支付卡片的下单场景也需要回填默认支付渠道
  const handlePayMethodChange = (item) => {
    if (!item) return
    setState((draft) => {
      draft.payType = item.paymentCode
      draft.payChannel = item.paymentChannel
      draft.paymentName = item.paymentName
    })
  }
  const { payList } = usePaymentList({
    shopId: shop_id,
    value: payChannel,
    onChange: handlePayMethodChange
  })

  useEffect(() => {
    Taro.setNavigationBarTitle({ title: $t('edc703ce.337fd5') })
  }, [i18n.language])

  useEffect(() => {
    Taro.eventCenter.on('onEventCheckoutInvoiceChange', (params) => {
      console.log('onEventCheckoutInvoiceChange:', params)
      let invoice_parmas = {
        invoice_content: {
          ...params
        }
      }
      let invoice_title = ''
      if (params.company_title) {
        invoice_title = `${
          params.invoice_type_code == '02' ? $t('71426282.56b771') : $t('71426282.96d7f2')
        }(${params.company_title})`
      }
      setState((draft) => {
        draft.invoiceTitle = invoice_title
        draft.paramsInfo = { ...paramsInfo, ...invoice_parmas }
      })
    })
    return () => {
      Taro.eventCenter.off('onEventCheckoutInvoiceChange')
    }
  }, [])
  useEffect(() => {
    if (isLogin) {
      getTradeSetting()
      // tode 此处应有埋点
      return () => {
        dispatch(changeCoupon()) // 清空优惠券信息
        dispatch(changeZitiAddress(null)) // 清空自提地址信息
        // 不清空全局收货地址：返回商详等页面仍需展示用户已选/默认地址（ECX-11320）
        dispatch(changeZitiStore()) // 清空编辑自提列表选中的数据
      }
    }
  }, [isLogin])

  useEffect(() => {
    const token = S?.getAuthToken()
    if (!token && !isWeb) {
      Taro.redirectTo({
        url: `/subpages/member/index`
      })
    }
  }, [])

  useEffect(() => {
    if (receiptType && payType) {
      calcOrder()
    }
    // }, [address, payType, coupon, point_use, receiptType, zitiAddress])
  }, [payType, point_use, address, coupon, zitiAddress, receiptType, paramsInfo.invoice_content])

  useEffect(() => {
      pageRef.current.pageLock()
  }, [])

  // 是否需要包装
  const getTradeSetting = async () => {
    let data = await api.trade.tradeSetting()
    setState((draft) => {
      draft.packInfo = data
      draft.routerParams = $instance?.router?.params || {}
    })
  }

  const handlePointUseChange = (point_use) => {
    setState((draft) => {
      draft.point_use = point_use
      draft.isPointOpenModal = false
    })
  }

  const onSubmitPayChange = async () => {
    if (submitLoading) return

    if (receiptType == 'ziti') {
      if (zitiAddress) {
        await deliverRef.current.validateZitiInfo()
      } else {
        showToast($t('edc703ce.cb8251'))
        return
      }
    }

    // 同城配（达达 / 商户自配）：收货城市须与当前店铺所在城市一致（ECX-8532）
    if (receiptType === 'dada' || receiptType === 'merchant') {
      if (!isObjectsValue(address)) {
        showToast($t('71426282.5e8a31'))
        return
      }
      const shopCityRaw = getShopCityFromShopInfo(shop?.shopInfo)
      if (shopCityRaw) {
        const addrCity = address.city
        if (normalizeCheckoutCity(shopCityRaw) !== normalizeCheckoutCity(addrCity)) {
          showToast($t('71426282.9d2f04'))
          return
        }
      }
    }

    setState((draft) => {
      draft.submitLoading = true
    })

    // 判断当前店铺关联商户是否被禁用 isVaild：true有效
    const { status: isValid } = await api.distribution.merchantIsvaild({ distributor_id: shop_id })
    if (!isValid) {
      showToast($t('edc703ce.f0010a'))
      setState((draft) => {
        draft.submitLoading = false
      })
      return
    }

    if (presaleCheckout?.isPresaleCheckout && presaleCheckout?.presaleAgreedRequired && !presaleAgreed) {
      showToast($t('c10653e1.a00117'))
      setState((draft) => {
        draft.submitLoading = false
      })
      return
    }

    if (!payType) {
      showToast($t('edc703ce.a49dc0'))
      setState((draft) => {
        draft.submitLoading = false
      })
      return
    }

    if (isWeixin) {
      const templeparams = {
        temp_name: 'yykweishop',
        source_type: receiptType === 'logistics' ? 'logistics_order' : 'ziti_order'
      }
      // 定金预售：不改 source_type，仅附带 presale_type；全款预售与普通订单一致
      if (presaleCheckout?.presaleType === 'deposit') {
        templeparams.presale_type = 'deposit'
      }
      const { template_id } = await api.user.newWxaMsgTmpl(templeparams)
      try {
        await Taro.requestSubscribeMessage({ tmplIds: template_id })
        handlePay()
      } catch (e) {
        console.error(e)
        handlePay()
      }
    } else {
      handlePay()
    }
  }

  const handlePay = async () => {
    const params = await getParamsInfo()
    if (presaleCheckout?.isPresaleCheckout && presaleAgreed) {
      params.presale_agreed = 1
    }
    console.log('handlePay:', params)
    // 店铺是否开启社区街道
    if (openStreet) {
      params['subdistrict_parent_id'] = street
      params['subdistrict_id'] = community
    }

    if (openBuilding) {
      params['building_number'] = buildingNumber
      params['house_number'] = houseNumber
    }
    console.log('trade params:', params)
    if (params.pay_type === 'deposit') {
      // 验证余额额度是否可用（预售按 presale_payable_fee，非预售按 total_fee）
      const balanceCheckCents = resolveCheckoutPayableCents(presaleCheckout, totalInfo.total_fee)
      if (userInfo.deposit < balanceCheckCents / 100) {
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
    try {
      orderInfo = await createOrderAfterSubmitPopup(
        params,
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
      Taro.hideLoading()
      Taro.showToast({
        title: `${e?.message || $t('71426282.4d3179')}`,
        icon: 'none'
      })
      setTimeout(() => {
        Taro.navigateBack()
      }, 800)
      return
    }
    Taro.hideLoading()

    setState((draft) => {
      draft.submitLoading = false
    })

    if (!orderInfo?.payThenCreate && !totalInfo?.prescription_status == 0) {
      Taro.redirectTo({
        url: `/subpages/prescription/prescription-information?order_id=${orderId}`
      })
      console.log('我要跳转到新的页面啦:', payType)
      return
    }

    await startCheckoutPaymentFlow({
      orderInfo,
      submitParams: params,
      activityType: type,
      pageType: 'checkout',
      cashierPayment,
      source: source,
      onSuccess: () => {
        entryLaunch.postGuideUV()
        entryLaunch.postGuideUVBind()
        entryLaunch.postGuideTask()
      }
    })
  }

  const handleSwitchExpress = ({ receipt_type, distributor_info, address_info }) => {
    // 切换配送模式
    if (isRevertingReceiptRef.current) {
      isRevertingReceiptRef.current = false
      receiptSwitchPendingRef.current = false
    } else if (receiptType && receipt_type && receipt_type !== receiptType) {
      receiptSwitchPendingRef.current = true
      previousReceiptTypeRef.current = receiptType
      storeAdjustAckKeyRef.current = ''
      giftStoreAdjustAckKeyRef.current = ''
      // 作废进行中的重算，避免快递旧响应在自提之后返回把弹窗冲掉
      calcSeqRef.current += 1
    }
    setState((draft) => {
      draft.receiptType = receipt_type
      draft.distributorInfo = distributor_info
      if (pointPayFirst) {
        // 后端打开默认积分开关
        draft.point_use = getMaxPointByReceiptType(
          receipt_type,
          pointInfo?.max_point,
          pointInfo?.max_point_ziti,
          pointInfo?.max_point_merchant
        )
        draft.isFirstCalc = true
      } else {
        draft.point_use = 0
      }
    })

    // 地址未变则不派发，避免 useEffect 因 address 再打一次 getFreightFee
    const nextId = address_info?.address_id
    const curId = address?.address_id
    if (address_info && nextId != null && String(nextId) !== String(curId ?? '')) {
      dispatch(updateChooseAddress(address_info))
    }
  }

  const buildStoreQuantityAdjustContent = (adjustments = []) => {
    const lines = adjustments.map((item) => {
      const name = item.item_name || `商品${item.item_id || ''}`
      const from = Number(item.original_num) || 0
      const to = Number(item.available_num) || 0
      if (to <= 0) {
        return `「${name}」库存不足，将从结算中移除（原${from}件）`
      }
      return `「${name}」：${from}件 → ${to}件`
    })
    return `当前配送方式下部分商品库存不足，确认后将调整本单购买数量：\n${lines.join('\n')}`
  }

  const buildStoreAdjustAckKey = (receipt, adjustments = []) => {
    const parts = adjustments.map(
      (item) => `${item.item_id}:${item.original_num}:${item.available_num}`
    )
    return `${receipt || ''}|${parts.join(',')}`
  }

  const confirmStoreQuantityAdjustments = async (adjustments = [], tipText = '') => {
    const content = String(tipText || '').trim() || buildStoreQuantityAdjustContent(adjustments)
    if (!content) return true
    const { confirm } = await Taro.showModal({
      title: '库存提示',
      content,
      confirmText: '确认',
      cancelText: '取消',
      confirmColor: colorPrimary
    })
    return !!confirm
  }

  const buildGiftStoreAdjustContent = (tip, adjustments = []) => {
    const fromApi = String(tip || '').trim()
    if (fromApi) return fromApi
    const lines = adjustments.map((item) => {
      const name = item.item_name || `赠品${item.item_id || ''}`
      const from = Number(item.original_num) || 0
      return `赠品「${name}」应赠${from}件，当前配送方式无货`
    })
    const canSwitch = adjustments.some(
      (item) => item.can_switch_receipt || Number(item.other_receipt_available) > 0
    )
    const header = '本单赠品在当前配送方式下库存不足：'
    const footer = canSwitch
      ? '该赠品在其他配送方式下仍有库存，可切换配送方式后领取，或继续结算（本单不送该赠品）。'
      : '继续结算将不送无货赠品。'
    return `${header}\n${lines.join('\n')}\n${footer}`
  }

  /**
   * @returns {'switch'|'continue'|false}
   */
  const confirmGiftStoreAdjustments = async (tipText = '', options = {}) => {
    const content = String(tipText || '').trim()
    if (!content) return 'continue'
    const canSwitchReceipt = !!options.canSwitchReceipt
    if (!canSwitchReceipt) {
      const { confirm } = await Taro.showModal({
        title: '赠品库存提示',
        content,
        confirmText: '继续结算',
        showCancel: false,
        confirmColor: colorPrimary
      })
      return confirm ? 'continue' : false
    }
    // H5 showModal：confirm/cancel 文案按 Unicode 计长度，中文按 2，总长不可超过 8（约 4 个汉字）
    const { confirm } = await Taro.showModal({
      title: '赠品库存提示',
      content,
      confirmText: '切换配送',
      cancelText: '继续结算',
      confirmColor: colorPrimary
    })
    return confirm ? 'switch' : 'continue'
  }

  const confirmStoreAdjustBlockCheckout = async (orderRes = {}) => {
    const tip =
      String(orderRes.store_quantity_adjust_tip || '').trim() ||
      buildStoreQuantityAdjustContent(orderRes.store_quantity_adjustments || [])
    const suggested = String(orderRes.suggested_receipt_type || '').trim()
    const { confirm } = await Taro.showModal({
      title: '库存提示',
      content: tip || '当前配送方式下商品暂无库存',
      confirmText: suggested ? '切换配送' : '知道了',
      cancelText: '取消',
      confirmColor: colorPrimary
    })
    if (!confirm) {
      if (receiptSwitchPendingRef.current && previousReceiptTypeRef.current) {
        revertReceiptTypeAfterCancelAdjust()
      } else {
        receiptSwitchPendingRef.current = false
        Taro.navigateBack({ delta: 1 })
      }
      return
    }
    receiptSwitchPendingRef.current = false
    if (!suggested) {
      Taro.navigateBack({ delta: 1 })
      return
    }
    // 确认后切到有库存的配送方式并触发重算
    deliverRef.current?.setReceiptType?.(suggested)
    setState((draft) => {
      draft.receiptType = suggested
    })
  }

  const revertReceiptTypeAfterCancelAdjust = () => {
    const prev = previousReceiptTypeRef.current
    receiptSwitchPendingRef.current = false
    if (!prev) return
    isRevertingReceiptRef.current = true
    deliverRef.current?.setReceiptType?.(prev)
    setState((draft) => {
      draft.receiptType = prev
    })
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

  // 开发票
  const handleInvoiceClick = () => {
    Taro.setStorageSync('invoice_params', paramsInfo?.invoice_content)
    Taro.navigateTo({
      url: `/subpages/trade/invoice?page_type=checkout`
    })
    return
    authSetting('invoiceTitle', async () => {
      const res = await Taro.chooseInvoiceTitle()
      if (res.errMsg === 'chooseInvoiceTitle:ok') {
        log.debug('[invoice] info:', res)
        const {
          type,
          content,
          company_address,
          bankname,
          bankaccount,
          company_phone,
          registration_number
        } = pickBy(res, doc.checkout.INVOICE_TITLE)

        let invoice_parmas = {
          invoice_type: 'normal',
          invoice_content: {
            title: type == 0 ? 'unit' : 'individual',
            content,
            company_address,
            registration_number,
            bankname,
            bankaccount,
            company_phone
          }
        }
        setState((draft) => {
          draft.invoiceTitle = content
          draft.paramsInfo = { ...paramsInfo, ...invoice_parmas }
        })
      }
    })
  }

  const resetInvoice = (e) => {
    e.stopPropagation()
    setState((draft) => {
      draft.invoiceTitle = ''
      // draft.paramsInfo = { ...paramsInfo, invoice_type: '', invoice_content: {} }
      draft.paramsInfo = { ...paramsInfo, invoice_content: {} }
    })
  }

  const handleCouponsClick = async () => {
    const { cart_type, distributor_id: id } = paramsInfo
    const storageParams = (await Taro.getStorageSync(SG_GUIDE_PARAMS)) || {}
    const items = detailInfo
      .filter((item) => item.orderItemType !== 'gift')
      .map((item) => {
        const { itemId, num, price } = item
        return {
          item_id: itemId,
          num,
          price
        }
      })
    let url = `/subpages/marketing/coupon-picker?items=${JSON.stringify(
      items
    )}&is_checkout=true&cart_type=${cart_type}&distributor_id=${shop_id || id}&source=${source}`
    if (couponInfo?.coupon_code) {
      url = `${url}&coupon=${couponInfo?.coupon_code}`
    }
    if (storageParams?.cxdid && isLaunchScene) {
      url = `${url}&cxdid=${storageParams?.cxdid}`
    }
    Taro.navigateTo({
      url
    })
    // dispatch(changeCoupon(couponInfo))
  }

  // 商家留言
  const handleRemarkChange = (val) => {
    if (val.length > 50) val = val.slice(0, 50)
    console.log('handleRemarkChange:remark', remark)
    setState((draft) => {
      draft.remark = val
    })
  }

  // 获取街道、社区
  const getSubdistrict = async ({
    receiver_state,
    receiver_city,
    receiver_district,
    subdistrict_parent_id,
    subdistrict_id
  }) => {
    let multiValue = []
    let multiIndex = [0, 0]
    let streetCommunityList = []
    let streetCommunityTxt = $t('edc703ce.708c9d')
    let street = null
    let community = null

    // 调用街道、社区接口
    streetCommunityList = await api.cart.getSubdistrict({
      receiver_state,
      receiver_city,
      receiver_district,
      distributor_id: shop_id
    })
    if (streetCommunityList.length > 0) {
      streetCommunityList.forEach((pitem, pindex) => {
        if (pitem.id == subdistrict_parent_id) {
          pitem.children.forEach((sitem, sindex) => {
            if (sitem.id == subdistrict_id) {
              streetCommunityTxt = `${pitem.label} ${sitem.label}`
              multiIndex = [pindex, sindex]
              street = subdistrict_parent_id
              community = subdistrict_id
            }
          })
        }
      })
      multiValue[0] = streetCommunityList.map((item) => item.label)
      multiValue[1] = streetCommunityList[multiIndex[0]].children.map((item) => item.label)
    } else {
      showToast($t('edc703ce.a5544d'))
    }

    return {
      multiValue,
      streetCommunityList,
      multiIndex,
      streetCommunityTxt,
      street,
      community
    }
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
      dispatch(changeCoupon(restored.couponInfo))
    } else {
      dispatch(changeCoupon())
    }
    if (restored.recommendItems.length > 0) {
      recommendItemsRef.current = restored.recommendItems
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
      draft.couponInfo = restored.couponInfo || {}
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
      draft.presaleAgreed = restored.presaleAgreed
      draft.isFirstCalc = false
    })
  }

  const calcOrder = async (presetOrderRes) => {
    const seq = ++calcSeqRef.current
    const isStale = () => seq !== calcSeqRef.current
    Taro.showLoading({ title: '' })
    // calc.current = true
    const cus_parmas = withCheckoutPreviewParam(
      await getParamsInfo(),
      checkoutPreviewReadyRef.current
    )
    if (isStale()) {
      Taro.hideLoading()
      return
    }
    console.log('-------cus_parmas------:', cus_parmas)
    let orderRes = presetOrderRes
    if (!orderRes) {
      try {
        orderRes = pruneFreightPreviewResponse(await api.cart.total(cus_parmas))
      } catch (e) {
        console.log('e:', e)
      }
    }
    Taro.hideLoading()
    if (isStale()) {
      return
    }
    if (!orderRes) {
      if (receiptSwitchPendingRef.current) {
        revertReceiptTypeAfterCancelAdjust()
      } else {
        receiptSwitchPendingRef.current = false
      }
      return
    }

    applyCheckoutSnapshotRestore(orderRes)
    checkoutPreviewReadyRef.current = true

    // 当前配送方式下勾选商品全部无库存：弹窗确认后切换到建议配送方式
    if (orderRes.store_adjust_block_checkout) {
      await confirmStoreAdjustBlockCheckout(orderRes)
      return
    }
    if (isStale()) {
      return
    }

    const storeQuantityAdjustments = Array.isArray(orderRes.store_quantity_adjustments)
      ? orderRes.store_quantity_adjustments
      : []
    const adjustAckKey = buildStoreAdjustAckKey(
      cus_parmas.receipt_type || receiptType,
      storeQuantityAdjustments
    )
    // 首次进入或切换配送方式后，按当前配送方式库存不足时提示（同指纹已确认过则不再弹）
    if (storeQuantityAdjustments.length > 0 && storeAdjustAckKeyRef.current !== adjustAckKey) {
      const confirmed = await confirmStoreQuantityAdjustments(
        storeQuantityAdjustments,
        orderRes.store_quantity_adjust_tip
      )
      if (isStale()) {
        return
      }
      if (!confirmed) {
        if (receiptSwitchPendingRef.current && previousReceiptTypeRef.current) {
          revertReceiptTypeAfterCancelAdjust()
        } else {
          receiptSwitchPendingRef.current = false
          Taro.navigateBack({ delta: 1 })
        }
        return
      }
      storeAdjustAckKeyRef.current = adjustAckKey
    }

    const giftStoreAdjustments = Array.isArray(orderRes.gift_store_adjustments)
      ? orderRes.gift_store_adjustments
      : []
    const giftAdjustAckKey = buildStoreAdjustAckKey(
      cus_parmas.receipt_type || receiptType,
      giftStoreAdjustments
    )
    // 弹窗前先按本次接口 items 刷新清单，避免仍渲染上一配送方式留下的赠品
    if (Array.isArray(orderRes.items)) {
      const previewItems = orderRes.items.map((it) => ({ ...it, is_point: false }))
      setState((draft) => {
        draft.detailInfo = pickBy(previewItems, doc.checkout.CHECKOUT_GOODS_ITEM)
        if (orderRes.totalItemNum != null) {
          draft.totalInfo = {
            ...draft.totalInfo,
            items_count: orderRes.totalItemNum
          }
        }
      })
    }
    if (giftStoreAdjustments.length > 0 && giftStoreAdjustAckKeyRef.current !== giftAdjustAckKey) {
      const canSwitchReceipt = giftStoreAdjustments.some(
        (item) => item.can_switch_receipt || Number(item.other_receipt_available) > 0
      )
      const suggested =
        giftStoreAdjustments.find((item) => item.suggested_receipt_type)?.suggested_receipt_type ||
        ''
      const action = await confirmGiftStoreAdjustments(
        buildGiftStoreAdjustContent(orderRes.gift_store_adjust_tip, giftStoreAdjustments),
        { canSwitchReceipt }
      )
      if (isStale()) {
        return
      }
      if (action === 'switch' && suggested) {
        giftStoreAdjustAckKeyRef.current = ''
        storeAdjustAckKeyRef.current = ''
        receiptSwitchPendingRef.current = true
        previousReceiptTypeRef.current = receiptType
        deliverRef.current?.setReceiptType?.(suggested)
        setState((draft) => {
          draft.receiptType = suggested
        })
        return
      }
      giftStoreAdjustAckKeyRef.current = giftAdjustAckKey
    }
    if (isStale()) {
      return
    }
    receiptSwitchPendingRef.current = false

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
      max_point_ziti = 0,
      max_point_merchant = 0,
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
      items_promotion,
      deliveryTimeList,
      salespersonInfo,
      point_rule,
      prescription_status,
      freight_point_fee
    } = orderRes

    let subdistrictRes
    if (openStreet) {
      subdistrictRes = await getSubdistrict({
        receiver_state,
        receiver_city,
        receiver_district,
        subdistrict_parent_id,
        subdistrict_id
      })
    }
    // console.log('subdistrictRes:', subdistrictRes)

    if (coupon_info) {
      const { coupon_code, id, info } = coupon_info
      const _info = {
        // type: 'coupon',
        // value: {
        //   title: coupon_info.info,
        //   card_id: coupon_info.id,
        //   code: coupon_info.coupon_code,
        //   discount: coupon_info.discount_fee
        // }
        coupon_id: id,
        coupon_code: coupon_code,
        title: info
      }
      setState((draft) => {
        draft.couponInfo = _info
      })
      // if (!coupon) {
      //   dispatch(changeCoupon(_info))
      // }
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
      prescription_status,
      freight_point_fee,
      freight_point,
      total_freight_fee: Number(freight_fee || 0 + freight_point_fee || 0)?.toFixed(2)
    }

    const point_info = {
      deduct_point_rule,
      is_open_deduct_point,
      user_point, //用户现有积分
      max_point, //最大可使用积分
      real_use_point,
      point_use,
      max_point_ziti,
      max_point_merchant,
      receiptType
    }

    if (real_use_point && real_use_point < point_use) {
      showToast(ti('edc703ce.ee9ca4', [pointName]))
    }

    Taro.hideLoading()
    // console.log('xxx', pickBy(items, doc.checkout.CHECKOUT_GOODS_ITEM))
    if (!Array.isArray(items)) {
      return
    }
    items.forEach((item) => (item['is_point'] = false))
    /* 处理限购活动，添加到对应的items里（cusActivity为自定义的字段 不是后端返回的）---开始 */
    const itmesid = items.map((el) => el.item_id)
    const activity_arr = []
    items_promotion?.forEach((i_el) => {
      if (itmesid.indexOf(i_el.item_id) > -1 && i_el.activity_type == 'limited_buy') {
        activity_arr.push({
          activity_tag: i_el.activity_tag,
          activity_name: i_el.activity_name,
          activity_id: i_el.activity_id,
          activity_type: i_el.activity_type,
          ...i_el.activity_rule
        })
      }
      if (itmesid.indexOf(i_el.item_id) !== -1) {
        items[itmesid.indexOf(i_el.item_id)].cusActivity = activity_arr
      }
    })
    /*  处理限购活动，添加到对应的items里---结束 */
    const presaleParsed = doc.presale.parseCheckoutPresale(orderRes)
    setState((draft) => {
      draft.detailInfo = pickBy(items, doc.checkout.CHECKOUT_GOODS_ITEM)
      draft.totalInfo = total_info
      draft.presaleCheckout = presaleParsed
      // 不把推荐加购参数写入 paramsInfo，否则删除后仍会从残留字段带回
      const { recommend_item_id: _omitRecommend, ...paramsToStore } = cus_parmas || {}
      draft.paramsInfo = { ...paramsInfo, ...paramsToStore }
      delete draft.paramsInfo.recommend_item_id
      draft.pointInfo = point_info
      draft.deliveryTimeList = deliveryTimeList
      draft.openStreet = openStreet
      draft.openBuilding = openBuilding
      draft.salespersonInfo = salespersonInfo
      if (openStreet) {
        const {
          multiValue,
          multiIndex,
          streetCommunityList,
          streetCommunityTxt,
          street,
          community
        } = subdistrictRes
        draft.multiValue = multiValue
        draft.multiIndex = multiIndex
        draft.streetCommunityList = streetCommunityList
        draft.streetCommunityTxt = streetCommunityTxt
        draft.street = street
        draft.community = community
      }

      {
        /* 平台版自营店铺、云店、官方商城支持积分抵扣 */
      }
      if (VERSION_STANDARD || VERSION_B2C || (VERSION_PLATFORM && shop_id == 0)) {
        if (orderRes.restore_snapshot) {
          draft.point_use = Number(point_use || 0)
          draft.isFirstCalc = false
        } else if (isFirstCalc && Number(point_rule?.point_pay_first) > 0) {
          const maxpoint = getMaxPointByReceiptType(receiptType, max_point, max_point_ziti, max_point_merchant)
          let firstPoint = Math.min(maxpoint, user_point)
          draft.point_use = firstPoint
          draft.pointInfo = {
            ...point_info,
            real_use_point: firstPoint
          }
          draft.isFirstCalc = false
        }
        draft.pointPayFirst = Number(point_rule?.point_pay_first) > 0
      }
    })
    syncRecommendItemsFromOrder(items)
    checkoutLineItemsRef.current = toCheckoutLineItems(items)
    // 预售结算不展示「为你推荐」，跳过请求
    if (presaleParsed?.isPresaleCheckout) {
      setState((draft) => {
        draft.recommendList = []
      })
    } else {
      getRecommendList(items)
    }
    // calc.current = false
    if (extraTips) {
      Taro.showModal({
        content: extraTips,
        confirmText: $t('edc703ce.ce2695'),
        showCancel: false
      })
    }
  }

  const toCheckoutLineItems = (items = []) =>
    (items || [])
      .filter((it) => it?.item_id)
      .map((it) => {
        const line = {
          item_id: Number(it.item_id),
          num: Number(it.num) || 1
        }
        if (it.activity_type) {
          line.activity_type = it.activity_type
        }
        return line
      })

  const getRecommendList = async (orderItems = []) => {
    const source = orderItems.length ? orderItems : checkoutLineItemsRef.current
    const mainItemIds = collectMainItemIds(source.map((item) => item.item_id))
    if (!mainItemIds.length) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    const distributor_id = resolveRecommendDistributorId(shop_id || getDistributorId())
    if (distributor_id === null) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    try {
      const body = {
        scene: 'checkout',
        main_item_ids: mainItemIds,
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

  const upsertRecommendItem = (item_id, num = 1) => {
    const id = Number(item_id)
    const addNum = Number(num) || 1
    if (!(id > 0) || addNum <= 0) return []
    const list = [...recommendItemsRef.current]
    const idx = list.findIndex((it) => Number(it.item_id) === id)
    if (idx >= 0) {
      list[idx] = { item_id: id, num: Number(list[idx].num) + addNum }
    } else {
      list.push({ item_id: id, num: addNum })
    }
    recommendItemsRef.current = list
    return list
  }

  /** 接口已无 is_recommend 行时清空；有则保留本地请求用的 item_id（可能与展示 id 不同） */
  const syncRecommendItemsFromOrder = (items = []) => {
    const hasRecommend = (items || []).some((it) => it?.is_recommend)
    if (!hasRecommend) {
      recommendItemsRef.current = []
    }
  }

  const handleRecommendAdd = async (goods) => {
    const itemId = goods?.itemId || goods?.item_id || goods?.raw?.item_id
    if (!itemId) return
    Taro.showLoading({ title: '' })
    try {
      const itemDetail = await api.item.detail(itemId, {
        showError: false,
        distributor_id: shop_id || getDistributorId()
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

  const handleCheckoutAddConfirm = async ({ item_id, num }) => {
    if (!item_id) {
      showToast($t('71426282.4d3179'))
      return
    }
    upsertRecommendItem(item_id, num || 1)
    setState((draft) => {
      draft.skuPanelOpen = false
      draft.skuInfo = null
    })
    await calcOrder()
  }

  /**
   * 删除只认结算列表里的 is_recommend 行：点哪条就去掉哪条。
   * 不依赖「加购时写入的 item_id」（后端可能返回成另一个 SKU id）。
   */
  const handleRecommendItemRemove = async (itemIdOrInfo) => {
    if (!itemIdOrInfo || (typeof itemIdOrInfo === 'object' && !itemIdOrInfo.isRecommend)) {
      return
    }
    const deletedId =
      typeof itemIdOrInfo === 'object'
        ? itemIdOrInfo.itemId || itemIdOrInfo.item_id
        : itemIdOrInfo
    if (!deletedId) return

    const recommendLines = (detailInfo || []).filter((it) => it.isRecommend)
    // 当前只有一条推荐加购：点删除 = 取消全部推荐加购（请求里不再带 recommend_item_id）
    if (recommendLines.length <= 1) {
      recommendItemsRef.current = []
    } else {
      // 多条：按剩余 is_recommend 行重建下次请求参数
      recommendItemsRef.current = recommendLines
        .filter(
          (it) => Number(it.itemId) !== Number(deletedId) && String(it.itemId) !== String(deletedId)
        )
        .map((it) => ({
          item_id: Number(it.itemId),
          num: Number(it.num) || 1
        }))
    }
    await calcOrder()
  }

  const getParamsInfo = async (submitLoading = false) => {
    const { value, activity } = getActivityValue() || {}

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
    const storageParams = (await Taro.getStorageSync(SG_GUIDE_PARAMS)) || {}
    let cus_parmas = {
      ...paramsInfo,
      ...activity,
      ...receiver,
      receipt_type: receiptType,
      cart_type,
      order_type: bargain_id ? 'bargain' : value,
      promotion: 'normal',
      // member_discount: 0,
      // coupon_discount: 0,
      // not_use_coupon: 0,
      // 云店店铺商铺下单这个参数应该是0
      isNostores: type == 'distributor' || shop_type == 'distributor' ? 0 : 1, // 云店店铺下单
      point_use,
      pay_type: payType,
      // pay_type: point_use > 0 && totalInfo.total_fee == 0 ? 'point' : payType,
      distributor_id: receiptType === 'ziti' && ziti_shopid ? ziti_shopid : shop_id
    }
    // 处理导购数据(旧)
    if (storageParams?.cxdid && isLaunchScene) {
      cus_parmas.cxdid = storageParams?.cxdid
      cus_parmas.distributor_id = storageParams?.dtid
      cus_parmas.cart_type = 'cxd'
      cus_parmas.order_type = 'normal_shopguide'
      cus_parmas.salesman_id = storageParams?.smid
      cus_parmas.work_userid = storageParams?.gu.split('_')[0] || storageParams?.gu_user_id || ''
    }

    if (storageParams?.gu?.length > 0) {
      cus_parmas.work_userid = storageParams?.gu.split('_')[0] || storageParams?.gu_user_id || ''
    }
    // if(storageParams?.dtid) { // 如果使用导购的店铺id，可能会出现店铺id不一致的情况，所以不使用导购的店铺id
    //   cus_parmas.distributor_id = storageParams?.dtid;
    // }

    if (receiptType === 'ziti') {
      delete cus_parmas.receiver_state
      delete cus_parmas.receiver_city
      delete cus_parmas.receiver_district
      delete cus_parmas.receiver_address
      delete cus_parmas.receiver_zip
    }

    //自配送需要传送达时间
    if (receiptType == 'merchant') {
      const { selfDeliveryTime } = await deliverRef.current.geSelfDeliveryTime()
      cus_parmas.self_delivery_time = selfDeliveryTime
    }

    // 积分不开票
    if (payType === 'point') {
      // delete cus_parmas.invoice_type
      delete cus_parmas.invoice_content
      delete cus_parmas.point_use
    }

    if (VERSION_PLATFORM) {
      delete cus_parmas.isNostores
    }
    console.log(couponInfo)
    const _coupon = coupon || couponInfo
    if (!isEmpty(_coupon)) {
      const { coupon_id, coupon_code, title } = _coupon
      cus_parmas.not_use_coupon = coupon_code ? 0 : 1
      if (coupon_code) {
        cus_parmas.coupon_discount = coupon_code
      }
      // cus_parmas.member_discount = type === 'member' && value ? 1 : 0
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
    cus_parmas.pay_channel = payChannel
    // }
    // 结算页推荐加购：以 recommendItemsRef 为准，避免 paramsInfo 残留旧值
    delete cus_parmas.recommend_item_id
    if (recommendItemsRef.current.length > 0) {
      cus_parmas.recommend_item_id = recommendItemsRef.current.map((it) => ({
        item_id: it.item_id,
        num: it.num
      }))
    }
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
        activity = Object.assign(activity, { seckill_id, seckill_ticket: ticket })
        break
      default:
        value = 'normal'
        activity = {}
    }
    return {
      value,
      activity
    }
  }

  // 街道社区
  const bindMultiPickerChange = (e) => {
    const [a, b] = e.detail.value
    if (streetCommunityList[a].children == 0) {
      return showToast($t('edc703ce.a4c155'))
    }
    setState((draft) => {
      draft.multiIndex = [a, b]
      draft.streetCommunityTxt = `${streetCommunityList[a].label} ${streetCommunityList[a].children[b].label}`
      draft.street = streetCommunityList[a].id
      draft.community = streetCommunityList[a].children[b].id
    })
  }

  // 街道社区
  const bindMultiPickerColumnChange = (e) => {
    const { column, value } = e.detail
    let _multiValue = [multiValue[0]]
    if (column == 0) {
      _multiValue[1] = streetCommunityList[value].children.map((item) => item.label)
      setState((draft) => {
        draft.multiValue = _multiValue
        draft.multiIndex = [value, 0]
      })
    } else {
    }
  }

  const onChangeBuildInput = (name, val) => {
    setState((draft) => {
      draft[name] = val
    })
  }

  const orderSubmitDisabled = () => {
    if (receiptType == 'ziti') {
      return !zitiAddress
    } else {
      return !address
    }
    // receiptType !== 'ziti' && !isObjectsValue(address)
  }

  const isPresaleCheckoutActive = Boolean(presaleCheckout?.isPresaleCheckout)
  const isDepositCheckout =
    isPresaleCheckoutActive &&
    presaleCheckout?.presaleMode === 'deposit' &&
    presaleCheckout?.payNode !== 'tail'
  const isTailCheckout = isPresaleCheckoutActive && presaleCheckout?.payNode === 'tail'
  // 合计：始终用 total_fee（定金阶段运费一般为 0）
  const orderTotalCents = totalInfo.total_fee
  const payableCents = resolveCheckoutPayableCents(presaleCheckout, totalInfo.total_fee)
  const presaleItemPayableCents =
    presaleCheckout?.presalePayableCents != null
      ? Number(presaleCheckout.presalePayableCents)
      : presaleCheckout?.depositPayableCents

  const renderFooter = () => {
    return (
      <View
        className={classNames('checkout-toolbar', {
          'checkout-toolbar--presale': presaleCheckout?.isPresaleCheckout
        })}
      >
        {presaleCheckout?.isPresaleCheckout ? (
          <SpCheckboxNew
            className='checkout-presale-agree'
            checked={presaleAgreed}
            onChange={(val) => {
              setState((draft) => {
                draft.presaleAgreed = val
              })
            }}
          >
            <Text className='checkout-presale-agree__text'>{$t('c10653e1.a00119')}</Text>
          </SpCheckboxNew>
        ) : null}
        <View className='checkout-toolbar__row'>
          <View className='checkout-toolbar__amount'>
            {isDepositCheckout ? (
              <View className='checkout-toolbar__line checkout-toolbar__line--deposit'>
                <Text className='checkout-toolbar__label'>{$t('c10653e1.a00118')}</Text>
                <SpPrice unit='cent' className='primary-price' value={payableCents} />
              </View>
            ) : (
              <React.Fragment>
                <View className='checkout-toolbar__line'>
                  <Text className='checkout-toolbar__label'>{$t('f9ef9536.1784cf')}</Text>
                  <SpPrice
                    unit='cent'
                    className='discount-price'
                    value={totalInfo.market_fee - totalInfo.total_fee}
                  />
                </View>
                <View className='checkout-toolbar__line checkout-toolbar__line--payable'>
                  <Text className='checkout-toolbar__label'>{$t('f9ef9536.1a2b3c')}</Text>
                  <SpPrice unit='cent' className='primary-price' value={payableCents} />
                </View>
              </React.Fragment>
            )}
          </View>
          <AtButton
            className='checkout-toolbar__submit'
            circle
            type='primary'
            loading={submitLoading}
            disabled={orderSubmitDisabled()}
            onClick={onSubmitPayChange}
          >
            {$t('edc703ce.c3898c')}
          </AtButton>
        </View>
      </View>
    )
  }

  const presaleTagText = presaleCheckout?.isPresaleCheckout
    ? presaleCheckout?.presaleMode === 'deposit'
      ? $t('c10653e1.a00101')
      : $t('c10653e1.a00102')
    : ''
  // 定金行：仅单商品定金预售时展示
  const realItemCount = detailInfo.filter((item) => !item.isRecommend).length
  const showItemDeposit =
    isDepositCheckout &&
    realItemCount === 1 &&
    presaleItemPayableCents != null &&
    Number.isFinite(Number(presaleItemPayableCents))

  const renderGoodsComp = () => {
    return (
      <View className='cart-list'>
        <View className='cart-checkout__group checkout-card'>
          <View className='cart-group__cont'>
            <View className='checkout-card__hd'>
              <Text className='checkout-card__title'>{$t('1f08f5b9.b433e6')}</Text>
              <Text className='checkout-card__extra'>
                {ti('596fa34a.65bff2', [totalInfo.items_count])}
              </Text>
            </View>
            <View className='goods-list'>
              {detailInfo.map((item, idx) => (
                <View className='sp-order-item__wrap' key={idx}>
                  <SpGoodsCell
                    info={item}
                    presaleTag={item.isRecommend ? '' : presaleTagText}
                    presaleDeposit={
                      showItemDeposit ? (
                        <SpPrice unit='cent' value={presaleItemPayableCents} />
                      ) : null
                    }
                    onRemove={item.isRecommend ? handleRecommendItemRemove : undefined}
                  />
                </View>
              ))}
            </View>
          </View>
          <View className='cart-group__cont cus-input'>
            <SpCell className='trade-remark' border={false}>
              <AtInput
                className='trade-remark__input'
                placeholder={$t('edc703ce.0e9ca2')}
                onChange={handleRemarkChange}
                value={remark}
                maxLength={50}
              />
            </SpCell>
          </View>
        </View>
      </View>
    )
  }

  console.log(couponInfo, 'couponInfo', coupon)
  console.log('invoiceTitle', invoiceTitle)
  console.log('payChannel', payChannel)
  const couponText = couponInfo ? couponInfo.title : ''
  // couponInfo.type === 'member'
  //   ? '会员折扣'
  //   : couponInfo?.value?.code
  //   ? couponInfo?.value?.title
  //   : ''

  return (
    <SpPage
      ref={pageRef}
      className='page-cart-checkout'
      footerHeight={presaleCheckout?.isPresaleCheckout ? 180 : 160}
      renderFooter={renderFooter()}
    >
      <View className='scroll-view-container'>
        {isObjectsValue(shoppingGuideData) && (
          <View className='shopping-guide__header'>
            {ti('edc703ce.a4919d', [shoppingGuideData.store_name, shoppingGuideData.name])}
          </View>
        )}

        <View className='cart-checkout__address'>
          {/* <CompDeliver
            ref={deliverRef}
            distributor_id={shop_id}
            address={address}
            deliveryTimeList={deliveryTimeList}
            onChange={handleSwitchExpress}
            onEidtZiti={handleEditZitiClick}
          /> */}
          <SpDeliver
            ref={deliverRef}
            distributor_id={shop_id}
            address={address}
            deliveryTimeList={deliveryTimeList}
            onChange={handleSwitchExpress}
            onEidtZiti={handleEditZitiClick}
          />
        </View>

        {/* 街道、社区信息填写 */}
        {openStreet && (
          <View className='cart-checkout__stree'>
            <SpCell isLink title={$t('edc703ce.6e548b')}>
              <Picker
                mode='multiSelector'
                onChange={bindMultiPickerChange}
                onColumnChange={bindMultiPickerColumnChange}
                value={multiIndex}
                range={multiValue}
              >
                <View className='picker-value'>{streetCommunityTxt || $t('edc703ce.708c9d')}</View>
              </Picker>
            </SpCell>
            <View className='cart-checkout__stree-desc'>
              <Text className='required'>*</Text>
              {$t('edc703ce.555eaa')}
            </View>
          </View>
        )}

        {openBuilding && (
          <View className='cart-checkout__building'>
            <SpCell border title={$t('edc703ce.372624')}>
              <AtInput
                name='buildingNumber'
                placeholder={$t('edc703ce.116ba7')}
                value={buildingNumber}
                onChange={onChangeBuildInput.bind(this, 'buildingNumber')}
              >
                {$t('edc703ce.ddc3a9')}
              </AtInput>
            </SpCell>

            <SpCell border title={$t('edc703ce.be5014')}>
              <AtInput
                name='houseNumber'
                placeholder={$t('edc703ce.e56a75')}
                value={houseNumber}
                onChange={onChangeBuildInput.bind(this, 'houseNumber')}
              >
                {$t('edc703ce.ca2e65')}
              </AtInput>
            </SpCell>
          </View>
        )}

        {salespersonInfo?.user_id && (
          <View className='shopping'>
            <View className='shopping_guide'>{$t('71426282.a3716d')}</View>
            <View className='shopping_guides'>
              <Text>{salespersonInfo?.name}</Text>
              <Text>{salespersonInfo?.mobile}</Text>
            </View>
          </View>
        )}

        {renderGoodsComp()}

        {!presaleCheckout?.isPresaleCheckout && recommendList?.length > 0 && (
          <SpRecommend
            className='recommend-block'
            info={recommendList}
            layout='scroll'
            showAdd
            onAdd={handleRecommendAdd}
          />
        )}

        <View className='cart-checkout__section'>
          {type !== 'limited_time_sale' &&
            type !== 'group' &&
            type !== 'seckill' &&
            !bargain_id && (
              <SpCell
                isLink
                className='cart-checkout__coupons'
                title={$t('250b375e.2f3635')}
                onClick={handleCouponsClick}
                value={couponText || $t('edc703ce.708c9d')}
              />
            )}
          {(VERSION_STANDARD || VERSION_B2C || (VERSION_PLATFORM && shop_id == 0)) &&
            pointInfo?.is_open_deduct_point && (
              <SpCell
                isLink
                className='cart-checkout__point'
                title={`${pointName}抵扣`}
                onClick={() => {
                  setState((draft) => {
                    draft.isPointOpenModal = true
                  })
                }}
                value={
                  <View className='invoice-title'>
                    {pointInfo.point_use > 0
                      ? ti('edc703ce.c47d8f', [pointInfo.real_use_point, pointName])
                      : ti('edc703ce.7f2392', [pointName])}
                  </View>
                }
              />
            )}
        </View>

        {totalInfo.invoice_status ? (
          <SpCell
            isLink
            title={$t('edc703ce.63dd82')}
            className='cart-checkout__invoice'
            onClick={handleInvoiceClick}
            value={
              <View className='invoice-title'>
                {invoiceTitle && (
                  <View
                    onClick={(e) => resetInvoice(e)}
                    className='iconfont icon-close invoice-close'
                  />
                )}
                {invoiceTitle || $t('edc703ce.c9744f')}
              </View>
            }
          />
        ) : null}

        {packInfo.is_open && (
          <SpCell
            isLink
            className='cart-checkout__pack'
            title={packInfo.packName}
            onClick={() => {
              setState((draft) => {
                draft.isPackageOpend = true
              })
            }}
            value={
              <View className='invoice-title'>
                {isNeedPackage ? $t('edc703ce.df16ff') : $t('edc703ce.8755a5')}
              </View>
            }
          />
        )}

        {!bargain_id && (
          <View className='checkout-card checkout-card--pay'>
            <View className='checkout-card__hd'>
              <Text className='checkout-card__title'>{$t('71426282.768294')}</Text>
            </View>
            <SpPayMethodList list={payList} value={payChannel} onChange={handlePayMethodChange} />
            {totalInfo.deduction && (
              <View className='checkout-pay-tip'>
                {ti('9c730348.c72db2', [totalInfo.point, pointName])}
                <SpPrice unit='cent' value={totalInfo.deduction} />
                {$t('9c730348.5e162f')}
                <SpPrice unit='cent' value={totalInfo.freight_fee} />
              </View>
            )}
          </View>
        )}

        <View className='checkout-card checkout-card--order'>
          <View className='checkout-card__hd'>
            <Text className='checkout-card__title'>{$t('250b375e.a6d10d')}</Text>
          </View>
          <View className='checkout-order-list'>
            <View className='checkout-order-row'>
              <Text className='checkout-order-row__label'>
                {$t('1f08f5b9.06612d')}
              </Text>
              <Text className='checkout-order-row__value'>{totalInfo.items_count}</Text>
            </View>
            <View className='checkout-order-row'>
              <Text className='checkout-order-row__label'>
                {$t('b1a8838b.5fd62d')}
              </Text>
              <SpPrice unit='cent' className='checkout-order-row__price' value={totalInfo.market_fee} />
            </View>
            <View className='checkout-order-row'>
              <Text className='checkout-order-row__label'>
                {$t('250b375e.252caa')}
              </Text>
              <SpPrice
                unit='cent'
                className='checkout-order-row__price'
                value={0 - totalInfo.promotion_discount}
              />
            </View>
            <View className='checkout-order-row'>
              <Text className='checkout-order-row__label'>
                {$t('250b375e.2f3635')}
              </Text>
              <SpPrice
                unit='cent'
                className='checkout-order-row__price'
                value={0 - totalInfo.coupon_discount}
              />
            </View>
            {(VERSION_STANDARD || VERSION_B2C || (VERSION_PLATFORM && shop_id == 0)) &&
              pointInfo.is_open_deduct_point &&
              !(presaleCheckout?.isPresaleCheckout && presaleCheckout?.payNode === 'tail') && (
                <View className='checkout-order-row'>
                  <Text className='checkout-order-row__label'>
                    {ti('edc703ce.74dcf4', [pointName])}
                  </Text>
                  <SpPrice
                    unit='cent'
                    className='checkout-order-row__price'
                    value={0 - totalInfo.point_fee}
                  />
                </View>
              )}
            <View className='checkout-order-row'>
              <Text className='checkout-order-row__label'>
                {$t('250b375e.9a935b')}
              </Text>
              <SpPrice
                unit='cent'
                className='checkout-order-row__price'
                value={totalInfo.total_freight_fee}
              />
            </View>
            <View className='checkout-order-row checkout-order-row--total'>
              <Text className='checkout-order-row__label'>
                {$t('7187dbd0.450efd')}
              </Text>
              <SpPrice unit='cent' className='checkout-order-row__price' value={orderTotalCents} />
            </View>
          </View>
        </View>

        {presaleCheckout?.isPresaleCheckout && presaleCheckout?.ruleContent ? (
          <View className='cart-checkout__presale-rule'>
            <Text className='cart-checkout__presale-rule-text'>{presaleCheckout.ruleContent}</Text>
          </View>
        ) : null}

        {!totalInfo?.prescription_status == 0 && (
          <View className='cart-checkout__title'>{$t('71426282.417975')}</View>
        )}
      </View>
      <CompPointUse
        isOpened={
          isPointOpenModal &&
          !(presaleCheckout?.isPresaleCheckout && presaleCheckout?.payNode === 'tail')
        }
        info={pointInfo}
        pointPayFirst={pointPayFirst}
        onClose={() => {
          setState((draft) => {
            draft.isPointOpenModal = false
          })
        }}
        onChange={handlePointUseChange}
      />

      <CompSelectPackage
        isOpened={isPackageOpend}
        value={isNeedPackage}
        info={packInfo}
        onClose={() => {
          setState((draft) => {
            draft.isPackageOpend = false
          })
        }}
        onChange={(value) => {
          setState((draft) => {
            draft.isNeedPackage = value
          })
        }}
      />

      <SpSkuSelect
        open={skuPanelOpen}
        type='checkoutAdd'
        info={skuInfo}
        onClose={() => {
          setState((draft) => {
            draft.skuPanelOpen = false
            draft.skuInfo = null
          })
        }}
        onConfirm={handleCheckoutAddConfirm}
      />
    </SpPage>
  )
}

CartCheckout.options = {
  addGlobalClass: true
}
export default CartCheckout
