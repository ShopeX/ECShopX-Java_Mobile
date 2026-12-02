/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage, SpHtml } from '@/components'
import api from '@/api'
import { useTranslation, $t } from '@/i18n'
import './balance.scss'

const initialState = {
  depositEnabled: true,
  balance: '--',
  monthSpent: '--',
  description: '',
  loadError: false
}

function DepositBalance() {
  useTranslation()
  const [state, setState] = useImmer(initialState)
  const { depositEnabled, balance, monthSpent, description, loadError } = state

  const fetchData = async () => {
    try {
      // deposit/info：deposit_yuan / month_consume_yuan / enabled / description_content
      // rechargerules.enabled：充值入口开关 SSOT
      const [infoRes, rulesRes, agreementRes] = await Promise.all([
        api.member.depositTotal().catch(() => null),
        api.member.getRechargeNumber().catch(() => ({ enabled: false })),
        api.member.depositPayRule().catch(() => null)
      ])

      const enabled =
        rulesRes?.enabled !== false && (infoRes == null || infoRes.enabled !== false)
      if (!enabled) {
        setState((draft) => {
          draft.depositEnabled = false
        })
        Taro.showToast({ title: $t('ecx9887.not_open'), icon: 'none' })
        return
      }

      let balanceYuan = '--'
      if (infoRes?.deposit_yuan != null && infoRes.deposit_yuan !== '') {
        balanceYuan = Number(infoRes.deposit_yuan).toFixed(2)
      } else if (infoRes?.deposit != null && infoRes.deposit !== '') {
        balanceYuan = (Number(infoRes.deposit) / 100).toFixed(2)
      }

      let month = '0.00'
      if (infoRes?.month_consume_yuan != null && infoRes.month_consume_yuan !== '') {
        month = Number(infoRes.month_consume_yuan).toFixed(2)
      }

      const desc =
        infoRes?.description_content ||
        agreementRes?.description_content ||
        agreementRes?.description ||
        ''

      setState((draft) => {
        draft.depositEnabled = true
        draft.balance = balanceYuan
        draft.monthSpent = month
        draft.description = desc
        draft.loadError = !infoRes
      })
      if (!infoRes) {
        Taro.showToast({ title: $t('ecx9887.balance_load_fail'), icon: 'none' })
      }
    } catch (e) {
      setState((draft) => {
        draft.balance = '--'
        draft.monthSpent = '--'
        draft.loadError = true
      })
      Taro.showToast({ title: $t('ecx9887.balance_load_fail'), icon: 'none' })
    }
  }

  useEffect(() => {
    Taro.setNavigationBarTitle({ title: $t('ecx9887.balance_query') })
  }, [])

  useDidShow(() => {
    fetchData()
  })

  const goRecharge = () => {
    if (!depositEnabled) {
      Taro.showToast({ title: $t('ecx9887.not_open'), icon: 'none' })
      return
    }
    Taro.navigateTo({ url: '/others/pages/recharge/index' })
  }

  const goConsume = () => {
    Taro.navigateTo({ url: '/others/pages/recharge/consume' })
  }

  return (
    <SpPage className='page-deposit-balance'>
      <View className='page-deposit-balance__card'>
        <View className='page-deposit-balance__upper'>
          <View className='page-deposit-balance__title-group'>
            <Text className='page-deposit-balance__label'>{$t('ecx9887.available_balance')}</Text>
            <Text className='page-deposit-balance__amount'>{loadError ? '--' : balance}</Text>
          </View>
          <View className='page-deposit-balance__actions'>
            <View className='page-deposit-balance__recharge' onClick={goRecharge}>
              <Text className='page-deposit-balance__recharge-txt'>{$t('ecx9887.recharge')}</Text>
            </View>
          </View>
        </View>

        <View className='page-deposit-balance__month'>
          <View className='page-deposit-balance__month-left'>
            <Text className='page-deposit-balance__month-label'>{$t('ecx9887.month_spent')}</Text>
            <Text className='page-deposit-balance__month-value'>
              {loadError ? '--' : monthSpent}
            </Text>
          </View>
          <View className='page-deposit-balance__month-link' onClick={goConsume}>
            <Text className='page-deposit-balance__month-link-txt'>
              {$t('ecx9887.consume_records')}
            </Text>
            <Text className='page-deposit-balance__month-link-arrow at-icon at-icon-chevron-right'></Text>
          </View>
        </View>
      </View>

      {!!description && (
        <View className='page-deposit-balance__desc'>
          <View className='page-deposit-balance__desc-title'>{$t('ecx9887.deposit_desc')}</View>
          <View className='page-deposit-balance__desc-body'>
            <SpHtml content={description} />
          </View>
        </View>
      )}
    </SpPage>
  )
}

export default DepositBalance
