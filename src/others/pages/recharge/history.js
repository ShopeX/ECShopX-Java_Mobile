/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import Taro, { getCurrentInstance, usePullDownRefresh, useReachBottom } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage } from '@/components'
import { formatTime, classNames } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import api from '@/api'
import './history.scss'

function RechargeHistory() {
  useTranslation()
  const $instance = getCurrentInstance() || {}
  const type = $instance?.router?.params?.type || '0'
  const isConsume = type === '1'

  const [state, setState] = useImmer({
    list: [],
    total: 0,
    page: 1,
    pageSize: 20,
    loading: false,
    isEnd: false,
    loadError: false
  })
  const { list, total, page, pageSize, loading, isEnd, loadError } = state

  useEffect(() => {
    Taro.setNavigationBarTitle({
      title: isConsume ? $t('ecx9887.consume_records') : $t('ecx9887.recharge_records')
    })
    fetchList(true)
  }, [])

  const fetchList = async (refresh = false) => {
    if (loading) return
    const requestPage = refresh ? 1 : page + 1
    setState((draft) => {
      draft.loading = true
      draft.loadError = false
    })
    try {
      const res = await api.member.depositList({
        page: requestPage,
        pageSize,
        outin_type: isConsume ? 'outcome' : 'income'
      })
      const rows = (res?.list || []).map((item) => {
        const isGift =
          item.tradeType === 'recharge_gift' ||
          item.trade_type === 'recharge_gift' ||
          item.type === 'gift'
        const statusRaw = item.status || item.trade_status || 'success'
        let status = 'success'
        if (['processing', 'pending', 'doing', 0, '0'].includes(statusRaw)) status = 'processing'
        if (['fail', 'failed', 'error', 2, '2'].includes(statusRaw)) status = 'fail'
        return {
          id: item.depositTradeId || item.id,
          money: ((item.money || item.point || 0) / (item.point ? 1 : 100)).toFixed(
            item.point ? 0 : 2
          ),
          isPoint: !!item.point && !item.money,
          time: formatTime((item.timeStart || item.create_time || 0) * 1000),
          isGift,
          status
        }
      })
      const totalCount = res?.total_count || 0
      setState((draft) => {
        draft.list = refresh ? rows : [...draft.list, ...rows]
        draft.total = totalCount
        draft.page = requestPage
        draft.isEnd = totalCount / pageSize <= requestPage || rows.length === 0
        draft.loading = false
      })
    } catch (e) {
      setState((draft) => {
        draft.loading = false
        draft.loadError = true
      })
    } finally {
      Taro.stopPullDownRefresh()
    }
  }

  usePullDownRefresh(() => fetchList(true))
  useReachBottom(() => {
    if (!isEnd && !loading) {
      fetchList(false)
    }
  })

  const statusText = (status) => {
    if (status === 'processing') return $t('ecx9887.status_processing')
    if (status === 'fail') return $t('ecx9887.status_fail')
    return $t('ecx9887.status_success')
  }

  return (
    <SpPage className='page-deposit-history'>
      <View className='page-deposit-history__hd'>
        <Text>{$t('ecx9887.recharge_records')}</Text>
        <Text className='page-deposit-history__count'>{ti('ecx9887.total_count', [total])}</Text>
      </View>

      {loadError ? (
        <View className='page-deposit-history__empty'>
          <View>{$t('ecx9887.load_fail')}</View>
          <View className='page-deposit-history__retry' onClick={() => fetchList(true)}>
            {$t('ecx9887.retry')}
          </View>
        </View>
      ) : list.length === 0 && !loading ? (
        <View className='page-deposit-history__empty'>
          {isConsume ? $t('ecx9887.no_consume') : $t('ecx9887.no_recharge')}
        </View>
      ) : (
        <View className='page-deposit-history__card'>
          {list.map((item) => (
            <View className='page-deposit-history__item' key={item.id}>
              <View>
                <View className='page-deposit-history__money'>
                  {item.isPoint ? `${item.money}积分` : `¥${item.money}`}
                </View>
                <View className='page-deposit-history__time'>{item.time}</View>
              </View>
              <View className='page-deposit-history__right'>
                <Text
                  className={classNames('page-deposit-history__tag', {
                    'is-gift': item.isGift
                  })}
                >
                  {item.isGift ? $t('ecx9887.type_gift') : $t('ecx9887.type_recharge')}
                </Text>
                <Text className='page-deposit-history__status'>{statusText(item.status)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </SpPage>
  )
}

export default RechargeHistory
