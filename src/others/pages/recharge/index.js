/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { useImmer } from 'use-immer'
import { SpPage, SpImage } from '@/components'
import { classNames, isWeixin, isWeb, getDistributorId, pickBy } from '@/utils'
import { useTranslation, $t, ti } from '@/i18n'
import { usePayment } from '@/hooks'
import api from '@/api'
import doc from '@/doc'
import getPaymentList from '@/utils/payment'
import './index.scss'

// 走 APP_IMAGE_CDN（已上传 OSS），不放本地
const ICON_WECHAT = 'pay-wechat.png'
const ICON_ALIPAY = 'pay-alipay.png'
const ICON_RADIO_ON = 'radio-checked.png'
const ICON_RADIO_OFF = 'radio-unchecked.png'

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

const isWxPayItem = (item) => {
  const code = `${item?.pay_type_code || item?.paymentCode || ''}`.toLowerCase()
  const channel = `${item?.pay_channel || item?.paymentChannel || ''}`.toLowerCase()
  return code.includes('wx') || channel.includes('wx')
}

const isAlipayItem = (item) => {
  const code = `${item?.pay_type_code || item?.paymentCode || ''}`.toLowerCase()
  const channel = `${item?.pay_channel || item?.paymentChannel || ''}`.toLowerCase()
  return code.includes('alipay') || channel.includes('alipay')
}

const resolvePayIcon = (item) => {
  if (isAlipayItem(item)) return ICON_ALIPAY
  if (isWxPayItem(item)) return ICON_WECHAT
  return ''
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
  // 小程序稿：不展示支付列表，默认微信支付；H5 展示列表可选
  const showPayList = isWeb && payList.length > 0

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
        // 协议正文：兼容 protocol_content / content / agreement
        draft.protocolContent =
          agreementRes?.protocol_content ||
          agreementRes?.content ||
          agreementRes?.agreement ||
          agreementRes?.protocol ||
          ''
        // 协议为空：不展示勾选，视为可充值（F-034）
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
      // 与 SpCashier / 结算页一致：走 getPaymentList（H5=platform:h5，会带支付宝）
      // 不要再用 order_type=deposit_recharge 二次覆盖，否则常把 alipay 冲掉
      const { list } = await getPaymentList(distributor_id)
      const mapped = pickBy(list || [], doc.payment.PAYMENT_ITEM)
      const finalList = mapped.filter(
        (item) =>
          !['deposit', 'point', 'offline_pay'].includes(item.paymentCode) &&
          !['deposit', 'point', 'offline_pay'].includes(item.paymentChannel)
      )

      // 小程序默认微信支付；H5 取列表第一项
      let defaultItem = finalList[0]
      if (isWeixin) {
        defaultItem = finalList.find(isWxPayItem) || {
          paymentCode: 'wxpay',
          paymentChannel: 'wx_lite',
          paymentName: '微信支付'
        }
      }

      setState((draft) => {
        draft.payList = finalList
        if (defaultItem) {
          draft.payType = defaultItem.paymentCode
          draft.payChannel = defaultItem.paymentChannel || defaultItem.paymentCode
        }
      })
    } catch (e) {
      setState((draft) => {
        draft.payList = []
        if (isWeixin) {
          draft.payType = 'wxpay'
          draft.payChannel = 'wx_lite'
        }
      })
    }
  }

  const giftText = (item) => {
    if (!item || item.ruleType === 'none' || !item.ruleData) return ''
    if (item.ruleType === 'money') return ti('ecx9887.gift_money', [item.ruleData])
    if (item.ruleType === 'point') return ti('ecx9887.gift_point', [item.ruleData])
    return ''
  }

  const openProtocol = (e) => {
    e?.stopPropagation?.()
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

      if (
        isWeixin &&
        (payType === 'wxpay' || payChannel === 'wx_lite' || String(payType).includes('wx'))
      ) {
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
      <View className='page-deposit-recharge__hd'>
        <Text className='page-deposit-recharge__title'>{$t('ecx9887.recharge_amount')}</Text>
        <Text
          className='page-deposit-recharge__link'
          onClick={() => Taro.navigateTo({ url: '/others/pages/recharge/history?type=0' })}
        >
          {$t('ecx9887.recharge_records')} <Text className='page-deposit-recharge__link-arrow at-icon at-icon-chevron-right'></Text>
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
              {index === active && (
                <View className='page-deposit-recharge__check'>
                  <Text className='page-deposit-recharge__check-icon'>✓</Text>
                </View>
              )}
            </View>
          ))}
        </View>
      )}

      {showPayList && (
        <View className='page-deposit-recharge__pay'>
          {payList.map((item, idx) => {
            const code = item.paymentCode
            const name = item.paymentName
            const checked = payType === code
            const icon = resolvePayIcon(item)
            return (
              <View key={code || idx}>
                {idx > 0 && <View className='page-deposit-recharge__pay-divider' />}
                <View
                  className='page-deposit-recharge__pay-item'
                  onClick={() =>
                    setState((draft) => {
                      draft.payType = code
                      draft.payChannel = item.paymentChannel || code
                    })
                  }
                >
                  <View className='page-deposit-recharge__pay-left'>
                    {icon ? (
                      <SpImage
                        className='page-deposit-recharge__pay-icon'
                        src={icon}
                        mode='aspectFit'
                      />
                    ) : (
                      <View className='page-deposit-recharge__pay-icon-placeholder' />
                    )}
                    <Text className='page-deposit-recharge__pay-name'>{name}</Text>
                  </View>
                  <SpImage
                    className='page-deposit-recharge__radio'
                    src={checked ? ICON_RADIO_ON : ICON_RADIO_OFF}
                    mode='aspectFit'
                  />
                </View>
              </View>
            )
          })}
        </View>
      )}

      {!!protocolContent && (
        <View className='page-deposit-recharge__agree'>
          <SpImage
            className='page-deposit-recharge__checkbox'
            src={agreed ? ICON_RADIO_ON : ICON_RADIO_OFF}
            mode='aspectFit'
            onClick={() =>
              setState((draft) => {
                draft.agreed = !draft.agreed
              })
            }
          />
          <View className='page-deposit-recharge__agree-text'>
            <Text>{$t('ecx9887.agree_protocol')}</Text>
            <Text className='page-deposit-recharge__protocol' onClick={openProtocol}>
              {$t('ecx9887.member_protocol')}
            </Text>
          </View>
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
