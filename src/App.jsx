import { useState, useEffect, useMemo } from 'react'
import { supabase } from './supabase'
import './App.css'
import ExpensesReview from './ExpensesReview'
import FixedAssetsManager from './FixedAssetsManager'
import PerformanceReport from './components/PerformanceReport'
import StockCountManager from './StockCountManager'

const FRONTEND_TABS = ['order', 'prepare', 'manage_orders', 'pack']
const BACKEND_TABS = ['product', 'customer', 'expenses', 'assets', 'performance', 'stock', 'bom']

const readableInputStyle = {
  color: '#111111',
  backgroundColor: '#ffffff',
  WebkitTextFillColor: '#111111',
  opacity: 1
}

function getLocalTodayInputValue() {
  const now = new Date()
  const offsetMs = now.getTimezoneOffset() * 60000
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10)
}

function getOrderDateInputValue(order) {
  const raw = order?.order_date || order?.created_at
  if (!raw) return ''
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return ''
  const offsetMs = parsed.getTimezoneOffset() * 60000
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 10)
}

function formatIsoDateThai(dateStr) {
  if (!dateStr) return '-'
  const parts = String(dateStr).slice(0, 10).split('-')
  if (parts.length !== 3) return String(dateStr)
  const [y, m, d] = parts.map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(dt.getTime())) return String(dateStr)
  return dt.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
}

function sortProductsByOrder(list) {
  return [...(list || [])].sort((a, b) => {
    const orderA = a?.sort_order != null && a?.sort_order !== '' ? Number(a.sort_order) : Number.MAX_SAFE_INTEGER
    const orderB = b?.sort_order != null && b?.sort_order !== '' ? Number(b.sort_order) : Number.MAX_SAFE_INTEGER
    if (orderA !== orderB) return orderA - orderB
    return String(a?.sku || '').localeCompare(String(b?.sku || ''))
  })
}

export default function App() {
  const [activeSheet, setActiveSheet] = useState('frontend') // 'frontend' | 'backend'
  const [activeTab, setActiveTab] = useState('order')

  const [products, setProducts] = useState([])
  const [customers, setCustomers] = useState([])
  const [orders, setOrders] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [popupModal, setPopupModal] = useState(null) // { title, message }

  function openAlertModal(title, msg) {
    setPopupModal({ title: title || 'แจ้งเตือน', message: msg })
  }

  function selectTab(tabKey) {
    setActiveTab(tabKey)
    if (FRONTEND_TABS.includes(tabKey)) {
      setActiveSheet('frontend')
    } else if (BACKEND_TABS.includes(tabKey)) {
      setActiveSheet('backend')
    }
    setMessage('')
    setEditingOrder(null)
    setPrintingOrder(null)
  }

  function handleSwitchSheet(sheetName) {
    setActiveSheet(sheetName)
    setMessage('')
    setEditingOrder(null)
    setPrintingOrder(null)
    if (sheetName === 'frontend' && !FRONTEND_TABS.includes(activeTab)) {
      setActiveTab('order')
    } else if (sheetName === 'backend' && !BACKEND_TABS.includes(activeTab)) {
      setActiveTab('product')
    }
  }

  // ==========================================
  // STATE: 1. บันทึกคำสั่งซื้อ (Create Order)
  // ==========================================
  const [customerName, setCustomerName] = useState('')
  const [quantities, setQuantities] = useState({})
  const [discountAmount, setDiscountAmount] = useState('')
  const [discountNote, setDiscountNote] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('เงินโอน')
  const [markMarketDoneImmediately, setMarkMarketDoneImmediately] = useState(true)
  const [submittingOrder, setSubmittingOrder] = useState(false)

  const [orderStep, setOrderStep] = useState('form')
  const [pendingOrderData, setPendingOrderData] = useState(null)
  const [completedOrderText, setCompletedOrderText] = useState('')

  // ==========================================
  // STATE: 2. เตรียมสินค้า & Partial Shipment
  // ==========================================
  const [shortageInputs, setShortageInputs] = useState({})
  const [prepareResult, setPrepareResult] = useState(null)
  const [confirmingPrepare, setConfirmingPrepare] = useState(false)
  // เก็บผลการจัดสรรจากขั้นตอนเตรียมสินค้า: { [orderId]: { readyItems: [...], backorderItems: [...] } }
  const [orderAllocations, setOrderAllocations] = useState({})
  // เก็บการเลือกส่งรายรายการของจ๋ายในหน้าบรรจุสินค้า: { [orderId]: { [rowKey]: { checked: boolean, qty: number } } }
  const [packSelections, setPackSelections] = useState({})
  // เก็บยอดแพ็กสำรองใน session กรณีฐานข้อมูลยังไม่มีคอลัมน์ packed_qty
  const [localPackedQtyMap, setLocalPackedQtyMap] = useState({})

  // ==========================================
  // STATE: 3. จัดการคำสั่งซื้อ + กระทบยอดเงินสดปิดวัน
  // ==========================================
  const todayStr = useMemo(() => getLocalTodayInputValue(), [])
  const [orderSearch, setOrderSearch] = useState('')
  const [showPackedHistory, setShowPackedHistory] = useState(false)
  const [historyDateFrom, setHistoryDateFrom] = useState(todayStr)
  const [historyDateTo, setHistoryDateTo] = useState(todayStr)
  const [showAllHistoryDates, setShowAllHistoryDates] = useState(false)
  const [historyPaymentFilter, setHistoryPaymentFilter] = useState('all')

  const [actualCashCounted, setActualCashCounted] = useState('')
  const [cashReconcileNote, setCashReconcileNote] = useState('')
  const [savingCashReconcile, setSavingCashReconcile] = useState(false)
  const [reconcileRecords, setReconcileRecords] = useState([])
  const [showReconcileHistory, setShowReconcileHistory] = useState(true)

  const [editingOrder, setEditingOrder] = useState(null)
  const [editOrderCustomer, setEditOrderCustomer] = useState('')
  const [editOrderQuantities, setEditOrderQuantities] = useState({})
  const [editOrderDiscount, setEditOrderDiscount] = useState('')
  const [editOrderDiscountNote, setEditOrderDiscountNote] = useState('')
  const [editOrderPaymentMethod, setEditOrderPaymentMethod] = useState('เงินโอน')
  const [savingEditOrder, setSavingEditOrder] = useState(false)

  // ==========================================
  // STATE: 4. บรรจุสินค้า & Packing List
  // ==========================================
  const [packSearch, setPackSearch] = useState('')
  const [printingOrder, setPrintingOrder] = useState(null)

  // ==========================================
  // STATE: จัดการสินค้า (Product CRUD & Sorting)
  // ==========================================
  const [productSearch, setProductSearch] = useState('')
  const [showInactiveProducts, setShowInactiveProducts] = useState(false)
  const [isEditingProduct, setIsEditingProduct] = useState(false)
  const [savingProduct, setSavingProduct] = useState(false)
  const [productForm, setProductForm] = useState({
    sku: '',
    name: '',
    unit: '',
    selling_price: '',
    wholesale_price: '',
    sort_order: '',
    is_active: true
  })

  // ==========================================
  // STATE: จัดการลูกค้า (Customer CRUD)
  // ==========================================
  const [customerSearch, setCustomerSearch] = useState('')
  const [showInactiveCustomers, setShowInactiveCustomers] = useState(false)
  const [isEditingCustomer, setIsEditingCustomer] = useState(false)
  const [savingCustomer, setSavingCustomer] = useState(false)
  const [customerForm, setCustomerForm] = useState({
    id: null,
    name: '',
    phone: '',
    address: '',
    note: '',
    customer_type: 'retail',
    is_active: true
  })

  // ==========================================
  // STATE: จัดการสูตรผลิต & วัตถุดิบ (BOM & Materials)
  // ==========================================
  const [materials, setMaterials] = useState([])
  const [bomHeaders, setBomHeaders] = useState([])
  const [selectedBomProductSku, setSelectedBomProductSku] = useState('')
  const [bomRecipeName, setBomRecipeName] = useState('สูตรมาตรฐาน')
  const [bomBatchYield, setBomBatchYield] = useState('1')
  const [bomNotes, setBomNotes] = useState('')
  const [bomDraftItems, setBomDraftItems] = useState([])
  const [savingBom, setSavingBom] = useState(false)

  const [isEditingMaterial, setIsEditingMaterial] = useState(false)
  const [savingMaterial, setSavingMaterial] = useState(false)
  const [materialForm, setMaterialForm] = useState({
    id: null,
    name: '',
    unit: '',
    purchase_price: '',
    purchase_qty: '1',
    account_code: '5101',
    notes: '',
    is_active: true
  })

  useEffect(() => {
    fetchAllData()
  }, [])

  async function fetchAllData() {
    try {
      setLoading(true)
      await Promise.all([
        fetchProducts(),
        fetchCustomers(),
        fetchOrders(),
        fetchMovements(),
        fetchMaterials(),
        fetchBomHeaders(),
        fetchReconcileRecords()
      ])
    } catch (error) {
      console.error('Error fetching data:', error.message)
    } finally {
      setLoading(false)
    }
  }

  async function fetchProducts() {
    const { data, error } = await supabase
      .from('products')
      .select('*')
    if (error) throw error
    setProducts(sortProductsByOrder(data || []))
  }

  async function fetchCustomers() {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .order('name', { ascending: true })
    if (error) throw error
    setCustomers(data || [])
  }

  async function fetchOrders() {
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('id', { ascending: false })
    if (error) throw error
    setOrders(data || [])
  }

  async function fetchMovements() {
    const { data, error } = await supabase
      .from('inventory_movements')
      .select('product_id, movement_type, quantity, created_at, reference_no')
      .order('created_at', { ascending: true })
      .limit(2000)
    if (error) {
      console.warn('fetchMovements:', error.message)
      return
    }
    setMovements(data || [])
  }

  async function fetchMaterials() {
    const { data, error } = await supabase
      .from('materials')
      .select('*')
      .order('id', { ascending: true })
    if (error) {
      console.warn('fetchMaterials:', error.message)
      return
    }
    setMaterials(data || [])
  }

  async function fetchBomHeaders() {
    const { data, error } = await supabase
      .from('product_bom_headers')
      .select('*, product_bom_items(*)')
      .order('id', { ascending: true })
    if (error) {
      console.warn('fetchBomHeaders:', error.message)
      return
    }
    setBomHeaders(data || [])
  }

  async function fetchReconcileRecords() {
    const { data, error } = await supabase
      .from('daily_cash_reconciliations')
      .select('*')
      .order('reconcile_date', { ascending: false })
      .limit(60)
    if (error) {
      console.warn('fetchReconcileRecords:', error.message)
      return
    }
    setReconcileRecords(data || [])
  }

  useEffect(() => {
    if (!showPackedHistory || showAllHistoryDates) return
    if (!historyDateFrom || historyDateFrom !== historyDateTo) return
    const saved = reconcileRecords.find(r => r.reconcile_date === historyDateFrom)
    if (saved) {
      setActualCashCounted(String(saved.actual_cash_amount ?? ''))
      setCashReconcileNote(saved.note || '')
    } else {
      setActualCashCounted('')
      setCashReconcileNote('')
    }
  }, [showPackedHistory, showAllHistoryDates, historyDateFrom, historyDateTo, reconcileRecords])

  function getItemPackedQty(item) {
    if (item?.id && localPackedQtyMap[item.id] !== undefined) {
      return Number(localPackedQtyMap[item.id]) || 0
    }
    return Number(item?.packed_qty) || 0
  }

  function getItemRemainingQty(item) {
    const ordered = Number(item?.quantity) || 0
    const packed = getItemPackedQty(item)
    return Math.max(0, ordered - packed)
  }

  const availableStockBySku = useMemo(() => {
    const runningByProductId = {}
    const sortedMovements = [...movements].sort(
      (a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0)
    )

    sortedMovements.forEach(m => {
      if (!m.product_id) return
      const qty = Number(m.quantity) || 0
      if (runningByProductId[m.product_id] === undefined) {
        runningByProductId[m.product_id] = 0
      }
      if (m.movement_type === 'IN') {
        runningByProductId[m.product_id] += qty
      } else if (m.movement_type === 'OUT') {
        runningByProductId[m.product_id] -= qty
      } else if (m.movement_type === 'ADJUST') {
        runningByProductId[m.product_id] += qty
      }
    })

    const soldBySku = {}
    orders
      .filter(o => o.is_cancelled !== true && !String(o.status || '').toLowerCase().includes('cancel'))
      .forEach(o => {
        ;(o.order_items || []).forEach(item => {
          if (!item.product_sku) return
          soldBySku[item.product_sku] = (soldBySku[item.product_sku] || 0) + (Number(item.quantity) || 0)
        })
      })

    const result = {}
    products.forEach(p => {
      const baseQty = runningByProductId[p.id] ?? (Number(p.current_stock) || 0)
      const soldQty = soldBySku[p.sku] || 0
      const net = baseQty - soldQty
      result[p.sku] = net > 0 ? Number(net.toFixed(2)) : 0
    })
    return result
  }, [movements, orders, products])

  function formatStockParens(sku) {
    const qty = availableStockBySku[sku] ?? 0
    const formatted = Number.isInteger(qty) ? String(qty) : qty.toFixed(2)
    return `(${formatted})`
  }

  function findActiveCustomerByName(name) {
    const trimmed = (name || '').trim().toLowerCase()
    if (!trimmed) return null
    return customers.find(
      c => c.is_active !== false && c.name.toLowerCase() === trimmed
    ) || null
  }

  function getCustomerTypeByName(name) {
    return findActiveCustomerByName(name)?.customer_type || 'retail'
  }

  function getCustomerTypeLabel(type) {
    if (type === 'partner') return '🤝 พาร์ทเนอร์'
    if (type === 'market') return '🏪 ตลาดนัด'
    return '👤 ทั่วไป'
  }

  function getEffectiveUnitPrice(product, custName) {
    const custType = getCustomerTypeByName(custName)
    const wholesale = Number(product.wholesale_price)
    if (custType === 'partner' && !Number.isNaN(wholesale) && wholesale > 0) {
      return wholesale
    }
    return Number(product.selling_price) || 0
  }

  const activeOrders = orders.filter(o => o.is_cancelled !== true)
  const pendingFulfillmentOrders = activeOrders.filter(o => o.pa_done !== true)
  const packedOrders = activeOrders.filter(o => o.pa_done === true)

  // คืนรายการ "พร้อมส่งตามระบบ" และ "ค้างส่งตามระบบ" ของบิลนั้น
  function getOrderSystemAllocation(order) {
    const alloc = orderAllocations[order.id]
    if (alloc) {
      return {
        readyItems: alloc.readyItems || [],
        backorderItems: alloc.backorderItems || [],
        hasPreviouslyPacked: (order.order_items || []).some(it => getItemPackedQty(it) > 0)
      }
    }

    const readyItems = []
    let hasPreviouslyPacked = false
    ;(order.order_items || []).forEach(item => {
      const packed = getItemPackedQty(item)
      if (packed > 0) hasPreviouslyPacked = true
      const rem = getItemRemainingQty(item)
      if (rem > 0) {
        const prod = products.find(p => p.sku === item.product_sku)
        readyItems.push({
          itemId: item.id,
          sku: item.product_sku,
          name: item.product_name,
          unit: prod ? prod.unit : 'หน่วย',
          qty: rem,
          maxQty: rem,
          orderedQty: Number(item.quantity) || 0,
          alreadyPackedQty: packed
        })
      }
    })

    return {
      readyItems,
      backorderItems: [],
      hasPreviouslyPacked
    }
  }

  function getPackRowKey(item, idx) {
    return item.itemId ? `id_${item.itemId}` : `${item.sku}_${idx}`
  }

  // คืนรายการที่ถูกติ๊กเลือกให้ส่งจริงในรอบนี้ และรายการที่ยังค้างส่ง (รวมตัวที่ไม่ได้ติ๊กส่งรอบนี้ด้วย)
  function getOrderPackBreakdown(order) {
    const sysAlloc = getOrderSystemAllocation(order)
    const orderSelMap = packSelections[order.id] || {}

    const selectedToShipNow = []
    const heldBackThisRound = []

    sysAlloc.readyItems.forEach((item, idx) => {
      const key = getPackRowKey(item, idx)
      const sel = orderSelMap[key]
      const isChecked = sel ? Boolean(sel.checked) : true
      const rawQty = sel && sel.qty !== undefined ? Number(sel.qty) : item.qty
      const shipQty = isChecked ? Math.max(0, Math.min(item.qty, Number.isNaN(rawQty) ? item.qty : rawQty)) : 0
      const holdQty = Math.max(0, item.qty - shipQty)

      if (isChecked && shipQty > 0) {
        selectedToShipNow.push({
          ...item,
          qty: shipQty
        })
      }

      if (holdQty > 0) {
        heldBackThisRound.push({
          itemId: item.itemId,
          sku: item.sku,
          name: item.name,
          unit: item.unit,
          missingQty: holdQty,
          reason: !isChecked ? 'defer_by_packer' : 'partial_qty'
        })
      }
    })

    const combinedBackorder = [...heldBackThisRound, ...sysAlloc.backorderItems]
    const isPartial = combinedBackorder.length > 0 || sysAlloc.hasPreviouslyPacked

    return {
      candidateItems: sysAlloc.readyItems,
      readyItems: selectedToShipNow,
      backorderItems: combinedBackorder,
      isPartial
    }
  }

  function handleTogglePackItemCheck(order, item, idx, checked) {
    const key = getPackRowKey(item, idx)
    setPackSelections(prev => {
      const currentOrderMap = prev[order.id] || {}
      const existing = currentOrderMap[key]
      const nextQty = existing && Number(existing.qty) > 0 ? Math.min(item.qty, Number(existing.qty)) : item.qty
      return {
        ...prev,
        [order.id]: {
          ...currentOrderMap,
          [key]: {
            checked,
            qty: nextQty
          }
        }
      }
    })
  }

  function handleChangePackItemQty(order, item, idx, nextVal) {
    const key = getPackRowKey(item, idx)
    const parsed = Number(nextVal)
    const clamped = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(item.qty, parsed))
    setPackSelections(prev => {
      const currentOrderMap = prev[order.id] || {}
      return {
        ...prev,
        [order.id]: {
          ...currentOrderMap,
          [key]: {
            checked: clamped > 0,
            qty: clamped
          }
        }
      }
    })
  }

  // บิลที่พร้อมบรรจุในขั้นตอนที่ 4
  const packableOrders = useMemo(() => {
    return pendingFulfillmentOrders.filter(o => {
      const alloc = orderAllocations[o.id]
      if (alloc) {
        return alloc.readyItems && alloc.readyItems.length > 0
      }
      const remItems = (o.order_items || []).filter(item => getItemRemainingQty(item) > 0)
      return remItems.length > 0
    })
  }, [pendingFulfillmentOrders, orderAllocations, localPackedQtyMap])

  // ==========================================
  // LOGIC: 1. บันทึกคำสั่งซื้อ (Create Order)
  // ==========================================
  const activeProducts = useMemo(
    () => sortProductsByOrder(products.filter(p => p.is_active !== false)),
    [products]
  )
  const activeCustomers = customers.filter(c => c.is_active !== false)
  const selectedCustomerType = getCustomerTypeByName(customerName)

  function handleQuantityChange(sku, value) {
    setQuantities(prev => ({ ...prev, [sku]: value }))
  }

  function handleStepQuantity(sku, delta) {
    setQuantities(prev => {
      const currentNum = Number(prev[sku]) || 0
      const nextNum = Math.max(0, currentNum + delta)
      return {
        ...prev,
        [sku]: nextNum > 0 ? String(nextNum) : ''
      }
    })
  }

  const subtotalOrderAmount = activeProducts.reduce((sum, p) => {
    const qty = Number(quantities[p.sku]) || 0
    const unitPrice = getEffectiveUnitPrice(p, customerName)
    return sum + (unitPrice * qty)
  }, 0)

  const confirmDiscountNum = Math.max(0, Number(discountAmount) || 0)
  const confirmNetTotal = Math.max(0, subtotalOrderAmount - confirmDiscountNum)

  function handleReviewOrder(e) {
    e.preventDefault()
    const trimmedCustomerName = customerName.trim()
    if (!trimmedCustomerName) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกหรือเลือกชื่อลูกค้าก่อนครับ')
      return
    }

    const orderedItems = activeProducts
      .map(p => ({
        product: p,
        qty: Number(quantities[p.sku]) || 0,
        unitPrice: getEffectiveUnitPrice(p, trimmedCustomerName)
      }))
      .filter(item => item.qty > 0)

    if (orderedItems.length === 0) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณาใส่จำนวนสินค้าอย่างน้อย 1 รายการครับ')
      return
    }

    const customerInfo = findActiveCustomerByName(trimmedCustomerName)
    const custType = customerInfo?.customer_type || 'retail'
    const subTotal = orderedItems.reduce((sum, item) => sum + (item.unitPrice * item.qty), 0)

    setPendingOrderData({
      customerName: trimmedCustomerName,
      customerType: custType,
      customerPhone: customerInfo ? customerInfo.phone : '-',
      customerAddress: customerInfo ? customerInfo.address : '-',
      items: orderedItems,
      subtotalAmount: subTotal,
      isMarketInstantDone: custType === 'market' && markMarketDoneImmediately
    })

    setMessage('')
    setOrderStep('confirm')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleConfirmSaveOrder() {
    if (!pendingOrderData) return

    const chosenPayment = paymentMethod === 'เงินสด' ? 'เงินสด' : 'เงินโอน'

    try {
      setSubmittingOrder(true)
      setMessage('')

      const {
        customerName: cName,
        items,
        subtotalAmount,
        isMarketInstantDone
      } = pendingOrderData

      const disc = Math.max(0, Number(discountAmount) || 0)
      const discNote = discountNote.trim()
      const totalAmount = Math.max(0, subtotalAmount - disc)

      const existingCust = findActiveCustomerByName(cName)
      if (!existingCust) {
        await supabase.from('customers').insert([{
          name: cName,
          customer_type: 'retail',
          is_active: true
        }])
        await fetchCustomers()
      }

      const orderPayload = {
        customer_name: cName,
        subtotal_amount: subtotalAmount,
        discount_amount: disc,
        discount_note: discNote || null,
        total_amount: totalAmount,
        payment_method: chosenPayment,
        status: isMarketInstantDone ? 'Completed' : 'Pending',
        vi_done: isMarketInstantDone ? true : false,
        vo_done: false,
        pi_done: false,
        pa_done: isMarketInstantDone ? true : false,
        is_cancelled: false
      }

      let { data: orderData, error: orderError } = await supabase
        .from('orders')
        .insert([orderPayload])
        .select()

      if (orderError && String(orderError.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = orderPayload
        const retryRes = await supabase
          .from('orders')
          .insert([fallbackPayload])
          .select()
        orderData = retryRes.data
        orderError = retryRes.error
      }

      if (orderError) throw orderError
      const newOrderId = orderData[0].id

      const itemsToInsert = items.map(item => ({
        order_id: newOrderId,
        product_sku: item.product.sku,
        product_name: item.product.name,
        quantity: item.qty,
        packed_qty: isMarketInstantDone ? item.qty : 0,
        price_unit: item.unitPrice,
        subtotal: item.unitPrice * item.qty
      }))

      let { error: itemError } = await supabase.from('order_items').insert(itemsToInsert)
      if (itemError && String(itemError.message || '').includes('packed_qty')) {
        const fallbackItems = itemsToInsert.map(({ packed_qty, ...rest }) => rest)
        const retryItems = await supabase.from('order_items').insert(fallbackItems)
        itemError = retryItems.error
      }
      if (itemError) throw itemError

      let summaryText = `🌱 ฟาร์มเป็นธรรม - ยืนยันคำสั่งซื้อ\n`
      summaryText += `------------------------------------\n`
      summaryText += `🧾 เลขที่บิล: #${newOrderId}\n`
      summaryText += `👤 ลูกค้า: ${cName}\n`
      summaryText += `💳 การรับเงิน: ${chosenPayment}\n`
      summaryText += `📅 วันที่: ${new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}\n`
      summaryText += `------------------------------------\n`
      summaryText += `📦 รายการสินค้า:\n`
      items.forEach((item, idx) => {
        summaryText += `${idx + 1}. ${item.product.name} x ${item.qty} ${item.product.unit} (@${item.unitPrice.toLocaleString()}) = ${(item.unitPrice * item.qty).toLocaleString()} บาท\n`
      })
      summaryText += `------------------------------------\n`
      summaryText += `💵 ยอดรวมสินค้า: ${subtotalAmount.toLocaleString()} บาท\n`
      if (disc > 0) {
        summaryText += `🏷️ ส่วนลดท้ายบิล: -${disc.toLocaleString()} บาท${discNote ? ` (${discNote})` : ''}\n`
      }
      summaryText += `💰 ยอดสุทธิทั้งสิ้น: ${totalAmount.toLocaleString()} บาท\n`
      summaryText += `🙏 ขอบพระคุณที่อุดหนุนฟาร์มเป็นธรรมครับ ❤️`

      setCompletedOrderText(summaryText)
      setOrderStep('success')
      await fetchOrders()
    } catch (error) {
      setMessage('❌ เกิดข้อผิดพลาดในการบันทึก: ' + error.message)
      setOrderStep('confirm')
    } finally {
      setSubmittingOrder(false)
    }
  }

  function handleCancelOrder() {
    setOrderStep('form')
  }

  function handleBackToMainMenu() {
    setCustomerName('')
    setQuantities({})
    setDiscountAmount('')
    setDiscountNote('')
    setPaymentMethod('เงินโอน')
    setMarkMarketDoneImmediately(true)
    setPendingOrderData(null)
    setCompletedOrderText('')
    setOrderStep('form')
    setActiveSheet('frontend')
    setActiveTab('order')
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ==========================================
  // LOGIC: 2. เตรียมสินค้า & จัดสรรตามยอดของขาดจริง
  // ==========================================
  function buildPrepareProductSummary() {
    const summaryMap = {}

    pendingFulfillmentOrders.forEach(order => {
      if (!order.order_items) return
      order.order_items.forEach(item => {
        const remQty = getItemRemainingQty(item)
        if (remQty <= 0) return

        const sku = item.product_sku
        const productInfo = products.find(p => p.sku === sku)
        const unit = productInfo ? productInfo.unit : 'หน่วย'

        if (!summaryMap[sku]) {
          summaryMap[sku] = {
            sku,
            name: item.product_name,
            unit,
            totalQty: 0
          }
        }
        summaryMap[sku].totalQty += remQty
      })
    })

    return sortProductsByOrder(
      Object.values(summaryMap).map(row => {
        const prod = products.find(p => p.sku === row.sku)
        return { ...row, sort_order: prod?.sort_order }
      })
    )
  }

  const prepareProductSummary = buildPrepareProductSummary()

  async function handleConfirmPrepare(e) {
    e.preventDefault()
    try {
      setConfirmingPrepare(true)
      setMessage('')

      const shortageBySku = {}
      let hasAnyShortage = false

      prepareProductSummary.forEach(row => {
        const rawShort = Number(shortageInputs[row.sku]) || 0
        const clampedShort = Math.max(0, Math.min(rawShort, row.totalQty))
        if (clampedShort > 0) {
          hasAnyShortage = true
          shortageBySku[row.sku] = clampedShort
        }
      })

      if (pendingFulfillmentOrders.length > 0) {
        const orderIds = pendingFulfillmentOrders.map(o => o.id)
        const { error } = await supabase
          .from('orders')
          .update({ vi_done: true })
          .in('id', orderIds)
        if (error) throw error
        await fetchOrders()
      }

      const availableBySku = {}
      prepareProductSummary.forEach(row => {
        const shortQty = shortageBySku[row.sku] || 0
        availableBySku[row.sku] = row.totalQty - shortQty
      })

      const sortedOrdersAsc = [...pendingFulfillmentOrders].sort((a, b) => a.id - b.id)
      const orderShortageList = []
      const nextAllocations = {}

      sortedOrdersAsc.forEach(order => {
        if (!order.order_items || order.order_items.length === 0) return

        const readyItems = []
        const backorderItems = []

        order.order_items.forEach(item => {
          const remainingQty = getItemRemainingQty(item)
          if (remainingQty <= 0) return

          const sku = item.product_sku
          const productInfo = products.find(p => p.sku === sku)
          const unit = productInfo ? productInfo.unit : 'หน่วย'
          const availableQty = availableBySku[sku] ?? remainingQty

          const allocatedQty = Math.min(remainingQty, Math.max(0, availableQty))
          availableBySku[sku] = Math.max(0, availableQty - allocatedQty)

          const missingQty = remainingQty - allocatedQty

          if (allocatedQty > 0) {
            readyItems.push({
              itemId: item.id,
              sku,
              name: item.product_name,
              unit,
              qty: allocatedQty,
              maxQty: allocatedQty,
              orderedQty: Number(item.quantity) || 0,
              alreadyPackedQty: getItemPackedQty(item)
            })
          }

          if (missingQty > 0) {
            backorderItems.push({
              itemId: item.id,
              sku,
              name: item.product_name,
              unit,
              missingQty
            })
          }
        })

        nextAllocations[order.id] = {
          readyItems,
          backorderItems
        }

        if (backorderItems.length > 0) {
          orderShortageList.push({
            orderId: order.id,
            customerName: order.customer_name,
            readyCount: readyItems.length,
            items: backorderItems
          })
        }
      })

      setOrderAllocations(nextAllocations)
      setPackSelections({})

      if (!hasAnyShortage) {
        setPrepareResult('ready')
        return
      }

      let msgText = `🌱 ฟาร์มเป็นธรรม - แจ้งรายการสินค้าที่ขาดจริง\n`
      msgText += `------------------------------------\n`
      orderShortageList.forEach(entry => {
        msgText += `🧾 Order #${entry.orderId} | ลูกค้า: ${entry.customerName}`
        msgText += entry.readyCount > 0
          ? ` (ส่งตัวที่พร้อมก่อนได้ ${entry.readyCount} รายการ)\n`
          : ` (รอของเข้าทั้งหมด)\n`
        entry.items.forEach((m, idx) => {
          msgText += `   ${idx + 1}. ${m.name} ขาดจริง ${m.missingQty} ${m.unit}\n`
        })
        msgText += `------------------------------------\n`
      })
      msgText += `🙏 ขออภัยในความไม่สะดวกครับ หากต้องการเลือกส่งเฉพาะบางรายการสามารถติ๊กเลือกได้ในหน้าบรรจุสินค้าครับ`

      setPrepareResult({ text: msgText })
    } catch (error) {
      setMessage('❌ บันทึกผลการเตรียมสินค้าไม่สำเร็จ: ' + error.message)
    } finally {
      setConfirmingPrepare(false)
    }
  }

  // ==========================================
  // LOGIC: 3. จัดการคำสั่งซื้อ + กระทบยอดเงินสดปิดวัน
  // ==========================================
  const displayedOrdersInManage = showPackedHistory ? packedOrders : pendingFulfillmentOrders

  const dateAndSearchFilteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase()
    return displayedOrdersInManage.filter(o => {
      const matchesSearch =
        !q ||
        String(o.customer_name || '').toLowerCase().includes(q) ||
        String(o.id).includes(q)

      if (!matchesSearch) return false

      if (showPackedHistory && !showAllHistoryDates) {
        const orderDay = getOrderDateInputValue(o)
        if (!orderDay) return false
        if (historyDateFrom && orderDay < historyDateFrom) return false
        if (historyDateTo && orderDay > historyDateTo) return false
      }

      return true
    })
  }, [
    displayedOrdersInManage,
    orderSearch,
    showPackedHistory,
    showAllHistoryDates,
    historyDateFrom,
    historyDateTo
  ])

  const paymentBreakdown = useMemo(() => {
    let cashTotal = 0
    let cashCount = 0
    let transferTotal = 0
    let transferCount = 0
    let unassignedTotal = 0
    let unassignedCount = 0

    dateAndSearchFilteredOrders.forEach(o => {
      const amt = Number(o.total_amount) || 0
      const pm = String(o.payment_method || '').trim()
      const hasCash = pm.includes('เงินสด')
      const hasTransfer = pm.includes('เงินโอน')

      if (hasCash && !hasTransfer) {
        cashTotal += amt
        cashCount += 1
      } else if (hasTransfer && !hasCash) {
        transferTotal += amt
        transferCount += 1
      } else if (hasCash && hasTransfer) {
        cashTotal += amt
        cashCount += 1
      } else {
        unassignedTotal += amt
        unassignedCount += 1
      }
    })

    return {
      cashTotal,
      cashCount,
      transferTotal,
      transferCount,
      unassignedTotal,
      unassignedCount
    }
  }, [dateAndSearchFilteredOrders])

  const filteredManageableOrders = useMemo(() => {
    if (!showPackedHistory || historyPaymentFilter === 'all') {
      return dateAndSearchFilteredOrders
    }
    return dateAndSearchFilteredOrders.filter(o => {
      const pm = String(o.payment_method || '').trim()
      const hasCash = pm.includes('เงินสด')
      const hasTransfer = pm.includes('เงินโอน')
      if (historyPaymentFilter === 'cash') return hasCash
      if (historyPaymentFilter === 'transfer') return hasTransfer && !hasCash
      if (historyPaymentFilter === 'unassigned') return !hasCash && !hasTransfer
      return true
    })
  }, [dateAndSearchFilteredOrders, showPackedHistory, historyPaymentFilter])

  const filteredSalesSummaryAmount = useMemo(() => {
    return filteredManageableOrders.reduce(
      (sum, o) => sum + (Number(o.total_amount) || 0),
      0
    )
  }, [filteredManageableOrders])

  const hasTypedActualCash = actualCashCounted.trim() !== '' && !Number.isNaN(Number(actualCashCounted))
  const actualCashNum = hasTypedActualCash ? Number(actualCashCounted) : 0
  const cashDifference = actualCashNum - paymentBreakdown.cashTotal

  function handleLoadReconcileRow(rec) {
    if (!rec) return
    setShowAllHistoryDates(false)
    if (rec.reconcile_date) {
      setHistoryDateFrom(rec.reconcile_date)
      setHistoryDateTo(rec.reconcile_date)
    }
    setActualCashCounted(rec.actual_cash_amount != null ? String(rec.actual_cash_amount) : '')
    setCashReconcileNote(rec.note || '')
    setMessage(`📌 โหลดข้อมูลปิดยอดวันที่ ${formatIsoDateThai(rec.reconcile_date)} ขึ้นมาตรวจสอบแล้วครับ`)
  }

  async function handleSaveCashReconciliation() {
    if (!hasTypedActualCash) {
      setMessage('❌ กรุณากรอกจำนวนเงินสดที่นับได้จริงในกระเป๋าก่อนบันทึกครับ')
      return
    }
    const targetDate = !showAllHistoryDates && historyDateFrom ? historyDateFrom : todayStr

    try {
      setSavingCashReconcile(true)
      setMessage('')

      const payload = {
        reconcile_date: targetDate,
        system_cash_amount: paymentBreakdown.cashTotal,
        system_transfer_amount: paymentBreakdown.transferTotal,
        system_unassigned_amount: paymentBreakdown.unassignedTotal,
        actual_cash_amount: actualCashNum,
        difference_amount: cashDifference,
        note: cashReconcileNote.trim() || null,
        updated_at: new Date().toISOString()
      }

      const { error } = await supabase
        .from('daily_cash_reconciliations')
        .upsert([payload], { onConflict: 'reconcile_date' })

      if (error) throw error

      await fetchReconcileRecords()
      const diffText =
        cashDifference === 0
          ? 'ยอดเงินสดตรงกันพอดี (0 บาท)'
          : cashDifference < 0
          ? `เงินสดขาด ${Math.abs(cashDifference).toLocaleString()} บาท`
          : `เงินสดเกิน +${cashDifference.toLocaleString()} บาท`
      setMessage(`✅ บันทึกการกระทบยอดเงินสดวันที่ ${targetDate} เรียบร้อยแล้ว (${diffText})`)
    } catch (error) {
      setMessage(
        '⚠️ คำนวณส่วนต่างเรียบร้อย แต่ยังบันทึกประวัติลงตารางไม่ได้: ' +
          error.message
      )
    } finally {
      setSavingCashReconcile(false)
    }
  }

  const editableProductsInOrder = useMemo(() => {
    const existingSkusInEdit = new Set(
      (editingOrder?.order_items || [])
        .filter(item => (Number(item.quantity) || 0) > 0)
        .map(item => item.product_sku)
    )
    const extraInactiveProducts = sortProductsByOrder(
      products.filter(p => p.is_active === false && existingSkusInEdit.has(p.sku))
    )
    return [...activeProducts, ...extraInactiveProducts]
  }, [activeProducts, products, editingOrder])

  const editOrderSelectedCustomerType = getCustomerTypeByName(editOrderCustomer)

  const editOrderSubtotal = useMemo(() => {
    return editableProductsInOrder.reduce((sum, p) => {
      const qty = Number(editOrderQuantities[p.sku]) || 0
      const unitPrice = getEffectiveUnitPrice(p, editOrderCustomer)
      return sum + (unitPrice * qty)
    }, 0)
  }, [editableProductsInOrder, editOrderQuantities, editOrderCustomer])

  const editOrderDiscountNum = Math.max(0, Number(editOrderDiscount) || 0)
  const editOrderNetTotal = Math.max(0, editOrderSubtotal - editOrderDiscountNum)

  function handleEditOrderQuantityChange(sku, value) {
    setEditOrderQuantities(prev => ({ ...prev, [sku]: value }))
  }

  function handleStepEditOrderQuantity(sku, delta) {
    setEditOrderQuantities(prev => {
      const currentNum = Number(prev[sku]) || 0
      const nextNum = Math.max(0, currentNum + delta)
      return {
        ...prev,
        [sku]: nextNum > 0 ? String(nextNum) : ''
      }
    })
  }

  function handleStartEditOrder(order) {
    if (order.is_cancelled) return
    setEditingOrder(order)
    setEditOrderCustomer(order.customer_name)
    setEditOrderDiscount(order.discount_amount ? String(order.discount_amount) : '')
    setEditOrderDiscountNote(order.discount_note || '')
    const pm = String(order.payment_method || '')
    setEditOrderPaymentMethod(pm.includes('เงินสด') ? 'เงินสด' : 'เงินโอน')

    const initialQty = {}
    if (order.order_items) {
      order.order_items.forEach(item => {
        initialQty[item.product_sku] = item.quantity > 0 ? String(item.quantity) : ''
      })
    }
    setEditOrderQuantities(initialQty)
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSaveEditedOrder(e) {
    e.preventDefault()
    if (!editingOrder || editingOrder.is_cancelled) return

    const trimmedCust = editOrderCustomer.trim()
    if (!trimmedCust) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกชื่อลูกค้าครับ')
      return
    }

    const updatedItems = editableProductsInOrder
      .map(p => ({
        product: p,
        qty: Number(editOrderQuantities[p.sku]) || 0,
        unitPrice: getEffectiveUnitPrice(p, trimmedCust)
      }))
      .filter(item => item.qty > 0)

    if (updatedItems.length === 0) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'บิลต้องมีสินค้าอย่างน้อย 1 รายการครับ')
      return
    }

    const newSubtotal = updatedItems.reduce(
      (sum, item) => sum + (item.unitPrice * item.qty),
      0
    )
    const newDiscount = Math.max(0, Number(editOrderDiscount) || 0)
    const newTotal = Math.max(0, newSubtotal - newDiscount)
    const newPaymentLabel = editOrderPaymentMethod === 'เงินสด' ? 'เงินสด' : 'เงินโอน'

    const oldPackedBySku = {}
    ;(editingOrder.order_items || []).forEach(oldItem => {
      oldPackedBySku[oldItem.product_sku] = getItemPackedQty(oldItem)
    })

    try {
      setSavingEditOrder(true)
      setMessage('')

      const updatePayload = {
        customer_name: trimmedCust,
        subtotal_amount: newSubtotal,
        discount_amount: newDiscount,
        discount_note: editOrderDiscountNote.trim() || null,
        total_amount: newTotal,
        payment_method: newPaymentLabel
      }

      let { error: updateOrderError } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', editingOrder.id)

      if (updateOrderError && String(updateOrderError.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = updatePayload
        const retryRes = await supabase
          .from('orders')
          .update(fallbackPayload)
          .eq('id', editingOrder.id)
        updateOrderError = retryRes.error
      }

      if (updateOrderError) throw updateOrderError

      const { error: deleteItemsError } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', editingOrder.id)
      if (deleteItemsError) throw deleteItemsError

      const newItemsPayload = updatedItems.map(item => {
        const preservedPacked = Math.min(item.qty, oldPackedBySku[item.product.sku] || 0)
        return {
          order_id: editingOrder.id,
          product_sku: item.product.sku,
          product_name: item.product.name,
          quantity: item.qty,
          packed_qty: preservedPacked,
          price_unit: item.unitPrice,
          subtotal: item.unitPrice * item.qty
        }
      })

      let { error: insertItemsError } = await supabase
        .from('order_items')
        .insert(newItemsPayload)

      if (insertItemsError && String(insertItemsError.message || '').includes('packed_qty')) {
        const fallbackInsertItems = newItemsPayload.map(({ packed_qty, ...rest }) => rest)
        const retryIns = await supabase
          .from('order_items')
          .insert(fallbackInsertItems)
        insertItemsError = retryIns.error
      }

      if (insertItemsError) throw insertItemsError

      setOrderAllocations(prev => {
        const next = { ...prev }
        delete next[editingOrder.id]
        return next
      })
      setPackSelections(prev => {
        const next = { ...prev }
        delete next[editingOrder.id]
        return next
      })

      setMessage(`✅ แก้ไขบิล #${editingOrder.id} ของ "${trimmedCust}" เรียบร้อยแล้ว!`)
      setEditingOrder(null)
      await fetchOrders()
    } catch (error) {
      setMessage('❌ บันทึกการแก้ไขบิลไม่สำเร็จ: ' + error.message)
    } finally {
      setSavingEditOrder(false)
    }
  }

  async function handlePermanentCancelOrder(order) {
    const confirmed = window.confirm(
      `⚠️ ยืนยันการยกเลิก Order #${order.id} (${order.customer_name}) แบบถาวร?\n\nเมื่อยกเลิกแล้วจะไม่สามารถกลับไปแก้ไขใดๆ ได้อีกครับ`
    )
    if (!confirmed) return

    try {
      setMessage('')
      const { error } = await supabase
        .from('orders')
        .update({ is_cancelled: true, status: 'Cancelled' })
        .eq('id', order.id)
      if (error) throw error

      if (editingOrder && editingOrder.id === order.id) {
        setEditingOrder(null)
      }
      if (printingOrder && printingOrder.id === order.id) {
        setPrintingOrder(null)
      }
      setOrderAllocations(prev => {
        const next = { ...prev }
        delete next[order.id]
        return next
      })
      setPackSelections(prev => {
        const next = { ...prev }
        delete next[order.id]
        return next
      })
      setMessage(`🚫 ยกเลิก Order #${order.id} แบบถาวรเรียบร้อยแล้วครับ`)
      await fetchOrders()
    } catch (error) {
      setMessage('❌ ยกเลิก Order ไม่สำเร็จ: ' + error.message)
    }
  }

  function handleOpenPackingSlip(order, mode = 'current') {
    setPrintingOrder({ ...order, _slipMode: mode })
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ==========================================
  // LOGIC: 4. บรรจุสินค้า & Packing List (เลือกรายการ/จำนวนส่งรายบิลได้ตรงๆ)
  // ==========================================
  const filteredPackableOrders = packableOrders.filter(o =>
    o.customer_name.toLowerCase().includes(packSearch.toLowerCase()) ||
    String(o.id).includes(packSearch)
  )

  function getCustomerAddressByName(name) {
    const found = customers.find(c => c.name.toLowerCase() === name.toLowerCase())
    return found && found.address ? found.address : '-'
  }

  function getCustomerPhoneByName(name) {
    const found = customers.find(c => c.name.toLowerCase() === name.toLowerCase())
    return found && found.phone ? found.phone : '-'
  }

  async function handleMarkPackedDone(order) {
    try {
      const breakdown = getOrderPackBreakdown(order)
      if (breakdown.readyItems.length === 0) {
        openAlertModal('ยังไม่ได้เลือกรายการส่ง', 'กรุณาติ๊กเลือกรายการสินค้าที่จะส่งในรอบนี้อย่างน้อย 1 รายการครับ')
        return
      }

      const readyMapByItemId = {}
      const readyMapBySku = {}

      breakdown.readyItems.forEach(r => {
        if (r.itemId) readyMapByItemId[r.itemId] = (readyMapByItemId[r.itemId] || 0) + r.qty
        readyMapBySku[r.sku] = (readyMapBySku[r.sku] || 0) + r.qty
      })

      let allItemsCompleted = true
      const nextLocalMap = { ...localPackedQtyMap }

      for (const item of order.order_items || []) {
        const currentPacked = getItemPackedQty(item)
        const shippedThisRound = item.id && readyMapByItemId[item.id] !== undefined
          ? readyMapByItemId[item.id]
          : (readyMapBySku[item.product_sku] || 0)
        const updatedPacked = Math.min(Number(item.quantity) || 0, currentPacked + shippedThisRound)

        if (updatedPacked < (Number(item.quantity) || 0)) {
          allItemsCompleted = false
        }

        if (item.id) {
          nextLocalMap[item.id] = updatedPacked
          const { error: itemUpdErr } = await supabase
            .from('order_items')
            .update({ packed_qty: updatedPacked })
            .eq('id', item.id)
          if (itemUpdErr && !String(itemUpdErr.message || '').includes('packed_qty')) {
            throw itemUpdErr
          }
        }
      }

      setLocalPackedQtyMap(nextLocalMap)

      const nextStatus = allItemsCompleted ? 'Packed' : 'Partial Packed'
      const { error } = await supabase
        .from('orders')
        .update({
          pa_done: allItemsCompleted,
          status: nextStatus
        })
        .eq('id', order.id)
      if (error) throw error

      setOrderAllocations(prev => {
        const next = { ...prev }
        delete next[order.id]
        return next
      })
      setPackSelections(prev => {
        const next = { ...prev }
        delete next[order.id]
        return next
      })

      setPrintingOrder(null)
      if (allItemsCompleted) {
        setMessage(`📦 แพ็ก Order #${order.id} (${order.customer_name}) ครบทุกรายการเรียบร้อยแล้ว!`)
      } else {
        setMessage(`📦 แพ็กส่งบางส่วน (Partial Shipment) ของ Order #${order.id} (${order.customer_name}) เรียบร้อยแล้ว! รายการที่ยังไม่ส่งจะค้างอยู่ในบิลเพื่อรอรอบถัดไป`)
      }
      await fetchOrders()
    } catch (error) {
      setMessage('❌ อัปเดตสถานะแพ็กไม่สำเร็จ: ' + error.message)
    }
  }

  // ==========================================
  // LOGIC: จัดการสินค้า (Product CRUD & Renumber)
  // ==========================================
  const filteredProducts = useMemo(() => {
    return sortProductsByOrder(products).filter(p => {
      const matchesSearch =
        p.sku.toLowerCase().includes(productSearch.toLowerCase()) ||
        p.name.toLowerCase().includes(productSearch.toLowerCase())
      const isActive = p.is_active !== false
      return matchesSearch && (showInactiveProducts ? true : isActive)
    })
  }, [products, productSearch, showInactiveProducts])

  function getNextDefaultSortOrder() {
    return products.length + 1
  }

  function resetProductForm() {
    setIsEditingProduct(false)
    setProductForm({
      sku: '',
      name: '',
      unit: '',
      selling_price: '',
      wholesale_price: '',
      sort_order: '',
      is_active: true
    })
  }

  function handleSelectEditProduct(product, idx) {
    setIsEditingProduct(true)
    setProductForm({
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      selling_price: product.selling_price ?? '',
      wholesale_price: product.wholesale_price ?? '',
      sort_order: product.sort_order != null ? String(product.sort_order) : String(idx + 1),
      is_active: product.is_active !== false
    })
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function renumberProductsWithInsert(targetSku, desiredPosition, newOrUpdatedItem) {
    const orderedCurrent = sortProductsByOrder(products)
    const withoutTarget = orderedCurrent.filter(p => p.sku !== targetSku)

    const baseItem = {
      ...(orderedCurrent.find(p => p.sku === targetSku) || {}),
      ...newOrUpdatedItem,
      sku: targetSku
    }

    const pos = Math.max(1, Math.min(desiredPosition, withoutTarget.length + 1))
    const reorderedList = [...withoutTarget]
    reorderedList.splice(pos - 1, 0, baseItem)

    for (let i = 0; i < reorderedList.length; i += 1) {
      const item = reorderedList[i]
      const nextSortOrder = i + 1
      const { error } = await supabase
        .from('products')
        .update({ sort_order: nextSortOrder })
        .eq('sku', item.sku)
      if (error && !String(error.message || '').includes('sort_order')) {
        throw error
      }
    }
  }

  async function handleSaveProduct(e) {
    e.preventDefault()
    if (!productForm.sku.trim() || !productForm.name.trim() || !productForm.unit.trim()) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอก รหัส SKU, ชื่อสินค้า และหน่วยนับ ให้ครบถ้วนครับ')
      return
    }

    try {
      setSavingProduct(true)
      setMessage('')

      const rawDesiredOrder = Number(productForm.sort_order)
      const desiredOrder =
        !Number.isNaN(rawDesiredOrder) && rawDesiredOrder > 0
          ? Math.floor(rawDesiredOrder)
          : getNextDefaultSortOrder()

      const payload = {
        sku: productForm.sku.trim(),
        name: productForm.name.trim(),
        unit: productForm.unit.trim(),
        selling_price: Number(productForm.selling_price) || 0,
        wholesale_price:
          productForm.wholesale_price === '' ? null : Number(productForm.wholesale_price),
        sort_order: desiredOrder,
        is_active: productForm.is_active
      }

      if (isEditingProduct) {
        let { error } = await supabase
          .from('products')
          .update({
            name: payload.name,
            unit: payload.unit,
            selling_price: payload.selling_price,
            wholesale_price: payload.wholesale_price,
            sort_order: payload.sort_order,
            is_active: payload.is_active
          })
          .eq('sku', payload.sku)

        if (error && String(error.message || '').includes('sort_order')) {
          const { sort_order, ...fallbackUpdate } = {
            name: payload.name,
            unit: payload.unit,
            selling_price: payload.selling_price,
            wholesale_price: payload.wholesale_price,
            is_active: payload.is_active
          }
          const retry = await supabase
            .from('products')
            .update(fallbackUpdate)
            .eq('sku', payload.sku)
          error = retry.error
        } else if (!error) {
          await renumberProductsWithInsert(payload.sku, desiredOrder, payload)
        }

        if (error) throw error
        setMessage(`✅ แก้ไขข้อมูลสินค้า "${payload.name}" และเรียงลำดับใหม่เรียบร้อยแล้ว!`)
      } else {
        let { error } = await supabase.from('products').insert([payload])
        if (error && String(error.message || '').includes('sort_order')) {
          const { sort_order, ...fallbackInsert } = payload
          const retry = await supabase.from('products').insert([fallbackInsert])
          error = retry.error
        } else if (!error) {
          await renumberProductsWithInsert(payload.sku, desiredOrder, payload)
        }

        if (error) throw error
        setMessage(`✅ เพิ่มสินค้าใหม่ "${payload.name}" และเรียงลำดับใหม่เรียบร้อยแล้ว!`)
      }

      resetProductForm()
      await fetchProducts()
    } catch (error) {
      setMessage('❌ บันทึกสินค้าไม่สำเร็จ: ' + error.message)
    } finally {
      setSavingProduct(false)
    }
  }

  async function handleToggleActiveProduct(product) {
    const newStatus = product.is_active === false
    try {
      const { error } = await supabase
        .from('products')
        .update({ is_active: newStatus })
        .eq('sku', product.sku)
      if (error) throw error
      await fetchProducts()
    } catch (error) {
      setMessage('❌ เปลี่ยนสถานะไม่สำเร็จ: ' + error.message)
    }
  }

  // ==========================================
  // LOGIC: จัดการลูกค้า (Customer CRUD)
  // ==========================================
  const filteredCustomers = customers.filter(c => {
    const matchesSearch =
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      (c.phone && c.phone.includes(customerSearch))
    const isActive = c.is_active !== false
    return matchesSearch && (showInactiveCustomers ? true : isActive)
  })

  function resetCustomerForm() {
    setIsEditingCustomer(false)
    setCustomerForm({
      id: null,
      name: '',
      phone: '',
      address: '',
      note: '',
      customer_type: 'retail',
      is_active: true
    })
  }

  function handleSelectEditCustomer(cust) {
    setIsEditingCustomer(true)
    setCustomerForm({
      id: cust.id,
      name: cust.name,
      phone: cust.phone || '',
      address: cust.address || '',
      note: cust.note || '',
      customer_type: cust.customer_type || 'retail',
      is_active: cust.is_active !== false
    })
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSaveCustomer(e) {
    e.preventDefault()
    if (!customerForm.name.trim()) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกชื่อลูกค้าก่อนบันทึกครับ')
      return
    }

    try {
      setSavingCustomer(true)
      setMessage('')
      const payload = {
        name: customerForm.name.trim(),
        phone: customerForm.phone.trim(),
        address: customerForm.address.trim(),
        note: customerForm.note.trim(),
        customer_type: customerForm.customer_type || 'retail',
        is_active: customerForm.is_active
      }

      if (isEditingCustomer) {
        const { error } = await supabase
          .from('customers')
          .update(payload)
          .eq('id', customerForm.id)
        if (error) throw error
        setMessage(`✅ แก้ไขข้อมูลลูกค้า "${payload.name}" เรียบร้อยแล้ว!`)
      } else {
        const { error } = await supabase.from('customers').insert([payload])
        if (error) throw error
        setMessage(`✅ เพิ่มลูกค้าใหม่ "${payload.name}" เรียบร้อยแล้ว!`)
      }

      resetCustomerForm()
      await fetchCustomers()
    } catch (error) {
      setMessage('❌ บันทึกลูกค้าไม่สำเร็จ: ' + error.message)
    } finally {
      setSavingCustomer(false)
    }
  }

  async function handleToggleActiveCustomer(cust) {
    const newStatus = cust.is_active === false
    try {
      const { error } = await supabase
        .from('customers')
        .update({ is_active: newStatus })
        .eq('id', cust.id)
      if (error) throw error
      await fetchCustomers()
    } catch (error) {
      setMessage('❌ เปลี่ยนสถานะไม่สำเร็จ: ' + error.message)
    }
  }

  // ==========================================
  // LOGIC: จัดการสูตรผลิต (BOM) & วัตถุดิบ (Materials)
  // ==========================================
  function handleSelectBomProduct(sku) {
    setSelectedBomProductSku(sku)
    setMessage('')
    if (!sku) {
      setBomRecipeName('สูตรมาตรฐาน')
      setBomBatchYield('1')
      setBomNotes('')
      setBomDraftItems([])
      return
    }
    const existingHeader = bomHeaders.find(h => h.product_sku === sku && h.is_active !== false) ||
      bomHeaders.find(h => h.product_sku === sku)
    if (existingHeader) {
      setBomRecipeName(existingHeader.recipe_name || 'สูตรมาตรฐาน')
      setBomBatchYield(String(existingHeader.batch_yield_qty || 1))
      setBomNotes(existingHeader.notes || '')
      const sortedItems = [...(existingHeader.product_bom_items || [])].sort(
        (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
      )
      setBomDraftItems(
        sortedItems.map(item => ({
          material_id: String(item.material_id),
          usage_type: item.usage_type || 'batch',
          qty: String(item.qty ?? ''),
          notes: item.notes || ''
        }))
      )
    } else {
      setBomRecipeName('สูตรมาตรฐาน')
      setBomBatchYield('1')
      setBomNotes('')
      setBomDraftItems([])
    }
  }

  function handleAddBomRow() {
    const defaultMat = materials.find(m => m.is_active !== false)
    setBomDraftItems(prev => [
      ...prev,
      {
        material_id: defaultMat ? String(defaultMat.id) : '',
        usage_type: 'batch',
        qty: '',
        notes: ''
      }
    ])
  }

  function handleUpdateBomRow(index, field, value) {
    setBomDraftItems(prev =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    )
  }

  function handleRemoveBomRow(index) {
    setBomDraftItems(prev => prev.filter((_, idx) => idx !== index))
  }

  function calculateBomCosts() {
    const yieldQty = Math.max(0.0001, Number(bomBatchYield) || 1)
    let totalBatchCost = 0

    bomDraftItems.forEach(row => {
      const mat = materials.find(m => String(m.id) === String(row.material_id))
      const unitCost = mat ? Number(mat.unit_cost) || 0 : 0
      const qty = Number(row.qty) || 0
      if (row.usage_type === 'per_unit') {
        totalBatchCost += unitCost * qty * yieldQty
      } else {
        totalBatchCost += unitCost * qty
      }
    })

    return {
      totalBatchCost,
      costPerUnit: totalBatchCost / yieldQty
    }
  }

  async function handleSaveBom(e) {
    e.preventDefault()
    if (!selectedBomProductSku) {
      setMessage('❌ กรุณาเลือกสินค้าที่ต้องการผูกสูตรผลิตก่อนครับ')
      return
    }
    const yieldQty = Number(bomBatchYield)
    if (!yieldQty || yieldQty <= 0) {
      setMessage('❌ กรุณาระบุจำนวนผลผลิตต่อ 1 สูตร (Batch Yield) ให้มากกว่า 0 ครับ')
      return
    }
    const validRows = bomDraftItems.filter(r => r.material_id && Number(r.qty) > 0)
    if (validRows.length === 0) {
      setMessage('❌ กรุณาเพิ่มรายการวัตถุดิบอย่างน้อย 1 รายการครับ')
      return
    }

    try {
      setSavingBom(true)
      setMessage('')

      const recipeTitle = bomRecipeName.trim() || 'สูตรมาตรฐาน'
      const { data: headerData, error: headerErr } = await supabase
        .from('product_bom_headers')
        .upsert(
          [
            {
              product_sku: selectedBomProductSku,
              recipe_name: recipeTitle,
              batch_yield_qty: yieldQty,
              notes: bomNotes.trim() || null,
              is_active: true
            }
          ],
          { onConflict: 'product_sku,recipe_name' }
        )
        .select()

      if (headerErr) throw headerErr
      const bomId = headerData[0].id

      const { error: delErr } = await supabase
        .from('product_bom_items')
        .delete()
        .eq('bom_id', bomId)
      if (delErr) throw delErr

      const itemsPayload = validRows.map((row, idx) => ({
        bom_id: bomId,
        material_id: Number(row.material_id),
        usage_type: row.usage_type || 'batch',
        qty: Number(row.qty),
        notes: row.notes.trim() || null,
        sort_order: (idx + 1) * 10
      }))

      const { error: insErr } = await supabase
        .from('product_bom_items')
        .insert(itemsPayload)
      if (insErr) throw insErr

      await fetchBomHeaders()
      setMessage(`✅ บันทึกสูตรผลิต (BOM) ของสินค้า ${selectedBomProductSku} เรียบร้อยแล้ว!`)
    } catch (error) {
      setMessage('❌ บันทึกสูตรผลิตไม่สำเร็จ: ' + error.message)
    } finally {
      setSavingBom(false)
    }
  }

  function resetMaterialForm() {
    setIsEditingMaterial(false)
    setMaterialForm({
      id: null,
      name: '',
      unit: '',
      purchase_price: '',
      purchase_qty: '1',
      account_code: '5101',
      notes: '',
      is_active: true
    })
  }

  function handleSelectEditMaterial(mat) {
    setIsEditingMaterial(true)
    setMaterialForm({
      id: mat.id,
      name: mat.name,
      unit: mat.unit,
      purchase_price: mat.purchase_price ?? '',
      purchase_qty: mat.purchase_qty ?? '1',
      account_code: mat.account_code || '5101',
      notes: mat.notes || '',
      is_active: mat.is_active !== false
    })
  }

  async function handleSaveMaterial(e) {
    e.preventDefault()
    if (!materialForm.name.trim() || !materialForm.unit.trim()) {
      setMessage('❌ กรุณากรอกชื่อวัตถุดิบและหน่วยนับให้ครบครับ')
      return
    }
    const pPrice = Number(materialForm.purchase_price) || 0
    const pQty = Math.max(0.0001, Number(materialForm.purchase_qty) || 1)

    try {
      setSavingMaterial(true)
      setMessage('')
      const payload = {
        name: materialForm.name.trim(),
        unit: materialForm.unit.trim(),
        purchase_price: pPrice,
        purchase_qty: pQty,
        account_code: materialForm.account_code.trim() || '5101',
        notes: materialForm.notes.trim() || null,
        is_active: materialForm.is_active
      }

      if (isEditingMaterial && materialForm.id) {
        const { error } = await supabase
          .from('materials')
          .update(payload)
          .eq('id', materialForm.id)
        if (error) throw error
        setMessage(`✅ แก้ไขวัตถุดิบ "${payload.name}" เรียบร้อยแล้ว!`)
      } else {
        const { error } = await supabase.from('materials').insert([payload])
        if (error) throw error
        setMessage(`✅ เพิ่มวัตถุดิบ "${payload.name}" เรียบร้อยแล้ว!`)
      }

      resetMaterialForm()
      await fetchMaterials()
    } catch (error) {
      setMessage('❌ บันทึกวัตถุดิบไม่สำเร็จ: ' + error.message)
    } finally {
      setSavingMaterial(false)
    }
  }

  const navBtnStyle = (tabKey, activeColor) => ({
    padding: '10px 15px',
    borderRadius: '6px',
    border: 'none',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '14px',
    background: activeTab === tabKey ? activeColor : '#eeeeee',
    color: activeTab === tabKey ? '#ffffff' : '#333333'
  })

  const renderPackingSlipView = (order) => {
    const isReprint = order._slipMode === 'reprint' || order.pa_done === true
    const breakdown = getOrderPackBreakdown(order)
    const slipRows = isReprint
      ? (order.order_items || []).map(item => {
          const prod = products.find(p => p.sku === item.product_sku)
          return {
            sku: item.product_sku,
            name: item.product_name,
            qty: item.quantity,
            unit: prod ? prod.unit : '',
            orderedQty: item.quantity
          }
        })
      : breakdown.readyItems

    return (
      <div style={{ background: '#ffffff', padding: '24px', borderRadius: '8px', border: '2px solid #333', color: '#111', marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #333', paddingBottom: '12px', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 style={{ margin: 0 }}>
              📦 PACKING LIST {isReprint ? '(REPRINT)' : breakdown.isPartial ? '(ส่งบางส่วน / PARTIAL)' : ''} - ฟาร์มเป็นธรรม
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '14px' }}>
              <b>Order No:</b> #{order.id} &nbsp;|&nbsp;
              <b>วันที่สั่ง:</b> {order.created_at ? new Date(order.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' }) : '-'}
            </p>
          </div>
          <div className="no-print" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.print()}
              style={{ background: '#1565c0', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              🖨️ พิมพ์หน้านี้ (Print)
            </button>
            {!isReprint && (
              <button
                type="button"
                onClick={() => handleMarkPackedDone(order)}
                disabled={breakdown.readyItems.length === 0}
                style={{
                  background: breakdown.readyItems.length === 0 ? '#9ca3af' : '#2e7d32',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '5px',
                  cursor: breakdown.readyItems.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 'bold'
                }}
              >
                {breakdown.backorderItems.length > 0 ? '✅ แพ็กส่วนที่เลือกส่งแล้ว' : '✅ แพ็กเสร็จแล้ว'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPrintingOrder(null)}
              style={{ background: '#757575', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              ปิด
            </button>
          </div>
        </div>

        <div style={{ background: '#fafafa', padding: '14px', borderRadius: '6px', border: '1px solid #ddd', marginBottom: '18px' }}>
          <p style={{ margin: '4px 0' }}><b>ชื่อลูกค้า:</b> {order.customer_name}</p>
          <p style={{ margin: '4px 0' }}><b>เบอร์โทร:</b> {getCustomerPhoneByName(order.customer_name)}</p>
          <p style={{ margin: '4px 0' }}><b>ที่อยู่จัดส่ง:</b> {getCustomerAddressByName(order.customer_name)}</p>
        </div>

        <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: '#eeeeee' }}>
              <th style={{ width: '60px' }}>ลำดับ</th>
              <th>รายการสินค้า (รอบนี้)</th>
              <th style={{ width: '150px' }}>จำนวนส่งรอบนี้</th>
            </tr>
          </thead>
          <tbody>
            {slipRows.length > 0 ? (
              slipRows.map((item, idx) => (
                <tr key={idx}>
                  <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                  <td style={{ fontWeight: 'bold' }}>
                    {item.name}
                    {!isReprint && item.orderedQty > item.qty && (
                      <span style={{ marginLeft: '8px', fontSize: '12px', color: '#b45309', fontWeight: 'normal' }}>
                        (สั่งทั้งหมด {item.orderedQty} {item.unit})
                      </span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                    {item.qty} {item.unit}
                  </td>
                </tr>
              ))
            ) : (
              <tr><td colSpan="3" style={{ textAlign: 'center' }}>ยังไม่ได้เลือกรายการสินค้าที่จะส่งในรอบนี้</td></tr>
            )}
          </tbody>
        </table>

        {!isReprint && breakdown.backorderItems.length > 0 && (
          <div style={{ marginTop: '16px', padding: '12px 14px', borderRadius: '6px', background: '#fffbeb', border: '1px solid #f59e0b' }}>
            <div style={{ fontWeight: 'bold', color: '#92400e', marginBottom: '6px' }}>
              ⏳ รายการที่ค้างส่งรอบถัดไป (ยังไม่รวมในใบแพ็กนี้):
            </div>
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '14px', color: '#78350f' }}>
              {breakdown.backorderItems.map((b, idx) => (
                <li key={idx}>
                  {b.name} ค้างส่ง {b.missingQty} {b.unit}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }

  const bomCostSummary = calculateBomCosts()

  return (
    <div style={{ padding: '16px', fontFamily: 'sans-serif', maxWidth: '1050px', margin: '0 auto', color: '#222' }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #ffffff !important; }
        }
      `}</style>

      {popupModal && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '10px',
              maxWidth: '400px',
              width: '100%',
              padding: '22px',
              boxShadow: '0 12px 30px rgba(0,0,0,0.22)',
              border: '2px solid #f59e0b',
              textAlign: 'center'
            }}
          >
            <h3 style={{ margin: '0 0 10px 0', color: '#b45309', fontSize: '18px' }}>
              ⚠️ {popupModal.title}
            </h3>
            <p style={{ margin: '0 0 18px 0', fontSize: '15px', color: '#1e293b', lineHeight: 1.5 }}>
              {popupModal.message}
            </p>
            <button
              type="button"
              onClick={() => setPopupModal(null)}
              style={{
                background: '#1565c0',
                color: '#ffffff',
                border: 'none',
                padding: '10px 26px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 'bold',
                fontSize: '15px'
              }}
            >
              ตกลง
            </button>
          </div>
        </div>
      )}

      <div className="no-print">
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <div>
            <h1 style={{ margin: 0, color: '#1b5e20' }}>🌱 ฟาร์มเป็นธรรม</h1>
            <span style={{ fontSize: '13px', color: '#666' }}>ระบบจัดการคำสั่งซื้อและบรรจุสินค้า</span>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => handleSwitchSheet('frontend')}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 'bold',
                fontSize: '14px',
                background: '#1b5e20',
                color: '#ffffff',
                outline: activeSheet === 'frontend' ? '3px solid #86efac' : 'none'
              }}
            >
              Front end
            </button>
            <button
              type="button"
              onClick={() => handleSwitchSheet('backend')}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 'bold',
                fontSize: '14px',
                background: '#d32f2f',
                color: '#ffffff',
                outline: activeSheet === 'backend' ? '3px solid #fca5a5' : 'none'
              }}
            >
              Black end
            </button>
          </div>
        </header>

        <nav style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #e0e0e0', paddingBottom: '10px', flexWrap: 'wrap' }}>
          {activeSheet === 'frontend' ? (
            <>
              <button
                type="button"
                onClick={() => selectTab('order')}
                style={navBtnStyle('order', '#2e7d32')}
              >
                1. บันทึกคำสั่งซื้อ
              </button>

              <button
                type="button"
                onClick={() => {
                  selectTab('prepare')
                  setPrepareResult(null)
                  fetchOrders()
                  fetchMovements()
                }}
                style={navBtnStyle('prepare', '#00796b')}
              >
                2. เตรียมสินค้า ({pendingFulfillmentOrders.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  selectTab('manage_orders')
                  fetchOrders()
                  fetchReconcileRecords()
                }}
                style={navBtnStyle('manage_orders', '#e65100')}
              >
                3. จัดการคำสั่งซื้อ ({pendingFulfillmentOrders.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  selectTab('pack')
                  fetchOrders()
                }}
                style={navBtnStyle('pack', '#5d4037')}
              >
                4. บรรจุสินค้า ({packableOrders.length})
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  selectTab('product')
                  fetchMovements()
                }}
                style={navBtnStyle('product', '#1565c0')}
              >
                📦 สินค้า
              </button>

              <button
                type="button"
                onClick={() => selectTab('customer')}
                style={navBtnStyle('customer', '#6a1b9a')}
              >
                👥 ลูกค้า
              </button>

              <button
                type="button"
                onClick={() => selectTab('expenses')}
                style={navBtnStyle('expenses', '#0f766e')}
              >
                🧾 ตรวจสลิป
              </button>

              <button
                type="button"
                onClick={() => selectTab('assets')}
                style={navBtnStyle('assets', '#4a148c')}
              >
                🏗️ สินทรัพย์ฟาร์ม
              </button>

              <button
                type="button"
                onClick={() => selectTab('performance')}
                style={navBtnStyle('performance', '#1b4332')}
              >
                📈 สรุปผล & กำไร
              </button>

              <button
                type="button"
                onClick={() => selectTab('stock')}
                style={navBtnStyle('stock', '#1e40af')}
              >
                📊 นับสต็อก
              </button>

              <button
                type="button"
                onClick={() => {
                  selectTab('bom')
                  fetchMaterials()
                  fetchBomHeaders()
                }}
                style={navBtnStyle('bom', '#b45309')}
              >
                🧪 สูตรผลิต (BOM)
              </button>
            </>
          )}
        </nav>
      </div>

      {message && (
        <div className="no-print" style={{ padding: '12px', marginBottom: '16px', borderRadius: '6px', background: '#fff3cd', border: '1px solid #ffeeba', fontWeight: 'bold' }}>
          {message}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 1. บันทึกคำสั่งซื้อ                                                    */}
      {/* ===================================================================== */}
      {activeTab === 'order' && (
        <div>
          {orderStep === 'form' && (
            <form onSubmit={handleReviewOrder}>
              <div style={{ background: '#f5f5f5', padding: '15px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #ddd' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                  <label style={{ fontWeight: 'bold' }}>ชื่อลูกค้า:</label>
                  {customerName.trim() && (
                    <span style={{
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      background: selectedCustomerType === 'partner' ? '#ede7f6' : selectedCustomerType === 'market' ? '#e0f2f1' : '#e8f5e9',
                      color: selectedCustomerType === 'partner' ? '#4a148c' : selectedCustomerType === 'market' ? '#004d40' : '#1b5e20'
                    }}>
                      {getCustomerTypeLabel(selectedCustomerType)}
                      {selectedCustomerType === 'partner' ? ' (ใช้ราคา Partner ถ้าตั้งไว้)' : ''}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  list="customer-list"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  style={{ width: '100%', padding: '10px', boxSizing: 'border-box', fontSize: '16px', ...readableInputStyle }}
                />
                <datalist id="customer-list">
                  {activeCustomers.map((cust) => (
                    <option key={cust.id} value={cust.name} />
                  ))}
                </datalist>

                {selectedCustomerType === 'market' && (
                  <div style={{ marginTop: '10px', padding: '10px 12px', background: '#e0f2f1', borderRadius: '6px', border: '1px solid #80cbc4' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold', color: '#004d40', fontSize: '14px' }}>
                      <input
                        type="checkbox"
                        checked={markMarketDoneImmediately}
                        onChange={(e) => setMarkMarketDoneImmediately(e.target.checked)}
                      />
                      🏪 ขายตลาดนัด: ตัดจบสถานะทันที ไม่ต้องเข้าคิวเตรียมสินค้า/บรรจุสินค้า
                    </label>
                  </div>
                )}
              </div>

              <h2>📦 รายการสินค้าพร้อมขาย ({activeProducts.length} รายการ)</h2>
              {loading ? (
                <p>กำลังโหลดข้อมูล...</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px', background: '#fff' }}>
                    <thead>
                      <tr style={{ background: '#e8f5e9' }}>
                        <th>ชื่อสินค้า</th>
                        <th>หน่วย</th>
                        <th>ราคา (บาท)</th>
                        <th style={{ width: '148px' }}>จำนวนสั่ง</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeProducts.map((p) => {
                        const unitPrice = getEffectiveUnitPrice(p, customerName)
                        const isUsingWholesale =
                          selectedCustomerType === 'partner' &&
                          Number(p.wholesale_price) > 0 &&
                          unitPrice === Number(p.wholesale_price)
                        return (
                          <tr key={p.sku}>
                            <td>
                              {p.name}
                              {isUsingWholesale && (
                                <span style={{ marginLeft: '6px', fontSize: '11px', color: '#6a1b9a', fontWeight: 'bold' }}>
                                  [Partner]
                                </span>
                              )}
                            </td>
                            <td>{p.unit} {formatStockParens(p.sku)}</td>
                            <td style={{ textAlign: 'right', fontWeight: isUsingWholesale ? 'bold' : 'normal', color: isUsingWholesale ? '#6a1b9a' : 'inherit' }}>
                              {unitPrice.toLocaleString()}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                <button
                                  type="button"
                                  onClick={() => handleStepQuantity(p.sku, -1)}
                                  aria-label={`ลดจำนวน ${p.name}`}
                                  style={{
                                    width: '32px',
                                    height: '36px',
                                    borderRadius: '5px',
                                    border: '1px solid #cbd5e1',
                                    background: '#f1f5f9',
                                    color: '#0f172a',
                                    fontWeight: 'bold',
                                    fontSize: '18px',
                                    lineHeight: 1,
                                    cursor: 'pointer'
                                  }}
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  value={quantities[p.sku] || ''}
                                  onChange={(e) => handleQuantityChange(p.sku, e.target.value)}
                                  placeholder="0"
                                  style={{ width: '56px', padding: '6px 4px', textAlign: 'center', fontSize: '16px', boxSizing: 'border-box', ...readableInputStyle }}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleStepQuantity(p.sku, 1)}
                                  aria-label={`เพิ่มจำนวน ${p.name}`}
                                  style={{
                                    width: '32px',
                                    height: '36px',
                                    borderRadius: '5px',
                                    border: '1px solid #86efac',
                                    background: '#dcfce7',
                                    color: '#166534',
                                    fontWeight: 'bold',
                                    fontSize: '18px',
                                    lineHeight: 1,
                                    cursor: 'pointer'
                                  }}
                                >
                                  +
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ background: '#e3f2fd', padding: '16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', border: '1px solid #bbdefb' }}>
                <div>
                  <h3 style={{ margin: 0, color: '#0d47a1' }}>
                    ยอดรวมสินค้า: {subtotalOrderAmount.toLocaleString()} บาท
                  </h3>
                </div>
                <button
                  type="submit"
                  style={{ background: '#1565c0', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}
                >
                  Submit
                </button>
              </div>
            </form>
          )}

          {orderStep === 'confirm' && pendingOrderData && (
            <div style={{ background: '#fffde7', padding: '20px', borderRadius: '8px', border: '2px solid #fbc02d' }}>
              <h2 style={{ marginTop: 0, color: '#f57f17' }}>⚠️ กรุณาตรวจสอบความถูกต้อง (ยืนยันคำสั่งซื้อ)</h2>
              <div style={{ background: '#fff', padding: '15px', borderRadius: '6px', marginBottom: '16px', border: '1px solid #ddd' }}>
                {pendingOrderData.customerType === 'market' ? (
                  <p style={{ margin: '4px 0', fontWeight: 'bold', fontSize: '16px' }}>
                    {pendingOrderData.customerName}
                  </p>
                ) : (
                  <>
                    <p style={{ margin: '4px 0' }}>
                      <b>👤 ชื่อลูกค้า:</b> {pendingOrderData.customerName}{' '}
                      <span style={{ fontSize: '13px', color: '#555' }}>({getCustomerTypeLabel(pendingOrderData.customerType)})</span>
                    </p>
                    <p style={{ margin: '4px 0' }}><b>📞 เบอร์โทร:</b> {pendingOrderData.customerPhone}</p>
                    <p style={{ margin: '4px 0' }}><b>📍 ที่อยู่:</b> {pendingOrderData.customerAddress}</p>
                  </>
                )}
              </div>

              <h3>🛒 รายการสินค้าที่สั่ง ({pendingOrderData.items.length} รายการ)</h3>
              <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: '#fff9c4' }}>
                      <th>ชื่อสินค้า</th>
                      <th>จำนวน</th>
                      <th>ราคา/หน่วย</th>
                      <th>รวม (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingOrderData.items.map((item, idx) => (
                      <tr key={idx}>
                        <td>{item.product.name}</td>
                        <td style={{ textAlign: 'center' }}>{item.qty} {item.product.unit}</td>
                        <td style={{ textAlign: 'right' }}>{Number(item.unitPrice).toLocaleString()}</td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{(item.unitPrice * item.qty).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ background: '#fff8e1', padding: '15px', borderRadius: '8px', marginBottom: '16px', border: '1px solid #ffe082', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '4px', fontWeight: 'bold', color: '#e65100' }}>
                    🏷️ ส่วนลดท้ายบิล (บาท):
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    placeholder="0"
                    style={{
                      width: '100%',
                      padding: '9px',
                      boxSizing: 'border-box',
                      fontSize: '16px',
                      fontWeight: 'bold',
                      border: '1px solid #94a3b8',
                      borderRadius: '4px',
                      ...readableInputStyle
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '4px', fontWeight: 'bold' }}>
                    📝 หมายเหตุส่วนลด:
                  </label>
                  <input
                    type="text"
                    value={discountNote}
                    onChange={(e) => setDiscountNote(e.target.value)}
                    placeholder="ระบุหมายเหตุส่วนลด (ถ้ามี)"
                    style={{
                      width: '100%',
                      padding: '9px',
                      boxSizing: 'border-box',
                      fontSize: '15px',
                      border: '1px solid #94a3b8',
                      borderRadius: '4px',
                      ...readableInputStyle
                    }}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1', paddingTop: '6px', borderTop: '1px dashed #ffd54f' }}>
                  <div style={{ fontWeight: 'bold', marginBottom: '8px', color: '#1b5e20' }}>
                    💳 ช่องทางรับเงิน:
                  </div>
                  <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}>
                      <input
                        type="radio"
                        name="orderPaymentMethod"
                        value="เงินโอน"
                        checked={paymentMethod === 'เงินโอน'}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                      />
                      เงินโอน
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}>
                      <input
                        type="radio"
                        name="orderPaymentMethod"
                        value="เงินสด"
                        checked={paymentMethod === 'เงินสด'}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                      />
                      เงินสด
                    </label>
                  </div>
                </div>
              </div>

              <div style={{ background: '#e8f5e9', padding: '15px', borderRadius: '6px', marginBottom: '20px' }}>
                <p style={{ margin: '0 0 6px 0', fontSize: '15px' }}>
                  ยอดรวมสินค้า: <b>{pendingOrderData.subtotalAmount.toLocaleString()}</b> บาท
                </p>
                {confirmDiscountNum > 0 && (
                  <p style={{ margin: '0 0 6px 0', fontSize: '15px', color: '#c62828', fontWeight: 'bold' }}>
                    ส่วนลดท้ายบิล: -{confirmDiscountNum.toLocaleString()} บาท
                    {discountNote.trim() ? ` (${discountNote.trim()})` : ''}
                  </p>
                )}
                <h2 style={{ margin: 0, color: '#2e7d32' }}>
                  ยอดสุทธิทั้งสิ้น: {confirmNetTotal.toLocaleString()} บาท
                </h2>
              </div>

              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  type="button"
                  onClick={handleConfirmSaveOrder}
                  disabled={submittingOrder}
                  style={{ background: '#2e7d32', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', flex: 1 }}
                >
                  {submittingOrder ? 'กำลังบันทึก...' : 'Submit'}
                </button>
                <button
                  type="button"
                  onClick={handleCancelOrder}
                  disabled={submittingOrder}
                  style={{ background: '#d32f2f', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', flex: 1 }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {orderStep === 'success' && (
            <div style={{ background: '#e8f5e9', padding: '20px', borderRadius: '8px', border: '2px solid #2e7d32' }}>
              <h2 style={{ marginTop: 0, color: '#2e7d32' }}>🎉 บันทึกคำสั่งซื้อสำเร็จเรียบร้อยแล้ว!</h2>
              <div style={{ marginBottom: '16px' }}>
                <textarea
                  readOnly
                  value={completedOrderText}
                  rows="13"
                  style={{
                    width: '100%',
                    padding: '12px',
                    fontSize: '15px',
                    fontFamily: 'monospace',
                    borderRadius: '6px',
                    border: '1px solid #ccc',
                    boxSizing: 'border-box',
                    ...readableInputStyle
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(completedOrderText)
                    alert('📋 คัดลอกข้อความเรียบร้อยแล้ว!')
                  }}
                  style={{ background: '#00c300', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', flex: 1 }}
                >
                  📋 คัดลอกข้อความ (Copy to Clipboard)
                </button>
                <button
                  type="button"
                  onClick={handleBackToMainMenu}
                  style={{ background: '#1565c0', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}
                >
                  🏠 กลับหน้าหลัก
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. เตรียมสินค้า (กรอกของขาดจริงได้ตรงๆ)                              */}
      {/* ===================================================================== */}
      {activeTab === 'prepare' && (
        <div style={{ background: '#e0f2f1', padding: '20px', borderRadius: '8px', border: '2px solid #00796b' }}>
          <h2 style={{ marginTop: 0, color: '#004d40' }}>📦 เตรียมสินค้า (ตรวจสอบยอดรวมและของที่ขาดจริง)</h2>
          <p style={{ color: '#333', marginTop: 0 }}>
            กรอกจำนวนสินค้าที่ <b>ขาดจริง</b> ตามหน้างานได้เลย หากต้องการส่งเฉพาะบางรายการหรือยังไม่ส่งบางตัวในรอบนี้ สามารถติ๊กเลือกในหน้า <b>4. บรรจุสินค้า</b> ได้โดยตรงครับ
          </p>

          {prepareResult === 'ready' ? (
            <div style={{ background: '#e8f5e9', padding: '24px', borderRadius: '8px', border: '2px solid #2e7d32', textAlign: 'center' }}>
              <h2 style={{ marginTop: 0, color: '#2e7d32', fontSize: '24px' }}>✅ สินค้าพร้อมส่ง</h2>
              <p style={{ marginBottom: '16px' }}>ไม่มีรายการสินค้าที่ขาด ออเดอร์ทั้งหมดพร้อมเข้าสู่ขั้นตอนบรรจุสินค้าครับ</p>
              <button
                type="button"
                onClick={() => { setPrepareResult(null); setActiveTab('pack') }}
                style={{ background: '#2e7d32', color: '#ffffff', padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}
              >
                ไปหน้าบรรจุสินค้า ➔
              </button>
            </div>
          ) : prepareResult && prepareResult.text ? (
            <div style={{ background: '#ffffff', padding: '18px', borderRadius: '8px', border: '1px solid #ccc' }}>
              <h3 style={{ marginTop: 0, color: '#c62828' }}>
                ⚠️ พบรายการสินค้าที่ขาดจริง (จัดสรรของให้ Order ที่สั่งก่อนตามลำดับ)
              </h3>
              <p style={{ fontSize: '14px', color: '#555' }}>
                ไปที่หน้า <b>4. บรรจุสินค้า ({packableOrders.length})</b> เพื่อติ๊กเลือกรายการ/จำนวนที่จะส่งในรอบนี้ได้เลยครับ
              </p>
              <textarea
                readOnly
                value={prepareResult.text}
                rows="12"
                style={{
                  width: '100%',
                  padding: '12px',
                  fontSize: '15px',
                  fontFamily: 'monospace',
                  borderRadius: '6px',
                  border: '1px solid #ccc',
                  boxSizing: 'border-box',
                  marginBottom: '12px',
                  ...readableInputStyle
                }}
              />
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(prepareResult.text)
                    alert('📋 คัดลอกข้อความแจ้งสินค้าที่ขาดเรียบร้อยแล้ว!')
                  }}
                  style={{ background: '#00c300', color: '#ffffff', padding: '11px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px', flex: 1 }}
                >
                  📋 คัดลอกข้อความ
                </button>
                <button
                  type="button"
                  onClick={() => { setPrepareResult(null); setActiveTab('pack') }}
                  style={{ background: '#5d4037', color: '#ffffff', padding: '11px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}
                >
                  ไปหน้าบรรจุสินค้า ({packableOrders.length}) ➔
                </button>
                <button
                  type="button"
                  onClick={() => setPrepareResult(null)}
                  style={{ background: '#757575', color: '#ffffff', padding: '11px 18px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}
                >
                  แก้ไขตัวเลขของที่ขาด
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConfirmPrepare}>
              <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: '#b2dfdb' }}>
                      <th>ชื่อสินค้า</th>
                      <th>หน่วย</th>
                      <th>จำนวนรวมที่ค้างส่ง</th>
                      <th style={{ width: '160px' }}>จำนวนที่ขาดจริง</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepareProductSummary.length === 0 ? (
                      <tr><td colSpan="4" style={{ textAlign: 'center', padding: '16px' }}>ไม่มีรายการสินค้าที่รอดำเนินการ</td></tr>
                    ) : (
                      prepareProductSummary.map((row) => (
                        <tr key={row.sku}>
                          <td style={{ fontWeight: 'bold' }}>{row.name}</td>
                          <td style={{ textAlign: 'center' }}>{row.unit} {formatStockParens(row.sku)}</td>
                          <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{row.totalQty}</td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="number"
                              min="0"
                              max={row.totalQty}
                              value={shortageInputs[row.sku] ?? ''}
                              onChange={(e) =>
                                setShortageInputs(prev => ({ ...prev, [row.sku]: e.target.value }))
                              }
                              placeholder="0"
                              style={{ width: '80px', padding: '6px', textAlign: 'center', fontSize: '15px', ...readableInputStyle }}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <button
                type="submit"
                disabled={confirmingPrepare || prepareProductSummary.length === 0}
                style={{ background: '#00796b', color: '#ffffff', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', width: '100%' }}
              >
                {confirmingPrepare ? 'กำลังประมวลผล...' : '✅ ยืนยันการเตรียมสินค้า'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. จัดการคำสั่งซื้อ + กระทบยอดเงินสดปิดวัน                             */}
      {/* ===================================================================== */}
      {activeTab === 'manage_orders' && (
        <div>
          {printingOrder ? (
            renderPackingSlipView(printingOrder)
          ) : editingOrder ? (
            <div style={{ background: '#fff3e0', padding: '20px', borderRadius: '8px', border: '2px solid #ef6c00', marginBottom: '24px' }}>
              <h2 style={{ marginTop: 0, color: '#e65100' }}>✏️ แก้ไขคำสั่งซื้อ บิล #{editingOrder.id}</h2>
              <form onSubmit={handleSaveEditedOrder}>
                <div style={{ background: '#fff', padding: '15px', borderRadius: '8px', marginBottom: '16px', border: '1px solid #ffd599' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                    <label style={{ fontWeight: 'bold' }}>ชื่อลูกค้า:</label>
                    {editOrderCustomer.trim() && (
                      <span style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        background: editOrderSelectedCustomerType === 'partner' ? '#ede7f6' : editOrderSelectedCustomerType === 'market' ? '#e0f2f1' : '#e8f5e9',
                        color: editOrderSelectedCustomerType === 'partner' ? '#4a148c' : editOrderSelectedCustomerType === 'market' ? '#004d40' : '#1b5e20'
                      }}>
                        {getCustomerTypeLabel(editOrderSelectedCustomerType)}
                        {editOrderSelectedCustomerType === 'partner' ? ' (ใช้ราคา Partner ถ้าตั้งไว้)' : ''}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="edit-customer-list"
                    value={editOrderCustomer}
                    onChange={(e) => setEditOrderCustomer(e.target.value)}
                    style={{ width: '100%', padding: '10px', boxSizing: 'border-box', fontSize: '16px', ...readableInputStyle }}
                  />
                  <datalist id="edit-customer-list">
                    {activeCustomers.map((cust) => (
                      <option key={cust.id} value={cust.name} />
                    ))}
                  </datalist>
                </div>

                <h3>📦 รายการสินค้าพร้อมขาย ({editableProductsInOrder.length} รายการ)</h3>
                <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                  <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                    <thead>
                      <tr style={{ background: '#e8f5e9' }}>
                        <th>ชื่อสินค้า</th>
                        <th>หน่วย</th>
                        <th>ราคา (บาท)</th>
                        <th style={{ width: '148px' }}>จำนวนสั่ง</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editableProductsInOrder.map((p) => {
                        const unitPrice = getEffectiveUnitPrice(p, editOrderCustomer)
                        const isUsingWholesale =
                          editOrderSelectedCustomerType === 'partner' &&
                          Number(p.wholesale_price) > 0 &&
                          unitPrice === Number(p.wholesale_price)
                        return (
                          <tr key={p.sku}>
                            <td>
                              {p.name}
                              {isUsingWholesale && (
                                <span style={{ marginLeft: '6px', fontSize: '11px', color: '#6a1b9a', fontWeight: 'bold' }}>
                                  [Partner]
                                </span>
                              )}
                              {p.is_active === false && (
                                <span style={{ marginLeft: '6px', fontSize: '11px', color: '#c62828', fontWeight: 'bold' }}>
                                  [ยกเลิกขาย]
                                </span>
                              )}
                            </td>
                            <td>{p.unit} {formatStockParens(p.sku)}</td>
                            <td style={{ textAlign: 'right', fontWeight: isUsingWholesale ? 'bold' : 'normal', color: isUsingWholesale ? '#6a1b9a' : 'inherit' }}>
                              {unitPrice.toLocaleString()}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                <button
                                  type="button"
                                  onClick={() => handleStepEditOrderQuantity(p.sku, -1)}
                                  aria-label={`ลดจำนวน ${p.name}`}
                                  style={{
                                    width: '32px',
                                    height: '36px',
                                    borderRadius: '5px',
                                    border: '1px solid #cbd5e1',
                                    background: '#f1f5f9',
                                    color: '#0f172a',
                                    fontWeight: 'bold',
                                    fontSize: '18px',
                                    lineHeight: 1,
                                    cursor: 'pointer'
                                  }}
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  value={editOrderQuantities[p.sku] ?? ''}
                                  onChange={(e) => handleEditOrderQuantityChange(p.sku, e.target.value)}
                                  placeholder="0"
                                  style={{ width: '56px', padding: '6px 4px', textAlign: 'center', fontSize: '16px', boxSizing: 'border-box', ...readableInputStyle }}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleStepEditOrderQuantity(p.sku, 1)}
                                  aria-label={`เพิ่มจำนวน ${p.name}`}
                                  style={{
                                    width: '32px',
                                    height: '36px',
                                    borderRadius: '5px',
                                    border: '1px solid #86efac',
                                    background: '#dcfce7',
                                    color: '#166534',
                                    fontWeight: 'bold',
                                    fontSize: '18px',
                                    lineHeight: 1,
                                    cursor: 'pointer'
                                  }}
                                >
                                  +
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div style={{ background: '#fff8e1', padding: '15px', borderRadius: '8px', marginBottom: '16px', border: '1px solid #ffe082', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px', color: '#e65100' }}>
                      🏷️ ส่วนลดท้ายบิล (บาท):
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editOrderDiscount}
                      onChange={(e) => setEditOrderDiscount(e.target.value)}
                      placeholder="0"
                      style={{
                        width: '100%',
                        padding: '9px',
                        boxSizing: 'border-box',
                        fontSize: '16px',
                        fontWeight: 'bold',
                        border: '1px solid #94a3b8',
                        borderRadius: '4px',
                        ...readableInputStyle
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>
                      📝 หมายเหตุส่วนลด:
                    </label>
                    <input
                      type="text"
                      value={editOrderDiscountNote}
                      onChange={(e) => setEditOrderDiscountNote(e.target.value)}
                      placeholder="ระบุหมายเหตุ (ถ้ามี)"
                      style={{
                        width: '100%',
                        padding: '9px',
                        boxSizing: 'border-box',
                        fontSize: '15px',
                        border: '1px solid #94a3b8',
                        borderRadius: '4px',
                        ...readableInputStyle
                      }}
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1', paddingTop: '8px', borderTop: '1px dashed #ffb74d' }}>
                    <div style={{ fontWeight: 'bold', marginBottom: '8px', color: '#1b5e20' }}>
                      💳 ช่องทางรับเงิน:
                    </div>
                    <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}>
                        <input
                          type="radio"
                          name="editOrderPaymentMethod"
                          value="เงินโอน"
                          checked={editOrderPaymentMethod === 'เงินโอน'}
                          onChange={(e) => setEditOrderPaymentMethod(e.target.value)}
                        />
                        เงินโอน
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}>
                        <input
                          type="radio"
                          name="editOrderPaymentMethod"
                          value="เงินสด"
                          checked={editOrderPaymentMethod === 'เงินสด'}
                          onChange={(e) => setEditOrderPaymentMethod(e.target.value)}
                        />
                        เงินสด
                      </label>
                    </div>
                  </div>
                </div>

                <div style={{ background: '#e8f5e9', padding: '14px 16px', borderRadius: '6px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <span style={{ fontSize: '14px' }}>ยอดรวมสินค้า: <b>{editOrderSubtotal.toLocaleString()}</b> บาท</span>
                    {editOrderDiscountNum > 0 && (
                      <span style={{ fontSize: '14px', color: '#c62828', marginLeft: '10px', fontWeight: 'bold' }}>
                        | ส่วนลด: -{editOrderDiscountNum.toLocaleString()} บาท
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#2e7d32' }}>
                    ยอดสุทธิใหม่: {editOrderNetTotal.toLocaleString()} บาท
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '12px' }}>
                  <button
                    type="submit"
                    disabled={savingEditOrder}
                    style={{ background: '#2e7d32', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', flex: 1 }}
                  >
                    {savingEditOrder ? 'กำลังบันทึก...' : '💾 บันทึกการแก้ไขบิล'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingOrder(null)}
                    style={{ background: '#757575', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}
                  >
                    ยกเลิก
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="🔍 ค้นหาจากเลขบิล หรือ ชื่อลูกค้า..."
                  style={{ padding: '9px', width: '280px', maxWidth: '100%', fontSize: '15px', ...readableInputStyle }}
                />

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setShowPackedHistory(false)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      fontSize: '13px',
                      background: !showPackedHistory ? '#e65100' : '#eeeeee',
                      color: !showPackedHistory ? '#ffffff' : '#333333'
                    }}
                  >
                    ⏳ บิลที่กำลังดำเนินการ ({pendingFulfillmentOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPackedHistory(true)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      fontSize: '13px',
                      background: showPackedHistory ? '#2e7d32' : '#eeeeee',
                      color: showPackedHistory ? '#ffffff' : '#333333'
                    }}
                  >
                    📦 ประวัติบิลที่แพ็กเสร็จแล้ว ({packedOrders.length})
                  </button>
                </div>
              </div>

              {showPackedHistory && (
                <>
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '8px', padding: '12px 14px', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#14532d' }}>
                          จากวันที่:
                          <input
                            type="date"
                            value={historyDateFrom}
                            disabled={showAllHistoryDates}
                            onChange={(e) => {
                              setShowAllHistoryDates(false)
                              setHistoryDateFrom(e.target.value)
                            }}
                            style={{ marginLeft: '6px', padding: '5px 8px', borderRadius: '4px', border: '1px solid #86efac', ...readableInputStyle }}
                          />
                        </label>

                        <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#14532d' }}>
                          ถึงวันที่:
                          <input
                            type="date"
                            value={historyDateTo}
                            disabled={showAllHistoryDates}
                            onChange={(e) => {
                              setShowAllHistoryDates(false)
                              setHistoryDateTo(e.target.value)
                            }}
                            style={{ marginLeft: '6px', padding: '5px 8px', borderRadius: '4px', border: '1px solid #86efac', ...readableInputStyle }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            setShowAllHistoryDates(false)
                            setHistoryDateFrom(todayStr)
                            setHistoryDateTo(todayStr)
                          }}
                          style={{ padding: '5px 10px', borderRadius: '4px', border: '1px solid #16a34a', background: '#ffffff', color: '#166534', fontWeight: 'bold', fontSize: '12px', cursor: 'pointer' }}
                        >
                          วันนี้
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowAllHistoryDates(prev => !prev)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '4px',
                            border: '1px solid #15803d',
                            background: showAllHistoryDates ? '#15803d' : '#ffffff',
                            color: showAllHistoryDates ? '#ffffff' : '#15803d',
                            fontWeight: 'bold',
                            fontSize: '12px',
                            cursor: 'pointer'
                          }}
                        >
                          {showAllHistoryDates ? 'กำลังแสดงทุกวัน' : 'ดูทั้งหมด'}
                        </button>
                      </div>

                      <div style={{ background: '#dcfce7', border: '1px solid #4ade80', borderRadius: '6px', padding: '8px 14px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#166534' }}>
                          สรุปยอดขายรวม ({filteredManageableOrders.length} บิล):{' '}
                        </span>
                        <span style={{ fontSize: '18px', fontWeight: 'bold', color: '#14532d' }}>
                          {filteredSalesSummaryAmount.toLocaleString()} บาท
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ background: '#fffbeb', border: '2px solid #f59e0b', borderRadius: '8px', padding: '14px 16px', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      <h3 style={{ margin: 0, color: '#92400e', fontSize: '16px' }}>
                        💵 กระทบยอดเงินสดปิดวัน (เทียบเงินสดในระบบ vs เงินสดนับได้จริงในกระเป๋า)
                      </h3>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setHistoryPaymentFilter('all')}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            border: '1px solid #d97706',
                            background: historyPaymentFilter === 'all' ? '#d97706' : '#fff',
                            color: historyPaymentFilter === 'all' ? '#fff' : '#92400e',
                            fontSize: '12px',
                            fontWeight: 'bold',
                            cursor: 'pointer'
                          }}
                        >
                          ทั้งหมด ({dateAndSearchFilteredOrders.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryPaymentFilter('cash')}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            border: '1px solid #15803d',
                            background: historyPaymentFilter === 'cash' ? '#15803d' : '#fff',
                            color: historyPaymentFilter === 'cash' ? '#fff' : '#166534',
                            fontSize: '12px',
                            fontWeight: 'bold',
                            cursor: 'pointer'
                          }}
                        >
                          💵 เฉพาะเงินสด ({paymentBreakdown.cashCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryPaymentFilter('transfer')}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            border: '1px solid #0369a1',
                            background: historyPaymentFilter === 'transfer' ? '#0369a1' : '#fff',
                            color: historyPaymentFilter === 'transfer' ? '#fff' : '#075985',
                            fontSize: '12px',
                            fontWeight: 'bold',
                            cursor: 'pointer'
                          }}
                        >
                          📲 เฉพาะเงินโอน ({paymentBreakdown.transferCount})
                        </button>
                        {paymentBreakdown.unassignedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setHistoryPaymentFilter('unassigned')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '999px',
                              border: '1px solid #b91c1c',
                              background: historyPaymentFilter === 'unassigned' ? '#b91c1c' : '#fff',
                              color: historyPaymentFilter === 'unassigned' ? '#fff' : '#b91c1c',
                              fontSize: '12px',
                              fontWeight: 'bold',
                              cursor: 'pointer'
                            }}
                          >
                            ❓ ยังไม่ระบุช่องทาง ({paymentBreakdown.unassignedCount})
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                      <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                        <div style={{ fontSize: '12px', color: '#555' }}>1. ยอดเงินสดในระบบ ({paymentBreakdown.cashCount} บิล)</div>
                        <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#15803d' }}>
                          {paymentBreakdown.cashTotal.toLocaleString()} บาท
                        </div>
                        <div style={{ fontSize: '11px', color: '#0369a1', marginTop: '2px' }}>
                          (ยอดเงินโอนแยกต่างหาก: {paymentBreakdown.transferTotal.toLocaleString()} บาท)
                        </div>
                      </div>

                      <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#1e293b', marginBottom: '4px' }}>
                          2. เงินสดนับได้จริงในกระเป๋า (บาท)
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={actualCashCounted}
                          onChange={(e) => setActualCashCounted(e.target.value)}
                          placeholder="กรอกจำนวนเงินสดที่นับได้"
                          style={{ width: '100%', padding: '7px 8px', fontSize: '16px', fontWeight: 'bold', boxSizing: 'border-box', borderRadius: '4px', border: '1px solid #94a3b8', ...readableInputStyle }}
                        />
                      </div>

                      <div
                        style={{
                          background: !hasTypedActualCash
                            ? '#f8fafc'
                            : cashDifference === 0
                            ? '#dcfce7'
                            : cashDifference < 0
                            ? '#fee2e2'
                            : '#fef3c7',
                          padding: '10px 12px',
                          borderRadius: '6px',
                          border: !hasTypedActualCash
                            ? '1px solid #cbd5e1'
                            : cashDifference === 0
                            ? '1px solid #4ade80'
                            : cashDifference < 0
                            ? '1px solid #f87171'
                            : '1px solid #fbbf24'
                        }}
                      >
                        <div style={{ fontSize: '12px', color: '#444' }}>3. ผลต่าง (นับได้จริง - ในระบบ)</div>
                        {!hasTypedActualCash ? (
                          <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#64748b', marginTop: '6px' }}>
                            รอกรอกยอดเงินนับได้จริง
                          </div>
                        ) : cashDifference === 0 ? (
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#166534', marginTop: '4px' }}>
                            ✅ ตรงกันพอดี (0 บาท)
                          </div>
                        ) : cashDifference < 0 ? (
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#b91c1c', marginTop: '4px' }}>
                            ⚠️ เงินสดขาด {Math.abs(cashDifference).toLocaleString()} บาท
                          </div>
                        ) : (
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#b45309', marginTop: '4px' }}>
                            ⚠️ เงินสดเกิน +{cashDifference.toLocaleString()} บาท
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={cashReconcileNote}
                        onChange={(e) => setCashReconcileNote(e.target.value)}
                        placeholder="หมายเหตุสาเหตุผลต่าง (เช่น ทอนเงินผิด, เหรียญตกหล่น, ลูกค้าจ่ายเกิน...)"
                        style={{ flex: 1, minWidth: '240px', padding: '8px 10px', fontSize: '14px', borderRadius: '5px', border: '1px solid #cbd5e1', ...readableInputStyle }}
                      />
                      <button
                        type="button"
                        onClick={handleSaveCashReconciliation}
                        disabled={savingCashReconcile || showAllHistoryDates}
                        style={{
                          background: '#b45309',
                          color: '#fff',
                          border: 'none',
                          padding: '9px 16px',
                          borderRadius: '5px',
                          cursor: showAllHistoryDates ? 'not-allowed' : 'pointer',
                          fontWeight: 'bold',
                          fontSize: '14px',
                          opacity: showAllHistoryDates ? 0.6 : 1
                        }}
                      >
                        {savingCashReconcile ? 'กำลังบันทึก...' : '💾 บันทึกผลปิดยอดเงินสด'}
                      </button>
                    </div>

                    <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px dashed #fcd34d' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                        <div style={{ fontWeight: 'bold', color: '#78350f', fontSize: '14px' }}>
                          📋 ประวัติการปิดยอดเงินสดย้อนหลัง ({reconcileRecords.length} รายการล่าสุด)
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowReconcileHistory(prev => !prev)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '5px',
                            border: '1px solid #d97706',
                            background: '#ffffff',
                            color: '#92400e',
                            fontSize: '12px',
                            fontWeight: 'bold',
                            cursor: 'pointer'
                          }}
                        >
                          {showReconcileHistory ? 'ซ่อนประวัติ' : 'แสดงประวัติ'}
                        </button>
                      </div>

                      {showReconcileHistory && (
                        <div style={{ overflowX: 'auto' }}>
                          <table border="1" cellPadding="7" style={{ width: '100%', borderCollapse: 'collapse', background: '#ffffff', fontSize: '13px' }}>
                            <thead>
                              <tr style={{ background: '#fef3c7', color: '#78350f' }}>
                                <th>วันที่ปิดยอด</th>
                                <th>เงินสดในระบบ</th>
                                <th>นับได้จริง</th>
                                <th>ผลต่าง (ขาด/เกิน)</th>
                                <th>หมายเหตุ</th>
                                <th style={{ width: '95px' }}>เปิดดู</th>
                              </tr>
                            </thead>
                            <tbody>
                              {reconcileRecords.length === 0 ? (
                                <tr>
                                  <td colSpan="6" style={{ textAlign: 'center', padding: '12px', color: '#64748b' }}>
                                    ยังไม่มีประวัติการบันทึกปิดยอดเงินสดในระบบ
                                  </td>
                                </tr>
                              ) : (
                                reconcileRecords.map((rec) => {
                                  const diff = Number(rec.difference_amount) || 0
                                  const sysCash = Number(rec.system_cash_amount) || 0
                                  const actCash = Number(rec.actual_cash_amount) || 0
                                  const isSelected = !showAllHistoryDates && historyDateFrom === rec.reconcile_date

                                  return (
                                    <tr
                                      key={rec.id || rec.reconcile_date}
                                      style={{
                                        background: isSelected
                                          ? '#fff7ed'
                                          : diff !== 0
                                          ? '#fffafa'
                                          : '#ffffff'
                                      }}
                                    >
                                      <td style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                        {formatIsoDateThai(rec.reconcile_date)}
                                      </td>
                                      <td style={{ textAlign: 'right' }}>
                                        {sysCash.toLocaleString()}
                                      </td>
                                      <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                                        {actCash.toLocaleString()}
                                      </td>
                                      <td
                                        style={{
                                          textAlign: 'right',
                                          fontWeight: 'bold',
                                          color: diff === 0 ? '#15803d' : diff < 0 ? '#b91c1c' : '#b45309'
                                        }}
                                      >
                                        {diff === 0
                                          ? '✅ 0'
                                          : diff < 0
                                          ? `⚠️ ขาด ${Math.abs(diff).toLocaleString()}`
                                          : `⚠️ เกิน +${diff.toLocaleString()}`}
                                      </td>
                                      <td style={{ color: '#334155' }}>
                                        {rec.note || <span style={{ color: '#94a3b8' }}>-</span>}
                                      </td>
                                      <td style={{ textAlign: 'center' }}>
                                        <button
                                          type="button"
                                          onClick={() => handleLoadReconcileRow(rec)}
                                          style={{
                                            background: '#0284c7',
                                            color: '#ffffff',
                                            border: 'none',
                                            padding: '4px 9px',
                                            borderRadius: '4px',
                                            cursor: 'pointer',
                                            fontWeight: 'bold',
                                            fontSize: '12px'
                                          }}
                                        >
                                          เลือกวัน
                                        </button>
                                      </td>
                                    </tr>
                                  )
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              <p style={{ fontSize: '13px', color: '#666', marginTop: 0, marginBottom: '14px' }}>
                {showPackedHistory
                  ? '* แสดงประวัติบิลที่แพ็กเสร็จแล้ว (รวมบิลตลาดนัดที่ตัดจบสถานะ) สามารถกดแก้ไขบิล Reprint ใบ Pack ซ้ำ ตรวจสอบย้อนหลัง หรือกดยกเลิกถาวรหากบิลผิด'
                  : '* แสดงเฉพาะบิลที่ยังไม่แพ็กเสร็จและยังไม่ยกเลิก (ใช้ตรวจเทียบสลิปโอนหรือเงินสดด้วยตา)'}
              </p>

              <div style={{ overflowX: 'auto' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: showPackedHistory ? '#e8f5e9' : '#fff3e0' }}>
                      <th>บิล #</th>
                      <th>วันที่สั่ง</th>
                      <th>ลูกค้า</th>
                      <th>รายการสินค้า</th>
                      <th>ยอดสุทธิ (บาท)</th>
                      <th>สถานะ</th>
                      <th style={{ width: '280px' }}>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredManageableOrders.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: '16px' }}>
                          {showPackedHistory ? 'ไม่พบประวัติบิลที่แพ็กเสร็จแล้วตามเงื่อนไขที่เลือก' : 'ไม่มีรายการคำสั่งซื้อที่ค้างอยู่'}
                        </td>
                      </tr>
                    ) : (
                      filteredManageableOrders.map((o) => {
                        const disc = Number(o.discount_amount) || 0
                        const orderDateObj = o.order_date || o.created_at
                        const hasPartialSent = !o.pa_done && (o.order_items || []).some(it => getItemPackedQty(it) > 0)
                        return (
                          <tr key={o.id}>
                            <td style={{ textAlign: 'center', fontWeight: 'bold' }}>#{o.id}</td>
                            <td style={{ fontSize: '13px' }}>
                              {orderDateObj ? new Date(orderDateObj).toLocaleDateString('th-TH') : '-'}
                            </td>
                            <td style={{ fontWeight: 'bold' }}>
                              <div>{o.customer_name}</div>
                              {o.payment_method ? (
                                <div style={{ fontSize: '11px', color: o.payment_method.includes('เงินสด') ? '#15803d' : '#0369a1', fontWeight: 'normal' }}>
                                  💳 {o.payment_method}
                                </div>
                              ) : (
                                <div style={{ fontSize: '11px', color: '#b91c1c', fontWeight: 'normal' }}>
                                  ❓ ยังไม่ระบุช่องทางรับเงิน
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: '13px' }}>
                              {o.order_items && o.order_items.length > 0 ? (
                                <ul style={{ margin: 0, paddingLeft: '16px' }}>
                                  {o.order_items.map((item, idx) => {
                                    const packed = getItemPackedQty(item)
                                    return (
                                      <li key={idx}>
                                        {item.product_name} x {item.quantity}
                                        {!o.pa_done && packed > 0 && (
                                          <span style={{ marginLeft: '6px', fontSize: '11px', color: '#0369a1', fontWeight: 'bold' }}>
                                            (ส่งแล้ว {packed})
                                          </span>
                                        )}
                                      </li>
                                    )
                                  })}
                                </ul>
                              ) : '-'}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 'bold', color: '#2e7d32' }}>
                              <div>{Number(o.total_amount).toLocaleString()}</div>
                              {disc > 0 && (
                                <div style={{ fontSize: '11px', color: '#c62828', fontWeight: 'normal' }}>
                                  ลด -{disc.toLocaleString()}
                                  {o.discount_note ? ` (${o.discount_note})` : ''}
                                </div>
                              )}
                            </td>
                            <td style={{ textAlign: 'center', fontSize: '13px', fontWeight: 'bold', color: o.pa_done ? '#2e7d32' : hasPartialSent ? '#0369a1' : '#e65100' }}>
                              {o.pa_done
                                ? (o.status === 'Completed' ? '🏪 เสร็จสิ้น' : '✅ แพ็กเสร็จแล้ว')
                                : hasPartialSent
                                ? '🚚 ส่งบางส่วนแล้ว'
                                : '⏳ รอดำเนินการ'}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditOrder(o)}
                                  style={{ background: '#ffa000', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                                >
                                  ✏️ แก้ไขบิล
                                </button>
                                {o.pa_done && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPackingSlip(o, 'reprint')}
                                    style={{ background: '#1565c0', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                                  >
                                    🖨️ Reprint
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handlePermanentCancelOrder(o)}
                                  style={{ background: '#c62828', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                                >
                                  ยกเลิกถาวร
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. บรรจุสินค้า & Packing List (ติ๊กเลือกรายการ/จำนวนส่งรอบนี้ได้)   */}
      {/* ===================================================================== */}
      {activeTab === 'pack' && (
        <div>
          {printingOrder ? (
            renderPackingSlipView(printingOrder)
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                <input
                  type="text"
                  value={packSearch}
                  onChange={(e) => setPackSearch(e.target.value)}
                  placeholder="🔍 ค้นหาจากเลขบิล หรือ ชื่อลูกค้า..."
                  style={{ padding: '9px', width: '280px', maxWidth: '100%', fontSize: '15px', ...readableInputStyle }}
                />
                <span style={{ fontSize: '13px', color: '#555' }}>
                  * ติ๊กเลือกเฉพาะรายการและจำนวนที่จะส่งในรอบนี้ได้ทันที รายการที่ไม่ได้ติ๊กส่งรอบนี้จะค้างรอส่งรอบถัดไปครับ
                </span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: '#efebe9' }}>
                      <th style={{ width: '95px' }}>บิล #</th>
                      <th style={{ width: '105px' }}>วันที่สั่ง</th>
                      <th style={{ width: '135px' }}>ลูกค้า</th>
                      <th>เลือกรายการที่จะส่งรอบนี้</th>
                      <th style={{ width: '135px' }}>พิมพ์ใบ Pack</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPackableOrders.length === 0 ? (
                      <tr><td colSpan="5" style={{ textAlign: 'center', padding: '16px' }}>ไม่มีรายการ Order ที่พร้อมบรรจุสินค้า</td></tr>
                    ) : (
                      filteredPackableOrders.map((o) => {
                        const breakdown = getOrderPackBreakdown(o)
                        const orderSelMap = packSelections[o.id] || {}

                        return (
                          <tr key={o.id}>
                            <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                              <div>#{o.id}</div>
                              {breakdown.isPartial && (
                                <span style={{ display: 'inline-block', marginTop: '4px', padding: '2px 7px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontSize: '11px', fontWeight: 'bold' }}>
                                  ส่งบางส่วน
                                </span>
                              )}
                            </td>
                            <td style={{ fontSize: '13px', textAlign: 'center' }}>
                              {o.created_at ? new Date(o.created_at).toLocaleDateString('th-TH') : '-'}
                            </td>
                            <td style={{ fontWeight: 'bold' }}>{o.customer_name}</td>
                            <td style={{ fontSize: '13px' }}>
                              {breakdown.candidateItems.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  {breakdown.candidateItems.map((item, idx) => {
                                    const key = getPackRowKey(item, idx)
                                    const sel = orderSelMap[key]
                                    const isChecked = sel ? Boolean(sel.checked) : true
                                    const currentQty = isChecked
                                      ? (sel && sel.qty !== undefined ? Math.max(0, Math.min(item.qty, Number(sel.qty) || 0)) : item.qty)
                                      : 0

                                    return (
                                      <label
                                        key={key}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: '8px',
                                          padding: '5px 8px',
                                          borderRadius: '5px',
                                          background: isChecked ? '#f0fdf4' : '#f8fafc',
                                          border: isChecked ? '1px solid #86efac' : '1px solid #e2e8f0',
                                          cursor: 'pointer'
                                        }}
                                      >
                                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: isChecked ? 'bold' : 'normal', color: isChecked ? '#111827' : '#64748b' }}>
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={(e) => handleTogglePackItemCheck(o, item, idx, e.target.checked)}
                                          />
                                          <span>{item.name}</span>
                                          <span style={{ fontSize: '11px', color: '#6b7280', fontWeight: 'normal' }}>
                                            (พร้อม {item.qty} {item.unit})
                                          </span>
                                        </span>

                                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                                          <input
                                            type="number"
                                            min="0"
                                            max={item.qty}
                                            disabled={!isChecked}
                                            value={currentQty}
                                            onChange={(e) => handleChangePackItemQty(o, item, idx, e.target.value)}
                                            style={{
                                              width: '54px',
                                              padding: '3px 4px',
                                              textAlign: 'center',
                                              fontSize: '13px',
                                              fontWeight: 'bold',
                                              borderRadius: '4px',
                                              border: '1px solid #cbd5e1',
                                              ...readableInputStyle,
                                              backgroundColor: isChecked ? '#ffffff' : '#f1f5f9'
                                            }}
                                          />
                                          <span style={{ fontSize: '12px' }}>{item.unit}</span>
                                        </span>
                                      </label>
                                    )
                                  })}
                                </div>
                              ) : '-'}

                              {breakdown.backorderItems.length > 0 && (
                                <div style={{ marginTop: '8px', fontSize: '12px', color: '#b45309' }}>
                                  ⏳ ค้างส่งรอบถัดไป: {breakdown.backorderItems.map(b => `${b.name} (${b.missingQty} ${b.unit})`).join(', ')}
                                </div>
                              )}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                onClick={() => handleOpenPackingSlip(o, 'current')}
                                style={{ background: '#5d4037', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                              >
                                🖨️ Print
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* จัดการสินค้า (Product CRUD & Sorting)                                  */}
      {/* ===================================================================== */}
      {activeTab === 'product' && (
        <div>
          <div style={{ background: isEditingProduct ? '#fff8e1' : '#f1f8e9', padding: '16px', borderRadius: '8px', marginBottom: '24px', border: '1px solid #ccc' }}>
            <h3 style={{ marginTop: 0 }}>
              {isEditingProduct ? `✏️ แก้ไขสินค้า: ${productForm.sku}` : '➕ เพิ่มสินค้าใหม่'}
            </h3>
            <form onSubmit={handleSaveProduct} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ลำดับที่ (แทรก & เรียงใหม่)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={productForm.sort_order}
                  onChange={(e) => setProductForm({ ...productForm, sort_order: e.target.value })}
                  placeholder={`ว่าง = ท้ายสุด (${getNextDefaultSortOrder()})`}
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>รหัส SKU *</label>
                <input
                  type="text"
                  disabled={isEditingProduct}
                  value={productForm.sku}
                  onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                  placeholder="เช่น BEV-005"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', background: isEditingProduct ? '#e0e0e0' : '#fff', color: '#111111' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อสินค้า *</label>
                <input
                  type="text"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="เช่น น้ำเคลสกัดเย็น"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>หน่วยนับ *</label>
                <input
                  type="text"
                  value={productForm.unit}
                  onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                  placeholder="เช่น ขวด, แพ็ค"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ราคาขาย (บาท) *</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={productForm.selling_price}
                  onChange={(e) => setProductForm({ ...productForm, selling_price: e.target.value })}
                  placeholder="0"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ราคา Partner (บาท)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={productForm.wholesale_price}
                  onChange={(e) => setProductForm({ ...productForm, wholesale_price: e.target.value })}
                  placeholder="ปล่อยว่างถ้าใช้ราคาขาย"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
                <button
                  type="submit"
                  disabled={savingProduct}
                  style={{ background: isEditingProduct ? '#ef6c00' : '#1565c0', color: 'white', padding: '9px 16px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', flex: 1 }}
                >
                  {savingProduct ? 'กำลังบันทึก...' : isEditingProduct ? '💾 บันทึกการแก้ไข' : '➕ เพิ่มสินค้า'}
                </button>
                {isEditingProduct && (
                  <button
                    type="button"
                    onClick={resetProductForm}
                    style={{ background: '#757575', color: 'white', padding: '9px 12px', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    ยกเลิก
                  </button>
                )}
              </div>
            </form>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="🔍 ค้นหาจาก SKU หรือ ชื่อสินค้า..."
              style={{ padding: '9px', width: '280px', maxWidth: '100%', fontSize: '15px', ...readableInputStyle }}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
              <input
                type="checkbox"
                checked={showInactiveProducts}
                onChange={(e) => setShowInactiveProducts(e.target.checked)}
              />
              แสดงรายการที่ "ยกเลิกขาย" ด้วย
            </label>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
              <thead>
                <tr style={{ background: '#e3f2fd' }}>
                  <th style={{ width: '70px' }}>ลำดับ</th>
                  <th>SKU</th>
                  <th>ชื่อสินค้า</th>
                  <th>หน่วย</th>
                  <th>ราคาขาย</th>
                  <th>ราคา Partner</th>
                  <th>สถานะ</th>
                  <th style={{ width: '160px' }}>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.length === 0 ? (
                  <tr><td colSpan="8" style={{ textAlign: 'center', padding: '16px' }}>ไม่พบรายการสินค้า</td></tr>
                ) : (
                  filteredProducts.map((p, idx) => {
                    const isActive = p.is_active !== false
                    const displayOrder = p.sort_order != null ? p.sort_order : idx + 1
                    return (
                      <tr key={p.sku} style={{ background: isActive ? '#fff' : '#f5f5f5', color: isActive ? '#222' : '#888' }}>
                        <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{displayOrder}</td>
                        <td>{p.sku}</td>
                        <td style={{ textDecoration: isActive ? 'none' : 'line-through' }}>{p.name}</td>
                        <td>{p.unit} {formatStockParens(p.sku)}</td>
                        <td style={{ textAlign: 'right' }}>{Number(p.selling_price).toLocaleString()}</td>
                        <td style={{ textAlign: 'right', color: '#6a1b9a', fontWeight: p.wholesale_price != null ? 'bold' : 'normal' }}>
                          {p.wholesale_price != null && p.wholesale_price !== '' ? Number(p.wholesale_price).toLocaleString() : '-'}
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 'bold', color: isActive ? '#2e7d32' : '#c62828' }}>
                          {isActive ? '🟢 ปกติ' : '🔴 ยกเลิกขาย'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleSelectEditProduct(p, idx)}
                              style={{ background: '#ffa000', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActiveProduct(p)}
                              style={{ background: isActive ? '#d32f2f' : '#388e3c', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                            >
                              {isActive ? 'ยกเลิก' : 'เปิดขาย'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* จัดการลูกค้า (Customer CRUD)                                          */}
      {/* ===================================================================== */}
      {activeTab === 'customer' && (
        <div>
          <div style={{ background: isEditingCustomer ? '#fff3e0' : '#f3e5f5', padding: '16px', borderRadius: '8px', marginBottom: '24px', border: '1px solid #ccc' }}>
            <h3 style={{ marginTop: 0 }}>
              {isEditingCustomer ? `✏️ แก้ไขข้อมูลลูกค้า: ${customerForm.name}` : '➕ เพิ่มลูกค้าใหม่'}
            </h3>
            <form onSubmit={handleSaveCustomer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อลูกค้า / ร้านค้า *</label>
                <input
                  type="text"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  placeholder="เช่น พี่รำพึง หรือ ร้านสุขภาพ"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ประเภทลูกค้า</label>
                <select
                  value={customerForm.customer_type}
                  onChange={(e) => setCustomerForm({ ...customerForm, customer_type: e.target.value })}
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                >
                  <option value="retail">👤 ลูกค้าทั่วไป</option>
                  <option value="partner">🤝 พาร์ทเนอร์ (ราคาพิเศษ)</option>
                  <option value="market">🏪 ตลาดนัด (ตัดจบสถานะ)</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  value={customerForm.phone}
                  onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                  placeholder="เช่น 081-234-5678"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ที่อยู่จัดส่ง</label>
                <textarea
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  placeholder="บ้านเลขที่, ถนน, ตำบล, อำเภอ, จังหวัด, รหัสไปรษณีย์"
                  rows="2"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุ</label>
                <input
                  type="text"
                  value={customerForm.note}
                  onChange={(e) => setCustomerForm({ ...customerForm, note: e.target.value })}
                  placeholder="เช่น ส่งวันจันทร์/พฤหัส"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  style={{ background: isEditingCustomer ? '#ef6c00' : '#6a1b9a', color: 'white', padding: '9px 16px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', flex: 1 }}
                >
                  {savingCustomer ? 'กำลังบันทึก...' : isEditingCustomer ? '💾 บันทึกการแก้ไข' : '➕ เพิ่มลูกค้า'}
                </button>
                {isEditingCustomer && (
                  <button
                    type="button"
                    onClick={resetCustomerForm}
                    style={{ background: '#757575', color: 'white', padding: '9px 12px', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    ยกเลิก
                  </button>
                )}
              </div>
            </form>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <input
              type="text"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="🔍 ค้นหาจากชื่อ หรือ เบอร์โทร..."
              style={{ padding: '9px', width: '280px', maxWidth: '100%', fontSize: '15px', ...readableInputStyle }}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
              <input
                type="checkbox"
                checked={showInactiveCustomers}
                onChange={(e) => setShowInactiveCustomers(e.target.checked)}
              />
              แสดงลูกค้าที่ปิดใช้งานด้วย
            </label>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
              <thead>
                <tr style={{ background: '#f3e5f5' }}>
                  <th>ชื่อลูกค้า / ร้านค้า</th>
                  <th>ประเภท</th>
                  <th>เบอร์โทร</th>
                  <th>ที่อยู่จัดส่ง</th>
                  <th>หมายเหตุ</th>
                  <th>สถานะ</th>
                  <th style={{ width: '160px' }}>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.length === 0 ? (
                  <tr><td colSpan="7" style={{ textAlign: 'center', padding: '16px' }}>ไม่พบรายชื่อลูกค้า</td></tr>
                ) : (
                  filteredCustomers.map((cust) => {
                    const isActive = cust.is_active !== false
                    return (
                      <tr key={cust.id} style={{ background: isActive ? '#fff' : '#f5f5f5', color: isActive ? '#222' : '#888' }}>
                        <td style={{ fontWeight: 'bold', textDecoration: isActive ? 'none' : 'line-through' }}>{cust.name}</td>
                        <td style={{ textAlign: 'center', fontSize: '13px', fontWeight: 'bold' }}>
                          {getCustomerTypeLabel(cust.customer_type)}
                        </td>
                        <td>{cust.phone || '-'}</td>
                        <td>{cust.address || '-'}</td>
                        <td>{cust.note || '-'}</td>
                        <td style={{ textAlign: 'center', fontWeight: 'bold', color: isActive ? '#2e7d32' : '#c62828' }}>
                          {isActive ? '🟢 ปกติ' : '🔴 ปิดใช้งาน'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleSelectEditCustomer(cust)}
                              style={{ background: '#ffa000', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActiveCustomer(cust)}
                              style={{ background: isActive ? '#d32f2f' : '#388e3c', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                            >
                              {isActive ? 'ปิด' : 'เปิด'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'expenses' && <ExpensesReview />}
      {activeTab === 'assets' && <FixedAssetsManager />}
      {activeTab === 'performance' && <PerformanceReport />}
      {activeTab === 'stock' && <StockCountManager />}

      {/* ===================================================================== */}
      {/* จัดการสูตรการผลิต (BOM) & วัตถุดิบ (Materials)                        */}
      {/* ===================================================================== */}
      {activeTab === 'bom' && (
        <div>
          <div style={{ background: '#fffbeb', padding: '18px', borderRadius: '8px', marginBottom: '24px', border: '2px solid #f59e0b' }}>
            <h2 style={{ marginTop: 0, color: '#92400e' }}>🧪 จัดการสูตรการผลิต (BOM)</h2>

            <form onSubmit={handleSaveBom}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>เลือกสินค้า *</label>
                  <select
                    value={selectedBomProductSku}
                    onChange={(e) => handleSelectBomProduct(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px',
                      boxSizing: 'border-box',
                      fontSize: '15px',
                      borderRadius: '4px',
                      border: '1px solid #888888',
                      ...readableInputStyle
                    }}
                  >
                    <option value="" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                      -- เลือกสินค้า --
                    </option>
                    {products.map((p) => {
                      const hasBom = bomHeaders.some(h => h.product_sku === p.sku && h.is_active !== false)
                      return (
                        <option
                          key={p.sku}
                          value={p.sku}
                          style={{ color: '#111111', backgroundColor: '#ffffff' }}
                        >
                          {p.sku} - {p.name} ({p.unit}) {hasBom ? '✅' : ''}
                        </option>
                      )
                    })}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อสูตร *</label>
                  <input
                    type="text"
                    value={bomRecipeName}
                    onChange={(e) => setBomRecipeName(e.target.value)}
                    placeholder="เช่น สูตรมาตรฐาน"
                    style={{ width: '100%', padding: '9px', boxSizing: 'border-box', ...readableInputStyle }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>1 สูตรผลิตได้ (หน่วยสินค้า) *</label>
                  <input
                    type="number"
                    min="0.0001"
                    step="any"
                    value={bomBatchYield}
                    onChange={(e) => setBomBatchYield(e.target.value)}
                    placeholder="เช่น 7 หรือ 20"
                    style={{ width: '100%', padding: '9px', boxSizing: 'border-box', ...readableInputStyle }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุสูตร</label>
                  <input
                    type="text"
                    value={bomNotes}
                    onChange={(e) => setBomNotes(e.target.value)}
                    placeholder="เช่น ยังไม่รวมค่าแรง"
                    style={{ width: '100%', padding: '9px', boxSizing: 'border-box', ...readableInputStyle }}
                  />
                </div>
              </div>

              {selectedBomProductSku && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <h4 style={{ margin: 0 }}>รายการวัตถุดิบ / บรรจุภัณฑ์ในสูตร</h4>
                    <button
                      type="button"
                      onClick={handleAddBomRow}
                      style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '7px 14px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      ➕ เพิ่มแถววัตถุดิบ
                    </button>
                  </div>

                  <div style={{ overflowX: 'auto', marginBottom: '14px' }}>
                    <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                      <thead>
                        <tr style={{ background: '#fef3c7' }}>
                          <th>วัตถุดิบ</th>
                          <th style={{ width: '150px' }}>รูปแบบการใช้</th>
                          <th style={{ width: '110px' }}>ปริมาณที่ใช้</th>
                          <th>หน่วย</th>
                          <th>ราคา/หน่วย</th>
                          <th>ต้นทุนรวม</th>
                          <th>หมายเหตุ</th>
                          <th style={{ width: '60px' }}>ลบ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bomDraftItems.length === 0 ? (
                          <tr>
                            <td colSpan="8" style={{ textAlign: 'center', padding: '14px', color: '#666' }}>
                              ยังไม่มีรายการวัตถุดิบในสูตรนี้ กดปุ่ม "➕ เพิ่มแถววัตถุดิบ" ด้านบน
                            </td>
                          </tr>
                        ) : (
                          bomDraftItems.map((row, idx) => {
                            const mat = materials.find(m => String(m.id) === String(row.material_id))
                            const unitCost = mat ? Number(mat.unit_cost) || 0 : 0
                            const qty = Number(row.qty) || 0
                            const yieldQty = Math.max(0.0001, Number(bomBatchYield) || 1)
                            const rowTotalCost = row.usage_type === 'per_unit'
                              ? unitCost * qty * yieldQty
                              : unitCost * qty

                            return (
                              <tr key={idx}>
                                <td>
                                  <select
                                    value={row.material_id}
                                    onChange={(e) => handleUpdateBomRow(idx, 'material_id', e.target.value)}
                                    style={{
                                      width: '100%',
                                      padding: '6px',
                                      borderRadius: '4px',
                                      border: '1px solid #888888',
                                      ...readableInputStyle
                                    }}
                                  >
                                    <option value="" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                                      -- เลือกวัตถุดิบ --
                                    </option>
                                    {materials.map((m) => (
                                      <option
                                        key={m.id}
                                        value={m.id}
                                        style={{ color: '#111111', backgroundColor: '#ffffff' }}
                                      >
                                        {m.name} ({m.unit})
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <select
                                    value={row.usage_type}
                                    onChange={(e) => handleUpdateBomRow(idx, 'usage_type', e.target.value)}
                                    style={{
                                      width: '100%',
                                      padding: '6px',
                                      borderRadius: '4px',
                                      border: '1px solid #888888',
                                      ...readableInputStyle
                                    }}
                                  >
                                    <option value="batch" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                                      ต่อ 1 สูตร (Batch)
                                    </option>
                                    <option value="per_unit" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                                      ต่อ 1 ชิ้น (Per Unit)
                                    </option>
                                  </select>
                                </td>
                                <td>
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={row.qty}
                                    onChange={(e) => handleUpdateBomRow(idx, 'qty', e.target.value)}
                                    placeholder="0"
                                    style={{ width: '85px', padding: '6px', textAlign: 'right', ...readableInputStyle }}
                                  />
                                </td>
                                <td style={{ textAlign: 'center' }}>{mat ? mat.unit : '-'}</td>
                                <td style={{ textAlign: 'right' }}>{unitCost.toFixed(4)}</td>
                                <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{rowTotalCost.toFixed(2)}</td>
                                <td>
                                  <input
                                    type="text"
                                    value={row.notes}
                                    onChange={(e) => handleUpdateBomRow(idx, 'notes', e.target.value)}
                                    placeholder="หมายเหตุ..."
                                    style={{ width: '100%', padding: '6px', boxSizing: 'border-box', ...readableInputStyle }}
                                  />
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveBomRow(idx)}
                                    style={{ background: '#dc2626', color: '#fff', border: 'none', padding: '5px 9px', borderRadius: '4px', cursor: 'pointer' }}
                                  >
                                    ✕
                                  </button>
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ background: '#ecfdf5', padding: '14px', borderRadius: '6px', border: '1px solid #6ee7b7', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <span style={{ fontSize: '15px', marginRight: '16px' }}>
                        ต้นทุนรวมต่อ 1 สูตร ({bomBatchYield || 1} หน่วย): <b>{bomCostSummary.totalBatchCost.toFixed(2)} บาท</b>
                      </span>
                      <span style={{ fontSize: '17px', color: '#065f46', fontWeight: 'bold' }}>
                        | ต้นทุนเฉลี่ยต่อ 1 หน่วยสินค้า: {bomCostSummary.costPerUnit.toFixed(2)} บาท
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={savingBom}
                      style={{ background: '#b45309', color: '#fff', border: 'none', padding: '10px 22px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}
                    >
                      {savingBom ? 'กำลังบันทึก...' : '💾 บันทึกสูตร BOM'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>

          <div style={{ background: '#f8fafc', padding: '18px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
            <h3 style={{ marginTop: 0, color: '#1e293b' }}>
              {isEditingMaterial ? `✏️ แก้ไขวัตถุดิบ: ${materialForm.name}` : '🌾 รายการวัตถุดิบ & บรรจุภัณฑ์ (Materials)'}
            </h3>

            <form onSubmit={handleSaveMaterial} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', marginBottom: '18px' }}>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อวัตถุดิบ *</label>
                <input
                  type="text"
                  value={materialForm.name}
                  onChange={(e) => setMaterialForm({ ...materialForm, name: e.target.value })}
                  placeholder="เช่น นมสด, โยเกิร์ต"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>หน่วยนับ *</label>
                <input
                  type="text"
                  value={materialForm.unit}
                  onChange={(e) => setMaterialForm({ ...materialForm, unit: e.target.value })}
                  placeholder="เช่น กรัม, cc, ลิตร, ใบ"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ราคาที่ซื้อ (บาท) *</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={materialForm.purchase_price}
                  onChange={(e) => setMaterialForm({ ...materialForm, purchase_price: e.target.value })}
                  placeholder="เช่น 100"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>ปริมาณที่ซื้อ *</label>
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={materialForm.purchase_qty}
                  onChange={(e) => setMaterialForm({ ...materialForm, purchase_qty: e.target.value })}
                  placeholder="เช่น 1000"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>รหัสบัญชี</label>
                <select
                  value={materialForm.account_code}
                  onChange={(e) => setMaterialForm({ ...materialForm, account_code: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px',
                    boxSizing: 'border-box',
                    ...readableInputStyle
                  }}
                >
                  <option value="5101" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                    5101 - วัตถุดิบ
                  </option>
                  <option value="5102" style={{ color: '#111111', backgroundColor: '#ffffff' }}>
                    5102 - บรรจุภัณฑ์/วัสดุสิ้นเปลือง
                  </option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุ</label>
                <input
                  type="text"
                  value={materialForm.notes}
                  onChange={(e) => setMaterialForm({ ...materialForm, notes: e.target.value })}
                  placeholder="รายละเอียดเพิ่มเติม"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
                <button
                  type="submit"
                  disabled={savingMaterial}
                  style={{ background: isEditingMaterial ? '#ea580c' : '#0f766e', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold', flex: 1 }}
                >
                  {savingMaterial ? 'กำลังบันทึก...' : isEditingMaterial ? '💾 บันทึก' : '➕ เพิ่มวัตถุดิบ'}
                </button>
                {isEditingMaterial && (
                  <button
                    type="button"
                    onClick={resetMaterialForm}
                    style={{ background: '#64748b', color: '#fff', border: 'none', padding: '9px 10px', borderRadius: '5px', cursor: 'pointer' }}
                  >
                    ยกเลิก
                  </button>
                )}
              </div>
            </form>

            <div style={{ overflowX: 'auto' }}>
              <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                <thead>
                  <tr style={{ background: '#e2e8f0' }}>
                    <th>ID</th>
                    <th>ชื่อวัตถุดิบ</th>
                    <th>หน่วย</th>
                    <th>ราคาซื้อ</th>
                    <th>ปริมาณซื้อ</th>
                    <th>ต้นทุน/หน่วย</th>
                    <th>รหัสบัญชี</th>
                    <th>หมายเหตุ</th>
                    <th style={{ width: '90px' }}>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.length === 0 ? (
                    <tr><td colSpan="9" style={{ textAlign: 'center', padding: '14px' }}>ยังไม่มีรายการวัตถุดิบ</td></tr>
                  ) : (
                    materials.map((m) => (
                      <tr key={m.id}>
                        <td style={{ textAlign: 'center' }}>{m.id}</td>
                        <td style={{ fontWeight: 'bold' }}>{m.name}</td>
                        <td style={{ textAlign: 'center' }}>{m.unit}</td>
                        <td style={{ textAlign: 'right' }}>{Number(m.purchase_price).toLocaleString()}</td>
                        <td style={{ textAlign: 'right' }}>{Number(m.purchase_qty).toLocaleString()}</td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold', color: '#0f766e' }}>
                          {Number(m.unit_cost).toFixed(4)}
                        </td>
                        <td style={{ textAlign: 'center' }}>{m.account_code || '-'}</td>
                        <td style={{ fontSize: '13px', color: '#555' }}>{m.notes || '-'}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleSelectEditMaterial(m)}
                            style={{ background: '#f59e0b', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                          >
                            แก้ไข
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}