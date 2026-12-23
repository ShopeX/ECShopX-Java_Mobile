const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'src/utils/availableStore.js'),
  'utf8'
)
const presaleSource = fs.readFileSync(path.resolve(process.cwd(), 'src/doc/presale.js'), 'utf8')
const goodsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/doc/goods.js'), 'utf8')

test('available stock subtracts frozen and never goes below zero', () => {
  expect(source).toMatch(/export function availableStock\(book, frozen\)/)
  expect(source).toMatch(/Math\.max\(0, toStockNum\(book\) - toStockNum\(frozen\)\)/)
})

test('presale list and detail store pickers return available stock', () => {
  expect(presaleSource).toMatch(/availableStock\(raw\.store, raw\.store_frozen\)/)
  expect(presaleSource).toMatch(/presale_stock_frozen/)
})

test('goods detail mappers use available store instead of book store', () => {
  expect(goodsSource).toMatch(/store: presale\.pickDetailStore/)
  expect(goodsSource).toMatch(/store: \(row\) => presale\.pickSpecStore\(raw, row\)/)
  expect(goodsSource).not.toMatch(/store: 'store'/)
})
