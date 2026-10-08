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

/** 分 → 元字符串；非法返回 null */
const fenToYuan = (val) => {
  if (val == null || val === '') return null
  const num = Number(val)
  if (Number.isNaN(num)) return null
  return (num / 100).toFixed(2)
}

/** 仅 >0 的分转元 */
const fenToPositiveYuan = (val) => {
  const yuan = fenToYuan(val)
  if (yuan == null || Number(yuan) <= 0) return null
  return yuan
}

/**
 * deposit/list F-036 字段：
 * amount_yuan(元) / money(分) / type / tradeType / time / recharged_at / timeStart
 * refundable|consumed|refunded|gift_clawback(分)
 * can_apply / apply_id / apply_status(none|pending|refunding|refunded|rejected|failed)
 */
const resolveRightState = (item, isGift) => {
  const applyStatus = String(item.apply_status || 'none').toLowerCase()
  const canApply = item.can_apply === true || item.can_apply === 1
  const applyId = item.apply_id || null
  const tradeId = item.depositTradeId || item.flow_id || null
  const refundable = fenToYuan(item.refundable)
  const refunded = fenToPositiveYuan(item.refunded)
  // 设计稿右侧「已消费」含 ¥0.00
  const consumed = fenToYuan(item.consumed) || '0.00'
  // 赠送行：refunded = 退余额扣减；本金行 gift_clawback 仅申请时预估
  const deducted = isGift ? refunded : null
  const giftClawback = !isGift ? fenToPositiveYuan(item.gift_clawback) : null

  // 赠送行不展示申请退款 / 撤销退款
  if (isGift) {
    return { kind: 'gift_settled', deducted, consumed }
  }

  if (applyStatus === 'pending') {
    return { kind: 'refunding', canCancel: true, applyId, tradeId }
  }
  if (applyStatus === 'refunding' || applyStatus === 'failed') {
    return { kind: 'refunding', canCancel: false, applyId, tradeId }
  }

  // 可申请退款：已消费 + 申请退款（Figma 不展示可退金额）
  if (canApply && Number(refundable) > 0) {
    return { kind: 'refundable', consumed, tradeId, giftClawback }
  }

  // 已退 / 已消费
  if (applyStatus === 'refunded' || refunded != null) {
    return { kind: 'settled', refunded, consumed }
  }

  // 仅已消费（含 0）
  return { kind: 'settled', refunded: null, consumed }
}

const mapListItem = (item) => {
  const isGift = item.type === 'gift' || item.tradeType === 'recharge_gift'
  // 展示优先 amount_yuan（元）；否则 money（分）换算
  let money = '0.00'
  if (item.amount_yuan != null && item.amount_yuan !== '') {
    money = Number(item.amount_yuan).toFixed(2)
  } else {
    money = fenToYuan(item.money) || '0.00'
  }
  const time =
    item.time ||
    item.recharged_at ||
    (item.timeStart ? formatTime(Number(item.timeStart) * 1000) : '')
  const typeLabel =
    item.recharge_method_label ||
    (isGift ? $t('ecx9887.type_gift') : $t('ecx9887.type_recharge'))

  return {
    id: item.depositTradeId || item.flow_id,
    money,
    time,
    isGift,
    typeLabel,
    right: resolveRightState(item, isGift)
  }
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
    loadError: false,
    actioning: false
  })
  const { list, total, page, pageSize, loading, isEnd, loadError, actioning } = state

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
      // 充值记录：recharge|income 返回 F-036；消费流水仍走 outcome
      const res = await api.member.depositList({
        page: requestPage,
        pageSize,
        outin_type: isConsume ? 'outcome' : 'recharge'
      })
      const rows = (res?.list || []).map(mapListItem)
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

  const pickErrMsg = (e) =>
    e?.message || e?.data?.message || e?.data?.data?.message || $t('ecx9887.refund_action_fail')

  const onApplyRefund = async (right) => {
    if (actioning || !right?.tradeId) return
    const { confirm } = await Taro.showModal({
      content: $t('ecx9887.refund_confirm')
    })
    if (!confirm) return

    setState((draft) => {
      draft.actioning = true
    })
    Taro.showLoading({ title: $t('ff4d1549.2f9e1f'), mask: true })
    try {
      await api.member.depositRefundApply({ recharge_trade_id: right.tradeId })
      Taro.hideLoading()
      showToast($t('ecx9887.refund_apply_success'))
      await fetchList(true)
    } catch (e) {
      Taro.hideLoading()
      showToast(pickErrMsg(e))
    } finally {
      setState((draft) => {
        draft.actioning = false
      })
    }
  }

  const onCancelRefund = async (right) => {
    if (actioning || !right?.applyId) return
    const { confirm } = await Taro.showModal({
      title: $t('ecx9887.cancel_refund'),
      content: $t('ecx9887.cancel_refund_confirm')
    })
    if (!confirm) return

    setState((draft) => {
      draft.actioning = true
    })
    Taro.showLoading({ title: $t('ff4d1549.2f9e1f'), mask: true })
    try {
      await api.member.depositRefundCancel(right.applyId)
      Taro.hideLoading()
      showToast($t('ecx9887.cancel_refund_success'))
      await fetchList(true)
    } catch (e) {
      Taro.hideLoading()
      showToast(pickErrMsg(e))
    } finally {
      setState((draft) => {
        draft.actioning = false
      })
    }
  }

  const renderRight = (right) => {
    if (!right || right.kind === 'none') return null

    if (right.kind === 'refunding') {
      return (
        <View className='page-deposit-history__right'>
          <Text className='page-deposit-history__meta is-processing'>
            {$t('ecx9887.refund_processing')}
          </Text>
          {right.canCancel ? (
            <Text
              className='page-deposit-history__action'
              onClick={() => onCancelRefund(right)}
            >
              {$t('ecx9887.cancel_refund')}
            </Text>
          ) : null}
        </View>
      )
    }

    if (right.kind === 'refundable') {
      return (
        <View className='page-deposit-history__right'>
          <Text className='page-deposit-history__meta'>
            {ti('ecx9887.consumed_amount', [right.consumed])}
          </Text>
          <Text
            className='page-deposit-history__action'
            onClick={() => onApplyRefund(right)}
          >
            {$t('ecx9887.apply_refund')}
          </Text>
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
          <Text className='page-deposit-history__meta'>
            {ti('ecx9887.consumed_amount', [right.consumed])}
          </Text>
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
          <Text className='page-deposit-history__meta'>
            {ti('ecx9887.consumed_amount', [right.consumed])}
          </Text>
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
                    <Text className='page-deposit-history__money'>¥{item.money}</Text>
                    <Text
                      className={classNames('page-deposit-history__tag', {
                        'is-gift': item.isGift
                      })}
                    >
                      {item.typeLabel}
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
