import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import './CustomerOrderFormV2.css'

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

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase()
}

function cleanUnitLabel(unit) {
  const raw = String(unit || '').trim()
  const cleaned = raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned || 'หน่วย'
}

function extractImageUrl(row) {
  return (
    row?.image_url ||
    row?.imageUrl ||
    row?.photo_url ||
    row?.image ||
    ''
  )
}

function getProductImage(product, catalogMap = {}) {
  const direct = extractImageUrl(product)
  if (direct) return direct

  return (
    catalogMap[normalizeKey(product?.sku)] ||
    catalogMap[normalizeKey(product?.id)] ||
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

async function insertToStagingTable(payload) {
  let lastError = null

  for (const tableName of STAGING_TABLES) {
    const { error } = await supabase
      .from(tableName)
      .insert([payload])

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
    `ไม่พบตารางคิวแยกใน Supabase (${STAGING_TABLES.join(', ')}) — ระบบจึงยังไม่บันทึกเข้า orders จริงเพื่อความปลอดภัย (${lastError?.message || ''})`
  )
}

export default function CustomerOrderFormV2() {
  const [products, setProducts] = useState([])
  const [catalogMap, setCatalogMap] = useState({})
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [channelNote, setChannelNote] = useState('ช่องทาง: LINE · สั่งก่อนจ่ายทีหลัง')
  const [quantities, setQuantities] = useState({})

  const [submitting, setSubmitting] = useState(false)
  const [orderSummary, setOrderSummary] = useState('')

  useEffect(() => {
    let active = true

    async function loadProducts() {
      try {
        setLoading(true)
        setErrorMsg('')

        const { data, error } = await supabase.from('products').select('*')
        if (error) throw error
        if (!active) return

        const activeList = sortProducts(
          (data || []).filter((p) => p.is_active !== false)
        )
        setProducts(activeList)

        const mergedMap = {}
        for (const tbl of CATALOG_TABLES) {
          const { data: catData, error: catErr } = await supabase
            .from(tbl)
            .select('*')
            .limit(500)
          if (catErr || !Array.isArray(catData) || catData.length === 0) continue

          catData.forEach((row) => {
            const img = extractImageUrl(row)
            if (!img) return
            const keys = [row.product_sku, row.sku, row.product_id, row.id]
            keys.forEach((k) => {
              const nk = normalizeKey(k)
              if (nk && !mergedMap[nk]) mergedMap[nk] = img
            })
          })

          if (tbl === 'catalog_products' && Object.keys(mergedMap).length > 0) {
            break
          }
        }

        if (active) setCatalogMap(mergedMap)
      } catch (err) {
        if (active) setErrorMsg('โหลดรายการสินค้าไม่สำเร็จ: ' + err.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    loadProducts()
    return () => {
      active = false
    }
  }, [])

  const selectedItems = useMemo(
    () =>
      products
        .map((p) => ({
          product: p,
          qty: Math.max(0, Number(quantities[p.sku]) || 0),
          unitPrice: Number(p.selling_price) || 0
        }))
        .filter((row) => row.qty > 0),
    [products, quantities]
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
      <div className="cov2-header">
        <h1>ฟอร์มสั่งซื้อ ฟาร์มเป็นธรรม</h1>
        <p>
          กรอกข้อมูลแล้วกดยืนยันได้เลย ไม่ต้องแนบสลิปตอนสั่ง ·
          ปรับขนาดอัตโนมัติตามหน้าจอ (โหมดคิวพัก ยังไม่เข้าบิลจริง)
        </p>
      </div>

      {errorMsg && <div className="cov2-alert">{errorMsg}</div>}

      {orderSummary ? (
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
              onClick={() => navigator.clipboard?.writeText(orderSummary)}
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
            รายการสินค้า ({products.length} รายการ)
          </h2>

          {loading ? (
            <div className="cov2-card-panel">กำลังโหลดรายการสินค้า...</div>
          ) : (
            <div className="cov2-grid">
              {products.map((p) => {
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
                        <span className="cov2-thumb-placeholder">
                          ไม่มีรูปสินค้า
                        </span>
                      )}
                    </div>
                    <h3 className="cov2-item-name">{p.name}</h3>
                    <div className="cov2-item-meta">
                      {cleanUnitLabel(p.unit)}
                    </div>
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
              <div style={{ fontSize: 13, opacity: 0.85 }}>
                รวม {totalCount} ชิ้น
              </div>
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