/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect, useRef } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage, SpScrollView } from '@/components'
import api from '@/api'
import doc from '@/doc'
import { pickBy, formatTime } from '@/utils'
import { useTranslation, $t } from '@/i18n'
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
      const params = {
        page: pageIndex,
        pageSize,
        order_type: 'normal',
        status,
        pay_type: 'deposit'
      }
      const res = await api.trade.list(params)
      let rawList = res?.list || []
      // 后端若未按 pay_type 过滤，前端兜底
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
    Taro.navigateTo({ url: `/subpages/trade/detail?id=${orderId}` })
  }

  return (
    <SpPage className='page-deposit-consume'>
      <View className='page-deposit-consume__tabs'>
        {TABS.map((tab) => (
          <View
            key={tab.value}
            className={`page-deposit-consume__tab ${status === tab.value ? 'is-active' : ''}`}
            onClick={() =>
              setState((draft) => {
                draft.status = tab.value
              })
            }
          >
            {$t(tab.labelKey)}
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
          renderEmpty={<View className='page-deposit-consume__empty'>{$t('ecx9887.no_consume')}</View>}
        >
          {list.map((item) => {
            const goods = item.items?.[0] || {}
            const statusText = item.orderStatusMsg || item.orderStatus || ''
            const isWarn = String(statusText).includes('退')
            const orderId = item.orderId
            return (
              <View
                key={orderId}
                className='page-deposit-consume__card'
                onClick={() => goDetail(orderId)}
              >
                <View className='page-deposit-consume__hd'>
                  <Text className='page-deposit-consume__shop'>
                    {item.distributorName || item.distributorInfo?.name || ''}
                  </Text>
                  <Text className={`page-deposit-consume__status ${isWarn ? 'is-warn' : ''}`}>
                    {statusText}
                  </Text>
                </View>
                <View className='page-deposit-consume__order-no'>订单编号: {orderId || ''}</View>
                <View className='page-deposit-consume__goods'>
                  {!!goods.pic && (
                    <Image
                      className='page-deposit-consume__thumb'
                      src={goods.pic}
                      mode='aspectFill'
                    />
                  )}
                  <Text className='page-deposit-consume__goods-name'>{goods.itemName || ''}</Text>
                  <View className='page-deposit-consume__price'>
                    <View>¥{Number(goods.price || item.totalFee || 0).toFixed(2)}</View>
                    <View className='page-deposit-consume__qty'>x{goods.num || 1}</View>
                  </View>
                </View>
                <View className='page-deposit-consume__ft'>
                  <Text>
                    {item.createTime
                      ? formatTime(
                          String(item.createTime).length < 13
                            ? item.createTime * 1000
                            : item.createTime
                        )
                      : item.createdTime || ''}
                  </Text>
                  <Text>
                    共{item.items?.length || 1}件 实付金额 ¥
                    {Number(item.totalFee || 0).toFixed(2)}
                  </Text>
                </View>
              </View>
            )
          })}
        </SpScrollView>
      )}
    </SpPage>
  )
}

export default DepositConsume
