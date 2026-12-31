import { useState, useEffect, useMemo } from 'react'
import { supabase } from './supabase'
import './App.css'
import ExpensesReview from './ExpensesReview'
import FixedAssetsManager from './FixedAssetsManager'
import PerformanceReport from './components/PerformanceReport'
import StockCountManager from './StockCountManager'
import CustomerOrderForm from './components/CustomerOrderFormV2'
import CatalogAdminManager from './components/CatalogAdminManager'
import MarketSalesModal from './components/MarketSalesModal'

const FRONTEND_TABS = ['order', 'prepare', 'manage_orders', 'pack', 'market_sales']
const BACKEND_TABS = ['product', 'customer', 'catalog', 'expenses', 'assets', 'performance', 'stock', 'bom']
const MARKET_DRAFT_STORAGE_KEY = 'penthum_market_sales_draft_v1'

const readableInputStyle = {
  color: '#111111',
  backgroundColor: '#ffffff',
  WebkitTextFillColor: '#111111',
  opacity: 1
}

function cleanUnitLabel(unit) {
  const raw = String(unit || '').trim()
  const cleaned = raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned || 'หน่วย'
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

function readMarketDraftFromStorage() {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(MARKET_DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch (err) {
    console.warn('readMarketDraftFromStorage:', err)
    return null
  }
}

export default function App() {
  const isCustomerOrderRoute = useMemo(() => {
    if (typeof window === 'undefined') return false
    const params = new URLSearchParams(window.location.search)
    return window.location.pathname.endsWith('/order') || params.get('order') === '1'
  }, [])

  const [activeSheet, setActiveSheet] = useState('frontend') // 'frontend' | 'backend'
  const [activeTab, setActiveTab] = useState('order')

  const [products, setProducts] = useState([])
  const [customers, setCustomers] = useState([])
  const [orders, setOrders] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [popupModal, setPopupModal] = useState(null)
  const [confirmMarketModal, setConfirmMarketModal] = useState(false)
  const [showQrModal, setShowQrModal] = useState(false)

  // ==========================================
  // STATE: 5. บันทึกยอดขาย (แยกหน้าจอขายตลาด)
  // ==========================================
  const [marketMode, setMarketMode] = useState('close') // 'prep' | 'close'
  const [marketName, setMarketName] = useState('ตลาด')
  const [marketQuantities, setMarketQuantities] = useState({})
  const [marketRemainingQuantities, setMarketRemainingQuantities] = useState({})
  const [marketCashAmount, setMarketCashAmount] = useState('')
  const [marketTransferAmount, setMarketTransferAmount] = useState('')
  const [marketDiffAmountInput, setMarketDiffAmountInput] = useState('0')
  const [marketDamageAmountInput, setMarketDamageAmountInput] = useState('0')
  const [marketDiffWarning, setMarketDiffWarning] = useState('')
  const [marketNote, setMarketNote] = useState('')
  const [marketDraftSavedAt, setMarketDraftSavedAt] = useState('')
  const [submittingMarketSales, setSubmittingMarketSales] = useState(false)
  const [showLegacyMarketModal, setShowLegacyMarketModal] = useState(false)

  function openAlertModal(title, msg) {
    setPopupModal({ title: title || 'แจ้งเตือน', message: msg })
  }

  function restoreMarketDraftIfExists(notify = false) {
    const draft = readMarketDraftFromStorage()
    if (!draft) return false
    if (typeof draft.marketName === 'string') setMarketName(draft.marketName)
    if (draft.marketQuantities && typeof draft.marketQuantities === 'object') setMarketQuantities(draft.marketQuantities)
    if (draft.marketRemainingQuantities && typeof draft.marketRemainingQuantities === 'object') {
      setMarketRemainingQuantities(draft.marketRemainingQuantities)
    }
    if (draft.marketCashAmount !== undefined) setMarketCashAmount(String(draft.marketCashAmount))
    if (draft.marketTransferAmount !== undefined) setMarketTransferAmount(String(draft.marketTransferAmount))
    if (draft.marketDiffAmountInput !== undefined) setMarketDiffAmountInput(String(draft.marketDiffAmountInput))
    if (draft.marketDamageAmountInput !== undefined) setMarketDamageAmountInput(String(draft.marketDamageAmountInput))
    if (typeof draft.marketNote === 'string') setMarketNote(draft.marketNote)
    if (typeof draft.savedAtLabel === 'string') setMarketDraftSavedAt(draft.savedAtLabel)
    if (notify && draft.savedAtLabel) {
      setMessage(`📝 กู้คืนร่างยอดขายตลาดที่บันทึกไว้ล่าสุดเมื่อ ${draft.savedAtLabel} แล้วครับ`)
    }
    return true
  }

  function handleSaveMarketDraft() {
    const now = new Date()
    const timeLabel = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    const dateLabel = now.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
    const savedAtLabel = `${dateLabel} ${timeLabel} น.`
    const payload = {
      marketName,
      marketQuantities,
      marketRemainingQuantities,
      marketCashAmount,
      marketTransferAmount,
      marketDiffAmountInput,
      marketDamageAmountInput,
      marketNote,
      savedAtLabel
    }
    try {
      window.localStorage.setItem(MARKET_DRAFT_STORAGE_KEY, JSON.stringify(payload))
      setMarketDraftSavedAt(savedAtLabel)
      setMessage(`💾 บันทึกร่างล่าสุดเมื่อ ${savedAtLabel} เรียบร้อยแล้วครับ (เปิดหน้านี้ใหม่ข้อมูลจะกลับมา)`)
    } catch (err) {
      openAlertModal('บันทึกร่างไม่สำเร็จ', 'ไม่สามารถบันทึกร่างในเครื่องได้: ' + err.message)
    }
  }

  function clearMarketDraft() {
    try {
      window.localStorage.removeItem(MARKET_DRAFT_STORAGE_KEY)
    } catch (err) {
      console.warn('clearMarketDraft:', err)
    }
    setMarketDraftSavedAt('')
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
    if (tabKey === 'order') {
      setOrderStep('form')
    }
    if (tabKey === 'market_sales') {
      restoreMarketDraftIfExists(true)
    }
  }

  function handleSwitchSheet(sheetName) {
    setActiveSheet(sheetName)
    setMessage('')
    setEditingOrder(null)
    setPrintingOrder(null)
    if (sheetName === 'frontend' && !FRONTEND_TABS.includes(activeTab)) {
      setActiveTab('order')
      setOrderStep('form')
    } else if (sheetName === 'backend' && !BACKEND_TABS.includes(activeTab)) {
      setActiveTab('product')
    }
  }

  // ==========================================
  // STATE: 1. บันทึกคำสั่งซื้อ (Create Order - 2-step + success)
  // ==========================================
  const [customerName, setCustomerName] = useState('')
  const [quantities, setQuantities] = useState({})
  const [discountAmount, setDiscountAmount] = useState('')
  const [discountNote, setDiscountNote] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('เงินโอน')
  const [markMarketDoneImmediately, setMarkMarketDoneImmediately] = useState(true)
  const [submittingOrder, setSubmittingOrder] = useState(false)

  const [orderStep, setOrderStep] = useState('form') // 'form' | 'summary' | 'success'
  const [completedOrderText, setCompletedOrderText] = useState('')

  // ==========================================
  // STATE: 2. เตรียมสินค้า & Partial Shipment
  // ==========================================
  const [shortageInputs, setShortageInputs] = useState({})
  const [prepareResult, setPrepareResult] = useState(null)
  const [confirmingPrepare, setConfirmingPrepare] = useState(false)
  const [orderAllocations, setOrderAllocations] = useState({})
  const [packSelections, setPackSelections] = useState({})
  const [localPackedQtyMap, setLocalPackedQtyMap] = useState({})

  // ==========================================
  // STATE: 3. จัดการคำสั่งซื้อ + กระทบยอดเงินสดปิดวัน + คิวพัก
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

  // ⭐ คิวคำสั่งซื้อจากหน้าเว็บ (customer_orders_staging)
  const [stagingOrders, setStagingOrders] = useState([])
  const [processingStagingId, setProcessingStagingId] = useState(null)
  const [stagingErrorText, setStagingErrorText] = useState('')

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
  const [bomBatchYield, setBomBatchYield] = useState('1')
  const [bomDraftItems, setBomDraftItems] = useState([])

  useEffect(() => {
    if (isCustomerOrderRoute) return
    restoreMarketDraftIfExists(false)
    fetchAllData()
  }, [isCustomerOrderRoute])

  useEffect(() => {
    if (!showQrModal) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowQrModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showQrModal])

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
        fetchReconcileRecords(),
        fetchStagingOrders()
      ])
    } catch (error) {
      console.error('Error fetching data:', error.message)
    } finally {
      setLoading(false)
    }
  }

  async function fetchProducts() {
    const { data, error } = await supabase.from('products').select('*')
    if (error) throw error
    setProducts(sortProductsByOrder(data || []))
  }

  async function fetchCustomers() {
    const { data, error } = await supabase.from('customers').select('*').order('name', { ascending: true })
    if (error) throw error
    setCustomers(data || [])
  }

  async function fetchOrders() {
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').order('id', { ascending: false })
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
    const { data, error } = await supabase.from('materials').select('*').order('id', { ascending: true })
    if (error) {
      console.warn('fetchMaterials:', error.message)
      return
    }
    setMaterials(data || [])
  }

  async function fetchBomHeaders() {
    const { data, error } = await supabase.from('product_bom_headers').select('*, product_bom_items(*)').order('id', { ascending: true })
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

  // ⭐ ดึงคิวจาก customer_orders_staging เฉพาะที่รอตรวจรับ
  async function fetchStagingOrders() {
    const { data, error } = await supabase
      .from('customer_orders_staging')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) {
      setStagingErrorText('โหลดคิวไม่สำเร็จ: ' + error.message)
      return
    }
    setStagingErrorText('')
    const pendingOnly = (data || []).filter((row) => {
      const st = String(row.status || 'PendingReview').toLowerCase()
      return st !== 'converted' && st !== 'imported' && st !== 'cancelled' && st !== 'rejected'
    })
    setStagingOrders(pendingOnly)
  }

  // ⭐ แปลงรายการสินค้าจากแถว staging (รองรับ items_json เป็นหลัก)
  function parseStagingItems(row) {
    const raw = row?.items_json ?? row?.items ?? row?.order_items ?? row?.cart_items ?? []
    if (Array.isArray(raw)) return raw
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }
    return []
  }

  // ⭐ อัปเดตสถานะคิวใน Supabase (ลอง update ก่อน ถ้าติด RLS ค่อยแจ้ง error ชัดเจน)
  async function markStagingStatus(rowId, nextStatus, extraFields = {}) {
    let { data, error } = await supabase
      .from('customer_orders_staging')
      .update({ status: nextStatus, ...extraFields })
      .eq('id', rowId)
      .select()

    if (error && Object.keys(extraFields).length > 0) {
      const retry = await supabase
        .from('customer_orders_staging')
        .update({ status: nextStatus })
        .eq('id', rowId)
        .select()
      data = retry.data
      error = retry.error
    }

    if (error) throw error
    if (!data || data.length === 0) {
      throw new Error('ไม่สามารถอัปเดตแถวใน customer_orders_staging ได้ (อาจติด RLS Policy บน Supabase)')
    }
  }

  // ⭐ รับออเดอร์จากคิวเข้าบิลหลัก (orders + order_items)
  async function handleConvertStagingToOrder(row) {
    const custName = String(row.customer_name || '').trim() || 'ลูกค้าหน้าเว็บ'
    const items = parseStagingItems(row)
    if (items.length === 0) {
      openAlertModal('ข้อมูลรายการไม่ครบ', 'ไม่พบรายการสินค้าในคำสั่งซื้อคิวนี้ครับ')
      return
    }

    const totalAmt = Number(row.total_amount ?? row.total ?? 0) || items.reduce(
      (sum, it) => sum + (Number(it.subtotal ?? (Number(it.unit_price ?? it.price_unit ?? it.price ?? 0) * Number(it.qty ?? it.quantity ?? 0))) || 0),
      0
    )

    try {
      setProcessingStagingId(row.id)
      setStagingErrorText('')
      setMessage('')

      const existingCust = findActiveCustomerByName(custName)
      if (!existingCust) {
        await supabase.from('customers').insert([{
          name: custName,
          phone: row.phone && row.phone !== 'null' ? String(row.phone) : '',
          address: row.address && row.address !== 'null' ? String(row.address) : '',
          note: row.channel_note || '',
          customer_type: 'retail',
          is_active: true
        }])
        await fetchCustomers()
      }

      const orderPayload = {
        customer_name: custName,
        subtotal_amount: totalAmt,
        discount_amount: 0,
        discount_note: row.channel_note ? `[คิว #${row.id}] ${row.channel_note}` : `[คิว #${row.id}]`,
        total_amount: totalAmt,
        payment_method: 'เงินโอน',
        status: 'Pending',
        vi_done: false,
        vo_done: false,
        pi_done: false,
        pa_done: false,
        is_cancelled: false
      }

      let { data: orderData, error: orderError } = await supabase.from('orders').insert([orderPayload]).select()
      if (orderError && String(orderError.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = orderPayload
        const retry = await supabase.from('orders').insert([fallbackPayload]).select()
        orderData = retry.data
        orderError = retry.error
      }
      if (orderError) throw orderError

      const newOrderId = orderData[0].id

      const itemsToInsert = items.map((it) => {
        const qty = Number(it.qty ?? it.quantity ?? 0)
        const unitPrice = Number(it.unit_price ?? it.price_unit ?? it.price ?? it.selling_price ?? 0)
        const sku = String(it.sku ?? it.product_sku ?? '').trim()
        const name = String(it.name ?? it.product_name ?? sku).trim()
        return {
          order_id: newOrderId,
          product_sku: sku,
          product_name: name,
          quantity: qty,
          packed_qty: 0,
          price_unit: unitPrice,
          subtotal: Number(it.subtotal ?? (unitPrice * qty)) || 0
        }
      })

      let { error: itemError } = await supabase.from('order_items').insert(itemsToInsert)
      if (itemError && String(itemError.message || '').includes('packed_qty')) {
        const fallbackItems = itemsToInsert.map(({ packed_qty, ...rest }) => rest)
        const retryItems = await supabase.from('order_items').insert(fallbackItems)
        itemError = retryItems.error
      }
      if (itemError) throw itemError

      await markStagingStatus(row.id, 'Converted', { converted_order_id: newOrderId })

      setMessage(`✅ รับคำสั่งซื้อคิว #${row.id} (${custName}) เข้าเป็นบิลหลัก #${newOrderId} เรียบร้อยแล้วครับ`)
      await Promise.all([fetchOrders(), fetchStagingOrders()])
    } catch (err) {
      const msg = 'รับเข้าบิลไม่สำเร็จ: ' + err.message
      setStagingErrorText(msg)
      openAlertModal('รับเข้าบิลไม่สำเร็จ', msg)
    } finally {
      setProcessingStagingId(null)
    }
  }

  // ⭐ ยกเลิกคิวพัก (ถ้า update ติด RLS ให้ลอง delete ตาม fallback)
  async function handleRejectStagingOrder(row) {
    try {
      setProcessingStagingId(row.id)
      setStagingErrorText('')
      setMessage('')

      try {
        await markStagingStatus(row.id, 'Rejected')
      } catch (updateErr) {
        const { data: delData, error: delErr } = await supabase
          .from('customer_orders_staging')
          .delete()
          .eq('id', row.id)
          .select()
        if (delErr || !delData || delData.length === 0) {
          throw new Error(updateErr.message)
        }
      }

      setMessage(`🗑️ ยกเลิกคิว #${row.id} เรียบร้อยแล้วครับ`)
      await fetchStagingOrders()
    } catch (err) {
      const msg = 'ยกเลิกคิวไม่สำเร็จ: ' + err.message
      setStagingErrorText(msg)
      openAlertModal('ยกเลิกคิวไม่สำเร็จ', msg)
    } finally {
      setProcessingStagingId(null)
    }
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

  if (isCustomerOrderRoute) {
    return <CustomerOrderForm />
  }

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
    const sortedMovements = [...movements].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0))
    sortedMovements.forEach(m => {
      if (!m.product_id) return
      const qty = Number(m.quantity) || 0
      if (runningByProductId[m.product_id] === undefined) runningByProductId[m.product_id] = 0
      if (m.movement_type === 'IN') runningByProductId[m.product_id] += qty
      else if (m.movement_type === 'OUT') runningByProductId[m.product_id] -= qty
      else if (m.movement_type === 'ADJUST') runningByProductId[m.product_id] += qty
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
    return customers.find(c => c.is_active !== false && c.name.toLowerCase() === trimmed) || null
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
    if (custType === 'partner' && !Number.isNaN(wholesale) && wholesale > 0) return wholesale
    return Number(product.selling_price) || 0
  }

  const activeOrders = orders.filter(o => o.is_cancelled !== true)
  const pendingFulfillmentOrders = activeOrders.filter(o => o.pa_done !== true)
  const packedOrders = activeOrders.filter(o => o.pa_done === true)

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
    return { readyItems, backorderItems: [], hasPreviouslyPacked }
  }

  function getPackRowKey(item, idx) {
    return item.itemId ? `id_${item.itemId}` : `${item.sku}_${idx}`
  }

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
      if (isChecked && shipQty > 0) selectedToShipNow.push({ ...item, qty: shipQty })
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
    return {
      candidateItems: sysAlloc.readyItems,
      readyItems: selectedToShipNow,
      backorderItems: combinedBackorder,
      isPartial: combinedBackorder.length > 0 || sysAlloc.hasPreviouslyPacked
    }
  }

  const packableOrders = useMemo(() => {
    return pendingFulfillmentOrders.filter(o => {
      const alloc = orderAllocations[o.id]
      if (alloc) return alloc.readyItems && alloc.readyItems.length > 0
      return (o.order_items || []).filter(item => getItemRemainingQty(item) > 0).length > 0
    })
  }, [pendingFulfillmentOrders, orderAllocations, localPackedQtyMap])

  const activeProducts = useMemo(() => sortProductsByOrder(products.filter(p => p.is_active !== false)), [products])
  const activeCustomers = customers.filter(c => c.is_active !== false)
  const selectedCustomerType = getCustomerTypeByName(customerName)

  function handleMarketQuantityChange(sku, value) {
    const cleanQty = Math.max(0, Number(value) || 0)
    setMarketQuantities(prev => ({ ...prev, [sku]: value }))
    setMarketRemainingQuantities(prev => {
      const currentRem = Math.max(0, Number(prev[sku]) || 0)
      if (currentRem > cleanQty) {
        return { ...prev, [sku]: cleanQty > 0 ? String(cleanQty) : '' }
      }
      return prev
    })
  }

  function handleStepMarketQuantity(sku, delta) {
    setMarketQuantities(prev => {
      const currentNum = Math.max(0, Number(prev[sku]) || 0)
      const nextNum = Math.max(0, currentNum + delta)
      setMarketRemainingQuantities(remPrev => {
        const currentRem = Math.max(0, Number(remPrev[sku]) || 0)
        if (currentRem > nextNum) {
          return { ...remPrev, [sku]: nextNum > 0 ? String(nextNum) : '' }
        }
        return remPrev
      })
      return { ...prev, [sku]: nextNum > 0 ? String(nextNum) : '' }
    })
  }

  function handleMarketRemainingChange(sku, value) {
    const sentQty = Math.max(0, Number(marketQuantities[sku]) || 0)
    if (value === '') {
      setMarketRemainingQuantities(prev => ({ ...prev, [sku]: '' }))
      return
    }
    const rawRem = Math.max(0, Number(value) || 0)
    const clampedRem = Math.min(rawRem, sentQty)
    setMarketRemainingQuantities(prev => ({
      ...prev,
      [sku]: clampedRem > 0 ? String(clampedRem) : ''
    }))
  }

  const marketRows = useMemo(() => {
    return activeProducts.map(p => {
      const unitPrice = Number(p.selling_price) || 0
      const sentQty = Math.max(0, Number(marketQuantities[p.sku]) || 0)
      const rawRem = Math.max(0, Number(marketRemainingQuantities[p.sku]) || 0)
      const remQty = Math.min(rawRem, sentQty)
      const soldQty = Math.max(0, sentQty - remQty)
      const expectedSubtotal = soldQty * unitPrice
      return {
        product_id: p.id,
        sku: p.sku,
        name: p.name,
        unit: cleanUnitLabel(p.unit),
        unit_price: unitPrice,
        sentQty,
        remQty,
        qty: soldQty,
        expectedSubtotal
      }
    })
  }, [activeProducts, marketQuantities, marketRemainingQuantities])

  const marketSentTotalQty = useMemo(
    () => marketRows.reduce((sum, r) => sum + r.sentQty, 0),
    [marketRows]
  )

  const marketRemainingTotalQty = useMemo(
    () => marketRows.reduce((sum, r) => sum + r.remQty, 0),
    [marketRows]
  )

  const marketSoldTotalQty = useMemo(
    () => marketRows.reduce((sum, r) => sum + r.qty, 0),
    [marketRows]
  )

  const marketExpectedTotal = useMemo(
    () => marketRows.reduce((sum, r) => sum + r.expectedSubtotal, 0),
    [marketRows]
  )

  const marketCashNum = Math.max(0, Number(marketCashAmount) || 0)
  const marketTransferNum = Math.max(0, Number(marketTransferAmount) || 0)
  const marketReceivedTotal = marketCashNum + marketTransferNum
  const marketDiffAmount = marketReceivedTotal - marketExpectedTotal
  const marketDiffCap = Math.abs(marketDiffAmount)

  const marketDiffNum = Math.max(0, Number(marketDiffAmountInput) || 0)
  const marketDamageNum = Math.max(0, Number(marketDamageAmountInput) || 0)

  function handleChangeMarketDiffInput(value) {
    if (value === '') {
      setMarketDiffAmountInput('')
      setMarketDiffWarning('')
      return
    }
    const nextMarket = Math.max(0, Number(value) || 0)
    const currentDamage = Math.max(0, Number(marketDamageAmountInput) || 0)
    if (nextMarket + currentDamage > marketDiffCap) {
      const clampedMarket = Math.max(0, marketDiffCap - currentDamage)
      setMarketDiffAmountInput(String(clampedMarket))
      setMarketDiffWarning(`รวมผลต่างการตลาด + เสียหาย ต้องไม่เกิน ${marketDiffCap.toLocaleString()} บาท (ปรับเป็น ${clampedMarket.toLocaleString()})`)
    } else {
      setMarketDiffAmountInput(String(nextMarket))
      setMarketDiffWarning('')
    }
  }

  function handleChangeMarketDamageInput(value) {
    if (value === '') {
      setMarketDamageAmountInput('')
      setMarketDiffWarning('')
      return
    }
    const nextDamage = Math.max(0, Number(value) || 0)
    const currentMarket = Math.max(0, Number(marketDiffAmountInput) || 0)
    if (currentMarket + nextDamage > marketDiffCap) {
      const clampedDamage = Math.max(0, marketDiffCap - currentMarket)
      setMarketDamageAmountInput(String(clampedDamage))
      setMarketDiffWarning(`รวมผลต่างการตลาด + เสียหาย ต้องไม่เกิน ${marketDiffCap.toLocaleString()} บาท (ปรับเป็น ${clampedDamage.toLocaleString()})`)
    } else {
      setMarketDamageAmountInput(String(nextDamage))
      setMarketDiffWarning('')
    }
  }

  useEffect(() => {
    const currentMarket = Math.max(0, Number(marketDiffAmountInput) || 0)
    const currentDamage = Math.max(0, Number(marketDamageAmountInput) || 0)
    if (currentMarket + currentDamage > marketDiffCap) {
      const clampedMarket = Math.min(currentMarket, marketDiffCap)
      const clampedDamage = Math.max(0, marketDiffCap - clampedMarket)
      setMarketDiffAmountInput(String(clampedMarket))
      setMarketDamageAmountInput(String(clampedDamage))
      setMarketDiffWarning(`ปรับผลต่างย่อยให้รวมกันไม่เกิน ${marketDiffCap.toLocaleString()} บาท ตามยอดผลต่างข้อ 5`)
    }
  }, [marketDiffCap])

  function handleQuantityChange(sku, value) {
    setQuantities(prev => ({ ...prev, [sku]: value }))
  }

  function handleStepQuantity(sku, delta) {
    setQuantities(prev => {
      const currentNum = Number(prev[sku]) || 0
      const nextNum = Math.max(0, currentNum + delta)
      return { ...prev, [sku]: nextNum > 0 ? String(nextNum) : '' }
    })
  }

  const orderedItemsDraft = useMemo(
    () =>
      activeProducts
        .map(p => ({
          product: p,
          qty: Number(quantities[p.sku]) || 0,
          unitPrice: getEffectiveUnitPrice(p, customerName)
        }))
        .filter(item => item.qty > 0),
    [activeProducts, quantities, customerName, customers]
  )

  const subtotalOrderAmount = useMemo(
    () => orderedItemsDraft.reduce((sum, item) => sum + item.unitPrice * item.qty, 0),
    [orderedItemsDraft]
  )

  const discountOrderNum = Math.max(0, Number(discountAmount) || 0)
  const netOrderAmount = Math.max(0, subtotalOrderAmount - discountOrderNum)

  function handleGoToOrderSummary(e) {
    if (e && e.preventDefault) e.preventDefault()
    const trimmedCustomerName = customerName.trim()
    if (!trimmedCustomerName) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกหรือเลือกชื่อลูกค้าก่อนครับ')
      return
    }
    if (orderedItemsDraft.length === 0) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณาใส่จำนวนสินค้าอย่างน้อย 1 รายการครับ')
      return
    }
    setOrderStep('summary')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSubmitOrderDirect(e) {
    if (e && e.preventDefault) e.preventDefault()
    const trimmedCustomerName = customerName.trim()
    if (!trimmedCustomerName) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกหรือเลือกชื่อลูกค้าก่อนครับ')
      return
    }
    const orderedItems = orderedItemsDraft
    if (orderedItems.length === 0) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณาใส่จำนวนสินค้าอย่างน้อย 1 รายการครับ')
      return
    }

    const customerInfo = findActiveCustomerByName(trimmedCustomerName)
    const custType = customerInfo?.customer_type || 'retail'
    const subTotal = orderedItems.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
    const isMarketInstantDone = custType === 'market' && markMarketDoneImmediately
    const chosenPayment = paymentMethod === 'เงินสด' ? 'เงินสด' : 'เงินโอน'

    try {
      setSubmittingOrder(true)
      setMessage('')
      const disc = Math.max(0, Number(discountAmount) || 0)
      const discNote = discountNote.trim()
      const totalAmount = Math.max(0, subTotal - disc)

      if (!customerInfo) {
        await supabase.from('customers').insert([{ name: trimmedCustomerName, customer_type: 'retail', is_active: true }])
        await fetchCustomers()
      }

      const orderPayload = {
        customer_name: trimmedCustomerName,
        subtotal_amount: subTotal,
        discount_amount: disc,
        discount_note: discNote || null,
        total_amount: totalAmount,
        payment_method: chosenPayment,
        status: isMarketInstantDone ? 'Completed' : 'Pending',
        vi_done: isMarketInstantDone,
        vo_done: false,
        pi_done: false,
        pa_done: isMarketInstantDone,
        is_cancelled: false
      }

      let { data: orderData, error: orderError } = await supabase.from('orders').insert([orderPayload]).select()
      if (orderError && String(orderError.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = orderPayload
        const retryRes = await supabase.from('orders').insert([fallbackPayload]).select()
        orderData = retryRes.data
        orderError = retryRes.error
      }
      if (orderError) throw orderError

      const newOrderId = orderData[0].id
      const itemsToInsert = orderedItems.map(item => ({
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

      let summaryText = `🌱 ฟาร์มเป็นธรรม - ยืนยันคำสั่งซื้อ\n------------------------------------\n🧾 เลขที่บิล: #${newOrderId}\n👤 ลูกค้า: ${trimmedCustomerName}\n💳 การรับเงิน: ${chosenPayment}\n📅 วันที่: ${new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}\n------------------------------------\n📦 รายการสินค้า:\n`
      orderedItems.forEach((item, idx) => {
        summaryText += `${idx + 1}. ${item.product.name} x ${item.qty} ${cleanUnitLabel(item.product.unit)} (@${item.unitPrice.toLocaleString()}) = ${(item.unitPrice * item.qty).toLocaleString()} บาท\n`
      })
      summaryText += `------------------------------------\n💵 ยอดรวมสินค้า: ${subTotal.toLocaleString()} บาท\n`
      if (disc > 0) summaryText += `🏷️ ส่วนลดท้ายบิล: -${disc.toLocaleString()} บาท${discNote ? ` (${discNote})` : ''}\n`
      summaryText += `💰 ยอดสุทธิทั้งสิ้น: ${totalAmount.toLocaleString()} บาท\n🙏 ขอบพระคุณที่อุดหนุนฟาร์มเป็นธรรมครับ ❤️`

      setCompletedOrderText(summaryText)
      setOrderStep('success')
      setMessage(`✅ บันทึกคำสั่งซื้อ #${newOrderId} เรียบร้อยแล้วครับ`)
      await fetchOrders()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      openAlertModal('บันทึกไม่สำเร็จ', 'เกิดข้อผิดพลาดในการบันทึก: ' + error.message)
    } finally {
      setSubmittingOrder(false)
    }
  }

  async function handleSaveMarketOrder(payload) {
    const marketLabel = (payload.customer_name || 'ตลาด').trim()
    const customerLabel = marketLabel.startsWith('ตลาด') ? marketLabel : `ตลาด - ${marketLabel}`
    const cashAmt = Math.max(0, Number(payload.cash_amount) || 0)
    const transferAmt = Math.max(0, Number(payload.transfer_amount) || 0)
    const receivedTotal = cashAmt + transferAmt
    const expectedTotal = Math.max(0, Number(payload.expected_amount) || receivedTotal)
    const diffAmt = Number(payload.diff_amount) || 0
    const marketDiffPart = Math.max(0, Number(payload.market_diff_amount) || 0)
    const damageDiffPart = Math.max(0, Number(payload.damage_diff_amount) || 0)

    const paymentLabel =
      cashAmt > 0 && transferAmt > 0
        ? 'เงินสด + เงินโอน'
        : cashAmt > 0
          ? 'เงินสด'
          : 'เงินโอน'

    const noteSummary = [
      `[ตลาด] ${marketLabel}`,
      `ยอดควรได้ ${expectedTotal.toLocaleString()} บาท`,
      `เงินสด ${cashAmt.toLocaleString()} / โอน ${transferAmt.toLocaleString()}`,
      `ผลต่างรวม: ${diffAmt.toLocaleString()} บาท`,
      `ผลต่างจากการตลาด: ${marketDiffPart.toLocaleString()} บาท`,
      `ผลต่างจากการเสียหาย: ${damageDiffPart.toLocaleString()} บาท`,
      payload.note ? String(payload.note).trim() : ''
    ]
      .filter(Boolean)
      .join(' | ')

    if (!findActiveCustomerByName(customerLabel)) {
      await supabase
        .from('customers')
        .insert([{ name: customerLabel, customer_type: 'market', is_active: true }])
      await fetchCustomers()
    }

    const orderPayload = {
      customer_name: customerLabel,
      subtotal_amount: expectedTotal,
      discount_amount: 0,
      discount_note: noteSummary,
      total_amount: receivedTotal > 0 ? receivedTotal : expectedTotal,
      payment_method: paymentLabel,
      status: 'Completed',
      vi_done: true,
      vo_done: false,
      pi_done: false,
      pa_done: true,
      is_cancelled: false
    }

    let { data: orderData, error: orderError } = await supabase
      .from('orders')
      .insert([orderPayload])
      .select()
    if (orderError && String(orderError.message || '').includes('payment_method')) {
      const { payment_method, ...fallbackPayload } = orderPayload
      const retryRes = await supabase.from('orders').insert([fallbackPayload]).select()
      orderData = retryRes.data
      orderError = retryRes.error
    }
    if (orderError) throw orderError

    const newOrderId = orderData[0].id
    const soldItems = (payload.items || []).filter((it) => (Number(it.qty) || 0) > 0)

    if (soldItems.length > 0) {
      const itemsToInsert = soldItems.map((it) => {
        const qty = Number(it.qty) || 0
        const unitPrice = Number(it.unit_price) || 0
        return {
          order_id: newOrderId,
          product_sku: it.sku || String(it.product_id),
          product_name: it.name,
          quantity: qty,
          packed_qty: qty,
          price_unit: unitPrice,
          subtotal: unitPrice * qty
        }
      })

      let { error: itemError } = await supabase.from('order_items').insert(itemsToInsert)
      if (itemError && String(itemError.message || '').includes('packed_qty')) {
        const fallbackItems = itemsToInsert.map(({ packed_qty, ...rest }) => rest)
        const retryItems = await supabase.from('order_items').insert(fallbackItems)
        itemError = retryItems.error
      }
      if (itemError) throw itemError
    }

    setMessage(`✅ บันทึกยอดขายตลาด "${customerLabel}" เป็นบิล #${newOrderId} เรียบร้อยแล้ว`)
    await fetchOrders()
  }

  function validateMarketSalesBeforeConfirm() {
    const hasInvalidQty = marketRows.some(r => r.remQty > r.sentQty)
    if (hasInvalidQty) {
      openAlertModal('ข้อมูลไม่ถูกต้อง', 'จำนวนที่เหลืออยู่ต้องไม่มากกว่าจำนวนที่นำไปขายครับ')
      return false
    }
    if (marketDiffNum + marketDamageNum > marketDiffCap) {
      openAlertModal('ยอดผลต่างเกินกำหนด', `ผลต่างจากการตลาด + ผลต่างจากการเสียหาย ต้องไม่เกิน ${marketDiffCap.toLocaleString()} บาทครับ`)
      return false
    }
    const soldItems = marketRows.filter(r => r.qty > 0)
    if (soldItems.length === 0 && marketReceivedTotal <= 0) {
      openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณาระบุจำนวนไปขาย/เหลือ หรือยอดเงินสด/เงินโอนก่อนบันทึกไปยังรายการขายครับ')
      return false
    }
    return true
  }

  function handleRequestSaveMarketSales(e) {
    if (e && e.preventDefault) e.preventDefault()
    if (!validateMarketSalesBeforeConfirm()) return
    setConfirmMarketModal(true)
  }

  async function handleConfirmSaveMarketSales() {
    setConfirmMarketModal(false)
    if (!validateMarketSalesBeforeConfirm()) return
    const soldItems = marketRows.filter(r => r.qty > 0)
    try {
      setSubmittingMarketSales(true)
      setMessage('')
      await handleSaveMarketOrder({
        customer_name: marketName.trim() || 'ตลาด',
        mode: marketMode,
        items: soldItems,
        expected_amount: marketExpectedTotal,
        cash_amount: marketCashNum,
        transfer_amount: marketTransferNum,
        diff_amount: marketDiffAmount,
        market_diff_amount: marketDiffNum,
        damage_diff_amount: marketDamageNum,
        note: marketNote.trim()
      })
      clearMarketDraft()
      setMarketQuantities({})
      setMarketRemainingQuantities({})
      setMarketCashAmount('')
      setMarketTransferAmount('')
      setMarketDiffAmountInput('0')
      setMarketDamageAmountInput('0')
      setMarketDiffWarning('')
      setMarketNote('')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setMessage('❌ บันทึกยอดขายตลาดไม่สำเร็จ: ' + error.message)
    } finally {
      setSubmittingMarketSales(false)
    }
  }

  function handleBackToMainMenu() {
    setCustomerName('')
    setQuantities({})
    setDiscountAmount('')
    setDiscountNote('')
    setPaymentMethod('เงินโอน')
    setMarkMarketDoneImmediately(true)
    setCompletedOrderText('')
    setOrderStep('form')
    setActiveSheet('frontend')
    setActiveTab('order')
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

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
        if (!summaryMap[sku]) summaryMap[sku] = { sku, name: item.product_name, unit, totalQty: 0 }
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
        const { error } = await supabase.from('orders').update({ vi_done: true }).in('id', orderIds)
        if (error) throw error
        await fetchOrders()
      }
      const availableBySku = {}
      prepareProductSummary.forEach(row => {
        availableBySku[row.sku] = row.totalQty - (shortageBySku[row.sku] || 0)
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
          if (missingQty > 0) backorderItems.push({ itemId: item.id, sku, name: item.product_name, unit, missingQty })
        })
        nextAllocations[order.id] = { readyItems, backorderItems }
        if (backorderItems.length > 0) {
          orderShortageList.push({ orderId: order.id, customerName: order.customer_name, readyCount: readyItems.length, items: backorderItems })
        }
      })
      setOrderAllocations(nextAllocations)
      setPackSelections({})
      if (!hasAnyShortage) {
        setPrepareResult('ready')
        return
      }
      let msgText = `🌱 ฟาร์มเป็นธรรม - แจ้งรายการสินค้าที่ขาดจริง\n------------------------------------\n`
      orderShortageList.forEach(entry => {
        msgText += `🧾 Order #${entry.orderId} | ลูกค้า: ${entry.customerName}${entry.readyCount > 0 ? ` (ส่งตัวที่พร้อมก่อนได้ ${entry.readyCount} รายการ)\n` : ` (รอของเข้าทั้งหมด)\n`}`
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

  const displayedOrdersInManage = showPackedHistory ? packedOrders : pendingFulfillmentOrders
  const dateAndSearchFilteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase()
    return displayedOrdersInManage.filter(o => {
      const matchesSearch = !q || String(o.customer_name || '').toLowerCase().includes(q) || String(o.id).includes(q)
      if (!matchesSearch) return false
      if (showPackedHistory && !showAllHistoryDates) {
        const orderDay = getOrderDateInputValue(o)
        if (!orderDay) return false
        if (historyDateFrom && orderDay < historyDateFrom) return false
        if (historyDateTo && orderDay > historyDateTo) return false
      }
      return true
    })
  }, [displayedOrdersInManage, orderSearch, showPackedHistory, showAllHistoryDates, historyDateFrom, historyDateTo])

  const paymentBreakdown = useMemo(() => {
    let cashTotal = 0, cashCount = 0, transferTotal = 0, transferCount = 0, unassignedTotal = 0, unassignedCount = 0
    dateAndSearchFilteredOrders.forEach(o => {
      const amt = Number(o.total_amount) || 0
      const pm = String(o.payment_method || '').trim()
      const hasCash = pm.includes('เงินสด')
      const hasTransfer = pm.includes('เงินโอน')
      if (hasCash) { cashTotal += amt; cashCount += 1 }
      else if (hasTransfer) { transferTotal += amt; transferCount += 1 }
      else { unassignedTotal += amt; unassignedCount += 1 }
    })
    return { cashTotal, cashCount, transferTotal, transferCount, unassignedTotal, unassignedCount }
  }, [dateAndSearchFilteredOrders])

  const filteredManageableOrders = useMemo(() => {
    if (!showPackedHistory || historyPaymentFilter === 'all') return dateAndSearchFilteredOrders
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

  const filteredSalesSummaryAmount = useMemo(
    () => filteredManageableOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0),
    [filteredManageableOrders]
  )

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
      const { error } = await supabase.from('daily_cash_reconciliations').upsert([payload], { onConflict: 'reconcile_date' })
      if (error) throw error
      await fetchReconcileRecords()
      const diffText = cashDifference === 0 ? 'ยอดเงินสดตรงกันพอดี (0 บาท)' : cashDifference < 0 ? `เงินสดขาด ${Math.abs(cashDifference).toLocaleString()} บาท` : `เงินสดเกิน +${cashDifference.toLocaleString()} บาท`
      setMessage(`✅ บันทึกการกระทบยอดเงินสดวันที่ ${targetDate} เรียบร้อยแล้ว (${diffText})`)
    } catch (error) {
      setMessage('⚠️ คำนวณส่วนต่างเรียบร้อย แต่ยังบันทึกประวัติลงตารางไม่ได้: ' + error.message)
    } finally {
      setSavingCashReconcile(false)
    }
  }

  const editableProductsInOrder = useMemo(() => {
    const existingSkusInEdit = new Set((editingOrder?.order_items || []).filter(item => (Number(item.quantity) || 0) > 0).map(item => item.product_sku))
    const extraInactiveProducts = sortProductsByOrder(products.filter(p => p.is_active === false && existingSkusInEdit.has(p.sku)))
    return [...activeProducts, ...extraInactiveProducts]
  }, [activeProducts, products, editingOrder])

  const editOrderSelectedCustomerType = getCustomerTypeByName(editOrderCustomer)

  const editOrderSubtotal = useMemo(
    () => editableProductsInOrder.reduce((sum, p) => sum + getEffectiveUnitPrice(p, editOrderCustomer) * (Number(editOrderQuantities[p.sku]) || 0), 0),
    [editableProductsInOrder, editOrderQuantities, editOrderCustomer]
  )

  const editOrderDiscountNum = Math.max(0, Number(editOrderDiscount) || 0)
  const editOrderNetTotal = Math.max(0, editOrderSubtotal - editOrderDiscountNum)

  function handleEditOrderQuantityChange(sku, value) {
    setEditOrderQuantities(prev => ({ ...prev, [sku]: value }))
  }

  function handleStepEditOrderQuantity(sku, delta) {
    setEditOrderQuantities(prev => {
      const nextNum = Math.max(0, (Number(prev[sku]) || 0) + delta)
      return { ...prev, [sku]: nextNum > 0 ? String(nextNum) : '' }
    })
  }

  function handleStartEditOrder(order) {
    if (order.is_cancelled) return
    setEditingOrder(order)
    setEditOrderCustomer(order.customer_name)
    setEditOrderDiscount(order.discount_amount ? String(order.discount_amount) : '')
    setEditOrderDiscountNote(order.discount_note || '')
    setEditOrderPaymentMethod(String(order.payment_method || '').includes('เงินสด') ? 'เงินสด' : 'เงินโอน')
    const initialQty = {}
    ;(order.order_items || []).forEach(item => {
      if (item.quantity > 0) initialQty[item.product_sku] = String(item.quantity)
    })
    setEditOrderQuantities(initialQty)
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSaveEditedOrder(e) {
    e.preventDefault()
    if (!editingOrder || editingOrder.is_cancelled) return
    const trimmedCust = editOrderCustomer.trim()
    if (!trimmedCust) return openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกชื่อลูกค้าครับ')
    const updatedItems = editableProductsInOrder
      .map(p => ({ product: p, qty: Number(editOrderQuantities[p.sku]) || 0, unitPrice: getEffectiveUnitPrice(p, trimmedCust) }))
      .filter(item => item.qty > 0)
    if (updatedItems.length === 0) return openAlertModal('ข้อมูลยังไม่ครบ', 'บิลต้องมีสินค้าอย่างน้อย 1 รายการครับ')
    const newSubtotal = updatedItems.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
    const newDiscount = Math.max(0, Number(editOrderDiscount) || 0)
    const newTotal = Math.max(0, newSubtotal - newDiscount)
    const newPaymentLabel = editOrderPaymentMethod === 'เงินสด' ? 'เงินสด' : 'เงินโอน'
    const oldPackedBySku = {}
    ;(editingOrder.order_items || []).forEach(oldItem => { oldPackedBySku[oldItem.product_sku] = getItemPackedQty(oldItem) })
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
      let { error: updateOrderError } = await supabase.from('orders').update(updatePayload).eq('id', editingOrder.id)
      if (updateOrderError && String(updateOrderError.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = updatePayload
        const retryRes = await supabase.from('orders').update(fallbackPayload).eq('id', editingOrder.id)
        updateOrderError = retryRes.error
      }
      if (updateOrderError) throw updateOrderError
      const { error: deleteItemsError } = await supabase.from('order_items').delete().eq('order_id', editingOrder.id)
      if (deleteItemsError) throw deleteItemsError
      const newItemsPayload = updatedItems.map(item => ({
        order_id: editingOrder.id,
        product_sku: item.product.sku,
        product_name: item.product.name,
        quantity: item.qty,
        packed_qty: Math.min(item.qty, oldPackedBySku[item.product.sku] || 0),
        price_unit: item.unitPrice,
        subtotal: item.unitPrice * item.qty
      }))
      let { error: insertItemsError } = await supabase.from('order_items').insert(newItemsPayload)
      if (insertItemsError && String(insertItemsError.message || '').includes('packed_qty')) {
        const fallbackInsertItems = newItemsPayload.map(({ packed_qty, ...rest }) => rest)
        const retryIns = await supabase.from('order_items').insert(fallbackInsertItems)
        insertItemsError = retryIns.error
      }
      if (insertItemsError) throw insertItemsError
      setOrderAllocations(prev => { const next = { ...prev }; delete next[editingOrder.id]; return next })
      setPackSelections(prev => { const next = { ...prev }; delete next[editingOrder.id]; return next })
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
    if (!window.confirm(`⚠️ ยืนยันการยกเลิก Order #${order.id} (${order.customer_name}) แบบถาวร?`)) return
    try {
      setMessage('')
      const { error } = await supabase.from('orders').update({ is_cancelled: true, status: 'Cancelled' }).eq('id', order.id)
      if (error) throw error
      if (editingOrder?.id === order.id) setEditingOrder(null)
      if (printingOrder?.id === order.id) setPrintingOrder(null)
      setOrderAllocations(prev => { const next = { ...prev }; delete next[order.id]; return next })
      setPackSelections(prev => { const next = { ...prev }; delete next[order.id]; return next })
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

  const filteredPackableOrders = packableOrders.filter(o =>
    o.customer_name.toLowerCase().includes(packSearch.toLowerCase()) || String(o.id).includes(packSearch)
  )

  function getCustomerAddressByName(name) {
    return customers.find(c => c.name.toLowerCase() === name.toLowerCase())?.address || '-'
  }

  function getCustomerPhoneByName(name) {
    return customers.find(c => c.name.toLowerCase() === name.toLowerCase())?.phone || '-'
  }

  async function handleMarkPackedDone(order) {
    try {
      const breakdown = getOrderPackBreakdown(order)
      if (breakdown.readyItems.length === 0) {
        return openAlertModal('ยังไม่ได้เลือกรายการส่ง', 'กรุณาติ๊กเลือกรายการสินค้าที่จะส่งในรอบนี้อย่างน้อย 1 รายการครับ')
      }
      const readyMapByItemId = {}, readyMapBySku = {}
      breakdown.readyItems.forEach(r => {
        if (r.itemId) readyMapByItemId[r.itemId] = (readyMapByItemId[r.itemId] || 0) + r.qty
        readyMapBySku[r.sku] = (readyMapBySku[r.sku] || 0) + r.qty
      })
      let allItemsCompleted = true
      const nextLocalMap = { ...localPackedQtyMap }
      for (const item of order.order_items || []) {
        const currentPacked = getItemPackedQty(item)
        const shippedThisRound = item.id && readyMapByItemId[item.id] !== undefined ? readyMapByItemId[item.id] : (readyMapBySku[item.product_sku] || 0)
        const updatedPacked = Math.min(Number(item.quantity) || 0, currentPacked + shippedThisRound)
        if (updatedPacked < (Number(item.quantity) || 0)) allItemsCompleted = false
        if (item.id) {
          nextLocalMap[item.id] = updatedPacked
          const { error: itemUpdErr } = await supabase.from('order_items').update({ packed_qty: updatedPacked }).eq('id', item.id)
          if (itemUpdErr && !String(itemUpdErr.message || '').includes('packed_qty')) throw itemUpdErr
        }
      }
      setLocalPackedQtyMap(nextLocalMap)
      const { error } = await supabase.from('orders').update({ pa_done: allItemsCompleted, status: allItemsCompleted ? 'Packed' : 'Partial Packed' }).eq('id', order.id)
      if (error) throw error
      setOrderAllocations(prev => { const next = { ...prev }; delete next[order.id]; return next })
      setPackSelections(prev => { const next = { ...prev }; delete next[order.id]; return next })
      setPrintingOrder(null)
      setMessage(allItemsCompleted ? `📦 แพ็ก Order #${order.id} (${order.customer_name}) ครบทุกรายการเรียบร้อยแล้ว!` : `📦 แพ็กส่งบางส่วนของ Order #${order.id} เรียบร้อยแล้ว!`)
      await fetchOrders()
    } catch (error) {
      setMessage('❌ อัปเดตสถานะแพ็กไม่สำเร็จ: ' + error.message)
    }
  }

  const filteredProducts = useMemo(() =>
    sortProductsByOrder(products).filter(p => {
      const matchesSearch = p.sku.toLowerCase().includes(productSearch.toLowerCase()) || p.name.toLowerCase().includes(productSearch.toLowerCase())
      return matchesSearch && (showInactiveProducts ? true : p.is_active !== false)
    }), [products, productSearch, showInactiveProducts])

  function getNextDefaultSortOrder() { return products.length + 1 }

  function resetProductForm() {
    setIsEditingProduct(false)
    setProductForm({ sku: '', name: '', unit: '', selling_price: '', wholesale_price: '', sort_order: '', is_active: true })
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
    const baseItem = { ...(orderedCurrent.find(p => p.sku === targetSku) || {}), ...newOrUpdatedItem, sku: targetSku }
    const pos = Math.max(1, Math.min(desiredPosition, withoutTarget.length + 1))
    const reorderedList = [...withoutTarget]
    reorderedList.splice(pos - 1, 0, baseItem)
    for (let i = 0; i < reorderedList.length; i += 1) {
      const { error } = await supabase.from('products').update({ sort_order: i + 1 }).eq('sku', reorderedList[i].sku)
      if (error && !String(error.message || '').includes('sort_order')) throw error
    }
  }

  async function handleSaveProduct(e) {
    e.preventDefault()
    if (!productForm.sku.trim() || !productForm.name.trim() || !productForm.unit.trim()) {
      return openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอก รหัส SKU, ชื่อสินค้า และหน่วยนับ ให้ครบถ้วนครับ')
    }
    try {
      setSavingProduct(true)
      setMessage('')
      const rawDesiredOrder = Number(productForm.sort_order)
      const desiredOrder = !Number.isNaN(rawDesiredOrder) && rawDesiredOrder > 0 ? Math.floor(rawDesiredOrder) : getNextDefaultSortOrder()
      const payload = {
        sku: productForm.sku.trim(),
        name: productForm.name.trim(),
        unit: productForm.unit.trim(),
        selling_price: Number(productForm.selling_price) || 0,
        wholesale_price: productForm.wholesale_price === '' ? null : Number(productForm.wholesale_price),
        sort_order: desiredOrder,
        is_active: productForm.is_active
      }
      if (isEditingProduct) {
        let { error } = await supabase.from('products').update(payload).eq('sku', payload.sku)
        if (error && String(error.message || '').includes('sort_order')) {
          const { sort_order, ...fallbackUpdate } = payload
          const retry = await supabase.from('products').update(fallbackUpdate).eq('sku', payload.sku)
          error = retry.error
        } else if (!error) await renumberProductsWithInsert(payload.sku, desiredOrder, payload)
        if (error) throw error
        setMessage(`✅ แก้ไขข้อมูลสินค้า "${payload.name}" เรียบร้อยแล้ว!`)
      } else {
        let { error } = await supabase.from('products').insert([payload])
        if (error && String(error.message || '').includes('sort_order')) {
          const { sort_order, ...fallbackInsert } = payload
          const retry = await supabase.from('products').insert([fallbackInsert])
          error = retry.error
        } else if (!error) await renumberProductsWithInsert(payload.sku, desiredOrder, payload)
        if (error) throw error
        setMessage(`✅ เพิ่มสินค้าใหม่ "${payload.name}" เรียบร้อยแล้ว!`)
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
    try {
      const { error } = await supabase.from('products').update({ is_active: product.is_active === false }).eq('sku', product.sku)
      if (error) throw error
      await fetchProducts()
    } catch (error) {
      setMessage('❌ เปลี่ยนสถานะไม่สำเร็จ: ' + error.message)
    }
  }

  const filteredCustomers = customers.filter(c => {
    const matchesSearch = c.name.toLowerCase().includes(customerSearch.toLowerCase()) || (c.phone && c.phone.includes(customerSearch))
    return matchesSearch && (showInactiveCustomers ? true : c.is_active !== false)
  })

  function resetCustomerForm() {
    setIsEditingCustomer(false)
    setCustomerForm({ id: null, name: '', phone: '', address: '', note: '', customer_type: 'retail', is_active: true })
  }

  function handleSelectEditCustomer(cust) {
    setIsEditingCustomer(true)
    setCustomerForm({ id: cust.id, name: cust.name, phone: cust.phone || '', address: cust.address || '', note: cust.note || '', customer_type: cust.customer_type || 'retail', is_active: cust.is_active !== false })
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSaveCustomer(e) {
    e.preventDefault()
    if (!customerForm.name.trim()) return openAlertModal('ข้อมูลยังไม่ครบ', 'กรุณากรอกชื่อลูกค้าก่อนบันทึกครับ')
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
        const { error } = await supabase.from('customers').update(payload).eq('id', customerForm.id)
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
    try {
      const { error } = await supabase.from('customers').update({ is_active: cust.is_active === false }).eq('id', cust.id)
      if (error) throw error
      await fetchCustomers()
    } catch (error) {
      setMessage('❌ เปลี่ยนสถานะไม่สำเร็จ: ' + error.message)
    }
  }

  function calculateBomCosts() {
    const yieldQty = Math.max(0.0001, Number(bomBatchYield) || 1)
    let totalBatchCost = 0
    bomDraftItems.forEach(row => {
      const mat = materials.find(m => String(m.id) === String(row.material_id))
      const unitCost = mat ? Number(mat.unit_cost) || 0 : 0
      const qty = Number(row.qty) || 0
      totalBatchCost += row.usage_type === 'per_unit' ? unitCost * qty * yieldQty : unitCost * qty
    })
    return { totalBatchCost, costPerUnit: totalBatchCost / yieldQty }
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
          return { sku: item.product_sku, name: item.product_name, qty: item.quantity, unit: prod ? prod.unit : '', orderedQty: item.quantity }
        })
      : breakdown.readyItems

    return (
      <div style={{ background: '#ffffff', padding: '24px', borderRadius: '8px', border: '2px solid #333', color: '#111', marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #333', paddingBottom: '12px', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 style={{ margin: 0 }}>📦 PACKING LIST {isReprint ? '(REPRINT)' : breakdown.isPartial ? '(ส่งบางส่วน / PARTIAL)' : ''} - ฟาร์มเป็นธรรม</h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '14px' }}>
              <b>Order No:</b> #{order.id} &nbsp;|&nbsp; <b>วันที่สั่ง:</b> {order.created_at ? new Date(order.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' }) : '-'}
            </p>
          </div>
          <div className="no-print" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => window.print()} style={{ background: '#1565c0', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>🖨️ พิมพ์หน้านี้ (Print)</button>
            {!isReprint && (
              <button type="button" onClick={() => handleMarkPackedDone(order)} disabled={breakdown.readyItems.length === 0} style={{ background: breakdown.readyItems.length === 0 ? '#9ca3af' : '#2e7d32', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '5px', cursor: breakdown.readyItems.length === 0 ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>
                {breakdown.backorderItems.length > 0 ? '✅ แพ็กส่วนที่เลือกส่งแล้ว' : '✅ แพ็กเสร็จแล้ว'}
              </button>
            )}
            <button type="button" onClick={() => setPrintingOrder(null)} style={{ background: '#757575', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>ปิด</button>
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
            {slipRows.length > 0 ? slipRows.map((item, idx) => (
              <tr key={idx}>
                <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                <td style={{ fontWeight: 'bold' }}>{item.name}</td>
                <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{item.qty} {cleanUnitLabel(item.unit)}</td>
              </tr>
            )) : <tr><td colSpan="3" style={{ textAlign: 'center' }}>ยังไม่ได้เลือกรายการสินค้าที่จะส่งในรอบนี้</td></tr>}
          </tbody>
        </table>
      </div>
    )
  }

  const bomCostSummary = calculateBomCosts()

  return (
    <div style={{ padding: '16px', fontFamily: 'sans-serif', maxWidth: '1050px', margin: '0 auto', color: '#222' }}>
      <style>{`@media print { .no-print { display: none !important; } body { background: #ffffff !important; } }`}</style>

      {popupModal && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ background: '#ffffff', borderRadius: '10px', maxWidth: '420px', width: '100%', padding: '22px', boxShadow: '0 12px 30px rgba(0,0,0,0.22)', border: '2px solid #f59e0b', textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#b45309', fontSize: '18px' }}>⚠️ {popupModal.title}</h3>
            <p style={{ margin: '0 0 18px 0', fontSize: '15px', color: '#1e293b', lineHeight: 1.5, wordBreak: 'break-word' }}>{popupModal.message}</p>
            <button type="button" onClick={() => setPopupModal(null)} style={{ background: '#1565c0', color: '#ffffff', border: 'none', padding: '10px 26px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px' }}>ตกลง</button>
          </div>
        </div>
      )}

      {confirmMarketModal && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ background: '#ffffff', borderRadius: '10px', maxWidth: '440px', width: '100%', padding: '22px', boxShadow: '0 12px 30px rgba(0,0,0,0.25)', border: '2px solid #0f766e' }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#0f766e', fontSize: '18px' }}>ยืนยันบันทึกยอดขายตลาด</h3>
            <p style={{ margin: '0 0 14px 0', fontSize: '14px', color: '#334155', lineHeight: 1.6 }}>
              <b>ตลาด:</b> {marketName.trim() || 'ตลาด'}<br />
              <b>ขายได้รวม:</b> {marketSoldTotalQty.toLocaleString()} ชิ้น<br />
              <b>ยอดควรได้:</b> {marketExpectedTotal.toLocaleString()} บาท<br />
              <b>ยอดเงินรวม (สด+โอน):</b> {marketReceivedTotal.toLocaleString()} บาท<br />
              <b>ผลต่าง:</b> {marketDiffAmount > 0 ? `+${marketDiffAmount.toLocaleString()}` : marketDiffAmount.toLocaleString()} บาท
            </p>
            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '16px' }}>
              เมื่อยืนยันแล้ว ระบบจะสร้างบิลในรายการขาย และลบร่าง (Draft) ที่เก็บไว้ครับ
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setConfirmMarketModal(false)} style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '9px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>ยกเลิก</button>
              <button type="button" onClick={handleConfirmSaveMarketSales} style={{ background: '#0f766e', color: '#ffffff', border: 'none', padding: '9px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>ยืนยันบันทึก</button>
            </div>
          </div>
        </div>
      )}

      {showQrModal && (
        <div
          className="no-print"
          onClick={() => setShowQrModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.96)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px'
          }}
        >
          <button
            type="button"
            onClick={() => setShowQrModal(false)}
            style={{
              marginBottom: '14px',
              padding: '10px 24px',
              borderRadius: '999px',
              border: 'none',
              background: '#ffffff',
              color: '#111111',
              fontWeight: 'bold',
              fontSize: '15px',
              cursor: 'pointer'
            }}
          >
            ปิดหน้าจอ QR
          </button>
          <img
            src="/qr-payment.png"
            alt="QR Code รับเงิน"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '100%',
              maxHeight: '84vh',
              width: 'auto',
              objectFit: 'contain',
              borderRadius: '12px',
              background: '#ffffff'
            }}
          />
        </div>
      )}

      <div className="no-print">
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <div>
            <h1 style={{ margin: 0, color: '#1b5e20' }}>🌱 ฟาร์มเป็นธรรม</h1>
            <span style={{ fontSize: '13px', color: '#666' }}>ระบบจัดการคำสั่งซื้อและบรรจุสินค้า</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => handleSwitchSheet('frontend')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px', background: '#1b5e20', color: '#ffffff', outline: activeSheet === 'frontend' ? '3px solid #86efac' : 'none' }}>Front end</button>
            <button type="button" onClick={() => handleSwitchSheet('backend')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px', background: '#d32f2f', color: '#ffffff', outline: activeSheet === 'backend' ? '3px solid #fca5a5' : 'none' }}>Black end</button>
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: '1px solid #0f766e',
                cursor: 'pointer',
                fontWeight: 'bold',
                fontSize: '14px',
                background: '#ffffff',
                color: '#0f766e'
              }}
            >
              QR Code รับเงิน
            </button>
          </div>
        </header>

        <nav style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #e0e0e0', paddingBottom: '10px', flexWrap: 'wrap' }}>
          {activeSheet === 'frontend' ? (
            <>
              <button type="button" onClick={() => selectTab('order')} style={navBtnStyle('order', '#2e7d32')}>1. บันทึกคำสั่งซื้อ</button>
              <button type="button" onClick={() => { selectTab('prepare'); setPrepareResult(null); fetchOrders(); fetchMovements() }} style={navBtnStyle('prepare', '#00796b')}>2. เตรียมสินค้า ({pendingFulfillmentOrders.length})</button>
              <button type="button" onClick={() => { selectTab('manage_orders'); fetchOrders(); fetchReconcileRecords(); fetchStagingOrders() }} style={navBtnStyle('manage_orders', '#e65100')}>
                3. จัดการคำสั่งซื้อ ({pendingFulfillmentOrders.length})
                {stagingOrders.length > 0 && (
                  <span style={{ marginLeft: '6px', background: '#facc15', color: '#111827', padding: '1px 7px', borderRadius: '999px', fontSize: '12px' }}>
                    คิว +{stagingOrders.length}
                  </span>
                )}
              </button>
              <button type="button" onClick={() => { selectTab('pack'); fetchOrders() }} style={navBtnStyle('pack', '#5d4037')}>4. บรรจุสินค้า ({packableOrders.length})</button>
              <button type="button" onClick={() => { selectTab('market_sales'); fetchProducts(); fetchOrders() }} style={navBtnStyle('market_sales', '#0f766e')}>5. บันทึกยอดขาย</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => { selectTab('product'); fetchMovements() }} style={navBtnStyle('product', '#1565c0')}>📦 สินค้า</button>
              <button type="button" onClick={() => selectTab('customer')} style={navBtnStyle('customer', '#6a1b9a')}>👥 ลูกค้า</button>
              <button type="button" onClick={() => selectTab('catalog')} style={navBtnStyle('catalog', '#047857')}>🛍️ เมนู/ราคาออนไลน์</button>
              <button type="button" onClick={() => selectTab('expenses')} style={navBtnStyle('expenses', '#0f766e')}>🧾 ตรวจสลิป</button>
              <button type="button" onClick={() => selectTab('assets')} style={navBtnStyle('assets', '#4a148c')}>🏗️ สินทรัพย์ฟาร์ม</button>
              <button type="button" onClick={() => selectTab('performance')} style={navBtnStyle('performance', '#1b4332')}>📈 สรุปผล & กำไร</button>
              <button type="button" onClick={() => selectTab('stock')} style={navBtnStyle('stock', '#1e40af')}>📊 นับสต็อก</button>
              <button type="button" onClick={() => { selectTab('bom'); fetchMaterials(); fetchBomHeaders() }} style={navBtnStyle('bom', '#b45309')}>🧪 สูตรผลิต (BOM)</button>
            </>
          )}
        </nav>
      </div>

      {message && (
        <div className="no-print" style={{ padding: '12px', marginBottom: '16px', borderRadius: '6px', background: '#fff3cd', border: '1px solid #ffeeba', fontWeight: 'bold' }}>{message}</div>
      )}

      {activeTab === 'order' && (
        <div>
          {orderStep === 'form' && (
            <form onSubmit={handleGoToOrderSummary}>
              <div style={{ background: '#f5f5f5', padding: '15px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #ddd' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                  <label style={{ fontWeight: 'bold' }}>ชื่อลูกค้า:</label>
                  {customerName.trim() && (
                    <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 'bold', background: selectedCustomerType === 'partner' ? '#ede7f6' : selectedCustomerType === 'market' ? '#e0f2f1' : '#e8f5e9', color: selectedCustomerType === 'partner' ? '#4a148c' : selectedCustomerType === 'market' ? '#004d40' : '#1b5e20' }}>
                      {getCustomerTypeLabel(selectedCustomerType)}
                    </span>
                  )}
                </div>
                <input type="text" list="customer-list" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="พิมพ์หรือเลือกชื่อลูกค้า" style={{ width: '100%', padding: '10px', boxSizing: 'border-box', fontSize: '16px', ...readableInputStyle }} />
                <datalist id="customer-list">{activeCustomers.map(cust => <option key={cust.id} value={cust.name} />)}</datalist>

                {selectedCustomerType === 'market' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '10px', fontSize: '13px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={markMarketDoneImmediately} onChange={(e) => setMarkMarketDoneImmediately(e.target.checked)} />
                    ทำเครื่องหมายว่าลูกค้าตลาดนัดรับและแพ็กเสร็จทันที
                  </label>
                )}
              </div>

              <h2>📦 รายการสินค้าพร้อมขาย ({activeProducts.length} รายการ)</h2>
              {loading ? <p>กำลังโหลดข้อมูล...</p> : (
                <div style={{ overflowX: 'auto' }}>
                  <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px', background: '#fff' }}>
                    <thead><tr style={{ background: '#e8f5e9' }}><th>ชื่อสินค้า</th><th>หน่วย</th><th>ราคา (บาท)</th><th style={{ width: '148px' }}>จำนวนสั่ง</th></tr></thead>
                    <tbody>
                      {activeProducts.map(p => {
                        const unitPrice = getEffectiveUnitPrice(p, customerName)
                        return (
                          <tr key={p.sku}>
                            <td>{p.name}</td>
                            <td>{p.unit} {formatStockParens(p.sku)}</td>
                            <td style={{ textAlign: 'right' }}>{unitPrice.toLocaleString()}</td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                <button type="button" onClick={() => handleStepQuantity(p.sku, -1)} style={{ width: '32px', height: '36px' }}>-</button>
                                <input type="number" min="0" value={quantities[p.sku] || ''} onChange={(e) => handleQuantityChange(p.sku, e.target.value)} placeholder="0" style={{ width: '56px', padding: '6px 4px', textAlign: 'center', ...readableInputStyle }} />
                                <button type="button" onClick={() => handleStepQuantity(p.sku, 1)} style={{ width: '32px', height: '36px' }}>+</button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ background: '#e3f2fd', padding: '16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, color: '#0d47a1' }}>เลือกแล้ว {orderedItemsDraft.length} รายการ · รวม {subtotalOrderAmount.toLocaleString()} บาท</h3>
                  <div style={{ fontSize: '13px', color: '#334155', marginTop: '4px' }}>
                    กดถัดไปเพื่อตรวจเฉพาะรายการที่เลือก ใส่ส่วนลด และยืนยันบันทึกครับ
                  </div>
                </div>
                <button type="submit" style={{ background: '#1565c0', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}>
                  ถัดไป: สรุปรายการและส่วนลด →
                </button>
              </div>
            </form>
          )}

          {orderStep === 'summary' && (
            <form onSubmit={handleSubmitOrderDirect}>
              <div style={{ background: '#f5f5f5', padding: '15px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #ddd', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '13px', color: '#475569' }}>ขั้นตอน 2/2 · ตรวจสอบรายการก่อนบันทึก</div>
                  <h2 style={{ margin: '2px 0 0 0', color: '#1b5e20' }}>👤 ลูกค้า: {customerName.trim()}</h2>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 'bold', background: selectedCustomerType === 'partner' ? '#ede7f6' : selectedCustomerType === 'market' ? '#e0f2f1' : '#e8f5e9', color: selectedCustomerType === 'partner' ? '#4a148c' : selectedCustomerType === 'market' ? '#004d40' : '#1b5e20' }}>
                    {getCustomerTypeLabel(selectedCustomerType)}
                  </span>
                  <button
                    type="button"
                    onClick={() => { setOrderStep('form'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                    style={{ background: '#ffffff', color: '#334155', border: '1px solid #94a3b8', padding: '7px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    ← กลับไปแก้รายการ
                  </button>
                </div>
              </div>

              <h2>🧾 รายการที่ลูกค้าเลือก ({orderedItemsDraft.length} รายการ)</h2>
              <div style={{ overflowX: 'auto', marginBottom: '18px' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: '#e8f5e9' }}>
                      <th style={{ width: '56px' }}>ลำดับ</th>
                      <th>ชื่อสินค้า</th>
                      <th style={{ width: '95px', textAlign: 'center' }}>หน่วย</th>
                      <th style={{ width: '110px', textAlign: 'right' }}>ราคา/หน่วย</th>
                      <th style={{ width: '152px', textAlign: 'center' }}>จำนวน</th>
                      <th style={{ width: '125px', textAlign: 'right' }}>รวม (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderedItemsDraft.map((item, idx) => (
                      <tr key={item.product.sku}>
                        <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                        <td style={{ fontWeight: 'bold' }}>{item.product.name}</td>
                        <td style={{ textAlign: 'center' }}>{cleanUnitLabel(item.product.unit)}</td>
                        <td style={{ textAlign: 'right' }}>{item.unitPrice.toLocaleString()}</td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                            <button type="button" onClick={() => handleStepQuantity(item.product.sku, -1)} style={{ width: '30px', height: '34px' }}>-</button>
                            <input
                              type="number"
                              min="0"
                              value={quantities[item.product.sku] || ''}
                              onChange={(e) => handleQuantityChange(item.product.sku, e.target.value)}
                              style={{ width: '54px', padding: '5px 4px', textAlign: 'center', ...readableInputStyle }}
                            />
                            <button type="button" onClick={() => handleStepQuantity(item.product.sku, 1)} style={{ width: '30px', height: '34px' }}>+</button>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                          {(item.unitPrice * item.qty).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ background: '#f5f5f5', padding: '15px', borderRadius: '8px', marginBottom: '16px', border: '1px solid #ddd' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>การรับเงิน</label>
                    <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', borderRadius: '6px', border: '1px solid #cbd5e1', ...readableInputStyle }}>
                      <option value="เงินโอน">เงินโอน</option>
                      <option value="เงินสด">เงินสด</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ส่วนลดท้ายบิล (บาท)</label>
                    <input type="number" min="0" step="any" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} placeholder="0" style={{ width: '100%', padding: '8px', boxSizing: 'border-box', borderRadius: '6px', border: '1px solid #cbd5e1', ...readableInputStyle }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุส่วนลด</label>
                    <input type="text" value={discountNote} onChange={(e) => setDiscountNote(e.target.value)} placeholder="เช่น ส่วนลดเงินสด / โปรโมชัน" style={{ width: '100%', padding: '8px', boxSizing: 'border-box', borderRadius: '6px', border: '1px solid #cbd5e1', ...readableInputStyle }} />
                  </div>
                </div>
              </div>

              <div style={{ background: '#e3f2fd', padding: '16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, color: '#0d47a1' }}>ยอดสุทธิ: {netOrderAmount.toLocaleString()} บาท</h3>
                  <div style={{ fontSize: '13px', color: '#334155', marginTop: '4px' }}>
                    รวมสินค้า {subtotalOrderAmount.toLocaleString()} บาท
                    {discountOrderNum > 0 ? ` · ส่วนลด -${discountOrderNum.toLocaleString()} บาท` : ''}
                    {` · ${paymentMethod}`}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => { setOrderStep('form'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                    style={{ background: '#ffffff', color: '#334155', border: '1px solid #94a3b8', padding: '12px 18px', borderRadius: '6px', cursor: 'pointer', fontSize: '15px', fontWeight: 'bold' }}
                  >
                    ← แก้ไขรายการ
                  </button>
                  <button type="submit" disabled={submittingOrder || orderedItemsDraft.length === 0} style={{ background: '#15803d', color: 'white', padding: '12px 24px', border: 'none', borderRadius: '6px', cursor: submittingOrder ? 'not-allowed' : 'pointer', fontSize: '16px', fontWeight: 'bold' }}>
                    {submittingOrder ? 'กำลังบันทึก...' : 'ยืนยันและบันทึกคำสั่งซื้อ'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {orderStep === 'success' && (
            <div style={{ background: '#e8f5e9', padding: '20px', borderRadius: '8px', border: '2px solid #2e7d32' }}>
              <textarea readOnly value={completedOrderText} rows="12" style={{ width: '100%', ...readableInputStyle }} />
              <button type="button" onClick={handleBackToMainMenu} style={{ marginTop: '12px', background: '#1565c0', color: 'white', padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>🏠 กลับหน้าหลัก</button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'market_sales' && (
        <form onSubmit={handleRequestSaveMarketSales}>
          <div style={{ background: '#e3f2fd', padding: '16px', borderRadius: '8px', border: '1px solid #90caf9', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, color: '#0d47a1' }}>ยอดรวมสินค้า (ควรได้): {marketExpectedTotal.toLocaleString()} บาท</h3>
              <div style={{ fontSize: '13px', color: '#334155', marginTop: '4px' }}>
                โหมดแยกต่างหากสำหรับไปขายตลาด (ไม่ปะปนกับคำสั่งซื้อทั่วไป) | นำไป {marketSentTotalQty} · เหลือ {marketRemainingTotalQty} · ขายได้ {marketSoldTotalQty}
              </div>
              {marketDraftSavedAt && (
                <div style={{ fontSize: '12px', color: '#0f766e', fontWeight: 'bold', marginTop: '4px' }}>
                  📝 บันทึกร่างล่าสุดเมื่อ {marketDraftSavedAt}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleSaveMarketDraft}
                disabled={submittingMarketSales}
                style={{
                  background: '#ffffff',
                  color: '#0f766e',
                  border: '2px solid #0f766e',
                  padding: '9px 18px',
                  borderRadius: '6px',
                  cursor: submittingMarketSales ? 'not-allowed' : 'pointer',
                  fontSize: '15px',
                  fontWeight: 'bold'
                }}
              >
                Save Draft
              </button>
              <button
                type="submit"
                disabled={submittingMarketSales}
                style={{
                  background: '#0f766e',
                  color: '#ffffff',
                  border: 'none',
                  padding: '10px 20px',
                  borderRadius: '6px',
                  cursor: submittingMarketSales ? 'not-allowed' : 'pointer',
                  fontSize: '15px',
                  fontWeight: 'bold'
                }}
              >
                {submittingMarketSales ? 'กำลังบันทึก...' : 'บันทึกไปยัง รายการขาย'}
              </button>
            </div>
          </div>

          <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '18px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <label htmlFor="market-name-input" style={{ fontWeight: 'bold', color: '#0f766e', fontSize: '15px' }}>ตลาด:</label>
            <input
              id="market-name-input"
              type="text"
              value={marketName}
              onChange={(e) => setMarketName(e.target.value)}
              placeholder="ชื่อตลาด"
              style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #94a3b8', minWidth: '220px', fontSize: '15px', ...readableInputStyle }}
            />
          </div>

          <h2>📦 รายการสินค้าพร้อมขาย ({marketRows.length} รายการ)</h2>
          {loading ? <p>กำลังโหลดข้อมูล...</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px', background: '#fff' }}>
                <thead>
                  <tr style={{ background: '#e8f5e9' }}>
                    <th>ชื่อสินค้า</th>
                    <th>หน่วย</th>
                    <th style={{ textAlign: 'right' }}>ราคา (บาท)</th>
                    <th style={{ width: '154px' }}>1. จำนวนไปขาย</th>
                    <th style={{ width: '110px' }}>2. เหลืออยู่</th>
                    <th style={{ width: '90px', textAlign: 'center' }}>ขายได้</th>
                    <th style={{ width: '120px', textAlign: 'right' }}>ยอดควรได้</th>
                  </tr>
                </thead>
                <tbody>
                  {marketRows.map(row => (
                    <tr key={row.sku}>
                      <td>{row.name}</td>
                      <td>{row.unit}</td>
                      <td style={{ textAlign: 'right' }}>{row.unit_price.toLocaleString()}</td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          <button type="button" onClick={() => handleStepMarketQuantity(row.sku, -1)} style={{ width: '30px', height: '34px' }}>-</button>
                          <input
                            type="number"
                            min="0"
                            value={marketQuantities[row.sku] || ''}
                            onChange={(e) => handleMarketQuantityChange(row.sku, e.target.value)}
                            placeholder="0"
                            style={{ width: '54px', padding: '6px 4px', textAlign: 'center', ...readableInputStyle }}
                          />
                          <button type="button" onClick={() => handleStepMarketQuantity(row.sku, 1)} style={{ width: '30px', height: '34px' }}>+</button>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="number"
                          min="0"
                          max={row.sentQty}
                          value={marketRemainingQuantities[row.sku] || ''}
                          onChange={(e) => handleMarketRemainingChange(row.sku, e.target.value)}
                          placeholder="0"
                          style={{ width: '74px', padding: '6px 4px', textAlign: 'center', ...readableInputStyle }}
                        />
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 'bold', color: row.qty > 0 ? '#0f766e' : '#64748b' }}>
                        {row.qty.toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                        {row.expectedSubtotal.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: '8px', padding: '16px', marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 12px 0', color: '#92400e' }}>4–5. สรุปยอดรับเงิน และคำนวณผลต่างเทียบยอดควรได้</h3>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ยอดเงินสด (บาท)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={marketCashAmount}
                  onChange={(e) => setMarketCashAmount(e.target.value)}
                  placeholder="0"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ยอดเงินโอน (บาท)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={marketTransferAmount}
                  onChange={(e) => setMarketTransferAmount(e.target.value)}
                  placeholder="0"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div style={{ background: '#ffffff', border: '1px solid #fde68a', borderRadius: '6px', padding: '8px 12px' }}>
                <div style={{ fontSize: '12px', color: '#475569' }}>ยอดเงินรวม (เงินสด + เงินโอน)</div>
                <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#0f766e' }}>{marketReceivedTotal.toLocaleString()} บาท</div>
              </div>
              <div style={{ background: '#ffffff', border: '1px solid #fde68a', borderRadius: '6px', padding: '8px 12px' }}>
                <div style={{ fontSize: '12px', color: '#475569' }}>ผลต่าง (เงินรวม - ยอดควรได้)</div>
                <div style={{ fontSize: '18px', fontWeight: 'bold', color: marketDiffAmount === 0 ? '#15803d' : '#b45309' }}>
                  {marketDiffAmount > 0 ? `+${marketDiffAmount.toLocaleString()}` : marketDiffAmount.toLocaleString()} บาท
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>
                  ผลต่างจากการตลาด (บาท) — สูงสุดรวมไม่เกิน {marketDiffCap.toLocaleString()}
                </label>
                <input
                  type="number"
                  min="0"
                  max={marketDiffCap}
                  step="any"
                  value={marketDiffAmountInput}
                  onChange={(e) => handleChangeMarketDiffInput(e.target.value)}
                  placeholder="0"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>
                  ผลต่างจากการเสียหาย (บาท) — สูงสุดรวมไม่เกิน {marketDiffCap.toLocaleString()}
                </label>
                <input
                  type="number"
                  min="0"
                  max={marketDiffCap}
                  step="any"
                  value={marketDamageAmountInput}
                  onChange={(e) => handleChangeMarketDamageInput(e.target.value)}
                  placeholder="0"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุเพิ่มเติม</label>
                <input
                  type="text"
                  value={marketNote}
                  onChange={(e) => setMarketNote(e.target.value)}
                  placeholder="เช่น แถมลูกค้า / ของเสียระหว่างทาง"
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}
                />
              </div>
            </div>

            {marketDiffWarning && (
              <div style={{ fontSize: '13px', color: '#b45309', fontWeight: 'bold', marginBottom: '10px' }}>
                ⚠️ {marketDiffWarning}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontSize: '13px', color: '#334155', fontWeight: 'bold' }}>
                รวมผลต่างย่อย: {(marketDiffNum + marketDamageNum).toLocaleString()} / {marketDiffCap.toLocaleString()} บาท
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleSaveMarketDraft}
                  disabled={submittingMarketSales}
                  style={{
                    background: '#ffffff',
                    color: '#0f766e',
                    border: '2px solid #0f766e',
                    padding: '10px 18px',
                    borderRadius: '6px',
                    cursor: submittingMarketSales ? 'not-allowed' : 'pointer',
                    fontSize: '15px',
                    fontWeight: 'bold'
                  }}
                >
                  Save Draft
                </button>
                <button
                  type="submit"
                  disabled={submittingMarketSales}
                  style={{
                    background: '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    padding: '11px 22px',
                    borderRadius: '6px',
                    cursor: submittingMarketSales ? 'not-allowed' : 'pointer',
                    fontSize: '15px',
                    fontWeight: 'bold'
                  }}
                >
                  {submittingMarketSales ? 'กำลังบันทึก...' : 'บันทึกไปยัง รายการขาย'}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {activeTab === 'catalog' && (
        <CatalogAdminManager
          key="catalog-admin-manager"
          onOrderConverted={fetchOrders}
        />
      )}
      {activeTab === 'expenses' && <ExpensesReview />}
      {activeTab === 'assets' && <FixedAssetsManager />}
      {activeTab === 'performance' && <PerformanceReport />}
      {activeTab === 'stock' && <StockCountManager />}

      {activeTab === 'prepare' && (
        <div style={{ background: '#e0f2f1', padding: '20px', borderRadius: '8px', border: '2px solid #00796b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <div>
              <h2 style={{ margin: 0, color: '#004d40' }}>📦 เตรียมสินค้า ({prepareProductSummary.length} รายการ)</h2>
              <div style={{ fontSize: '13px', color: '#00695c', marginTop: '4px' }}>
                อ้างอิงจากบิลค้างส่ง {pendingFulfillmentOrders.length} บิล — กรอกจำนวนที่ขาดจริงได้หากของไม่พอ
              </div>
            </div>
            {Object.keys(shortageInputs).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShortageInputs({})
                  setPrepareResult(null)
                }}
                style={{ background: '#ffffff', color: '#00796b', border: '1px solid #00796b', padding: '7px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                ล้างยอดขาด
              </button>
            )}
          </div>

          {loading ? (
            <p>กำลังโหลดข้อมูล...</p>
          ) : prepareProductSummary.length === 0 ? (
            <div style={{ background: '#ffffff', padding: '20px', borderRadius: '6px', border: '1px solid #80cbc4', textAlign: 'center', color: '#475569' }}>
              ไม่มีรายการสินค้าที่ต้องเตรียมในขณะนี้ครับ
            </div>
          ) : (
            <form onSubmit={handleConfirmPrepare}>
              <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#ffffff' }}>
                  <thead>
                    <tr style={{ background: '#b2dfdb', color: '#004d40' }}>
                      <th style={{ width: '60px' }}>ลำดับ</th>
                      <th>SKU</th>
                      <th>ชื่อสินค้า</th>
                      <th style={{ width: '110px', textAlign: 'center' }}>หน่วย</th>
                      <th style={{ width: '120px', textAlign: 'right' }}>ยอดต้องเตรียม</th>
                      <th style={{ width: '165px', textAlign: 'center' }}>ขาดจริง</th>
                      <th style={{ width: '120px', textAlign: 'right' }}>พร้อมจัดสรร</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepareProductSummary.map((row, idx) => {
                      const rawShort = Number(shortageInputs[row.sku]) || 0
                      const shortQty = Math.max(0, Math.min(rawShort, row.totalQty))
                      const readyQty = Math.max(0, row.totalQty - shortQty)

                      return (
                        <tr key={row.sku}>
                          <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                          <td><b>{row.sku}</b></td>
                          <td style={{ fontWeight: 'bold' }}>{row.name}</td>
                          <td style={{ textAlign: 'center' }}>{cleanUnitLabel(row.unit)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{row.totalQty.toLocaleString()}</td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setShortageInputs(prev => {
                                    const next = Math.max(0, (Number(prev[row.sku]) || 0) - 1)
                                    return { ...prev, [row.sku]: next > 0 ? String(next) : '' }
                                  })
                                }
                                style={{ width: '30px', height: '34px' }}
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="0"
                                max={row.totalQty}
                                step="any"
                                value={shortageInputs[row.sku] || ''}
                                onChange={(e) => setShortageInputs(prev => ({ ...prev, [row.sku]: e.target.value }))}
                                placeholder="0"
                                style={{ width: '64px', padding: '6px 4px', textAlign: 'center', ...readableInputStyle }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setShortageInputs(prev => {
                                    const next = Math.min(row.totalQty, (Number(prev[row.sku]) || 0) + 1)
                                    return { ...prev, [row.sku]: next > 0 ? String(next) : '' }
                                  })
                                }
                                style={{ width: '30px', height: '34px' }}
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 'bold', color: shortQty > 0 ? '#b45309' : '#00796b' }}>
                            {readyQty.toLocaleString()}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="submit"
                  disabled={confirmingPrepare}
                  style={{ background: '#00796b', color: '#fff', padding: '10px 22px', border: 'none', borderRadius: '6px', cursor: confirmingPrepare ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '15px' }}
                >
                  {confirmingPrepare ? 'กำลังยืนยัน...' : '✅ ยืนยันการเตรียมสินค้า'}
                </button>
                <button
                  type="button"
                  onClick={() => { fetchOrders(); fetchMovements() }}
                  style={{ background: '#ffffff', color: '#004d40', padding: '10px 16px', border: '1px solid #00796b', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
                >
                  🔄 รีเฟรชยอด
                </button>
              </div>
            </form>
          )}

          {prepareResult && (
            <div style={{ marginTop: '16px', background: '#fff', padding: '14px', borderRadius: '6px', border: '1px solid #80cbc4' }}>
              {prepareResult === 'ready' ? (
                <div style={{ fontWeight: 'bold', color: '#00695c' }}>✅ สินค้าพร้อมครบทุกรายการครับ</div>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                    <b style={{ color: '#b45309' }}>📋 ข้อความแจ้งรายการขาดจริง (จัดสรรตามลำดับบิลเก่าก่อน)</b>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(prepareResult.text)}
                      style={{ background: '#1565c0', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '5px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
                    >
                      คัดลอกข้อความ
                    </button>
                  </div>
                  <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: '13px' }}>{prepareResult.text}</pre>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'manage_orders' && (
        <div>
          {printingOrder ? (
            renderPackingSlipView(printingOrder)
          ) : editingOrder ? (
            <form onSubmit={handleSaveEditedOrder} style={{ background: '#fff7ed', padding: '20px', borderRadius: '8px', border: '2px solid #ea580c', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                <h2 style={{ margin: 0, color: '#9a3412' }}>✏️ แก้ไขบิล #{editingOrder.id}</h2>
                <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 'bold', background: '#ffedd5', color: '#9a3412' }}>
                  {getCustomerTypeLabel(editOrderSelectedCustomerType)}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อลูกค้า</label>
                  <input type="text" list="customer-list" value={editOrderCustomer} onChange={(e) => setEditOrderCustomer(e.target.value)} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>การรับเงิน</label>
                  <select value={editOrderPaymentMethod} onChange={(e) => setEditOrderPaymentMethod(e.target.value)} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}>
                    <option value="เงินโอน">เงินโอน</option>
                    <option value="เงินสด">เงินสด</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ส่วนลดท้ายบิล (บาท)</label>
                  <input type="number" min="0" value={editOrderDiscount} onChange={(e) => setEditOrderDiscount(e.target.value)} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุส่วนลด</label>
                  <input type="text" value={editOrderDiscountNote} onChange={(e) => setEditOrderDiscountNote(e.target.value)} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
                </div>
              </div>

              <div style={{ overflowX: 'auto', marginBottom: '14px' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead><tr style={{ background: '#ffedd5' }}><th>สินค้า</th><th style={{ textAlign: 'right' }}>ราคา/หน่วย</th><th style={{ width: '150px', textAlign: 'center' }}>จำนวน</th></tr></thead>
                  <tbody>
                    {editableProductsInOrder.map(p => (
                      <tr key={p.sku}>
                        <td>{p.name} ({p.sku})</td>
                        <td style={{ textAlign: 'right' }}>{getEffectiveUnitPrice(p, editOrderCustomer).toLocaleString()}</td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                            <button type="button" onClick={() => handleStepEditOrderQuantity(p.sku, -1)} style={{ width: '28px', height: '32px' }}>-</button>
                            <input type="number" min="0" value={editOrderQuantities[p.sku] || ''} onChange={(e) => handleEditOrderQuantityChange(p.sku, e.target.value)} style={{ width: '56px', textAlign: 'center', ...readableInputStyle }} />
                            <button type="button" onClick={() => handleStepEditOrderQuantity(p.sku, 1)} style={{ width: '28px', height: '32px' }}>+</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ fontSize: '15px', fontWeight: 'bold' }}>
                  ยอดรวม: {editOrderSubtotal.toLocaleString()} | ส่วนลด: -{editOrderDiscountNum.toLocaleString()} | สุทธิ: <span style={{ color: '#15803d' }}>{editOrderNetTotal.toLocaleString()} บาท</span>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="submit" disabled={savingEditOrder} style={{ background: '#15803d', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                    {savingEditOrder ? 'กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
                  </button>
                  <button type="button" onClick={() => setEditingOrder(null)} style={{ background: '#64748b', color: '#fff', border: 'none', padding: '10px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>ยกเลิก</button>
                </div>
              </div>
            </form>
          ) : (
            <>
              {/* ⭐ กล่องคิวคำสั่งซื้อจากหน้าเว็บ (customer_orders_staging) */}
              {(stagingOrders.length > 0 || stagingErrorText) && (
                <div style={{ background: '#eff6ff', border: '2px solid #2563eb', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                    <h3 style={{ margin: 0, color: '#1e3a8a', fontSize: '16px' }}>
                      📥 คิวคำสั่งซื้อจากหน้าเว็บ — รอตรวจรับเข้าบิล ({stagingOrders.length} รายการ)
                    </h3>
                    <button
                      type="button"
                      onClick={fetchStagingOrders}
                      style={{ padding: '5px 12px', borderRadius: '5px', border: '1px solid #2563eb', background: '#fff', color: '#1d4ed8', fontWeight: 'bold', cursor: 'pointer', fontSize: '13px' }}
                    >
                      🔄 รีเฟรชคิว
                    </button>
                  </div>
                  {stagingErrorText && (
                    <div style={{ background: '#fee2e2', border: '1px solid #fca5a5', color: '#991b1b', padding: '8px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', marginBottom: '10px' }}>
                      ⚠️ {stagingErrorText}
                    </div>
                  )}
                  {stagingOrders.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table border="1" cellPadding="7" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', fontSize: '13px' }}>
                        <thead>
                          <tr style={{ background: '#dbeafe', color: '#1e3a8a' }}>
                            <th>คิว #</th>
                            <th>เวลาสั่ง</th>
                            <th>ลูกค้า / เบอร์ / ที่อยู่</th>
                            <th>รายการสินค้า</th>
                            <th style={{ textAlign: 'right' }}>ยอดรวม</th>
                            <th style={{ width: '190px' }}>จัดการ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stagingOrders.map((row) => {
                            const items = parseStagingItems(row)
                            const totalAmt = Number(row.total_amount ?? row.total ?? 0)
                            const isBusy = processingStagingId === row.id
                            return (
                              <tr key={row.id}>
                                <td style={{ textAlign: 'center', fontWeight: 'bold' }}>#{row.id}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {row.created_at ? new Date(row.created_at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}
                                </td>
                                <td>
                                  <b>{row.customer_name || '-'}</b><br />
                                  <span style={{ color: '#475569' }}>
                                    โทร: {row.phone && row.phone !== 'null' ? row.phone : '-'} | {row.address && row.address !== 'null' ? row.address : '-'}
                                  </span>
                                  {row.channel_note && <div style={{ fontSize: '12px', color: '#0369a1' }}>{row.channel_note}</div>}
                                </td>
                                <td>
                                  {items.length > 0 ? items.map((it, idx) => (
                                    <div key={idx}>
                                      {it.name || it.product_name || it.sku} x{it.qty ?? it.quantity ?? 0}
                                    </div>
                                  )) : <span style={{ color: '#64748b' }}>ไม่มีรายการ</span>}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{totalAmt.toLocaleString()}</td>
                                <td style={{ textAlign: 'center' }}>
                                  <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleConvertStagingToOrder(row)}
                                      style={{ background: '#15803d', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '5px', cursor: isBusy ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                                    >
                                      {isBusy ? 'กำลังทำ...' : '✅ รับเข้าบิลหลัก'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleRejectStagingOrder(row)}
                                      style={{ background: '#dc2626', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '5px', cursor: isBusy ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                                    >
                                      ยกเลิกคิว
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
                </div>
              )}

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
                    style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid #cbd5e1', cursor: 'pointer', fontWeight: 'bold', background: !showPackedHistory ? '#e65100' : '#ffffff', color: !showPackedHistory ? '#ffffff' : '#333333' }}
                  >
                    ⏳ บิลที่กำลังดำเนินการ ({pendingFulfillmentOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPackedHistory(true)}
                    style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid #cbd5e1', cursor: 'pointer', fontWeight: 'bold', background: showPackedHistory ? '#15803d' : '#ffffff', color: showPackedHistory ? '#ffffff' : '#333333' }}
                  >
                    📦 ประวัติบิลที่แพ็กเสร็จแล้ว ({packedOrders.length})
                  </button>
                </div>
              </div>

              <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '12px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '14px' }}>
                  <span>จากวันที่:</span>
                  <input type="date" value={historyDateFrom} disabled={showAllHistoryDates} onChange={(e) => { setHistoryDateFrom(e.target.value); setShowAllHistoryDates(false) }} style={{ padding: '6px', borderRadius: '5px', border: '1px solid #94a3b8', ...readableInputStyle }} />
                  <span>ถึงวันที่:</span>
                  <input type="date" value={historyDateTo} disabled={showAllHistoryDates} onChange={(e) => { setHistoryDateTo(e.target.value); setShowAllHistoryDates(false) }} style={{ padding: '6px', borderRadius: '5px', border: '1px solid #94a3b8', ...readableInputStyle }} />
                  <button type="button" onClick={() => { setShowAllHistoryDates(false); setHistoryDateFrom(todayStr); setHistoryDateTo(todayStr) }} style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid #64748b', background: '#fff', cursor: 'pointer', fontWeight: 'bold' }}>วันนี้</button>
                  <button type="button" onClick={() => setShowAllHistoryDates(prev => !prev)} style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid #0f766e', background: showAllHistoryDates ? '#0f766e' : '#fff', color: showAllHistoryDates ? '#fff' : '#0f766e', cursor: 'pointer', fontWeight: 'bold' }}>ดูทั้งหมด</button>
                </div>
                <div style={{ background: '#dcfce7', border: '1px solid #4ade80', borderRadius: '6px', padding: '8px 14px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#166534' }}>สรุปยอดขายรวม ({filteredManageableOrders.length} บิล): </span>
                  <span style={{ fontSize: '18px', fontWeight: 'bold', color: '#14532d' }}>{filteredSalesSummaryAmount.toLocaleString()} บาท</span>
                </div>
              </div>

              <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, color: '#92400e', fontSize: '16px' }}>💵 กระทบยอดเงินสดปิดวัน (เทียบเงินสดในระบบ vs เงินสดนับได้จริงในกระเป๋า)</h3>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setHistoryPaymentFilter('all')} style={{ padding: '4px 10px', borderRadius: '999px', border: '1px solid #475569', background: historyPaymentFilter === 'all' ? '#334155' : '#fff', color: historyPaymentFilter === 'all' ? '#fff' : '#334155', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>ทั้งหมด ({dateAndSearchFilteredOrders.length})</button>
                    <button type="button" onClick={() => setHistoryPaymentFilter('cash')} style={{ padding: '4px 10px', borderRadius: '999px', border: '1px solid #15803d', background: historyPaymentFilter === 'cash' ? '#15803d' : '#fff', color: historyPaymentFilter === 'cash' ? '#fff' : '#166534', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>💵 เฉพาะเงินสด ({paymentBreakdown.cashCount})</button>
                    <button type="button" onClick={() => setHistoryPaymentFilter('transfer')} style={{ padding: '4px 10px', borderRadius: '999px', border: '1px solid #0369a1', background: historyPaymentFilter === 'transfer' ? '#0369a1' : '#fff', color: historyPaymentFilter === 'transfer' ? '#fff' : '#0369a1', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>🏦 เฉพาะเงินโอน ({paymentBreakdown.transferCount})</button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                    <div style={{ fontSize: '12px', color: '#555' }}>1. ยอดเงินสดในระบบ ({paymentBreakdown.cashCount} บิล)</div>
                    <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#15803d' }}>{paymentBreakdown.cashTotal.toLocaleString()} บาท</div>
                    <div style={{ fontSize: '11px', color: '#0369a1', marginTop: '2px' }}>(ยอดเงินโอนแยกต่างหาก: {paymentBreakdown.transferTotal.toLocaleString()} บาท)</div>
                  </div>
                  <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '6px', border: '1px solid #fde68a' }}>
                    <div style={{ fontSize: '12px', color: '#555' }}>2. เงินสดนับได้จริงในกระเป๋า (บาท)</div>
                    <input type="number" step="any" value={actualCashCounted} onChange={(e) => setActualCashCounted(e.target.value)} placeholder="กรอกจำนวนเงินสดที่นับได้" style={{ width: '100%', padding: '7px 8px', fontSize: '16px', fontWeight: 'bold', boxSizing: 'border-box', borderRadius: '4px', border: '1px solid #94a3b8', marginTop: '4px', ...readableInputStyle }} />
                  </div>
                  <div style={{ background: !hasTypedActualCash ? '#f8fafc' : cashDifference === 0 ? '#dcfce7' : cashDifference < 0 ? '#fee2e2' : '#fef3c7', padding: '10px 12px', borderRadius: '6px', border: !hasTypedActualCash ? '1px solid #cbd5e1' : cashDifference === 0 ? '1px solid #4ade80' : cashDifference < 0 ? '1px solid #f87171' : '1px solid #fbbf24' }}>
                    <div style={{ fontSize: '12px', color: '#444' }}>3. ผลต่าง (นับได้จริง - ในระบบ)</div>
                    {!hasTypedActualCash ? (
                      <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#64748b', marginTop: '6px' }}>รอกรอกยอดเงินนับได้จริง</div>
                    ) : cashDifference === 0 ? (
                      <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#166534', marginTop: '4px' }}>✅ ตรงกันพอดี (0 บาท)</div>
                    ) : cashDifference < 0 ? (
                      <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#b91c1c', marginTop: '4px' }}>⚠️ เงินสดขาด {Math.abs(cashDifference).toLocaleString()} บาท</div>
                    ) : (
                      <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#b45309', marginTop: '4px' }}>⚠️ เงินสดเกิน +{cashDifference.toLocaleString()} บาท</div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="text" value={cashReconcileNote} onChange={(e) => setCashReconcileNote(e.target.value)} placeholder="หมายเหตุสาเหตุผลต่าง (เช่น ทอนเงินผิด, เหรียญตกหล่น, ลูกค้าจ่ายเกิน...)" style={{ flex: 1, minWidth: '240px', padding: '8px 10px', fontSize: '14px', borderRadius: '5px', border: '1px solid #cbd5e1', ...readableInputStyle }} />
                  <button type="button" onClick={handleSaveCashReconciliation} disabled={savingCashReconcile || showAllHistoryDates} style={{ background: '#b45309', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', opacity: showAllHistoryDates ? 0.6 : 1 }}>
                    {savingCashReconcile ? 'กำลังบันทึก...' : '💾 บันทึกผลปิดยอดเงินสด'}
                  </button>
                </div>

                <div style={{ marginTop: '14px', borderTop: '1px dashed #d97706', paddingTop: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#78350f' }}>🧾 ประวัติการปิดยอดเงินสดย้อนหลัง ({reconcileRecords.length} รายการล่าสุด)</span>
                    <button type="button" onClick={() => setShowReconcileHistory(prev => !prev)} style={{ padding: '4px 10px', borderRadius: '5px', border: '1px solid #b45309', background: '#fff', color: '#92400e', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>
                      {showReconcileHistory ? 'ซ่อนประวัติ' : 'แสดงประวัติ'}
                    </button>
                  </div>
                  {showReconcileHistory && (
                    <div style={{ overflowX: 'auto' }}>
                      <table border="1" cellPadding="6" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', fontSize: '13px' }}>
                        <thead>
                          <tr style={{ background: '#fef3c7' }}>
                            <th>วันที่ปิดยอด</th>
                            <th style={{ textAlign: 'right' }}>เงินสดในระบบ</th>
                            <th style={{ textAlign: 'right' }}>นับได้จริง</th>
                            <th style={{ textAlign: 'right' }}>ผลต่าง (ขาด/เกิน)</th>
                            <th>หมายเหตุ</th>
                            <th style={{ width: '70px' }}>เปิดดู</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reconcileRecords.length === 0 ? (
                            <tr><td colSpan="6" style={{ textAlign: 'center', padding: '10px', color: '#64748b' }}>ยังไม่มีประวัติการปิดยอดเงินสด</td></tr>
                          ) : (
                            reconcileRecords.map(rec => {
                              const diff = Number(rec.difference_amount) || 0
                              const sysCash = Number(rec.system_cash_amount) || 0
                              const actCash = Number(rec.actual_cash_amount) || 0
                              return (
                                <tr key={rec.reconcile_date}>
                                  <td>{formatIsoDateThai(rec.reconcile_date)}</td>
                                  <td style={{ textAlign: 'right' }}>{sysCash.toLocaleString()}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{actCash.toLocaleString()}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: diff === 0 ? '#166534' : diff < 0 ? '#b91c1c' : '#b45309' }}>
                                    {diff === 0 ? '0' : diff > 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}
                                  </td>
                                  <td>{rec.note || '-'}</td>
                                  <td style={{ textAlign: 'center' }}>
                                    <button type="button" onClick={() => handleLoadReconcileRow(rec)} style={{ padding: '3px 8px', borderRadius: '4px', border: '1px solid #b45309', background: '#fff', color: '#92400e', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>เปิดดู</button>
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

              <div style={{ overflowX: 'auto' }}>
                <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
                  <thead>
                    <tr style={{ background: '#fff7ed' }}>
                      <th>เลขบิล</th>
                      <th>วันที่</th>
                      <th>ลูกค้า</th>
                      <th>รายการ</th>
                      <th>การรับเงิน</th>
                      <th style={{ textAlign: 'right' }}>ยอดสุทธิ</th>
                      <th style={{ width: '210px' }}>จัดการ</th>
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
                      filteredManageableOrders.map(o => {
                        const disc = Number(o.discount_amount) || 0
                        return (
                          <tr key={o.id}>
                            <td><b>#{o.id}</b></td>
                            <td>{formatIsoDateThai(getOrderDateInputValue(o))}</td>
                            <td>{o.customer_name}</td>
                            <td style={{ fontSize: '13px' }}>
                              {(o.order_items || []).map((it, idx) => (
                                <div key={it.id || idx}>{it.product_name} x{it.quantity}</div>
                              ))}
                              {disc > 0 && <div style={{ color: '#c62828', fontSize: '12px' }}>ส่วนลด -{disc.toLocaleString()}</div>}
                            </td>
                            <td>{o.payment_method || '-'}</td>
                            <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{Number(o.total_amount || 0).toLocaleString()}</td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '5px', justifyContent: 'center', flexWrap: 'wrap' }}>
                                <button type="button" onClick={() => handleStartEditOrder(o)} style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #ea580c', background: '#fff', color: '#c2410c', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>แก้ไข</button>
                                <button type="button" onClick={() => handleOpenPackingSlip(o, showPackedHistory ? 'reprint' : 'current')} style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #1565c0', background: '#fff', color: '#1565c0', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>ใบแพ็ก</button>
                                <button type="button" onClick={() => handlePermanentCancelOrder(o)} style={{ padding: '4px 8px', borderRadius: '4px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>ยกเลิก</button>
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

      {activeTab === 'pack' && (
        <div>
          {printingOrder ? (
            renderPackingSlipView(printingOrder)
          ) : (
            <>
              <div style={{ background: '#efebe9', padding: '14px 16px', borderRadius: '8px', border: '1px solid #bcaaa4', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h2 style={{ margin: 0, color: '#4e342e' }}>📦 บรรจุสินค้า & Packing List</h2>
                  <div style={{ fontSize: '13px', color: '#5d4037', marginTop: '4px' }}>
                    ติ๊กเลือกหรือปรับจำนวนที่จะส่งในรอบนี้ได้ ระบบจะแยกของค้างส่ง (Backorder) ให้อัตโนมัติ
                  </div>
                </div>
                <input
                  type="text"
                  value={packSearch}
                  onChange={(e) => setPackSearch(e.target.value)}
                  placeholder="🔍 ค้นหาเลขบิล หรือ ชื่อลูกค้า..."
                  style={{ padding: '9px 12px', width: '280px', maxWidth: '100%', borderRadius: '6px', border: '1px solid #a1887f', ...readableInputStyle }}
                />
              </div>

              {filteredPackableOrders.length === 0 ? (
                <div style={{ background: '#fff', padding: '24px', borderRadius: '8px', border: '1px solid #ddd', textAlign: 'center', color: '#64748b' }}>
                  ไม่มีรายการคำสั่งซื้อที่รอบรรจุในขณะนี้
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {filteredPackableOrders.map(order => {
                    const breakdown = getOrderPackBreakdown(order)
                    const orderSelMap = packSelections[order.id] || {}

                    return (
                      <div key={order.id} style={{ background: '#ffffff', border: '1px solid #d7ccc8', borderRadius: '8px', padding: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid #eee', paddingBottom: '10px', marginBottom: '12px' }}>
                          <div>
                            <span style={{ fontSize: '17px', fontWeight: 'bold', color: '#3e2723' }}>🧾 Order #{order.id}</span>
                            <span style={{ marginLeft: '10px', fontWeight: 'bold' }}>{order.customer_name}</span>
                            <span style={{ marginLeft: '10px', fontSize: '13px', color: '#64748b' }}>
                              ({Number(order.total_amount || 0).toLocaleString()} บาท · {order.payment_method || '-'})
                            </span>
                            {breakdown.isPartial && (
                              <span style={{ marginLeft: '8px', padding: '2px 8px', borderRadius: '999px', fontSize: '12px', fontWeight: 'bold', background: '#fef3c7', color: '#92400e' }}>
                                ส่งบางส่วน / มีค้างส่ง
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => handleOpenPackingSlip(order, 'current')}
                              style={{ padding: '7px 14px', borderRadius: '6px', border: '1px solid #1565c0', background: '#fff', color: '#1565c0', cursor: 'pointer', fontWeight: 'bold' }}
                            >
                              🖨️ เปิดใบแพ็ก
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkPackedDone(order)}
                              disabled={breakdown.readyItems.length === 0}
                              style={{
                                padding: '7px 14px',
                                borderRadius: '6px',
                                border: 'none',
                                background: breakdown.readyItems.length === 0 ? '#9ca3af' : '#2e7d32',
                                color: '#fff',
                                cursor: breakdown.readyItems.length === 0 ? 'not-allowed' : 'pointer',
                                fontWeight: 'bold'
                              }}
                            >
                              {breakdown.backorderItems.length > 0 ? '✅ แพ็กส่วนที่เลือกส่งแล้ว' : '✅ แพ็กเสร็จแล้ว'}
                            </button>
                          </div>
                        </div>

                        <div style={{ fontSize: '13px', color: '#555', marginBottom: '10px' }}>
                          <b>ที่อยู่:</b> {getCustomerAddressByName(order.customer_name)} &nbsp;|&nbsp; <b>โทร:</b> {getCustomerPhoneByName(order.customer_name)}
                        </div>

                        <div style={{ overflowX: 'auto' }}>
                          <table border="1" cellPadding="7" style={{ width: '100%', borderCollapse: 'collapse', background: '#fafafa', fontSize: '14px' }}>
                            <thead>
                              <tr style={{ background: '#efebe9' }}>
                                <th style={{ width: '60px', textAlign: 'center' }}>ส่งรอบนี้</th>
                                <th>สินค้า</th>
                                <th style={{ width: '95px', textAlign: 'center' }}>สั่งทั้งหมด</th>
                                <th style={{ width: '95px', textAlign: 'center' }}>แพ็กแล้ว</th>
                                <th style={{ width: '130px', textAlign: 'center' }}>จำนวนส่งรอบนี้</th>
                              </tr>
                            </thead>
                            <tbody>
                              {breakdown.candidateItems.map((item, idx) => {
                                const rowKey = getPackRowKey(item, idx)
                                const sel = orderSelMap[rowKey]
                                const isChecked = sel ? Boolean(sel.checked) : true
                                const currentQty = sel && sel.qty !== undefined ? sel.qty : item.qty

                                return (
                                  <tr key={rowKey} style={{ background: '#fff' }}>
                                    <td style={{ textAlign: 'center' }}>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          const checked = e.target.checked
                                          setPackSelections(prev => ({
                                            ...prev,
                                            [order.id]: {
                                              ...(prev[order.id] || {}),
                                              [rowKey]: { checked, qty: checked ? (currentQty || item.qty) : 0 }
                                            }
                                          }))
                                        }}
                                      />
                                    </td>
                                    <td><b>{item.name}</b> <span style={{ color: '#64748b', fontSize: '12px' }}>({item.sku})</span></td>
                                    <td style={{ textAlign: 'center' }}>{item.orderedQty ?? item.qty} {cleanUnitLabel(item.unit)}</td>
                                    <td style={{ textAlign: 'center' }}>{item.alreadyPackedQty ?? 0}</td>
                                    <td style={{ textAlign: 'center' }}>
                                      <input
                                        type="number"
                                        min="0"
                                        max={item.qty}
                                        disabled={!isChecked}
                                        value={isChecked ? currentQty : 0}
                                        onChange={(e) => {
                                          const clamped = Math.max(0, Math.min(item.qty, Number(e.target.value) || 0))
                                          setPackSelections(prev => ({
                                            ...prev,
                                            [order.id]: {
                                              ...(prev[order.id] || {}),
                                              [rowKey]: { checked: clamped > 0, qty: clamped }
                                            }
                                          }))
                                        }}
                                        style={{ width: '74px', padding: '5px', textAlign: 'center', ...readableInputStyle }}
                                      />
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>

                        {breakdown.backorderItems.length > 0 && (
                          <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '6px', background: '#fff7ed', border: '1px solid #fdba74', fontSize: '13px', color: '#9a3412' }}>
                            <b>⏳ รายการค้างส่ง / รอบถัดไป:</b>{' '}
                            {breakdown.backorderItems.map((b, i) => (
                              <span key={`${b.sku}_${i}`}>
                                {b.name} {b.missingQty} {cleanUnitLabel(b.unit)}
                                {i < breakdown.backorderItems.length - 1 ? ', ' : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'product' && (
        <div>
          <form onSubmit={handleSaveProduct} style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '18px' }}>
            <h2 style={{ marginTop: 0, color: '#1565c0' }}>{isEditingProduct ? `✏️ แก้ไขสินค้า (${productForm.sku})` : '➕ เพิ่มสินค้าใหม่'}</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', marginBottom: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>รหัส SKU *</label>
                <input type="text" disabled={isEditingProduct} value={productForm.sku} onChange={(e) => setProductForm(prev => ({ ...prev, sku: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อสินค้า *</label>
                <input type="text" value={productForm.name} onChange={(e) => setProductForm(prev => ({ ...prev, name: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>หน่วยนับ *</label>
                <input type="text" value={productForm.unit} onChange={(e) => setProductForm(prev => ({ ...prev, unit: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ราคาขาย (บาท)</label>
                <input type="number" step="any" value={productForm.selling_price} onChange={(e) => setProductForm(prev => ({ ...prev, selling_price: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ราคาพาร์ทเนอร์</label>
                <input type="number" step="any" value={productForm.wholesale_price} onChange={(e) => setProductForm(prev => ({ ...prev, wholesale_price: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ลำดับที่</label>
                <input type="number" min="1" value={productForm.sort_order} onChange={(e) => setProductForm(prev => ({ ...prev, sort_order: e.target.value }))} placeholder={String(getNextDefaultSortOrder())} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '14px' }}>
                <input type="checkbox" checked={productForm.is_active} onChange={(e) => setProductForm(prev => ({ ...prev, is_active: e.target.checked }))} />
                เปิดใช้งานสินค้านี้
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="submit" disabled={savingProduct} style={{ background: '#1565c0', color: '#fff', border: 'none', padding: '9px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>{savingProduct ? 'กำลังบันทึก...' : isEditingProduct ? '💾 บันทึกการแก้ไข' : '➕ เพิ่มสินค้า'}</button>
                {isEditingProduct && <button type="button" onClick={resetProductForm} style={{ background: '#64748b', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>ยกเลิก</button>}
              </div>
            </div>
          </form>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <input type="text" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="ค้นหา SKU หรือชื่อสินค้า..." style={{ flex: '1 1 240px', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', ...readableInputStyle }} />
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', cursor: 'pointer' }}>
              <input type="checkbox" checked={showInactiveProducts} onChange={(e) => setShowInactiveProducts(e.target.checked)} />
              แสดงสินค้าที่ปิดใช้งาน
            </label>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
              <thead>
                <tr style={{ background: '#e3f2fd' }}>
                  <th style={{ width: '64px' }}>ลำดับ</th><th>SKU</th><th>ชื่อสินค้า</th><th>หน่วย (คงเหลือ)</th><th style={{ textAlign: 'right' }}>ราคาขาย</th><th style={{ textAlign: 'right' }}>พาร์ทเนอร์</th><th>สถานะ</th><th style={{ width: '150px' }}>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.length > 0 ? filteredProducts.map((p, idx) => (
                  <tr key={p.sku} style={{ opacity: p.is_active === false ? 0.6 : 1 }}>
                    <td style={{ textAlign: 'center' }}>{p.sort_order ?? idx + 1}</td>
                    <td><b>{p.sku}</b></td>
                    <td>{p.name}</td>
                    <td>{p.unit} {formatStockParens(p.sku)}</td>
                    <td style={{ textAlign: 'right' }}>{Number(p.selling_price || 0).toLocaleString()}</td>
                    <td style={{ textAlign: 'right' }}>{p.wholesale_price != null && Number(p.wholesale_price) > 0 ? Number(p.wholesale_price).toLocaleString() : '-'}</td>
                    <td style={{ textAlign: 'center' }}>{p.is_active === false ? '🔴 ปิด' : '🟢 เปิด'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button type="button" onClick={() => handleSelectEditProduct(p, idx)} style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid #1565c0', background: '#fff', color: '#1565c0', cursor: 'pointer', fontWeight: 'bold' }}>แก้ไข</button>
                        <button type="button" onClick={() => handleToggleActiveProduct(p)} style={{ padding: '4px 10px', borderRadius: '4px', border: 'none', background: p.is_active === false ? '#2e7d32' : '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}>{p.is_active === false ? 'เปิด' : 'ปิด'}</button>
                      </div>
                    </td>
                  </tr>
                )) : <tr><td colSpan="8" style={{ textAlign: 'center', padding: '16px' }}>ไม่พบข้อมูลสินค้า</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'customer' && (
        <div>
          <form onSubmit={handleSaveCustomer} style={{ background: '#faf5ff', padding: '16px', borderRadius: '8px', border: '1px solid #d8b4fe', marginBottom: '18px' }}>
            <h2 style={{ marginTop: 0, color: '#6a1b9a' }}>{isEditingCustomer ? `✏️ แก้ไขลูกค้า (${customerForm.name})` : '➕ เพิ่มลูกค้าใหม่'}</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', marginBottom: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ชื่อลูกค้า *</label>
                <input type="text" value={customerForm.name} onChange={(e) => setCustomerForm(prev => ({ ...prev, name: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>เบอร์โทรศัพท์</label>
                <input type="text" value={customerForm.phone} onChange={(e) => setCustomerForm(prev => ({ ...prev, phone: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ประเภทลูกค้า</label>
                <select value={customerForm.customer_type} onChange={(e) => setCustomerForm(prev => ({ ...prev, customer_type: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }}>
                  <option value="retail">ทั่วไป</option>
                  <option value="partner">พาร์ทเนอร์</option>
                  <option value="market">ตลาดนัด</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>หมายเหตุ</label>
                <input type="text" value={customerForm.note} onChange={(e) => setCustomerForm(prev => ({ ...prev, note: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', marginBottom: '4px' }}>ที่อยู่จัดส่ง</label>
                <input type="text" value={customerForm.address} onChange={(e) => setCustomerForm(prev => ({ ...prev, address: e.target.value }))} style={{ width: '100%', padding: '8px', boxSizing: 'border-box', ...readableInputStyle }} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '14px' }}>
                <input type="checkbox" checked={customerForm.is_active} onChange={(e) => setCustomerForm(prev => ({ ...prev, is_active: e.target.checked }))} />
                เปิดใช้งานลูกค้ารายนี้
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="submit" disabled={savingCustomer} style={{ background: '#6a1b9a', color: '#fff', border: 'none', padding: '9px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>{savingCustomer ? 'กำลังบันทึก...' : isEditingCustomer ? '💾 บันทึกการแก้ไข' : '➕ เพิ่มลูกค้า'}</button>
                {isEditingCustomer && <button type="button" onClick={resetCustomerForm} style={{ background: '#64748b', color: '#fff', border: 'none', padding: '9px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>ยกเลิก</button>}
              </div>
            </div>
          </form>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <input type="text" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="ค้นหาชื่อลูกค้า หรือเบอร์โทร..." style={{ flex: '1 1 240px', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', ...readableInputStyle }} />
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', cursor: 'pointer' }}>
              <input type="checkbox" checked={showInactiveCustomers} onChange={(e) => setShowInactiveCustomers(e.target.checked)} />
              แสดงลูกค้าที่ปิดใช้งาน
            </label>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table border="1" cellPadding="8" style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
              <thead>
                <tr style={{ background: '#f3e8ff' }}>
                  <th>ชื่อลูกค้า</th><th>ประเภท</th><th>เบอร์โทร</th><th>ที่อยู่</th><th>หมายเหตุ</th><th>สถานะ</th><th style={{ width: '150px' }}>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.length > 0 ? filteredCustomers.map(c => (
                  <tr key={c.id} style={{ opacity: c.is_active === false ? 0.6 : 1 }}>
                    <td><b>{c.name}</b></td>
                    <td>{getCustomerTypeLabel(c.customer_type)}</td>
                    <td>{c.phone || '-'}</td>
                    <td>{c.address || '-'}</td>
                    <td>{c.note || '-'}</td>
                    <td style={{ textAlign: 'center' }}>{c.is_active === false ? '🔴 ปิด' : '🟢 เปิด'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button type="button" onClick={() => handleSelectEditCustomer(c)} style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid #6a1b9a', background: '#fff', color: '#6a1b9a', cursor: 'pointer', fontWeight: 'bold' }}>แก้ไข</button>
                        <button type="button" onClick={() => handleToggleActiveCustomer(c)} style={{ padding: '4px 10px', borderRadius: '4px', border: 'none', background: c.is_active === false ? '#2e7d32' : '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}>{c.is_active === false ? 'เปิด' : 'ปิด'}</button>
                      </div>
                    </td>
                  </tr>
                )) : <tr><td colSpan="7" style={{ textAlign: 'center', padding: '16px' }}>ไม่พบข้อมูลลูกค้า</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'bom' && (
        <div>
          <p>ต้นทุนต่อหน่วย: {bomCostSummary.costPerUnit.toFixed(2)} บาท</p>
        </div>
      )}

      {showLegacyMarketModal && (
        <MarketSalesModal
          isOpen={showLegacyMarketModal}
          onClose={() => setShowLegacyMarketModal(false)}
          catalogItems={activeProducts.map((p) => ({
            id: p.sku,
            sku: p.sku,
            name: p.name,
            price: Number(p.selling_price) || 0
          }))}
          onSubmitMarketOrder={handleSaveMarketOrder}
        />
      )}
    </div>
  )
}