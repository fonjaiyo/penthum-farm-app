import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase'
import './CustomerOrderFormV2.css'

const STORAGE_BUCKET = 'product-images'

const STAGING_TABLES = [
  'customer_orders_staging',
  'order_staging',
  'customer_order_submissions'
]

const CATALOG_TABLES = [
  'catalog_products',
  'catalog_items',
  'product_catalog',
  'online_catalog'
]

function cleanUnitLabel(unit) {
  const raw = String(unit || '').trim()
  const cleaned = raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned || 'หน่วย'
}

function getProductImage(product, catalogMap = {}) {
  const fromCatalog =
    catalogMap[product?.sku] ||
    catalogMap[String(product?.id || '')] ||
    ''
  return (
    fromCatalog ||
    product?.image_url ||
    product?.imageUrl ||
    product?.photo_url ||
    product?.image ||
    ''
  )
}

function sortProducts(list) {
  return [...(list || [])].sort((a, b) => {
    const orderA =
      a?.sort_order != null && a?.sort_order !== ''
        ? Number(a.sort_order)
        : Number.MAX_SAFE_INTEGER
    const orderB =
      b?.sort_order != null && b?.sort_order !== ''
        ? Number(b.sort_order)
        : Number.MAX_SAFE_INTEGER
    if (orderA !== orderB) return orderA - orderB
    return String(a?.sku || '').localeCompare(String(b?.sku || ''))
  })
}

function sanitizeSkuForPath(sku) {
  return String(sku || 'item')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
}

function getFileExtension(file) {
  const fromName = String(file?.name || '').split('.').pop()?.toLowerCase()
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName
  const map = {
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif'
  }
  return map[file?.type] || 'jpg'
}

async function insertToStagingTable(payload) {
  let lastError = null

  for (const tableName of STAGING_TABLES) {
    const { error } = await supabase.from(tableName).insert([payload])
    if (!error) {
      return { tableName }
    }

    lastError = error
    const msg = String(error.message || '').toLowerCase()
    const isMissingTable =
      msg.includes('does not exist') ||
      msg.includes('schema cache') ||
      msg.includes('could not find the table')

    if (!isMissingTable) {
      throw new Error(`ตาราง ${tableName}: ${error.message}`)
    }
  }

  throw new Error(
    `ไม่พบตารางคิวแยกใน Supabase (${STAGING_TABLES.join(', ')}) — ระบบจึงยังไม่บันทึกเข้า orders จริง (${lastError?.message || ''})`
  )
}

async function copyTextSafe(text) {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  return false
}

export function CatalogAdminManager({ onOrderConverted } = {}) {
  const [products, setProducts] = useState([])
  const [catalogMap, setCatalogMap] = useState({})
  const [catalogRowMap, setCatalogRowMap] = useState({})
  const [loading, setLoading] = useState(true)
  const [uploadingSku, setUploadingSku] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [noticeMsg, setNoticeMsg] = useState('')

  const fileInputRef = useRef(null)
  const pendingUploadProductRef = useRef(null)

  const [mode, setMode] = useState('catalog') // 'catalog' | 'queue_order'
  const [search, setSearch] = useState('')

  // โหมดสั่งคิว (เผื่อใช้ทดสอบ/รับออเดอร์เข้าคิวแยก)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [channelNote, setChannelNote] = useState('ช่องทาง: LINE · สั่งก่อนจ่ายทีหลัง')
  const [quantities, setQuantities] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [orderSummary, setOrderSummary] = useState('')

  async function loadProducts(isMountedRef = { current: true }) {
    try {
      setLoading(true)
      setErrorMsg('')

      const { data, error } = await supabase.from('products').select('*')
      if (error) throw error
      if (!isMountedRef.current) return

      const sortedList = sortProducts(data || [])
      setProducts(sortedList)

      const mergedMap = {}
      const rowMapBySku = {}

      for (const tbl of CATALOG_TABLES) {
        const { data: catData, error: catErr } = await supabase
          .from(tbl)
          .select('*')
          .limit(500)
        if (catErr || !Array.isArray(catData) || catData.length === 0) continue

        catData.forEach((row) => {
          const img =
            row.image_url || row.imageUrl || row.photo_url || row.image || ''
          const skuKey = row.sku || row.product_sku || ''
          if (skuKey && !rowMapBySku[skuKey]) {
            rowMapBySku[skuKey] = { table: tbl, row }
          }
          if (!img) return
          if (row.product_sku && !mergedMap[row.product_sku]) mergedMap[row.product_sku] = img
          if (row.sku && !mergedMap[row.sku]) mergedMap[row.sku] = img
          if (row.product_id && !mergedMap[String(row.product_id)]) {
            mergedMap[String(row.product_id)] = img
          }
          if (tbl === 'catalog_products' && row.id && !mergedMap[String(row.id)]) {
            mergedMap[String(row.id)] = img
          }
        })

        if (tbl === 'catalog_products' && Object.keys(mergedMap).length > 0) {
          break
        }
      }

      if (isMountedRef.current) {
        setCatalogMap(mergedMap)
        setCatalogRowMap(rowMapBySku)
      }
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMsg('โหลดรายการสินค้าไม่สำเร็จ: ' + err.message)
      }
    } finally {
      if (isMountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    const mounted = { current: true }
    loadProducts(mounted)
    return () => {
      mounted.current = false
    }
  }, [])

  function triggerUploadForProduct(product) {
    pendingUploadProductRef.current = product
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
      fileInputRef.current.click()
    }
  }

  async function saveImageUrlToCatalogTable(product, publicUrl) {
    const existingEntry = catalogRowMap[product.sku]
    const targetTable = existingEntry?.table || 'catalog_products'

    // 1. ถ้ามีแถวเดิมในตารางแคตตาล็อก ให้ update ตาม id หรือ sku/product_sku
    if (existingEntry?.row?.id != null) {
      const { error } = await supabase
        .from(targetTable)
        .update({ image_url: publicUrl })
        .eq('id', existingEntry.row.id)
      if (!error) return targetTable
    }

    // 2. ลอง upsert ด้วย sku
    const upsertPayload = {
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      selling_price: Number(product.selling_price) || 0,
      is_active: product.is_active !== false,
      image_url: publicUrl
    }

    const { error: upsertErr } = await supabase
      .from('catalog_products')
      .upsert([upsertPayload], { onConflict: 'sku' })

    if (!upsertErr) return 'catalog_products'

    // 3. Fallback: ลอง update โดยตรงใน catalog_products หรือ products
    const { data: updatedRows, error: updErr } = await supabase
      .from('catalog_products')
      .update({ image_url: publicUrl })
      .eq('sku', product.sku)
      .select()

    if (!updErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
      return 'catalog_products'
    }

    const { error: insErr } = await supabase
      .from('catalog_products')
      .insert([{ sku: product.sku, image_url: publicUrl }])
    if (!insErr) return 'catalog_products'

    throw new Error(
      upsertErr.message || updErr?.message || insErr.message || 'บันทึก URL รูปไม่สำเร็จ'
    )
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0]
    const product = pendingUploadProductRef.current
    pendingUploadProductRef.current = null
    if (!file || !product) return

    if (!file.type.startsWith('image/')) {
      setErrorMsg('กรุณาเลือกไฟล์รูปภาพเท่านั้นครับ (jpg, png, webp)')
      return
    }

    try {
      setUploadingSku(product.sku)
      setErrorMsg('')
      setNoticeMsg('')

      const ext = getFileExtension(file)
      const safeSku = sanitizeSkuForPath(product.sku)
      const filePath = `catalog/${safeSku}_${Date.now()}.${ext}`

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true,
          contentType: file.type
        })
      if (uploadErr) throw new Error('อัปโหลด Storage ไม่สำเร็จ: ' + uploadErr.message)

      const { data: urlData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath)
      const publicUrl = urlData?.publicUrl
      if (!publicUrl) throw new Error('ไม่ได้รับ Public URL จาก Supabase Storage')

      const savedTable = await saveImageUrlToCatalogTable(product, publicUrl)

      setCatalogMap((prev) => ({
        ...prev,
        [product.sku]: publicUrl
      }))
      setCatalogRowMap((prev) => ({
        ...prev,
        [product.sku]: {
          table: savedTable,
          row: { ...(prev[product.sku]?.row || {}), sku: product.sku, image_url: publicUrl }
        }
      }))

      setNoticeMsg(`อัปโหลดรูป "${product.name}" (${product.sku}) สำเร็จแล้วครับ`)
    } catch (err) {
      setErrorMsg(err.message || 'อัปโหลดรูปไม่สำเร็จ')
    } finally {
      setUploadingSku('')
    }
  }

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active !== false),
    [products]
  )

  const filteredCatalogProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return products
    return products.filter(
      (p) =>
        String(p.sku || '').toLowerCase().includes(q) ||
        String(p.name || '').toLowerCase().includes(q)
    )
  }, [products, search])

  const selectedItems = useMemo(
    () =>
      activeProducts
        .map((p) => ({
          product: p,
          qty: Math.max(0, Number(quantities[p.sku]) || 0),
          unitPrice: Number(p.selling_price) || 0
        }))
        .filter((row) => row.qty > 0),
    [activeProducts, quantities]
  )

  const totalCount = useMemo(
    () => selectedItems.reduce((sum, row) => sum + row.qty, 0),
    [selectedItems]
  )

  const totalAmount = useMemo(
    () => selectedItems.reduce((sum, row) => sum + row.qty * row.unitPrice, 0),
    [selectedItems]
  )

  function setQty(sku, value) {
    const clean = Math.max(0, Number(value) || 0)
    setQuantities((prev) => ({
      ...prev,
      [sku]: clean > 0 ? String(clean) : ''
    }))
  }

  function stepQty(sku, delta) {
    const current = Math.max(0, Number(quantities[sku]) || 0)
    setQty(sku, current + delta)
  }

  async function handleToggleActive(product) {
    try {
      setErrorMsg('')
      setNoticeMsg('')
      const nextActive = product.is_active === false
      const { error } = await supabase
        .from('products')
        .update({ is_active: nextActive })
        .eq('sku', product.sku)
      if (error) throw error

      setProducts((prev) =>
        prev.map((p) => (p.sku === product.sku ? { ...p, is_active: nextActive } : p))
      )
      setNoticeMsg(
        `${nextActive ? 'เปิดขาย' : 'ปิดขาย'} "${product.name}" บนเมนูออนไลน์แล้ว`
      )
    } catch (err) {
      setErrorMsg('อัปเดตสถานะไม่สำเร็จ: ' + err.message)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const trimmedName = customerName.trim()
    if (!trimmedName) {
      setErrorMsg('กรุณากรอกชื่อลูกค้าก่อนส่งคำสั่งซื้อครับ')
      return
    }
    if (selectedItems.length === 0) {
      setErrorMsg('กรุณาเลือกสินค้าอย่างน้อย 1 รายการครับ')
      return
    }

    try {
      setSubmitting(true)
      setErrorMsg('')

      const itemsCompact = selectedItems.map((row) => ({
        sku: row.product.sku,
        name: row.product.name,
        unit: cleanUnitLabel(row.product.unit),
        qty: row.qty,
        unit_price: row.unitPrice,
        subtotal: row.qty * row.unitPrice
      }))

      const stagingPayload = {
        customer_name: trimmedName,
        phone: customerPhone.trim() || null,
        address: customerAddress.trim() || null,
        channel_note: channelNote.trim() || null,
        total_amount: totalAmount,
        status: 'PendingReview',
        items_json: itemsCompact
      }

      const { tableName } = await insertToStagingTable(stagingPayload)

      const lines = [
        'ฟอร์มสั่งซื้อ ฟาร์มเป็นธรรม (รอตรวจรับเข้าบิล)',
        `ตารางคิว: ${tableName} (บันทึกเข้าคิวแล้ว)`,
        `ลูกค้า: ${trimmedName}`,
        customerPhone.trim() ? `โทร: ${customerPhone.trim()}` : '',
        customerAddress.trim() ? `ที่อยู่: ${customerAddress.trim()}` : '',
        channelNote.trim() ? channelNote.trim() : '',
        '--- รายการ ---',
        ...itemsCompact.map(
          (it, i) =>
            `${i + 1}. ${it.name} x ${it.qty} ${it.unit} = ${it.subtotal.toLocaleString()} บาท`
        ),
        `รวมทั้งสิ้น: ${totalAmount.toLocaleString()} บาท`
      ].filter(Boolean)

      setOrderSummary(lines.join('\n'))
      if (typeof onOrderConverted === 'function') {
        onOrderConverted()
      }
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setErrorMsg('ส่งคำสั่งซื้อไม่สำเร็จ: ' + err.message)
    } finally {
      setSubmitting(false)
    }
  }

  function resetForm() {
    setOrderSummary('')
    setCustomerName('')
    setCustomerPhone('')
    setCustomerAddress('')
    setQuantities({})
    setErrorMsg('')
  }

  return (
    <div className="cov2-page">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      <div className="cov2-header">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap'
          }}
        >
          <div>
            <h1 style={{ margin: 0 }}>เมนู / ราคาออนไลน์ (Admin)</h1>
            <p style={{ margin: '4px 0 0 0' }}>
              ตรวจสอบรูปแคตตาล็อก สถานะเปิด-ปิดขาย และราคาขายออนไลน์
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={mode === 'catalog' ? 'cov2-submit-btn' : 'cov2-btn-secondary'}
              onClick={() => setMode('catalog')}
            >
              จัดการแคตตาล็อก ({products.length})
            </button>
            <button
              type="button"
              className={mode === 'queue_order' ? 'cov2-submit-btn' : 'cov2-btn-secondary'}
              onClick={() => setMode('queue_order')}
            >
              พรีวิว / คิวสั่งซื้อ
            </button>
          </div>
        </div>
      </div>

      {errorMsg && <div className="cov2-alert">{errorMsg}</div>}
      {noticeMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            background: '#dcfce7',
            border: '1px solid #86efac',
            color: '#166534',
            fontWeight: 'bold',
            marginBottom: 14
          }}
        >
          {noticeMsg}
        </div>
      )}

      {mode === 'catalog' ? (
        <div className="cov2-card-panel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 14
            }}
          >
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหา SKU หรือชื่อสินค้า..."
              style={{
                flex: '1 1 240px',
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#111111'
              }}
            />
            <span style={{ fontSize: 13, color: '#475569' }}>
              เปิดขายอยู่ {activeProducts.length} / {products.length} รายการ
            </span>
          </div>

          {loading ? (
            <div>กำลังโหลดรายการสินค้า...</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table
                border="1"
                cellPadding="8"
                style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}
              >
                <thead>
                  <tr style={{ background: '#ecfdf5' }}>
                    <th style={{ width: 112 }}>รูป</th>
                    <th>SKU</th>
                    <th>ชื่อสินค้า</th>
                    <th>หน่วย</th>
                    <th style={{ textAlign: 'right' }}>ราคาขาย</th>
                    <th style={{ textAlign: 'center' }}>สถานะ</th>
                    <th style={{ textAlign: 'center', width: 110 }}>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCatalogProducts.map((p) => {
                    const imgSrc = getProductImage(p, catalogMap)
                    const isActive = p.is_active !== false
                    const isUploading = uploadingSku === p.sku

                    return (
                      <tr key={p.sku} style={{ opacity: isActive ? 1 : 0.65 }}>
                        <td style={{ textAlign: 'center' }}>
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 6
                            }}
                          >
                            {imgSrc ? (
                              <img
                                src={imgSrc}
                                alt={p.name}
                                loading="lazy"
                                style={{
                                  width: 48,
                                  height: 48,
                                  objectFit: 'cover',
                                  borderRadius: 6
                                }}
                              />
                            ) : (
                              <span style={{ fontSize: 11, color: '#94a3b8' }}>ไม่มีรูป</span>
                            )}
                            <button
                              type="button"
                              disabled={isUploading}
                              onClick={() => triggerUploadForProduct(p)}
                              style={{
                                padding: '3px 8px',
                                borderRadius: 5,
                                border: '1px solid #0f766e',
                                background: '#ffffff',
                                color: '#0f766e',
                                fontSize: 11,
                                fontWeight: 'bold',
                                cursor: isUploading ? 'not-allowed' : 'pointer'
                              }}
                            >
                              {isUploading ? 'กำลังอัป...' : imgSrc ? 'เปลี่ยนรูป' : 'อัปโหลดรูป'}
                            </button>
                          </div>
                        </td>
                        <td><b>{p.sku}</b></td>
                        <td>{p.name}</td>
                        <td>{cleanUnitLabel(p.unit)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                          {(Number(p.selling_price) || 0).toLocaleString()} บาท
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {isActive ? '🟢 เปิดขาย' : '🔴 ปิดขาย'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(p)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 6,
                              border: 'none',
                              cursor: 'pointer',
                              fontWeight: 'bold',
                              background: isActive ? '#dc2626' : '#15803d',
                              color: '#fff'
                            }}
                          >
                            {isActive ? 'ปิดขาย' : 'เปิดขาย'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : orderSummary ? (
        <div className="cov2-success-box">
          <h2 style={{ marginTop: 0, color: '#15803d' }}>
            รับคำสั่งซื้อเข้าคิวเรียบร้อยแล้วครับ
          </h2>
          <textarea
            readOnly
            rows={12}
            value={orderSummary}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: 10,
              borderRadius: 8,
              border: '1px solid #86efac',
              background: '#ffffff',
              color: '#111111',
              marginBottom: 12
            }}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="cov2-submit-btn"
              onClick={async () => {
                const ok = await copyTextSafe(orderSummary)
                setNoticeMsg(
                  ok ? 'คัดลอกสรุปส่ง LINE แล้วครับ' : 'ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาก๊อปจากกล่องข้อความ'
                )
              }}
            >
              คัดลอกสรุปส่ง LINE
            </button>
            <button
              type="button"
              className="cov2-btn-secondary"
              onClick={resetForm}
            >
              สั่งซื้อเพิ่ม
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <div className="cov2-card-panel">
            <div className="cov2-form-grid">
              <div className="cov2-field">
                <label>ชื่อลูกค้า *</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="เช่น คุณจ๋าย / ชื่อเล่น"
                  required
                />
              </div>
              <div className="cov2-field">
                <label>เบอร์โทร</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="08x-xxx-xxxx"
                />
              </div>
              <div className="cov2-field">
                <label>ช่องทางรับของ</label>
                <input
                  type="text"
                  value={channelNote}
                  onChange={(e) => setChannelNote(e.target.value)}
                />
              </div>
              <div className="cov2-field" style={{ gridColumn: '1 / -1' }}>
                <label>ที่อยู่จัดส่ง (ถ้ามี)</label>
                <input
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="บ้านเลขที่ / ซอย / เขต / จังหวัด"
                />
              </div>
            </div>
          </div>

          <h2 className="cov2-section-title">
            รายการสินค้า ({activeProducts.length} รายการ)
          </h2>

          {loading ? (
            <div className="cov2-card-panel">กำลังโหลดรายการสินค้า...</div>
          ) : (
            <div className="cov2-grid">
              {activeProducts.map((p) => {
                const qty = Math.max(0, Number(quantities[p.sku]) || 0)
                const imgSrc = getProductImage(p, catalogMap)
                return (
                  <div
                    key={p.sku}
                    className={`cov2-item-card ${qty > 0 ? 'is-selected' : ''}`}
                  >
                    <div className="cov2-thumb-wrap">
                      {imgSrc ? (
                        <img src={imgSrc} alt={p.name} loading="lazy" />
                      ) : (
                        <span className="cov2-thumb-placeholder">ไม่มีรูปสินค้า</span>
                      )}
                    </div>
                    <h3 className="cov2-item-name">{p.name}</h3>
                    <div className="cov2-item-meta">{cleanUnitLabel(p.unit)}</div>
                    <div className="cov2-item-price">
                      {(Number(p.selling_price) || 0).toLocaleString()} บาท
                    </div>
                    <div className="cov2-qty-bar">
                      <button
                        type="button"
                        className="cov2-qty-btn"
                        onClick={() => stepQty(p.sku, -1)}
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="0"
                        className="cov2-qty-input"
                        value={quantities[p.sku] || ''}
                        onChange={(e) => setQty(p.sku, e.target.value)}
                        placeholder="0"
                      />
                      <button
                        type="button"
                        className="cov2-qty-btn"
                        onClick={() => stepQty(p.sku, 1)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="cov2-footer-bar">
            <div>
              <div style={{ fontSize: 13, opacity: 0.85 }}>รวม {totalCount} ชิ้น</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>
                {totalAmount.toLocaleString()} บาท
              </div>
            </div>
            <button
              type="submit"
              className="cov2-submit-btn"
              disabled={submitting}
            >
              {submitting ? 'กำลังส่ง...' : 'ยืนยันคำสั่งซื้อ'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export default CatalogAdminManager