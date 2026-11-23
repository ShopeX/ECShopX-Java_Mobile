/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useContext, useEffect, useRef, useState } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { SpImage, SpPoint, SpPrice, SpVipLabel, SpLogin } from '@/components'
import { fetchUserFavs, addUserFav, deleteUserFav } from '@/store/slices/user'
import { useLogin } from '@/hooks'
import qs from 'qs'
import S from '@/spx'

import {
  classNames,
  showToast,
  VERSION_PLATFORM,
  VERSION_IN_PURCHASE,
  isWeixin,
  collectLimitedBuyTagTexts,
  getPresaleTagI18nKey,
  isPresaleGoodsForPriceDisplay
} from '@/utils'
import { PROMOTION_TAG } from '@/consts'
import { $t } from '@/i18n'
import { isPurchasePrepaidPoint } from '@/subpages/purchase/utils/purchase-mode'
import { WgtsContext } from '@/pages/home/wgts/wgts-context'

import './index.scss'

const PROMOTION_TAG_KEY = {
  single_group: '2bb1a4ab.f47464',
  full_minus: '2bb1a4ab.94b1fd',
  full_discount: '2bb1a4ab.1c120b',
  full_gift: '2bb1a4ab.8e2405',
  normal: '2bb1a4ab.55c758',
  limited_time_sale: '2bb1a4ab.a0aaca',
  plus_price_buy: '2bb1a4ab.54e654',
  member_preference: '2bb1a4ab.ef977e'
}

const $instance = Taro.getCurrentInstance()

function SpGoodsItem(props) {
  const dispatch = useDispatch()
  const { favs = [] } = useSelector((state) => state.user)
  const { priceSetting } = useSelector((state) => state.sys)
  const {
    priceDisplayConfig = {},
    purchase_share_info = {},
    curEnterpriseId,
    curDistributorId,
    curActivityInfo = {}
  } = useSelector((state) => state.purchase)
  const [isPurchase, setIsPurchase] = useState(!!props.isPurchase)
  const { item_page } = priceSetting
  const loadingRef = useRef(false)
  const {
    market_price: enMarketPrice,
    member_price: enMemberPrice,
    svip_price: enSvipPrice
  } = item_page
  useEffect(() => {
    getIsPurchase()
  }, [props.isPurchase])
  useDidShow(() => {
    loadingRef.current = false
    getIsPurchase()
  })
  const getIsPurchase = () => {
    if (loadingRef.current) return
    loadingRef.current = true
    let purchase = !!props.isPurchase || VERSION_IN_PURCHASE
    const pageRoute = $instance?.page?.route
    const pagePath = $instance?.page?.path
    if (!purchase && (pageRoute || pagePath)) {
      if (isWeixin) {
        purchase = (pageRoute || '').includes('subpages/purchase')
      } else {
        purchase = (pagePath || '').includes('subpages/purchase')
      }
    }
    setIsPurchase(purchase)
  }

  const { items_page = {} } = priceDisplayConfig
  const { activity_price: enPurActivityPrice = true } = items_page
  const {
    onClick,
    onAddToCart,
    showFav,
    showAddCart,
    info = null,
    renderFooter,
    showPromotion,
    showPrice,
    hideStore,
    renderBrand,
    mode,
    goodsType,
    lazyLoad,
    imagePlaceholderHeight,
    pointMode = false
  } = props
  const wgtsCtx = useContext(WgtsContext)
  // 企业购装修 Provider 显式带 pointMode 时优先用 context（切换活动即时生效）；否则再看 props / Redux
  const effectivePointMode =
    wgtsCtx && Object.prototype.hasOwnProperty.call(wgtsCtx, 'pointMode')
      ? !!wgtsCtx.pointMode
      : Object.prototype.hasOwnProperty.call(props, 'pointMode')
      ? !!pointMode
      : isPurchase && isPurchasePrepaidPoint(curActivityInfo)
  const { isLogin } = useLogin()

  const handleFavClick = async (e) => {
    e.stopPropagation()
    const { itemId } = info
    const fav = favs.findIndex((item) => item.item_id == itemId) > -1
    if (!fav) {
      await dispatch(addUserFav(itemId))
    } else {
      await dispatch(deleteUserFav(itemId))
    }
    await dispatch(fetchUserFavs())
    console.log('fav', fav)
    if (S.getAuthToken()) {
      showToast(fav ? $t('21544271.b46077') : $t('21544271.151286'))
    }
  }

  const handleClick = () => {
    const { itemId, distributorId, card_id, code, user_card_id, point } = info
    if (onClick) {
      onClick()
      return
    }
    let query = { id: itemId }
    if (typeof distributorId != 'undefined') {
      query = {
        ...query,
        dtid: distributorId
      }
    } else if (isPurchase && curDistributorId) {
      query.dtid = curDistributorId
    }
    if (card_id) {
      query = {
        ...query,
        card_id,
        code,
        user_card_id
      }
    }

    // 企业购：进内购 PDP，并带上活动/企业，详情接口才能返回限购数量/金额
    if (isPurchase && !point && goodsType != 'point') {
      const activity_id = purchase_share_info?.activity_id
      const enterprise_id = purchase_share_info?.enterprise_id || curEnterpriseId
      if (activity_id) query.activity_id = activity_id
      if (enterprise_id) query.enterprise_id = enterprise_id
      Taro.navigateTo({
        url: `/subpages/purchase/espier-detail?${qs.stringify(query)}`
      })
      return
    }

    const url = `${
      !!point || goodsType == 'point'
        ? '/subpages/pointshop/espier-detail'
        : '/subpages/item/espier-detail'
    }?${qs.stringify(query)}`
    Taro.navigateTo({
      url
    })
  }

  if (!info) {
    return null
  }

  console.log(isPurchase, 'isPurchase', info.activityPrice, info, $instance)
  // console.log( "favs:", favs );
  const isFaved = favs.findIndex((item) => item.item_id == info.itemId) > -1
  // 会员价/VIP/SVIP 区块是否展示了更低的价格（与下方 more-price 的展示条件一致）。
  // 只有它真的展示出来时主价格才让位，否则主价格（活动价优先）必须展示，
  // 不能用 memberPrice === price 判断：有会员折扣时两者必然不等，价格会整块消失。
  const hideMemberTierPrice = isPresaleGoodsForPriceDisplay(info)
  const hasLowerMemberPrice =
    !hideMemberTierPrice &&
    !info.activityPrice &&
    isLogin &&
    !isPurchase &&
    ((info.memberPrice < info.price && enMemberPrice) ||
      (info.vipPrice > 0 &&
        info.vipPrice < info.memberPrice &&
        (!info.svipPrice || info.vipPrice > info.svipPrice) &&
        enSvipPrice) ||
      (info.svipPrice > 0 &&
        info.svipPrice < info.vipPrice &&
        info.svipPrice < info.memberPrice &&
        enSvipPrice))
  const isShowStore =
    !hideStore && VERSION_PLATFORM && info.distributor_info && !Array.isArray(info.distributor_info)
  if (!info) return null
  return (
    <View className={classNames('sp-goods-item')} onClick={handleClick.bind(this)}>
      <View className='goods-item__hd'>
        {/* imagePlaceholderHeight：图片没加载出来时先占个位置，避免整张卡塌成一条 */}
        <SpImage
          lazyLoad={lazyLoad}
          src={info.pic}
          mode={mode}
          placeholderHeight={imagePlaceholderHeight}
          placeholderColor={imagePlaceholderHeight ? '#f2f3f5' : 'transparent'}
        />
      </View>
      {renderBrand && <View className='goods-brand-wrap'>{renderBrand}</View>}
      <View className='goods-item__bd'>
        {/* 跨境商品 */}
        {info.type === '1' && (
          <View className='national-info'>
            <Image
              className='nationalFlag'
              src={info.origincountry_img_url}
              mode='aspectFill'
              lazyLoad={lazyLoad}
            />
            <Text className='nationalTitle'>{info.origincountry_name}</Text>
          </View>
        )}

        <View className='goods-info'>
          <View className='goods-title'>
            {info?.isPrescription == 1 && (
              <Text className='prescription-drug'>{$t('7d82f6d2.e8b7e1')}</Text>
            )}
            {info.itemName}
          </View>
          <View className='goods-desc'>{info.brief}</View>
        </View>

        {/* 促销活动标签（含商品限购 limited_buy） */}
        {showPromotion &&
          (() => {
            const presaleMode = info.presale?.tagType || info.presale?.presaleView?.mode
            const showPresaleTag = Boolean(info.presaleFlag)
            const limitedBuyTags = collectLimitedBuyTagTexts(info)
            const promotionItems = (info.promotion || []).filter((item) => {
              const type = item?.tag_type || item?.marketing_type
              return type !== 'limited_buy'
            })
            const hasPromo = showPresaleTag || limitedBuyTags.length > 0 || promotionItems.length > 0
            if (!hasPromo) return null
            return (
              <View className='promotions'>
                {showPresaleTag ? (
                  <Text className='promotion-tag promotion-tag--presale'>
                    {$t(getPresaleTagI18nKey(presaleMode || 'full'))}
                  </Text>
                ) : null}
                {limitedBuyTags.map((text, index) => (
                  <Text className='promotion-tag' key={`limited-buy-tag__${index}`}>
                    {text}
                  </Text>
                ))}
                {promotionItems.map((item, index) => {
                  const type = item.tag_type || item.marketing_type
                  return (
                    <Text className='promotion-tag' key={`promotion-tag__${index}`}>
                      {item.promotion_tag ||
                        item.tag_name ||
                        (PROMOTION_TAG_KEY[type]
                          ? $t(PROMOTION_TAG_KEY[type])
                          : PROMOTION_TAG()[type])}
                    </Text>
                  )
                })}
              </View>
            )
          })()}

        <View className='bd-block'>
          {/* 商品价格、积分 */}
          {info.point && info.point > 0 ? (
            <View className='goods-point'>
              <SpPoint value={info.point} />
              {info.price > 0 ? <Text style='margin: 0 4px;'>+</Text> : ''}
              {info.price > 0 ? (
                <SpPrice primary size={32} value={info.price} pointMode={effectivePointMode} />
              ) : (
                ''
              )}
            </View>
          ) : (
            ''
          )}

          {!info.point && showPrice && (
            <View className='goods-price'>
              {!hideMemberTierPrice && !info.activityPrice && isLogin && !isPurchase && (
                <View className='more-price'>
                  {info.memberPrice < info.price && enMemberPrice && (
                    <View className='vip-price'>
                      <SpPrice value={info.memberPrice} />
                      <SpVipLabel content={$t('d59e9e9d.8fdd6f')} type='member' />
                    </View>
                  )}

                  {info.vipPrice > 0 &&
                    isLogin &&
                    info.vipPrice < info.memberPrice &&
                    (!info.svipPrice || info.vipPrice > info.svipPrice) &&
                    enSvipPrice && (
                      <View className='vip-price'>
                        <SpPrice value={info.vipPrice} />
                        <SpVipLabel content='VIP' type='vip' />
                      </View>
                    )}

                  {info.svipPrice > 0 &&
                    isLogin &&
                    info.svipPrice < info.vipPrice &&
                    info.svipPrice < info.memberPrice &&
                    enSvipPrice && (
                      <View className='svip-price'>
                        <SpPrice value={info.svipPrice} />
                        <SpVipLabel content='SVIP' type='svip' />
                      </View>
                    )}
                </View>
              )}
              <View className='gd-price flex flex-align-center'>
                {isPurchase && (
                  <>
                    {info.activityPrice && enPurActivityPrice ? (
                      <View className='act-price-wrap'>
                        <SpPrice
                          value={info.activityPrice}
                          className='act-price'
                          pointMode={effectivePointMode}
                        />
                        <SpPrice
                          size={24}
                          value={info.price}
                          lineThrough
                          pointMode={effectivePointMode}
                        />
                      </View>
                    ) : (
                      enPurActivityPrice && (
                        <SpPrice size={36} value={info.price} pointMode={effectivePointMode} />
                      )
                    )}
                  </>
                )}
                {!isPurchase && !hasLowerMemberPrice && (
                  <SpPrice size={36} value={info.activityPrice || info.price}></SpPrice>
                )}
                {!hasLowerMemberPrice && info.marketPrice > 0 && enMarketPrice && (
                  <SpPrice
                    size={26}
                    className='mkt-price'
                    lineThrough
                    value={info.marketPrice}
                    pointMode={effectivePointMode}
                  ></SpPrice>
                )}
              </View>
            </View>
          )}

          <View className='bd-block-rg'>
            {/*showFav && !VERSION_IN_PURCHASE && (
              <View onClick={(e) => handleFavClick(e)}>
                <Text
                  className={classNames(
                    'iconfont',
                    isFaved ? 'icon-shoucanghover-01' : 'icon-shoucang-01'
                  )}
                />
              </View>
            )*/}

            {showAddCart && !info.presaleFlag ? (
              <View onClick={(e) => e.stopPropagation()}>
                <SpLogin onChange={() => onAddToCart(info)}>
                  <View className='add-cart-btn'>
                    <Text className='iconfont icon-gouwuche2' />
                  </View>
                </SpLogin>
              </View>
            ) : (
              ''
            )}

            {info.point && info.point > 0 ? (
              <View className='btn-exchange'>{$t('af2f86f4.774e17')}</View>
            ) : (
              ''
            )}
          </View>
        </View>

        {isShowStore && (
          <View
            className='goods__store'
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <SpImage
              src={info.distributor_info.distributor_info || 'shop_default_logo.png'}
              width={60}
              height={60}
            />
            <Text className='store-name'>{info.distributor_info.name}</Text>

            {/* <Text className='goods__store-entry'>
              进店<Text className='iconfont icon-arrowRight'></Text>
            </Text> */}
          </View>
        )}
      </View>

      <View className='goods-item__ft'>{renderFooter}</View>

      {/* {info.brand && (
        <View className='goods-item__ft'>
          <SpImage
            className='brand-logo'
            mode='aspectFill'
            src={info.brand}
            width={60}
            height={60}
          />
          <View className='brand-info'></View>
        </View>
      )} */}
    </View>
  )
}

SpGoodsItem.options = {
  addGlobalClass: true
}

SpGoodsItem.defaultProps = {
  onClick: null,
  showMarketPrice: true,
  showFav: false,
  showAddCart: false,
  showSku: false,
  noCurSymbol: false,
  info: null,
  isPointitem: false,
  renderFooter: null,
  showPromotion: true,
  showPrice: true,
  hideStore: false,
  renderBrand: null,
  mode: 'widthFix',
  goodsType: 'normal',
  lazyLoad: true,
  // 设计稿尺寸：>0 时图片加载完成前按该高度占位（PLP 这类等高卡片列表用）
  imagePlaceholderHeight: 0,
  onChange: () => {},
  onAddToCart: () => {},
  onStoreClick: () => {}
}

export default SpGoodsItem
