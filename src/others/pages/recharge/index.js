/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage, SpCheckbox } from '@/components'
import { classNames, isWeixin, isWeb, getDistributorId } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import { usePayment } from '@/hooks'
import api from '@/api'
import getPaymentList from '@/utils/payment'
import './index.scss'

const initialState = {
  enabled: true,
  amounts: [],
  active: 0,
  agreed: false,
  protocolContent: '',
  payList: [],
  payType: '',
  payChannel: '',
  paying: false,
  noDenom: false
}

function RechargeIndex() {
  useTranslation()
  const { cashierPayment } = usePayment()
  const [state, setState] = useImmer(initialState)
  const {
    enabled,
    amounts,
    active,
    agreed,
    protocolContent,
    payList,
    payType,
    payChannel,
    paying,
    noDenom
  } = state

  const selected = amounts[active]

  useEffect(() => {
    Taro.setNavigationBarTitle({ title: $t('ecx9887.recharge') })
  }, [])

  useDidShow(() => {
    fetchPage()
  })

  const fetchPage = async () => {
    try {
      const [rulesRes, agreementRes] = await Promise.all([
        api.member.getRechargeNumber(),
        api.member.depositPayRule().catch(() => ({}))
      ])
      const enabledFlag = rulesRes?.enabled !== false
      const list = (rulesRes?.list || []).filter(Boolean)
      if (!enabledFlag) {
        Taro.showToast({ title: $t('ecx9887.not_open'), icon: 'none' })
      }
      setState((draft) => {
        draft.enabled = enabledFlag
        draft.amounts = list
        draft.active = 0
        draft.noDenom = !enabledFlag || list.length === 0
        draft.protocolContent =
          agreementRes?.protocol_content || agreementRes?.content || agreementRes?.agreement || ''
        // 协议为空：不展示勾选，视为可充值
        draft.agreed = !draft.protocolContent
      })
      await fetchPayMethods()
    } catch (e) {
      setState((draft) => {
        draft.noDenom = true
        draft.amounts = []
      })
    }
  }

  const fetchPayMethods = async () => {
    try {
      const distributor_id = getDistributorId() || 0
      const { list } = await getPaymentList(distributor_id)
      // 充值场景排除 deposit / point / offline（与契约一致）
      const filtered = (list || []).filter(
        (item) =>
          !['deposit', 'point', 'offline_pay'].includes(item.pay_type_code) &&
          !['deposit', 'point', 'offline_pay'].includes(item.paymentCode)
      )
      let finalList = filtered
      try {
        const res = await api.member.getTradePaymentList({
          order_type: 'deposit_recharge',
          distributor_id,
          platform: isWeixin ? 'wxMiniProgram' : isWeb ? 'h5' : undefined
        })
        if (Array.isArray(res) && res.length) {
          finalList = res
        } else if (Array.isArray(res?.list) && res.list.length) {
          finalList = res.list
        }
      } catch (e) {
        // 沿用 filtered
      }
      const defaultItem = finalList[0]
      setState((draft) => {
        draft.payList = finalList
        if (defaultItem) {
          draft.payType = defaultItem.pay_type_code || defaultItem.paymentCode
          draft.payChannel = defaultItem.pay_channel || defaultItem.paymentChannel || draft.payType
        }
      })
    } catch (e) {
      setState((draft) => {
        draft.payList = []
      })
    }
  }

  const giftText = (item) => {
    if (!item || item.ruleType === 'none' || !item.ruleData) return ''
    if (item.ruleType === 'money') return ti('ecx9887.gift_money', [item.ruleData])
    if (item.ruleType === 'point') return ti('ecx9887.gift_point', [item.ruleData])
    return ''
  }

  const openProtocol = () => {
    if (!protocolContent) return
    Taro.navigateTo({ url: '/subpages/auth/reg-rule?type=1' })
  }

  const onPay = async () => {
    if (paying) return
    if (!enabled || noDenom || !selected) {
      Taro.showToast({ title: $t('ecx9887.no_denom'), icon: 'none' })
      return
    }
    if (protocolContent && !agreed) {
      Taro.showToast({ title: $t('ecx9887.need_agree'), icon: 'none' })
      return
    }
    if (!payType) {
      Taro.showToast({ title: $t('ecx9887.no_pay_method'), icon: 'none' })
      return
    }

    const moneyYuan = Number(selected.money)
    const totalFee = Math.round(moneyYuan * 100)
    setState((draft) => {
      draft.paying = true
    })
    Taro.showLoading({ title: $t('ff4d1549.2f9e1f'), mask: true })
    try {
      const orderInfo = await api.member.depositPay({
        total_fee: totalFee,
        pay_type: payType,
        distributor_id: getDistributorId() || 0,
        recharge_rule_id: selected.id,
        detail: '充值'
      })
      Taro.hideLoading()
      const payParams = {
        pay_type: payType,
        pay_channel: payChannel
      }
      const info = {
        order_id: orderInfo.order_id || orderInfo.deposit_trade_id,
        order_type: orderInfo.order_type || 'recharge',
        ...orderInfo
      }

      if (isWeixin && (payType === 'wxpay' || payChannel === 'wx_lite' || String(payType).includes('wx'))) {
        try {
          const payment = await api.cashier.getPayment({
            pay_type: payType,
            pay_channel: payChannel,
            order_id: info.order_id,
            order_type: info.order_type
          })
          await Taro.requestPayment({
            timeStamp: payment.timeStamp,
            nonceStr: payment.nonceStr,
            package: payment.package,
            signType: payment.signType,
            paySign: payment.paySign
          })
          Taro.showModal({
            content: $t('ecx9887.pay_success'),
            showCancel: false,
            success: () => {
              Taro.navigateTo({ url: '/others/pages/recharge/history?type=0' })
            }
          })
        } catch (err) {
          const msg = err?.errMsg || ''
          if (msg.includes('cancel') || msg.includes('取消')) {
            Taro.showToast({ title: $t('ecx9887.pay_cancel'), icon: 'none' })
          } else {
            Taro.showToast({ title: $t('ecx9887.pay_fail'), icon: 'none' })
          }
        }
      } else {
        cashierPayment(payParams, info, () => {
          Taro.showToast({ title: $t('ecx9887.pay_success'), icon: 'none' })
        })
      }
    } catch (e) {
      Taro.hideLoading()
      const message = e?.message || e?.data?.message
      if (message) {
        Taro.showToast({ title: message, icon: 'none' })
        if (String(message).includes('金额') || String(message).includes('面额')) {
          Taro.showToast({ title: $t('ecx9887.config_changed'), icon: 'none' })
          fetchPage()
        }
      } else {
        Taro.showToast({ title: $t('ecx9887.pay_fail'), icon: 'none' })
      }
    } finally {
      setState((draft) => {
        draft.paying = false
      })
    }
  }

  const moneyLabel = selected ? Number(selected.money).toFixed(2) : '0.00'

  return (
    <SpPage className='page-deposit-recharge'>
      <View className='page-deposit-recharge__section'>
        <View className='page-deposit-recharge__hd'>
          <Text className='page-deposit-recharge__title'>{$t('ecx9887.recharge_amount')}</Text>
          <Text
            className='page-deposit-recharge__link'
            onClick={() => Taro.navigateTo({ url: '/others/pages/recharge/history?type=0' })}
          >
            {$t('ecx9887.recharge_records')} &gt;
          </Text>
        </View>

        {noDenom ? (
          <View className='page-deposit-recharge__empty'>{$t('ecx9887.no_denom')}</View>
        ) : (
          <View className='page-deposit-recharge__grid'>
            {amounts.map((item, index) => (
              <View
                key={item.id || index}
                className={classNames('page-deposit-recharge__amount', {
                  'is-active': index === active
                })}
                onClick={() =>
                  setState((draft) => {
                    draft.active = index
                  })
                }
              >
                <Text className='page-deposit-recharge__amount-num'>{item.money}元</Text>
                {!!giftText(item) && (
                  <Text className='page-deposit-recharge__gift'>{giftText(item)}</Text>
                )}
                {index === active && <View className='page-deposit-recharge__check' />}
              </View>
            ))}
          </View>
        )}
      </View>

      {payList.length > 0 && (
        <View className='page-deposit-recharge__pay'>
          {payList.map((item) => {
            const code = item.pay_type_code || item.paymentCode
            const name = item.pay_type_name || item.paymentName
            const checked = payType === code
            return (
              <View
                key={code}
                className='page-deposit-recharge__pay-item'
                onClick={() =>
                  setState((draft) => {
                    draft.payType = code
                    draft.payChannel = item.pay_channel || item.paymentChannel || code
                  })
                }
              >
                <Text>{name}</Text>
                <View
                  className={classNames('page-deposit-recharge__radio', {
                    'is-checked': checked
                  })}
                />
              </View>
            )
          })}
        </View>
      )}

      {!!protocolContent && (
        <View className='page-deposit-recharge__agree'>
          <SpCheckbox
            checked={agreed}
            onChange={(val) =>
              setState((draft) => {
                draft.agreed = !!val
              })
            }
          />
          <Text className='page-deposit-recharge__agree-text'>
            {$t('ecx9887.agree_protocol')}
            <Text className='page-deposit-recharge__protocol' onClick={openProtocol}>
              {$t('ecx9887.member_protocol')}
            </Text>
          </Text>
        </View>
      )}

      <View
        className={classNames('page-deposit-recharge__btn', {
          'is-disabled': noDenom || paying || !payType
        })}
        onClick={onPay}
      >
        {ti('ecx9887.pay_now', [moneyLabel])}
      </View>
    </SpPage>
  )
}

export default RechargeIndex
