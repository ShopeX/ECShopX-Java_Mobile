/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React from 'react'
import { useSelector } from 'react-redux'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { AtButton } from 'taro-ui'
import { SpPrice, SpTradeItem } from '@/components'
import { VERSION_STANDARD, getPresaleTagI18nKey } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import { isEmployeePurchasePrepaidOrder } from '@/subpages/purchase/utils/purchase-mode'
import tradeHooks from '../hooks'
import './comp-tradeitem.scss'

function CompTradeItem(props) {
  useTranslation()
  const { info, onClick = () => {} } = props
  if (!info) {
    return null
  }
  const { getTradeAction } = tradeHooks()
  const {
    distributorInfo,
    orderId,
    createDate,
    orderStatusMsg,
    items,
    totalFee,
    orderClass,
    point,
    distributorId,
    employeePurchaseTag,
    statusBadge,
    presale,
    orderStatus
  } = info
  const displayStatus = statusBadge || orderStatusMsg
  const { pointName } = useSelector((state) => state.sys)

  const btns = getTradeAction(info)
  const isPrepaidPurchaseOrder = isEmployeePurchasePrepaidOrder(info)
  const purchaseTag =
    employeePurchaseTag || (orderClass === 'employee_purchase' ? $t('c2581d4c.6fb7d0') : '')

  const handleClickItem = ({ key, action }) => {
    if (
      key == 'evaluate' ||
      key == 'logistics' ||
      key == 'changeOffline' ||
      key == 'invoice_apply' ||
      key == 'invoice_detail'
    ) {
      action(info)
    } else if (key == 'track') {
      onClick(info)
    } else {
      Taro.navigateTo({
        url: `/subpages/trade/detail?order_id=${orderId}`
      })
    }
  }

  const onViewTradeDetail = () => {
    Taro.navigateTo({
      url: `/subpages/trade/detail?order_id=${orderId}`
    })
  }

  const onViewStorePage = (e) => {
    if (!VERSION_STANDARD) {
      e.stopPropagation()
      if (distributorId == 0) {
        Taro.redirectTo({
          url: '/pages/index'
        })
      } else {
        Taro.navigateTo({
          url: `/subpages/store/index?id=${distributorId}`
        })
      }
    }
  }

  const totalNum = items.reduce((preVal, item) => Number(preVal) + Number(item.num), 0)
  const showPresalePayable =
    presale?.hasCurrentPayable &&
    presale?.currentPayable != null &&
    info.orderStatus === 'NOTPAY'
  const payableLabel =
    presale?.payNode === 'tail' ? $t('c10653e1.a00104') : $t('c10653e1.a00118')
  const displayAmount = showPresalePayable ? presale.currentPayable : totalFee
  const amountLabel = showPresalePayable ? payableLabel : $t('351d8689.94a7de')
  const presaleTagText = presale?.isPresaleOrder
    ? $t(getPresaleTagI18nKey(presale.presaleMode))
    : ''

  return (
    <View className='comp-tradeitem'>
      <View className='trade-item-hd' onClick={onViewTradeDetail}>
        <View>
          <View className='shop-info' onClick={onViewStorePage}>
            <View className='shop-name'>
              {distributorInfo?.name}
              {!VERSION_STANDARD && <Text className='iconfont icon-qianwang-01'></Text>}
            </View>
          </View>
          <View className='trade-no'>
            <Text className='trade-no__text'>{ti('351d8689.78f59a', [orderId])}</Text>
            {purchaseTag ? <Text className='purchase-tag'>{purchaseTag}</Text> : null}
          </View>
        </View>
        <View className='trade-state'>{displayStatus}</View>
      </View>
      <View className='trade-item-bd' onClick={onViewTradeDetail}>
        {items.map((good, goodlIns) => (
          <SpTradeItem
            key={goodlIns}
            pointMode={isPrepaidPurchaseOrder}
            presaleTag={presaleTagText}
            info={{
              ...good,
              orderClass
            }}
          />
        ))}

        <View className='trade-total'>
          <View className='delivery'>{createDate}</View>
          {orderClass == 'pointsmall' && (
            <View className='trade-total__point'>
              <View className='trade-total__point-main'>
                <Text className='num'>{ti('351d8689.17d01f', [totalNum])}</Text>
                <Text className='label'>{pointName}</Text>
                <Text className='point-value' style='font-size: 20px;'>
                  {point}
                </Text>
                {totalFee > 0 ? <Text className='trade-total__plus'>+</Text> : null}
              </View>
              {totalFee > 0 ? (
                <View className='trade-total__cash'>
                  <SpPrice value={totalFee} size={38} />
                </View>
              ) : null}
            </View>
          )}
          {orderClass != 'pointsmall' && (
            <View style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
              <Text className='num'>{ti('351d8689.17d01f', [totalNum])}</Text>
              <Text className='label'>{amountLabel}</Text>
              <SpPrice value={displayAmount} size={38} pointMode={isPrepaidPurchaseOrder} />
            </View>
          )}
        </View>
      </View>

      <View className='trade-item-ft'>
        {btns.map((item, index) => (
          <AtButton
            key={index}
            circle
            className={`btn-${item.btnStatus}`}
            onClick={handleClickItem.bind(this, item)}
          >
            {item.title}
          </AtButton>
        ))}
      </View>
    </View>
  )
}

CompTradeItem.options = {
  addGlobalClass: true
}

export default CompTradeItem
