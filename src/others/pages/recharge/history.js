/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import Taro, { getCurrentInstance, usePullDownRefresh, useReachBottom } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage } from '@/components'
import { formatTime, classNames, showToast } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import api from '@/api'
import './history.scss'

const toYuan = (val) => {
  if (val == null || val === '') return null
  const num = Number(val)
  if (Number.isNaN(num)) return null
  return (num / 100).toFixed(2)
}

const pickFirst = (item, keys) => {
  for (const key of keys) {
    if (item[key] != null && item[key] !== '') return item[key]
  }
  return null
}

/** 对齐 Figma 43:661 右侧态 */
const resolveRightState = (item, isGift) => {
  const refundStatus = String(
    pickFirst(item, ['refund_status', 'refundStatus', 'refund_state']) || ''
  ).toLowerCase()
  const refundable = toYuan(
    pickFirst(item, ['refundable_amount', 'refundableAmount', 'refundable', 'can_refund_amount'])
  )
  const refunded = toYuan(
    pickFirst(item, ['refunded_amount', 'refundedAmount', 'refund_amount', 'refunded'])
  )
  const consumed = toYuan(
    pickFirst(item, ['consumed_amount', 'consumedAmount', 'consume_amount', 'consumed'])
  )
  const deducted = toYuan(
    pickFirst(item, ['deducted_amount', 'deductedAmount', 'deduct_amount', 'deducted'])
  )

  if (['refunding', 'processing', 'pending', 'doing'].includes(refundStatus)) {
    return { kind: 'refunding' }
  }
  if (['refunded', 'partial_refunded', 'partial'].includes(refundStatus) || refunded != null) {
    if (isGift && deducted != null) {
      return { kind: 'gift_settled', deducted, consumed }
    }
    if (!isGift && (refunded != null || consumed != null)) {
      return { kind: 'settled', refunded, consumed }
    }
  }
  if (isGift) {
    if (deducted != null || consumed != null) {
      return { kind: 'gift_settled', deducted, consumed }
    }
    return { kind: 'none' }
  }
  if (refundable != null) {
    return {
      kind: Number(refundable) > 0 ? 'refundable' : 'refundable_zero',
      refundable
    }
  }
  return { kind: 'none' }
}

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
        const moneyRaw = item.money != null ? item.money : item.point
        const isPoint = !!item.point && item.money == null
        const money = isPoint
          ? String(moneyRaw || 0)
          : toYuan(moneyRaw) || '0.00'
        return {
          id: item.depositTradeId || item.id,
          money,
          isPoint,
          time: formatTime((item.timeStart || item.create_time || 0) * 1000),
          isGift,
          right: resolveRightState(item, isGift)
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

  const onRefundAction = () => {
    showToast($t('ecx9887.refund_todo'))
  }

  const renderRight = (right) => {
    if (!right || right.kind === 'none') return null

    if (right.kind === 'refunding') {
      return (
        <View className='page-deposit-history__right'>
          <Text className='page-deposit-history__meta is-processing'>
            {$t('ecx9887.refund_processing')}
          </Text>
          <Text className='page-deposit-history__action' onClick={onRefundAction}>
            {$t('ecx9887.cancel_refund')}
          </Text>
        </View>
      )
    }

    if (right.kind === 'refundable' || right.kind === 'refundable_zero') {
      return (
        <View className='page-deposit-history__right'>
          <Text className='page-deposit-history__meta'>
            {ti('ecx9887.refundable_amount', [right.refundable])}
          </Text>
          {right.kind === 'refundable' ? (
            <Text className='page-deposit-history__action' onClick={onRefundAction}>
              {$t('ecx9887.apply_refund')}
            </Text>
          ) : null}
        </View>
      )
    }

    if (right.kind === 'settled') {
      return (
        <View className='page-deposit-history__right'>
          {right.refunded != null ? (
            <Text className='page-deposit-history__meta is-dark'>
              {ti('ecx9887.refunded_amount', [right.refunded])}
            </Text>
          ) : null}
          {right.consumed != null ? (
            <Text className='page-deposit-history__meta'>
              {ti('ecx9887.consumed_amount', [right.consumed])}
            </Text>
          ) : null}
        </View>
      )
    }

    if (right.kind === 'gift_settled') {
      return (
        <View className='page-deposit-history__right'>
          {right.deducted != null ? (
            <Text className='page-deposit-history__meta is-dark'>
              {ti('ecx9887.deducted_amount', [right.deducted])}
            </Text>
          ) : null}
          {right.consumed != null ? (
            <Text className='page-deposit-history__meta'>
              {ti('ecx9887.consumed_amount', [right.consumed])}
            </Text>
          ) : null}
        </View>
      )
    }

    return null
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
          {list.map((item, idx) => (
            <View key={item.id}>
              <View className='page-deposit-history__item'>
                <View className='page-deposit-history__left'>
                  <View className='page-deposit-history__money-row'>
                    <Text className='page-deposit-history__money'>
                      {item.isPoint ? `${item.money}积分` : `¥${item.money}`}
                    </Text>
                    <Text
                      className={classNames('page-deposit-history__tag', {
                        'is-gift': item.isGift
                      })}
                    >
                      {item.isGift ? $t('ecx9887.type_gift') : $t('ecx9887.type_recharge')}
                    </Text>
                  </View>
                  <Text className='page-deposit-history__time'>{item.time}</Text>
                </View>
                {renderRight(item.right)}
              </View>
              {idx < list.length - 1 ? (
                <View className='page-deposit-history__divider' />
              ) : null}
            </View>
          ))}
        </View>
      )}
    </SpPage>
  )
}

export default RechargeHistory
