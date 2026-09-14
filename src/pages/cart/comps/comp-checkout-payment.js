/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import { useSelector } from 'react-redux'
import { useImmer } from 'use-immer'
import { SpImage } from '@/components'
import { classNames, getDistributorId, pickBy } from '@/utils'
import getPaymentList from '@/utils/payment'
import api from '@/api'
import doc from '@/doc'
import { $t, ti } from '@/i18n'
import './comp-checkout-payment.scss'

// 走 APP_IMAGE_CDN（已上传 OSS），不放本地
const ICON_WALLET = 'pay-wallet.png'
const ICON_WECHAT = 'pay-wechat.png'
const ICON_ALIPAY = 'pay-alipay.png'
const ICON_RADIO_ON = 'radio-checked.png'
const ICON_RADIO_OFF = 'radio-unchecked.png'

const resolvePayIcon = (item) => {
  const code = `${item?.paymentCode || ''}${item?.paymentChannel || ''}`.toLowerCase()
  if (code.includes('alipay')) return ICON_ALIPAY
  if (code.includes('wx') || code.includes('wechat')) return ICON_WECHAT
  return ''
}

/**
 * 结算页内嵌支付方式（F-023 / F-037）
 * - eligible=false 或不开启 / 余额<=0：不展示余额支付
 * - 余额>0 但不足：展示并禁用，提示「余额不足」
 * 样式按 Figma 375×2（node 64:149）
 */
function CompCheckoutPayment(props) {
  const { value = '', orderAmountCent = 0, distributorId, onChange = () => {} } = props
  const { userInfo } = useSelector((state) => state.user)
  const [state, setState] = useImmer({
    payList: [],
    depositEligible: false,
    depositMessage: '',
    loading: false
  })
  const { payList, depositEligible } = state
  const balanceYuan = Number(userInfo?.deposit || 0)
  const orderYuan = Number(orderAmountCent || 0) / 100
  const balanceInsufficient = balanceYuan > 0 && balanceYuan < orderYuan
  const showDeposit = depositEligible && balanceYuan > 0

  useEffect(() => {
    fetchPayments()
  }, [distributorId, orderAmountCent])

  const fetchPayments = async () => {
    const shopId = distributorId ?? getDistributorId() ?? 0
    setState((draft) => {
      draft.loading = true
    })
    try {
      const [{ list }, eligibility] = await Promise.all([
        getPaymentList(shopId),
        api.member.getDepositPayEligibility({ distributor_id: shopId }).catch(() => ({
          eligible: false
        }))
      ])
      const mapped = pickBy(list || [], doc.payment.PAYMENT_ITEM)
      const withoutDeposit = mapped.filter(
        (item) => item.paymentCode !== 'deposit' && item.paymentChannel !== 'deposit'
      )
      const eligible = !!eligibility?.eligible
      setState((draft) => {
        draft.payList = withoutDeposit
        draft.depositEligible = eligible
        draft.depositMessage = eligibility?.message || ''
        draft.loading = false
      })

      const canSelectDeposit = eligible && balanceYuan > 0 && !balanceInsufficient
      if (canSelectDeposit) {
        onChange({
          paymentCode: 'deposit',
          paymentChannel: 'deposit',
          paymentName: $t('ecx9887.balance_pay')
        })
      } else if (withoutDeposit[0]) {
        onChange(withoutDeposit[0])
      }
    } catch (e) {
      setState((draft) => {
        draft.loading = false
        draft.depositEligible = false
      })
    }
  }

  const revalidateDeposit = async () => {
    const shopId = distributorId ?? getDistributorId() ?? 0
    const eligibility = await api.member
      .getDepositPayEligibility({ distributor_id: shopId })
      .catch(() => ({ eligible: false, message: $t('ecx9887.insufficient') }))
    const bal = Number(userInfo?.deposit || 0)
    const order = Number(orderAmountCent || 0) / 100
    if (!eligibility?.eligible) {
      return { ok: false, message: eligibility?.message || $t('ecx9887.not_open') }
    }
    if (bal <= 0) {
      return { ok: false, message: $t('ecx9887.insufficient') }
    }
    if (bal < order) {
      return { ok: false, message: $t('ecx9887.insufficient') }
    }
    return { ok: true }
  }

  useEffect(() => {
    if (typeof props.onReady === 'function') {
      props.onReady({ revalidateDeposit, refresh: fetchPayments })
    }
  })

  const selectPay = (item, disabled) => {
    if (disabled) return
    onChange(item)
  }

  const renderRadio = (checked, disabled) => (
    <SpImage
      className={classNames('comp-checkout-payment__radio', {
        'is-disabled': disabled
      })}
      src={checked && !disabled ? ICON_RADIO_ON : ICON_RADIO_OFF}
      mode='aspectFit'
    />
  )

  return (
    <View className='comp-checkout-payment'>
      <View className='comp-checkout-payment__title'>{$t('ecx9887.select_payment')}</View>

      {showDeposit && (
        <View
          className={classNames('comp-checkout-payment__item', {
            'is-disabled': balanceInsufficient
          })}
          onClick={() =>
            selectPay(
              {
                paymentCode: 'deposit',
                paymentChannel: 'deposit',
                paymentName: $t('ecx9887.balance_pay')
              },
              balanceInsufficient
            )
          }
        >
          <View className='comp-checkout-payment__left'>
            <SpImage className='comp-checkout-payment__icon' src={ICON_WALLET} mode='aspectFit' />
            <Text className='comp-checkout-payment__label'>{$t('ecx9887.balance_pay')}</Text>
          </View>
          <View className='comp-checkout-payment__right'>
            <Text
              className={classNames('comp-checkout-payment__balance', {
                'is-insufficient': balanceInsufficient
              })}
            >
              {balanceInsufficient
                ? $t('ecx9887.insufficient')
                : ti('ecx9887.available_amt', [balanceYuan.toFixed(2)])}
            </Text>
            {renderRadio(value === 'deposit', balanceInsufficient)}
          </View>
        </View>
      )}

      {showDeposit && payList.length > 0 && <View className='comp-checkout-payment__divider' />}

      {payList.map((item) => {
        const icon = resolvePayIcon(item)
        const checked = value === item.paymentCode || value === item.paymentChannel
        return (
          <View
            key={item.paymentCode}
            className='comp-checkout-payment__item'
            onClick={() => selectPay(item, false)}
          >
            <View className='comp-checkout-payment__left'>
              {icon ? (
                <SpImage className='comp-checkout-payment__icon' src={icon} mode='aspectFit' />
              ) : (
                <View className='comp-checkout-payment__icon-placeholder' />
              )}
              <Text className='comp-checkout-payment__label'>{item.paymentName}</Text>
            </View>
            {renderRadio(checked, false)}
          </View>
        )
      })}
    </View>
  )
}

export default CompCheckoutPayment
