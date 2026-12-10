/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import { useSelector, useDispatch } from 'react-redux'
import Taro, { getCurrentInstance } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { SpButton, SpLogin, SpPrice } from '@/components'
import { classNames, navigateTo, showToast, isWeb, getDistributorId } from '@/utils'
import { addCart } from '@/store/slices/cart'
import { ACTIVITY_LIST, BUY_TOOL_BTNS } from '@/consts'
import { fetchUserFavs, addUserFav, deleteUserFav } from '@/store/slices/user'
import api from '@/api'
import { useTranslation, $t } from '@/i18n'
import './comp-buytoolbar.scss'

/** BUY_TOOL_BTNS 的 `key` → i18n 文案键（与 consts 中文一致） */
const BUY_TOOLBAR_TITLE_I18N = {
  notice: '91cdd6e0.46a6b2',
  subscribe: '91cdd6e0.6a26cf',
  addcart: '91cdd6e0.62d369',
  fastbuy: '4d1e9bfe.5fd2f9',
  gift: '91cdd6e0.235979',
  activity_will_start: '91cdd6e0.689272',
  activity_fast_buy: '4d1e9bfe.d8a40b',
  activity_buy: '4d1e9bfe.5fd2f9',
  activity_group_buy: '4d1e9bfe.ccb0dd',
  exchange: '4d1e9bfe.525bb2',
  exchange_point: '4d1e9bfe.525bb2',
  only_show: '91cdd6e0.820df2',
  nostore: '91cdd6e0.7cfe76',
  share: '91cdd6e0.e2829e'
}

function buyToolbarBtnTitle(item) {
  // 参团进 PDP 会带 team_id，按钮应显示「我要参团」而非「我要开团」
  if (item.key === 'activity_group_buy') {
    const { team_id } = getCurrentInstance()?.router?.params || {}
    if (team_id) return $t('0d10d00a.f739a7')
  }
  const k = BUY_TOOLBAR_TITLE_I18N[item.key]
  return k ? $t(k) : item.title
}

function CompGoodsBuyToolbar(props) {
  useTranslation()
  console.log('BUY_TOOL_BTNS', BUY_TOOL_BTNS)
  const {
    onAddCart = () => {},
    onFastBuy = () => {},
    info,
    selectedSku = null,
    presaleView = null,
    distributorId = null,
    onChange = () => {},
    onSubscribe = () => {}
  } = props
  const activePresaleView = presaleView || info?.presaleView
  const currentSku = !info?.nospec ? selectedSku : null
  const stock = currentSku ? currentSku.store : info?.store
  const noticeItemId = currentSku ? currentSku.itemId : info?.itemId
  const { cartCount = 0 } = useSelector((state) => state.cart)
  const { favs = [] } = useSelector((state) => state.user)
  const $instance = getCurrentInstance() || {}
  const dispatch = useDispatch()
  const isEmptyDtid = (v) => v == null || v === '' || v === 'undefined' || v === 'null'
  const resolveDistributorId = () => {
    const routerDtid = $instance?.router?.params?.dtid
    if (!isEmptyDtid(distributorId)) return distributorId
    if (!isEmptyDtid(routerDtid)) return routerDtid
    if (info?.distributorId != null && !isEmptyDtid(info.distributorId)) {
      return info.distributorId
    }
    return getDistributorId()
  }
  const btns = []

  if (!info) {
    return null
  }

  const RenderBtns = () => {
    // 兑换券
    const { card_id } = $instance?.router?.params || {}
    if (card_id) {
      btns.push(BUY_TOOL_BTNS().EX_CHANGE)
      return
    }

    if (info.approveStatus == 'only_show') {
      btns.push(BUY_TOOL_BTNS().ONLY_SHOW)
      return
    }

    if (info.isGift) {
      btns.push(BUY_TOOL_BTNS().GIFT)
      return
    }

    const isPresaleGoods =
      activePresaleView?.isPresale && !ACTIVITY_LIST()[info.activityType]

    if (isPresaleGoods) {
      const presaleBtns = BUY_TOOL_BTNS()
      if (stock <= 0) {
        btns.push(presaleBtns.PRESALE_NO_STORE)
        return
      }
      if (activePresaleView.payPhase === 'not_started') {
        // 已订阅态只认预售专用字段，避免和到货通知订阅混用
        const presaleSubscribed = info.presaleSubscribe
        if (presaleSubscribed) {
          btns.push(presaleBtns.PRESALE_SUBSCRIBED)
        } else {
          btns.push(presaleBtns.PRESALE_SUBSCRIBE)
        }
        return
      }
      if (activePresaleView.payPhase === 'ended') {
        btns.push(presaleBtns.PRESALE_ENDED)
        return
      }
      if (activePresaleView.mode === 'deposit') {
        btns.push({
          ...presaleBtns.PRESALE_DEPOSIT,
          depositCents: activePresaleView.depositAmountCents
        })
      } else {
        btns.push(presaleBtns.PRESALE_FAST_BUY)
      }
      return
    }

    if (stock <= 0) {
      // H5：与 Web 一致展示无货；小程序保留到货通知订阅
      if (isWeb) {
        btns.push(BUY_TOOL_BTNS().NO_STORE)
      } else if (!currentSku && info.subscribe) {
        btns.push(BUY_TOOL_BTNS().SUBSCRIBE)
      } else {
        btns.push(BUY_TOOL_BTNS().NOTICE)
      }
      return
    }

    // 秒杀、拼团、限时特惠
    if (ACTIVITY_LIST()[info.activityType]) {
      if (info.activityType == 'seckill') {
        // 活动即将开始
        if (info.activityInfo.status === 'in_the_notice') {
          btns.push(BUY_TOOL_BTNS().ACTIVITY_WILL_START)
        } else {
          btns.push(BUY_TOOL_BTNS().ACTIVITY_FAST_BUY)
        }
      } else if (info.activityType == 'limited_time_sale') {
        if (info.activityInfo.status === 'in_the_notice') {
          btns.push(BUY_TOOL_BTNS().ACTIVITY_WILL_START)
        } else {
          btns.push(BUY_TOOL_BTNS().ADD_CART, BUY_TOOL_BTNS().ACTIVITY_BUY)
        }
      } else if (info.activityType == 'group') {
        if (info.activityInfo.show_status === 'nostart') {
          btns.push(BUY_TOOL_BTNS().ACTIVITY_WILL_START)
        } else {
          btns.push(BUY_TOOL_BTNS().ACTIVITY_GROUP_BUY)
        }
      }
      return
    }

    btns.push(BUY_TOOL_BTNS().ADD_CART)
    btns.push(BUY_TOOL_BTNS().FAST_BUY)
  }

  RenderBtns()

  const onChangeLogin = async ({ key }) => {
    const { card_id, user_card_id } = $instance?.router?.params
    const subscribeDistributorId = resolveDistributorId()
    console.log('onChangeLogin:', key)
    if (key === 'presale_subscribed') {
      if (!info.presaleSubscribe) return false

      const { confirm } = await Taro.showModal({
        content: $t('c10653e1.a00125'),
        cancelText: $t('61e2d21a.625fb2'),
        confirmText: $t('c29e2520.98cb95')
      })
      if (!confirm) return

      try {
        await api.user.subscribePresale(info.itemId)
        onSubscribe('presale_unsubscribe')
        showToast($t('c73c4371.2111cc'))
      } catch (e) {
        showToast(e?.message || $t('4d9ffcb1.7481a1'))
      }
      return
    }
    if (key === 'presale_subscribe') {
      if (info.presaleSubscribe) return false

      if (isWeb) {
        showToast($t('c10653e1.a00124'))
        return
      }

      try {
        const { template_id } = await api.user.newWxaMsgTmpl({
          temp_name: 'yykweishop',
          source_type: 'presale'
        })
        const tmplIds = Array.isArray(template_id) ? template_id : template_id ? [template_id] : []
        if (!tmplIds.length) {
          showToast($t('c10653e1.a00124'))
          return
        }
        await new Promise((resolve, reject) => {
          Taro.requestSubscribeMessage({
            tmplIds,
            success: resolve,
            fail: reject
          })
        })
        await api.user.subscribePresale(info.itemId)
        onSubscribe('presale_subscribe')
        showToast($t('21544271.9f91d7'))
      } catch (e) {
        const errText = String(e?.errMsg || e?.message || '')
        // 用户拒绝订阅消息时不登记、不置「已订阅」
        if (errText.includes('cancel') || errText.includes('deny')) {
          return
        }
        showToast(errText || $t('c10653e1.a00124'))
      }
    } else if (key == 'notice') {
      if (!currentSku && info.subscribe) return false

      if (isWeb) {
        showToast($t('21544271.a793a0'))
        return
      }

      if (currentSku) {
        const { user_id: subscribed } = await api.user.isSubscribeGoods(noticeItemId, {
          distributor_id: subscribeDistributorId
        })
        if (subscribed) return false
      }
      await api.user.subscribeGoods(noticeItemId, {
        distributor_id: subscribeDistributorId
      })
      const { template_id } = await api.user.newWxaMsgTmpl({
        temp_name: 'yykweishop',
        source_type: 'goods'
      })
      Taro.requestSubscribeMessage({
        tmplIds: template_id,
        success: () => {
          onSubscribe()
          showToast($t('21544271.9f91d7'))
        },
        fail: () => {
          onSubscribe()
        }
      })
    } else if (key == 'exchange') {
      const { itemId } = info
      const { status } = await api.cart.exchangeGood({
        item_id: itemId,
        distributor_id: subscribeDistributorId,
        user_card_id
      })
      if (status) {
        Taro.navigateTo({
          url: `/subpages/marketing/exchange-code?user_card_id=${user_card_id}&card_id=${card_id}`
        })
        return
      }
    } else {
      onChange(key)
    }
  }

  // 收藏
  const onChangeCollection = async () => {
    const { itemId } = info
    const fav = favs.findIndex((item) => item.item_id == itemId) > -1
    if (!fav) {
      await dispatch(addUserFav(itemId))
    } else {
      await dispatch(deleteUserFav(itemId))
    }
    await dispatch(fetchUserFavs())
    showToast(fav ? $t('4d1e9bfe.b46077') : $t('4d1e9bfe.151286'))
  }

  const isFaved = favs.findIndex((item) => item.item_id == info.itemId) > -1
  return (
    <View className='comp-goodsbuytoolbar comp-goodsbuytoolbar--detail'>
      <SpLogin className='shoucang-wrap' onChange={onChangeCollection.bind(this)}>
        <View className='toolbar-item'>
          <Text className={classNames('iconfont', isFaved ? 'icon-star_on' : 'icon-star')}></Text>
        </View>
      </SpLogin>
      <View
        className='toolbar-item'
        onClick={navigateTo.bind(this, '/pages/cart/espier-index?showBack=1')}
      >
        <Text className='iconfont icon-cart'></Text>
        {cartCount > 0 && <Text className='cart-count'>{cartCount}</Text>}
      </View>
      <View
        className={classNames('toolbar-btns', {
          'mutiplte-btn': btns.length > 1
        })}
      >
        {btns.map((item, index) => {
          const isStaticBtn = item.btnStatus === 'disabled'
          if (isStaticBtn) {
            return (
              <View
                className={classNames('btn-item', `btn-${item.btnStatus}`)}
                key={`btn-item__${index}`}
              >
                {buyToolbarBtnTitle(item)}
              </View>
            )
          } else {
            return (
              <SpLogin
                className={classNames('btn-item', `btn-${item.btnStatus}`, {
                  'btn-item--presale-dark':
                    item.key === 'presale_deposit' || item.key === 'presale_subscribe'
                })}
                onChange={onChangeLogin.bind(this, item)}
                key={`btn-item__${index}`}
              >
                <View className='btn-item-txt'>
                  {item.key === 'presale_deposit' && item.depositCents > 0 ? (
                    <View className='presale-deposit-btn'>
                      <SpPrice
                        unit='cent'
                        value={item.depositCents}
                        size={36}
                        weight={600}
                        color='#ffffff'
                      />
                      <Text className='presale-deposit-btn__label'>
                        {buyToolbarBtnTitle(item)}
                      </Text>
                    </View>
                  ) : (
                    buyToolbarBtnTitle(item)
                  )}
                </View>
              </SpLogin>
            )
          }
        })}
      </View>
    </View>
  )
}

CompGoodsBuyToolbar.options = {
  addGlobalClass: true
}

export default CompGoodsBuyToolbar
