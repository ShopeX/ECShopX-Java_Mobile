/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef, useMemo } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import Taro, {
  getCurrentInstance,
  useShareAppMessage,
  useShareTimeline,
  useDidShow
} from '@tarojs/taro'
import { View, Text, Swiper, SwiperItem, Video, ScrollView, Image } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { AtFloatLayout, AtButton } from 'taro-ui'
import {
  SpPrice,
  SpCell,
  SpImage,
  SpLoading,
  SpRecommend,
  SpHtml,
  SpPage,
  SpSkuSelect,
  SpPoster,
  SpLogin,
  SpFloatMenuItem,
  SpChat,
  SpGoodsPrice,
  SpPrivacyModal
} from '@/components'
import api from '@/api'
import req from '@/api/req'
import {
  log,
  calcTimer,
  isArray,
  canvasExp,
  normalizeQuerys,
  isAlipay,
  isWeixin,
  isWeb,
  linkPage,
  pickBy,
  classNames,
  navigateTo,
  VERSION_PLATFORM,
  isAPP,
  showToast,
  getDistributorId,
  VERSION_STANDARD,
  buildSharePath,
  enrichGoodsDetailActivity,
  getLimitedBuyDetailLines,
  resolveProductPresaleView,
  buildPresaleBannerText
} from '@/utils'
import { selectProductSku } from '@/utils/sku-selection'
import { saveBrowseItem } from '@/utils/browseHistory'
import { fetchUserFavs, updateChooseAddress } from '@/store/slices/user'

import doc from '@/doc'
import entryLaunch from '@/utils/entryLaunch'
import qs from 'qs'
import S from '@/spx'
import { Tracker } from '@/service'
import { useNavigation, useLogin, useLocation, normalizeRecommendItems, resolveRecommendDistributorId } from '@/hooks'
import withPageWrapper from '@/hocs/withPageWrapper'
import { useTranslation, $t, ti, i18n } from '@/i18n'
import { ACTIVITY_LIST } from '@/consts'
import { SG_ROUTER_PARAMS, SG_GUIDE_PARAMS } from '@/consts/localstorage'
import FloatSalesperson from '@/subpages/store/comps/float-salesperson'
import {
  WgtFilm,
  WgtSlider,
  WgtWriting,
  WgtGoods,
  WgtHeading,
  WgtHeadline,
  WgtImgHotZone
} from '@/pages/home/wgts'
import CompActivityBar from './comps/comp-activitybar'
import CompStore from './comps/comp-store'
import CompPackageList from './comps/comp-packagelist'
import CompEvaluation from './comps/comp-evaluation'
import CompBuytoolbar from './comps/comp-buytoolbar'
import CompVipGuide from './comps/comp-vipguide'
import CompCouponList from './comps/comp-couponlist'
import CompPresalePanel from './comps/comp-presale-panel'
import CompShare from './comps/comp-share'
import CompPromation from './comps/comp-promation'
import CompGroup from './comps/comp-group'
import './espier-detail.scss'

const MSpSkuSelect = React.memo(SpSkuSelect)

/** 地址字段兼容 i18n key 串（历史数据可能存了 key） */
function resolveAddressPart(value) {
  if (value == null || value === '') return ''
  const text = String(value).trim()
  if (/^[0-9a-f]{8}\.[0-9a-f]{6}$/i.test(text)) return $t(text)
  return text
}

/** 「配送地址」一行展示：区域 + 详细地址 */
function formatDetailAddressLine(addr) {
  if (!addr || typeof addr !== 'object') return ''
  const { province, city, area, county, adrdetail } = addr
  const region = resolveAddressPart(county || city || province || area || '')
  const detail = resolveAddressPart(adrdetail)
  return [region, detail].filter(Boolean).join(' ').trim()
}

const initialState = {
  id: null,
  type: null,
  dtid: null,
  info: null,
  curImgIdx: 0,
  play: false,
  isDefault: false,
  defaultMsg: '',
  promotionPackage: [], // 组合优惠
  mainGoods: {},
  makeUpGoods: [], // 组合商品
  packageOpen: false,
  skuPanelOpen: false,
  promotionOpen: false,
  promotionActivity: [],
  sharePanelOpen: false,
  posterModalOpen: false,
  skuText: '',
  // sku选择器类型
  selectType: 'picker',
  evaluationList: [],
  evaluationTotal: 0,
  // 多规格商品选中的规格
  curItem: null,
  recommendList: [],
  recommendSkuInfo: null,
  isParameter: false,
  imgHeightList: [], // 用于存储banner高度
  navigateMantle: false,
  defaultImageHeight: 520, // 默认图片高度，避免空白
  backTopScrollTop: 0,
  rawDetail: null
}

function EspierDetail(props) {
  useTranslation()
  const $instance = getCurrentInstance() || {}
  const pageRef = useRef()
  const scrollTopRef = useRef(0)

  const { userInfo, address } = useSelector((state) => state.user)
  const { colorPrimary } = useSelector((state) => state.sys)
  const dispatch = useDispatch()

  const [state, setState] = useImmer(initialState)
  const {
    info,
    play,
    isDefault,
    defaultMsg,
    evaluationList,
    evaluationTotal,
    curImgIdx,
    promotionPackage,
    packageOpen,
    skuPanelOpen,
    promotionOpen,
    promotionActivity,
    sharePanelOpen,
    posterModalOpen,
    mainGoods,
    makeUpGoods,
    skuText,
    selectType,
    id,
    type,
    dtid,
    curItem,
    recommendList,
    recommendSkuInfo,
    isParameter,
    imgHeightList,
    navigateMantle,
    defaultImageHeight,
    backTopScrollTop,
    rawDetail
  } = state

  // 路由里 dtid=undefined 会变成字符串 "undefined"，需视为无效
  const isEmptyDtid = (v) => v == null || v === '' || v === 'undefined' || v === 'null'
  // 详情相关请求优先用路由 dtid，否则回退当前会话店铺
  const resolveDistributorId = () => (isEmptyDtid(dtid) ? getDistributorId() : dtid)

  useEffect(() => {
    init()
    entryLaunch.postGuideUV()
    entryLaunch.postGuideTask()
  }, [])

  useEffect(() => {
    if (
      packageOpen ||
      skuPanelOpen ||
      sharePanelOpen ||
      posterModalOpen ||
      promotionOpen ||
      isParameter
    ) {
      pageRef.current.pageLock()
    } else {
      pageRef.current.pageUnLock()
    }
  }, [packageOpen, skuPanelOpen, sharePanelOpen, posterModalOpen, promotionOpen, isParameter])

  useEffect(() => {
    const { path } = $instance?.router
    if (id && path === '/subpages/item/espier-detail') {
      fetch()
    }
  }, [userInfo])

  useEffect(() => {
    if (id) {
      fetch()
      getPackageList()
      getEvaluationList()

      if (S.getAuthToken()) {
        // 导购浏览记录
        api.member.itemHistorySave(id)
      }
    }
  }, [id])

  useEffect(() => {
    let video
    if (isWeixin) {
      video = Taro.createVideoContext('goods-video')
    } else if (isWeb) {
      video = document.getElementById('goods-video')
    }

    if (!video) {
      return
    }

    if (play) {
      setTimeout(() => {
        console.log('video:', video)
        video.play()
      }, 200)
    } else {
      isWeixin ? video.stop() : video.pause()
    }
  }, [play])

  useEffect(() => {
    // 路由 dtid=undefined 会变成字符串 "undefined"，isEmptyDtid 会判为无效
    if (!isEmptyDtid(dtid)) {
      init(dtid)
      fetch()
    }
  }, [dtid])

  useShareAppMessage(async (res) => {
    return getAppShareInfo()
  })

  useShareTimeline(async (res) => {
    return getAppShareInfo()
  })

  const getAppShareInfo = () => {
    const { itemName, imgs } = info
    const query = {
      id,
      dtid: isEmptyDtid(dtid) ? getDistributorId() : dtid || ''
    }
    if (userInfo) {
      query['uid'] = userInfo.user_id
    }
    const path = buildSharePath('poster_espier_detail', query)
    log.debug(`share path: ${path}`)
    return {
      title: itemName,
      imageUrl: imgs.length > 0 ? imgs[0] : [],
      path
    }
  }

  const init = async (newDtid) => {
    const routerParams = await entryLaunch.getRouteParams()
    const { type, id, dtid: routerDtid } = routerParams
    const rawDtid = newDtid ?? routerDtid
    const dtid = isEmptyDtid(rawDtid) ? null : rawDtid
    setState((draft) => {
      draft.id = id
      draft.type = type
      draft.dtid = dtid
    })
    if (S.getAuthToken() && !isEmptyDtid(dtid)) {
      await dispatch(fetchUserFavs({ distributor_id: dtid }))
    }
  }

  const fetch = async () => {
    let data
    let itemDetail = null
    if (type == 'pointitem') {
    } else {
      try {
        itemDetail = await api.item.detail(id, {
          showError: false,
          distributor_id: resolveDistributorId()
        })
        console.log('🚀🚀🚀 ~ fetch ~ itemDetail:', itemDetail)
        data = enrichGoodsDetailActivity(
          pickBy(itemDetail, doc.goods.ESPIER_DETAIL_GOODS_INFO),
          itemDetail
        )

        // if (data.approveStatus == 'instock') {
        //   setState((draft) => {
        //     draft.isDefault = true
        //     draft.defaultMsg = '商品已下架'
        //   })
        // }
      } catch (e) {
        setState((draft) => {
          draft.isDefault = true
          draft.defaultMsg = e.res.data.data.message
        })
        console.log(e.res)
      }
    }

    // 是否订阅到货通知
    const { user_id: subscribe = false } = await api.user.isSubscribeGoods(id, {
      distributor_id: resolveDistributorId()
    })
    // 是否已订阅预售预购通知
    const apiPresaleSubscribe = await fetchPresaleSubscribe(itemDetail)

    // setNavigationBarTitle(data.itemName)

    console.log(ACTIVITY_LIST()[data.activityType], data)
    const imgs = Array.isArray(data?.imgs) ? data.imgs : []
    const firstHeight = await getImageDisplayHeight(imgs[0])
    if (ACTIVITY_LIST()[data.activityType]) {
      Taro.setNavigationBarColor({
        frontColor: '#ffffff',
        backgroundColor: colorPrimary,
        animation: {
          duration: 400,
          timingFunc: 'easeIn'
        }
      })
    }
    setState((draft) => {
      const keepLocalPresaleSubscribe =
        !apiPresaleSubscribe &&
        draft.info?.presaleSubscribe &&
        String(draft.info?.itemId) === String(data?.itemId)
      const previousSku =
        String(draft.info?.itemId) === String(data?.itemId) &&
        String(draft.info?.distributorId) === String(data?.distributorId)
          ? draft.curItem
          : null
      draft.info = {
        ...data,
        subscribe,
        presaleSubscribe: apiPresaleSubscribe || keepLocalPresaleSubscribe
      }
      draft.curItem = selectProductSku(draft.info, previousSku)
      draft.skuText = draft.curItem?.specItem?.map((spec) => spec.specName).join(' ') || ''
      draft.rawDetail = itemDetail
      draft.play = data.video ? true : false // 辉绮需求
      draft.promotionActivity = data.promotionActivity
      // 首屏用第一张图的真实高度，避免先渲染默认高度再跳变
      draft.imgHeightList = new Array(imgs.length).fill(firstHeight)
    })

    // 进入详情页算一次浏览，写入本地浏览记录（最多 10 条）
    saveBrowseItem({
      ...data,
      distributorId: data.distributorId ?? dtid,
      presale: itemDetail?.presale,
      is_presale: itemDetail?.presale?.is_presale
    })

    if (imgs.length > 1) {
      getMultipleImageInfo(imgs)
        .then((heights) => {
          setState((draft) => {
            const current = draft.curImgIdx || 0
            if (draft.imgHeightList[current]) {
              heights[current] = draft.imgHeightList[current]
            }
            draft.imgHeightList = heights
          })
        })
        .catch((error) => {
          console.log('计算图片高度失败，使用默认高度:', error)
        })
    }

    if (isAPP() && userInfo) {
      try {
        Taro.SAPPShare.init({
          title: data.itemName,
          content: data.brief,
          pic: `${data.img}?time=${new Date().getTime()}`,
          link: `${process.env.APP_CUSTOM_SERVER}/subpages/item/espier-detail?id=${data.itemId}&dtid=${data.distributorId}&company_id=${data.companyId}`,
          path: `/subpages/item/espier-detail?company_id=${data.company_id}&id=${data.v}&dtid=${data.distributor_id}&uid=${userInfo.user_id}`,
          price: data.price,
          weibo: false,
          miniApp: true
        })
        log.debug('app share init success...')
      } catch (e) {
        console.error(e)
      }
    }

    getRecommendList(data)
  }
  /** 预售「订阅预购通知」是否已订阅（仅预售商品 + 已登录才查） */
  const fetchPresaleSubscribe = async (detail) => {
    if (!S.getAuthToken() || !detail) return false
    if (!resolveProductPresaleView(detail).isPresale) return false
    const itemId = detail.item_id ?? detail.goods_id ?? id
    if (!itemId) return false
    try {
      const res = await api.user.isSubscribePresale(itemId, { showError: false })
      const { user_id } = res || {}
      return Boolean(user_id)
    } catch (e) {
      log.debug('isSubscribePresale failed', e)
      return false
    }
  }

  const refreshPresaleSubscribeState = async () => {
    const detail = rawDetail
    if (!detail || !info) return
    const subscribed = await fetchPresaleSubscribe(detail)
    setState((draft) => {
      if (draft.info) draft.info.presaleSubscribe = subscribed
    })
  }

  const getWindowWidth = () => {
    try {
      const sys = Taro.getSystemInfoSync()
      if (sys && sys.windowWidth) return sys.windowWidth
    } catch (e) {
      console.log('获取系统信息失败，使用默认宽度:', e)
    }
    return defaultImageHeight
  }

  const getImageDisplayHeight = async (url) => {
    const windowWidth = getWindowWidth()
    if (!url) return Math.round(windowWidth)
    try {
      const imageInfo = await Taro.getImageInfo({ src: url })
      const imgWidth = Number(imageInfo?.width) || 0
      const imgHeight = Number(imageInfo?.height) || 0
      if (imgWidth > 0 && imgHeight > 0) {
        return Math.round((windowWidth * imgHeight) / imgWidth)
      }
    } catch (error) {
      console.log('获取图片信息失败:', url, error)
    }
    return Math.round(windowWidth)
  }

  const getMultipleImageInfo = (imageUrls = []) =>
    Promise.all(imageUrls.map((url) => getImageDisplayHeight(url)))

  const getRecommendList = async (goodsInfo) => {
    const mainId = Number(goodsInfo?.itemId || goodsInfo?.item_id || 0)
    if (!mainId) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    const distributor_id = resolveRecommendDistributorId(
      goodsInfo?.distributorId || goodsInfo?.distributor_id
    )
    if (distributor_id === null) {
      setState((draft) => {
        draft.recommendList = []
      })
      return
    }
    try {
      const body = {
        scene: 'detail',
        main_item_ids: [mainId],
        exclude_item_ids: [mainId],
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

  // 获取包裹
  const getPackageList = async () => {
    const { list } = await api.item.packageList({
      item_id: id,
      showError: false,
      distributor_id: resolveDistributorId()
    })
    setState((draft) => {
      draft.promotionPackage = list
    })
  }

  // 获取评论
  const getEvaluationList = async () => {
    const { list, total_count } = await api.item.evaluationList({
      page: 1,
      pageSize: 2,
      item_id: id
    })
    setState((draft) => {
      draft.evaluationList = list
      draft.evaluationTotal = total_count
    })
  }

  const handleClose = () => {
    setState((draft) => {
      draft.isParameter = !isParameter
    })
  }

  // 领券
  const handleReceiveCoupon = () => {
    const { itemId, distributorId } = info
    Taro.navigateTo({
      url: `/subpages/marketing/coupon-center?item_id=${itemId}&distributor_id=${distributorId}`
    })
  }

  const onChangeSwiper = async (e) => {
    await setState((draft) => {
      draft.curImgIdx = e.detail.current
    })
  }

  const onChangeToolBar = (key) => {
    setState((draft) => {
      draft.recommendSkuInfo = null
      draft.skuPanelOpen = true
      draft.selectType = key
    })
  }

  const handleRecommendAdd = async (goods) => {
    const itemId = goods?.itemId || goods?.item_id || goods?.raw?.item_id
    if (!itemId) return
    Taro.showLoading({ title: '' })
    try {
      const itemDetail = await api.item.detail(itemId, {
        showError: false,
        distributor_id: goods?.distributorId || goods?.distributor_id || resolveDistributorId()
      })
      setState((draft) => {
        draft.recommendSkuInfo = pickBy(itemDetail, doc.goods.GOODS_INFO)
        draft.selectType = 'addcart'
        draft.skuPanelOpen = true
      })
    } catch (e) {
      showToast(e?.message || $t('71426282.4d3179'))
    } finally {
      Taro.hideLoading()
    }
  }

  const syncNavigateMantle = (scrollTop = 0) => {
    const bannerHeight = imgHeightList[curImgIdx] || defaultImageHeight
    const nextNavigateMantle = scrollTop > bannerHeight
    setState((draft) => {
      draft.navigateMantle = nextNavigateMantle
    })
  }

  const handleGoodsScroll = (e) => {
    const detail = e?.detail || {}
    console.log('[espier-detail] handleGoodsScroll', detail)
    scrollTopRef.current = detail.scrollTop || 0
    pageRef.current?.handlePageScroll(detail)
    syncNavigateMantle(detail.scrollTop || 0)
  }

  useEffect(() => {
    syncNavigateMantle(scrollTopRef.current)
  }, [curImgIdx, imgHeightList])

  const setSwiperCss = (item) => {
    return {
      height: '100%',
      width: '100%',
      backgroundSize: 'cover',
      backgroundImage: `url(${item})`,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: 'center'
    }
  }

  let sessionFrom = {}
  if (info) {
    sessionFrom[$t('934ffec2.9897d8')] = info.itemName
    if (userInfo) {
      sessionFrom[$t('20b64b82.23eb0e')] = userInfo.username
    }
  }

  const goToCaseView = () => {
    Taro.navigateTo({
      url: `/subpages/case/view-case?design_works=${JSON.stringify(info.designWorks)}`
    })
  }

  // 其他资料下载：H5 新开；小程序下载后打开文档
  const handleDownloadMaterial = async (material) => {
    if (!material?.url) return
    if (isWeb) {
      window.open(material.url, '_blank')
      return
    }
    Taro.showLoading({ title: $t('ca46254d.2d455c'), mask: true })
    try {
      const { tempFilePath, statusCode } = await Taro.downloadFile({ url: material.url })
      Taro.hideLoading()
      if (statusCode !== 200 || !tempFilePath) {
        showToast($t('ca46254d.65e200'))
        return
      }
      await Taro.openDocument({
        filePath: tempFilePath,
        showMenu: true
      })
    } catch (e) {
      Taro.hideLoading()
      showToast(e?.errMsg || e?.message || $t('ca46254d.d94cb9'))
    }
  }

  const limitedBuyDetail = useMemo(
    () => getLimitedBuyDetailLines(info),
    [info?.activityType, info?.activityInfo]
  )

  const presaleView = useMemo(() => {
    if (!rawDetail) {
      return info?.presale?.presaleView || resolveProductPresaleView(null)
    }
    const view = resolveProductPresaleView(rawDetail)
    if (!view.isPresale) return view
    // 商详只展示定金：单规格 presale.presale_deposit_fee，多规格 spec_items.presale_deposit_fee
    let depositCents = 0
    if (info?.nospec) {
      depositCents = Number(rawDetail.presale?.presale_deposit_fee) || 0
    } else {
      const row =
        rawDetail.spec_items?.find((s) => String(s.item_id) === String(curItem?.itemId)) ||
        rawDetail.spec_items?.[0]
      depositCents = Number(row?.presale_deposit_fee) || 0
    }
    return {
      ...view,
      depositAmountCents: Math.max(0, depositCents)
    }
  }, [rawDetail, info?.nospec, curItem?.itemId, info])

  const showPresaleUi =
    presaleView?.isPresale && info && !ACTIVITY_LIST()[info.activityType]

  // 商详「配送地址」：默认取用户默认收货地址，点击可切换
  const deliveryAddressLine = formatDetailAddressLine(address)

  const handleChooseDeliveryAddress = () => {
    Taro.navigateTo({
      url: '/marketing/pages/member/address?isPicker=choose'
    })
  }

  const loadDefaultAddressIfNeeded = async () => {
    if (!S.getAuthToken()) return
    if (address && formatDetailAddressLine(address)) return
    try {
      const { list } = await api.member.addressList()
      const defaultAddress = list?.find((item) => item.is_def > 0) || list?.[0]
      if (defaultAddress) {
        dispatch(updateChooseAddress(defaultAddress))
      }
    } catch (e) {
      log.debug('load default address failed', e)
    }
  }

  useEffect(() => {
    if (!info) return undefined
    loadDefaultAddressIfNeeded()
  }, [Boolean(info)])

  useDidShow(() => {
    if (!info) return
    loadDefaultAddressIfNeeded()
    if (S.getAuthToken()) {
      refreshPresaleSubscribeState()
    }
  })

  return (
    <SpPage
      className='page-item-espierdetail'
      scrollToTopBtn
      isDefault={isDefault}
      defaultMsg={defaultMsg}
      navigateBackgroundColor='#fff'
      navigateMantle={navigateMantle}
      immersive
      title={navigateMantle ? info?.itemName : ' '}
      ref={pageRef}
      loading={!info}
      // 商详底栏 160rpx，不传会按默认 124 裁掉按钮
      footerHeight={160}
      onClickBackToTop={() => {
        setState((draft) => {
          draft.backTopScrollTop = state.backTopScrollTop == 0 ? -1 : 0
        })
      }}
      renderFloat={
        info && (
          <View className='page-item-espierdetail__float-container'>
            <SpFloatMenuItem
              onClick={() => {
                Taro.navigateTo({ url: '/subpages/member/index' })
              }}
            >
              <Text className='iconfont icon-huiyuanzhongxin'></Text>
            </SpFloatMenuItem>
            <SpChat sessionFrom={JSON.stringify(sessionFrom)}>
              <SpFloatMenuItem>
                <Text className='iconfont icon-headphones'></Text>
              </SpFloatMenuItem>
            </SpChat>
            <FloatSalesperson />
          </View>
        )
      }
      renderFooter={
        info && (
          <CompBuytoolbar
            info={info}
            selectedSku={curItem}
            presaleView={presaleView}
            distributorId={resolveDistributorId()}
            onChange={onChangeToolBar}
            onSubscribe={async (key) => {
              if (key === 'presale_subscribe') {
                // 订阅接口已成功：先乐观更新按钮，避免 is_subscribe 未及时返回又把态打回
                setState((draft) => {
                  if (draft.info) draft.info.presaleSubscribe = true
                })
                const subscribed = await fetchPresaleSubscribe(rawDetail || info)
                if (subscribed) {
                  setState((draft) => {
                    if (draft.info) draft.info.presaleSubscribe = true
                  })
                }
                return
              }
              if (key === 'presale_unsubscribe') {
                setState((draft) => {
                  if (draft.info) draft.info.presaleSubscribe = false
                })
                await refreshPresaleSubscribeState()
                return
              }
              fetch()
            }}
          />
        )
      }
    >
      <View className='page-item-espierdetail__header-bg'></View>
      <ScrollView
        scrollY
        className='page-item-espierdetail-goods-contents'
        style='height: 100vh;'
        onScroll={handleGoodsScroll}
      >
        {info && (
          <View className='goods-contents'>
            <View className='goods-pic-container'>
              <Swiper
                className='goods-swiper'
                // current={curImgIdx}
                onChange={onChangeSwiper}
                style={{ height: (imgHeightList[curImgIdx] || defaultImageHeight) + 'px' }}
              >
                {info?.imgs?.map((img, idx) => (
                  <SwiperItem key={`swiperitem__${idx}`}>
                    <View style={setSwiperCss(img)}>
                      <Image mode='scaleToFill' src={img} className='swiperitem__img' />
                    </View>
                  </SwiperItem>
                ))}
              </Swiper>

              {info?.imgs?.length > 1 && (
                <View className='swiper-pagegation'>{`${curImgIdx + 1}/${info.imgs.length}`}</View>
              )}

              {info.video && play && (
                <View className='video-container'>
                  <Video
                    direction={90}
                    id='goods-video'
                    className='item-video'
                    src={info.video}
                    showCenterPlayBtn={false}
                  />
                </View>
              )}

              {info.video && (
                <View
                  className={classNames('btn-video', {
                    playing: play
                  })}
                  onClick={() => {
                    setState((draft) => {
                      play ? (draft.play = false) : (draft.play = true)
                    })
                  }}
                >
                  {!play && (
                    <SpImage className='play-icon' src='play2.png' width={50} height={50} />
                  )}
                  {play ? $t('a8427e1f.85f859') : $t('a8427e1f.c27cf5')}
                </View>
              )}
            </View>

            {showPresaleUi ? (
              <View className='goods-presale-banner'>
                <Text className='goods-presale-banner__text'>
                  {buildPresaleBannerText(presaleView, $t, ti, i18n.language)}
                </Text>
              </View>
            ) : null}

            {/* 拼团、秒杀、限时特惠显示活动价 */}
            {ACTIVITY_LIST()[info.activityType] && (
              <CompActivityBar
                info={{
                  ...info.activityInfo,
                  priceObj: curItem ? curItem : info
                }}
                type={info.activityType}
                onTimeUp={() => {
                  fetch()
                }}
              >
                <SpGoodsPrice info={curItem ? curItem : info} />
              </CompActivityBar>
            )}

            <View className='goods-info'>
              <View className='goods-info-title'>
                {/* 拼团、秒杀、限时特惠不显示 */}
                {!ACTIVITY_LIST()[info.activityType] && (
                  <View className='goods-presale-price-wrap'>
                    <SpGoodsPrice
                      info={curItem ? curItem : info}
                      presaleLayout
                      suppressMemberTierPrice={showPresaleUi}
                    />
                    {showPresaleUi &&
                    presaleView.mode === 'deposit' &&
                    presaleView.depositAmountCents > 0 ? (
                      <View className='goods-presale-deposit-row'>
                        <Text className='goods-presale-deposit-row__label'>
                          {$t('c10653e1.a00113')}
                        </Text>
                        <SpPrice
                          unit='cent'
                          value={presaleView.depositAmountCents}
                          size={28}
                          weight={500}
                          color='#333333'
                        />
                      </View>
                    ) : null}
                  </View>
                )}
                {info.designWorks && info.designWorks.length > 0 && (
                  <View className='goods-info-case' onClick={goToCaseView}>
                    {$t('ca46254d.08a4a0')}
                  </View>
                )}
                {(isWeixin || isAPP()) && (
                  <View className='btn-share-wrap'>
                    <View
                      onClick={async () => {
                        if (isAPP()) {
                          Taro.SAPPShare.open()
                        } else {
                          setState((draft) => {
                            draft.sharePanelOpen = true
                          })
                        }
                      }}
                    >
                      <View className='btn-share'>
                        <Text className='iconfont icon-a-fenxiang2'></Text>
                      </View>
                    </View>
                  </View>
                )}
              </View>

              {!!limitedBuyDetail.ruleText && (
                <View className='goods-purchase-limits'>
                  <Text className='goods-purchase-limits__rule'>{limitedBuyDetail.ruleText}</Text>
                </View>
              )}

              <CompVipGuide
                info={{
                  ...info.vipgradeGuideTitle,
                  memberPrice: info.memberPrice
                }}
              />

              <View className='goods-name-wrap'>
                <View className='goods-name'>
                  <View className='goods-name__title-row'>
                    <Text className='title'>{info.itemName}</Text>
                  </View>
                  {info.brief ? <View className='brief'>{info.brief}</View> : null}
                </View>
              </View>
              <View className='item-bn-sales'>
                {info.salesSetting && (
                  <View className='item-sales'>{ti('a8427e1f.47df99', [info.sales || 0])}</View>
                )}
                {info.store_setting && (
                  <View className='kc'>
                    {ti('a8427e1f.e203b0', [curItem ? curItem.store : info.store])}
                  </View>
                )}
              </View>

              <CompCouponList
                info={
                  info.couponList.list.length > 3
                    ? info.couponList.list.slice(0, 3)
                    : info.couponList.list
                }
                onClick={handleReceiveCoupon}
              />


              {info.isMedicine == 1 && info?.medicineData?.is_prescription == 1 && (
                <View className='item-pre'>
                  <View className='item-pre-title'>
                    <Text className='medicine'>{$t('7d82f6d2.e8b7e1')}</Text>
                    <Text>{$t('3fe32003.40410d')}</Text>
                  </View>
                  <View className='item-pre-content'>
                    <View className='title'>{$t('88396cb9.2d4b03')}</View>
                    <View className='content'>
                      {/* <Text>功能主治：</Text> */}
                      {/* <Text className='content-title'>根据法规要求，请咨询药师了解处方药详细信息</Text> */}
                      <Text className='content-title'>{info?.medicineData?.use_tip}</Text>
                    </View>
                  </View>
                </View>
              )}
            </View>

            {/* 组合优惠 / 优惠活动：独立白卡，和规格卡同一套行样式 */}
            {(promotionPackage.length > 0 || promotionActivity.length > 0) && (
              <View className='goods-info-sku goods-info-promo'>
                {promotionPackage.length > 0 && (
                  <SpCell
                    className='goods-info-sku__cell goods-info-promo__cell'
                    title={$t('6c0659eb.f4fb0d')}
                    isLink
                    onClick={() => {
                      Taro.navigateTo({
                        url: `/subpages/marketing/package-list?id=${info.itemId}&distributor_id=${info.distributorId}`
                      })
                    }}
                  >
                    <Text className='goods-info-sku__value'>
                      {ti('6578cf7b.0fe3d0', [promotionPackage.length])}
                    </Text>
                  </SpCell>
                )}
                {promotionActivity.length > 0 && (
                  <SpCell
                    className='goods-info-sku__cell goods-info-promo__cell'
                    title={$t('dc155244.cd5666')}
                    isLink
                    onClick={() => {
                      setState((draft) => {
                        draft.promotionOpen = true
                      })
                    }}
                  >
                    {promotionActivity.map((item, index) => (
                      <View className='promotion-tag' key={`promotion-tag__${index}`}>
                        {item.promotionTag}
                      </View>
                    ))}
                  </SpCell>
                )}
              </View>
            )}

            {/* 规格 + 配送地址卡片（Figma 48:1925） */}
            <View className='goods-info-sku'>
              {!info.nospec ? (
                <SpLogin
                  onChange={() => {
                    setState((draft) => {
                      draft.skuPanelOpen = true
                      draft.selectType = 'picker'
                    })
                  }}
                >
                  <SpCell className='goods-info-sku__cell' title={$t('ca46254d.af7660')} isLink>
                    <Text className='goods-info-sku__value'>
                      {skuText || $t('ca46254d.708c9d')}
                    </Text>
                  </SpCell>
                </SpLogin>
              ) : null}
              <SpLogin onChange={handleChooseDeliveryAddress}>
                <SpCell
                  className='goods-info-sku__cell goods-info-sku__cell--address'
                  title={$t('ca46254d.dd5bc1')}
                  isLink
                >
                  <View className='goods-info-sku__address'>
                    {deliveryAddressLine || $t('ca46254d.708c9d')}
                  </View>
                </SpCell>
              </SpLogin>
            </View>

            <CompGroup info={info} />

            {showPresaleUi ? (
              <View className='goods-presale-section'>
                <CompPresalePanel view={presaleView} />
              </View>
            ) : null}

            {/* {info.itemParams.length > 0 && <View className='goods-params'>
            <View className='params-hd'>商品参数</View>
            <View className='params-bd'>
              {info.itemParams.map((item, index) => (
                <View className='params-item' key={`params-item__${index}`}>
                  <View className='params-label'>{`${item.attribute_name}：`}</View>
                  <View className='params-value'>{item.attribute_value_name}</View>
                </View>
              ))}
            </View>
          </View>} */}

            {info.itemParams.length > 0 && (
              <View className='goods-params-flat'>
                <View className='parameter'>{$t('ca46254d.3d0a2d')}</View>
                <View className='parameter-content'>
                  {info.itemParams.map((item, index) => {
                    return (
                      <View className='parameter-item'>
                        <View className='attribute'>{item.attribute_value_name}</View>
                        <View className='configuration'>{item.attribute_name}</View>
                      </View>
                    )
                  })}
                </View>
                <Text className='iconfont icon-arrowRight' onClick={handleClose} />
              </View>
            )}

            {/* 其他资料：评价上方独立模块，无数据不展示 */}
            {Array.isArray(info.otherProductMaterials) &&
              info.otherProductMaterials.length > 0 && (
                <View className='goods-materials'>
                  <View className='goods-materials__hd'>
                    <Text className='goods-materials__title'>{$t('ca46254d.3aa1fb')}</Text>
                  </View>
                  <View className='goods-materials__bd'>
                    {info.otherProductMaterials.map((item, index) => (
                      <View
                        key={`${item.url}-${index}`}
                        className='goods-materials__item'
                        onClick={() => handleDownloadMaterial(item)}
                      >
                        <Text className='goods-materials__name'>
                          {item.name || $t('ca46254d.962bc4')}
                        </Text>
                        <Text className='goods-materials__action'>{$t('ca46254d.f26ef9')}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

            {/* 商品评价 */}
            <CompEvaluation
              list={evaluationList}
              allNum={evaluationTotal}
              itemId={info.itemId}
            ></CompEvaluation>

            {/* 为你推荐：评价下方（Figma 3:195） */}
            <SpRecommend
              className='goods-recommend'
              info={recommendList}
              columns={3}
              showAdd
              onAdd={handleRecommendAdd}
            />

            {/* 店铺 */}
            {VERSION_PLATFORM && <CompStore info={info.distributorInfo} />}

            <View className='goods-desc'>
              <View className='desc-hd'>
                <Text className='desc-title'>{$t('a8427e1f.002e0a')}</Text>
              </View>
              {isArray(info.intro) ? (
                <View>
                  {info.intro.map((item, idx) => (
                    <View className='wgt-wrap' key={`wgt-wrap__${idx}`}>
                      {item.name === 'film' && <WgtFilm info={item} />}
                      {item.name === 'slider' && <WgtSlider info={item} />}
                      {item.name === 'writing' && <WgtWriting info={item} />}
                      {/* {item.name === 'heading' && <WgtHeading info={item} />} */}
                      {item.name === 'headline' && <WgtHeadline info={item} />}
                      {item.name === 'goods' && <WgtGoods info={item} />}
                      {item.name === 'imgHotzone' && <WgtImgHotZone info={item} />}
                    </View>
                  ))}
                </View>
              ) : (
                <SpHtml content={info.intro || ''} />
              )}
            </View>
          </View>
        )}
      </ScrollView>
      {/* 组合优惠 */}
      <CompPackageList
        open={packageOpen}
        onClose={() => {
          setState((draft) => {
            draft.packageOpen = false
          })
        }}
        info={{
          mainGoods,
          makeUpGoods
        }}
      />

      {/* 促销优惠活动 */}
      <CompPromation
        open={promotionOpen}
        info={promotionActivity}
        onClose={() => {
          setState((draft) => {
            draft.promotionOpen = false
          })
        }}
      />

      {/* Sku选择器 */}
      <MSpSkuSelect
        open={skuPanelOpen}
        type={selectType}
        info={recommendSkuInfo || info}
        selectedSku={recommendSkuInfo ? null : curItem}
        onClose={() => {
          setState((draft) => {
            draft.skuPanelOpen = false
            draft.recommendSkuInfo = null
          })
        }}
        refreshs={false}
        onChange={(skuText, nextCurItem) => {
          if (recommendSkuInfo) return
          setState((draft) => {
            draft.skuText = skuText
            draft.curItem = nextCurItem
          })
        }}
        onSubscribe={() => {
          fetch()
        }}
      />

      {/* 分享 */}
      <CompShare
        open={sharePanelOpen}
        onClose={() => {
          setState((draft) => {
            draft.sharePanelOpen = false
          })
        }}
        onCreatePoster={() => {
          setState((draft) => {
            draft.sharePanelOpen = false
            draft.posterModalOpen = true
          })
        }}
        onShareEdit={() => {
          const { itemId, companyId, distributorId } = info
          Taro.navigateTo({
            url: `/subpage/pages/editShare/index?id=${itemId}&dtid=${distributorId}&company_id=${companyId}`
          })
        }}
      />

      {/* 海报 */}
      {posterModalOpen && (
        <SpPoster
          info={info}
          type='goodsDetial'
          onClose={() => {
            setState((draft) => {
              draft.posterModalOpen = false
            })
          }}
        />
      )}

      <AtFloatLayout isOpened={isParameter} title={$t('a8427e1f.8686bb')} onClose={handleClose}>
        <View className='product-parameter'>
          <View className='product-parameter-all'>
            {info?.itemParams?.map((item, index) => {
              return (
                <View className='product-parameter-item' key={`product-parameter-item__${index}`}>
                  <Text className='title'>{item.attribute_name}</Text>
                  <Text className='content'>{item.attribute_value_name}</Text>
                </View>
              )
            })}
          </View>
          <AtButton type='primary' circle onClick={handleClose}>
            {$t('61e2d21a.e83a25')}
          </AtButton>
        </View>
      </AtFloatLayout>
    </SpPage>
  )
}

export default withPageWrapper(EspierDetail)
