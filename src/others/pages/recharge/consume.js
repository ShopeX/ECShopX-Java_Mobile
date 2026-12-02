/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * UI: Figma 34:11 余额支付订单查询 / 消费记录
 * 数据：储值支付订单走 trade.list + pay_type=deposit（设计需店名/商品图/操作按钮）
 */
import React, { useEffect, useRef } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage, SpScrollView } from '@/components'
import api from '@/api'
import doc from '@/doc'
import { pickBy, classNames } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import tradeHooks from '@/subpages/trade/hooks'
import './consume.scss'

const TABS = [
  { labelKey: '2800cb77.dbb4d8', value: '0' },
  { labelKey: '2800cb77.9246fe', value: '5' },
  { labelKey: '2800cb77.4933ca', value: '1' },
  { labelKey: '2800cb77.a48b28', value: '7' }
]

function DepositConsume() {
  useTranslation()
  const listRef = useRef()
  const { getTradeAction } = tradeHooks()
  const [state, setState] = useImmer({
    status: '0',
    list: [],
    loadError: false
  })
  const { status, list, loadError } = state

  useEffect(() => {
    Taro.setNavigationBarTitle({ title: $t('ecx9887.consume_records') })
  }, [])

  useEffect(() => {
    setState((draft) => {
      draft.list = []
      draft.loadError = false
    })
    listRef.current?.reset?.()
  }, [status])

  const fetch = async ({ pageIndex, pageSize }) => {
    try {
      const res = await api.trade.list({
        page: pageIndex,
        pageSize,
        order_type: 'normal',
        status,
        pay_type: 'deposit'
      })
      let rawList = res?.list || []
      rawList = rawList.filter((item) => {
        const payType = item.pay_type || item.payment_type || item.payType
        return !payType || payType === 'deposit'
      })
      const mapped = pickBy(rawList, doc.trade.TRADE_ITEM)
      setState((draft) => {
        draft.list = pageIndex === 1 ? mapped : [...draft.list, ...mapped]
        draft.loadError = false
      })
      return { total: res?.pager?.count ?? mapped.length }
    } catch (e) {
      setState((draft) => {
        draft.loadError = true
      })
      return { total: 0 }
    }
  }

  const goDetail = (orderId) => {
    if (!orderId) return
    Taro.navigateTo({ url: `/subpages/trade/detail?order_id=${orderId}` })
  }

  const onActionClick = (e, btn, info) => {
    e?.stopPropagation?.()
    const { key, action } = btn
    if (
      key === 'evaluate' ||
      key === 'logistics' ||
      key === 'changeOffline' ||
      key === 'invoice_apply' ||
      key === 'invoice_detail'
    ) {
      action?.(info)
      return
    }
    goDetail(info.orderId)
  }

  return (
    <SpPage className='page-deposit-consume'>
      <View className='page-deposit-consume__tabs'>
        {TABS.map((tab) => (
          <View
            key={tab.value}
            className={classNames('page-deposit-consume__tab', {
              'is-active': status === tab.value
            })}
            onClick={() =>
              setState((draft) => {
                draft.status = tab.value
              })
            }
          >
            <Text className='page-deposit-consume__tab-txt'>{$t(tab.labelKey)}</Text>
          </View>
        ))}
      </View>

      {loadError ? (
        <View className='page-deposit-consume__error'>
          <View>{$t('ecx9887.load_fail')}</View>
          <View
            className='page-deposit-consume__retry'
            onClick={() => {
              setState((draft) => {
                draft.loadError = false
                draft.list = []
              })
              listRef.current?.reset?.()
            }}
          >
            {$t('ecx9887.retry')}
          </View>
        </View>
      ) : (
        <SpScrollView
          className='page-deposit-consume__list'
          ref={listRef}
          auto
          fetch={fetch}
          renderEmpty={
            <View className='page-deposit-consume__empty'>{$t('ecx9887.no_consume')}</View>
          }
        >
          {list.map((item) => {
            const goods = item.items?.[0] || {}
            const statusText = item.orderStatusMsg || item.orderStatus || ''
            const isWarn =
              String(statusText).includes('退') || String(statusText).includes('取消')
            const orderId = item.orderId
            const shopName =
              item.distributorName || item.distributorInfo?.name || ''
            const totalNum = (item.items || []).reduce(
              (sum, g) => sum + Number(g.num || 0),
              0
            )
            const unitPrice = Number(goods.price || 0)
            const btns = getTradeAction(item) || []

            return (
              <View
                key={orderId}
                className='page-deposit-consume__card'
                onClick={() => goDetail(orderId)}
              >
                <View className='page-deposit-consume__hd'>
                  <Text className='page-deposit-consume__shop'>{shopName}</Text>
                  <Text
                    className={classNames('page-deposit-consume__status', {
                      'is-warn': isWarn
                    })}
                  >
                    {statusText}
                  </Text>
                </View>

                <View className='page-deposit-consume__order-no'>
                  {ti('ecx9887.order_no', [orderId || ''])}
                </View>

                <View className='page-deposit-consume__goods'>
                  <Image
                    className='page-deposit-consume__thumb'
                    src={goods.pic || ''}
                    mode='aspectFill'
                  />
                  <View className='page-deposit-consume__goods-main'>
                    <View className='page-deposit-consume__goods-top'>
                      <Text className='page-deposit-consume__goods-name'>
                        {goods.itemName || ''}
                      </Text>
                      <Text className='page-deposit-consume__goods-price'>
                        ¥ {unitPrice.toFixed(2)}
                      </Text>
                    </View>
                    <Text className='page-deposit-consume__qty'>x {goods.num || 1}</Text>
                  </View>
                </View>

                <View className='page-deposit-consume__ft'>
                  <Text className='page-deposit-consume__time'>
                    {item.createDate || item.createdTime || ''}
                  </Text>
                  <View className='page-deposit-consume__summary'>
                    <Text className='page-deposit-consume__count'>
                      {ti('ecx9887.consume_count', [totalNum || 1])}
                    </Text>
                    <Text className='page-deposit-consume__pay-label'>
                      {$t('ecx9887.paid_amount')}
                    </Text>
                    <Text className='page-deposit-consume__pay-value'>
                      ¥ {Number(item.totalFee || 0).toFixed(2)}
                    </Text>
                  </View>
                </View>

                {btns.length > 0 ? (
                  <View className='page-deposit-consume__actions'>
                    {btns.map((btn) => (
                      <View
                        key={btn.key}
                        className='page-deposit-consume__btn'
                        onClick={(e) => onActionClick(e, btn, item)}
                      >
                        <Text className='page-deposit-consume__btn-txt'>{btn.title}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            )
          })}
        </SpScrollView>
      )}
    </SpPage>
  )
}

export default DepositConsume
