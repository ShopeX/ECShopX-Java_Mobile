/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React from 'react'
import { useSelector } from 'react-redux'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { SpPrice, SpPoint, SpVipLabel } from '@/components'
import { classNames, isPresaleGoodsForPriceDisplay } from '@/utils'
import { useLogin } from '@/hooks'
import { $t } from '@/i18n'
import './index.scss'

function SpGoodsPrice(props) {
  const {
    info,
    isPurchase = false,
    pointMode = false,
    presaleLayout = false,
    suppressMemberTierPrice = false
  } = props
  const { priceSetting } = useSelector((state) => state.sys)
  const { cart_page, item_page, order_page } = priceSetting
  const {
    market_price: enMarketPrice,
    member_price: enMemberPrice,
    svip_price: enSvipPrice
  } = item_page
  const { priceDisplayConfig = {} } = useSelector((state) => state.purchase)
  const { isLogin } = useLogin()
  const { items_page = {} } = priceDisplayConfig
  const { activity_price: enPurActivityPrice = true, sale_price: enPurSalePrice } = items_page

  if (!info) {
    return null
  }
  const { price, memberPrice, marketPrice, activityPrice, vipPrice, svipPrice, isPoint, point } =
    info
  // activity_price 为 null 时映射成 0，不能当有效活动价
  const hasActivityPrice = !isNaN(activityPrice) && Number(activityPrice) > 0

  const hideMemberTierPrice =
    suppressMemberTierPrice || isPresaleGoodsForPriceDisplay(info)

  // 会员价 / VIP / SVIP 行（预售商品不展示）
  const memberPrices = []
  if (isLogin && !hideMemberTierPrice) {
    if (enMemberPrice && memberPrice < price) {
      memberPrices.push({ key: 'member', label: $t('d59e9e9d.8fdd6f'), type: 'member', value: memberPrice })
    }
    if (enSvipPrice && vipPrice > 0 && vipPrice < memberPrice && (!svipPrice || vipPrice > svipPrice)) {
      memberPrices.push({ key: 'vip', label: 'VIP', type: 'vip', value: vipPrice })
    }
    if (enSvipPrice && svipPrice > 0 && svipPrice < vipPrice && svipPrice < memberPrice) {
      memberPrices.push({ key: 'svip', label: 'SVIP', type: 'svip', value: svipPrice })
    }
  }

  if (presaleLayout && !hasActivityPrice && !isPoint) {
    return (
      <View className={classNames('sp-goods-price', 'sp-goods-price--presale')}>
        <View className='goods-price goods-price--presale'>
          <SpPrice
            size={44}
            weight={500}
            color='#333333'
            className='sale-price'
            value={price}
            pointMode={pointMode}
          />
          {marketPrice > 0 && enMarketPrice && (
            <SpPrice
              className='mkt-price'
              lineThrough
              size={28}
              color='#99a1af'
              value={marketPrice}
              pointMode={pointMode}
            />
          )}
        </View>
        {memberPrices.map((item) => (
          <View className='member-price-row' key={item.key}>
            <SpVipLabel content={item.label} type={item.type} />
            <SpPrice size={28} value={item.value} pointMode={pointMode} />
          </View>
        ))}
      </View>
    )
  }

  return (
    <View className={classNames('sp-goods-price')}>
      {hasActivityPrice && (
        <View className='activity'>
          {/* 内购 && !enPurActivityPrice 不展示,其他情况都展示 */}
          {!(isPurchase && !enPurActivityPrice) ? (
            <View className='activity-wrap'>
              <SpPrice className='activity-price' value={activityPrice} pointMode={pointMode} />
              {/* <Text className='activity-label'>¥{activityPrice.toFixed(2)}</Text> */}
              <SpPrice size={24} lineThrough noSymbol value={price} pointMode={pointMode} />

              {/* <SpPrice size={36} className='activity-price' value={activityPrice} /> */}
            </View>
          ) : (
            <SpPrice size={30} className='sale-price' value={price} pointMode={pointMode} />
          )}
        </View>
      )}
      {!hasActivityPrice && (
        <View>
          <View className='goods-price'>
            {!hideMemberTierPrice && info.memberPrice < info.price && enMemberPrice && isLogin && (
              <View className='vip-price'>
                <SpVipLabel content={$t('d59e9e9d.8fdd6f')} type='member' />
                <SpPrice
                  size={42}
                  className='sale-price'
                  value={info.memberPrice}
                  pointMode={pointMode}
                />
              </View>
            )}

            {!hideMemberTierPrice &&
              info.vipPrice > 0 &&
              isLogin &&
              info.vipPrice < info.memberPrice &&
              (!info.svipPrice || info.vipPrice > info.svipPrice) &&
              enSvipPrice && (
                <View className='vip-price'>
                  <SpVipLabel content='VIP' type='vip' />
                  <SpPrice
                    size={42}
                    className='sale-price'
                    value={info.vipPrice}
                    pointMode={pointMode}
                  />
                </View>
              )}

            {!hideMemberTierPrice &&
              info.svipPrice > 0 &&
              isLogin &&
              info.svipPrice < info.vipPrice &&
              info.svipPrice < info.memberPrice &&
              enSvipPrice && (
                <View className='svip-price'>
                  <SpVipLabel content='SVIP' type='svip' />
                  <SpPrice
                    size={42}
                    className='sale-price'
                    value={info.svipPrice}
                    pointMode={pointMode}
                  />
                </View>
              )}
            {isPoint && price == 0 && <SpPoint className='sale-point' value={point} />}
            {isPoint && price > 0 && (
              <View className='point-plus-price-wrap'>
                <SpPoint className='sale-point' value={point} />
                <Text className='point-plus-price'>+</Text>
                <SpPrice size={42} className='sale-price' value={price} pointMode={pointMode} />
              </View>
            )}
            {!isPoint &&
              (hideMemberTierPrice ||
              info.memberPrice === info.price ||
              info.vipPrice === info.price ||
              info.svipPrice === info.price ||
              !enMemberPrice ||
              !isLogin ? (
                <SpPrice size={42} className='sale-price' value={price} pointMode={pointMode} />
              ) : (
                <View className='retail-price'>
                  <SpVipLabel content={$t('7a2ad506.386877')} type='svip' />
                  <SpPrice value={price} pointMode={pointMode} />
                </View>
              ))}

            {(hideMemberTierPrice ||
              info.memberPrice === info.price ||
              info.vipPrice === info.price ||
              info.svipPrice === info.price) &&
              marketPrice > 0 &&
              enMarketPrice && (
                <SpPrice
                  className='mkt-price'
                  lineThrough
                  value={marketPrice}
                  pointMode={pointMode}
                />
              )}
          </View>
        </View>
      )}

      {/* {(!isNaN(memberPrice) || !isNaN(activityPrice)) && (
        <View className='discount'>
          <Text className='discount-txt'>{activityPrice ? '活动价' : '会员价'}</Text>
          <SpPrice className='discount-price' value={activityPrice ? activityPrice : memberPrice} />
        </View>
      )}
      {isNaN(memberPrice) && isNaN(activityPrice) && (
        <SpPrice className='market-price' lineThrough value={marketPrice} />
      )} */}
    </View>
  )
}

SpGoodsPrice.options = {
  addGlobalClass: true
}

export default SpGoodsPrice
