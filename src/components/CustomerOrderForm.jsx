import React, { useEffect, useMemo, useState } from 'react'
import { fetchCatalogByChannel, createCustomerOrder, normalizeChannel } from '../services/orderCatalogService'

const boxStyle = {
  background: '#ffffff',
  border: '1px solid #d1d5db',
  borderRadius: '12px',
  padding: '16px',
  boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
}

const inputStyle = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid #cbd5e1',
  fontSize: '15px',
  boxSizing: 'border-box',
  color: '#111827',
  background: '#ffffff'
}

export default function CustomerOrderForm({ initialChannel }) {
  const channel = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return normalizeChannel(initialChannel || params.get('src') || params.get('channel'))
  }, [initialChannel])

  const [products, setProducts] = useState([])
  const [quantities, setQuantities] = useState({})
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [customerNote, setCustomerNote] = useState('')
  const [shippingFee, setShippingFee] = useState(0)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [createdOrder, setCreatedOrder] = useState(null)
  const [copied, setCopied] = useState(false)
  const [lightboxImage, setLightboxImage] = useState(null) // { url, title }

  useEffect(() => {
    if (!lightboxImage) return
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxImage(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxImage])

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchCatalogByChannel(channel)
      .then((rows) => {
        if (active) setProducts(rows)
      })
      .catch((e) => {
        if (active) setErrorMsg(e.message || 'โหลดรายการสินค้าไม่สำเร็จ')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [channel])

  const changeQty = (id, delta) => {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] || 0) + delta)
    }))
  }

  const selectedItems = useMemo(
    () =>
      products
        .filter((p) => (quantities[p.id] || 0) > 0)
        .map((p) => ({
          product_id: p.id,
          name: p.name,
          unit_price: p.effective_price,
          quantity: quantities[p.id]
        })),
    [products, quantities]
  )

  const subtotal = selectedItems.reduce((s, it) => s + it.unit_price * it.quantity, 0)
  const grandTotal = subtotal + Number(shippingFee || 0)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')
    if (selectedItems.length === 0) {
      setErrorMsg('กรุณาเลือกรายการสินค้าอย่างน้อย 1 รายการครับ')
      return
    }
    if (!customerName.trim() || !customerPhone.trim() || !shippingAddress.trim()) {
      setErrorMsg('กรุณากรอกชื่อ เบอร์โทร และที่อยู่จัดส่งให้ครบครับ')
      return
    }

    setSubmitting(true)
    try {
      const order = await createCustomerOrder({
        channel,
        customerName,
        customerPhone,
        shippingAddress,
        customerNote,
        shippingFee,
        items: selectedItems
      })
      setCreatedOrder({ ...order, items: selectedItems, customerName, shippingFee })
      setQuantities({})
    } catch (err) {
      setErrorMsg(err.message || 'บันทึกคำสั่งซื้อไม่สำเร็จ')
    } finally {
      setSubmitting(false)
    }
  }

  const summaryText = createdOrder
    ? [
        'ยืนยันคำสั่งซื้อ ฟาร์มเป็นธรรม',
        `เลขที่: ${createdOrder.order_no}`,
        `ช่องทาง: ${String(createdOrder.channel || channel).toUpperCase()}`,
        `ผู้รับ: ${createdOrder.customerName}`,
        ...createdOrder.items.map(
          (i) => `- ${i.name} x${i.quantity} (${(i.unit_price * i.quantity).toLocaleString()} บ.)`
        ),
        `ยอดรวม: ${Number(createdOrder.total_amount).toLocaleString()} บาท (ส่งของก่อน ชำระเงินทีหลัง)`
      ].join('\n')
    : ''

  if (loading) {
    return <div style={{ maxWidth: '720px', margin: '32px auto', padding: '16px', fontFamily: 'sans-serif' }}>กำลังโหลดรายการสินค้า...</div>
  }

  if (createdOrder) {
    return (
      <div style={{ maxWidth: '680px', margin: '24px auto', padding: '16px', fontFamily: 'sans-serif' }}>
        <div style={{ ...boxStyle, borderColor: '#10b981' }}>
          <h2 style={{ margin: '0 0 8px 0', color: '#047857' }}>บันทึกคำสั่งซื้อเรียบร้อยแล้ว</h2>
          <p style={{ margin: '0 0 12px 0', color: '#374151', fontSize: '14px' }}>
            เลขที่อ้างอิง: <b>{createdOrder.order_no}</b> · เงื่อนไข: ส่งของก่อน ชำระเงินทีหลัง
          </p>
          <pre
            style={{
              background: '#f9fafb',
              border: '1px solid #e5e7eb',
              borderRadius: '8px',
              padding: '12px',
              fontSize: '13px',
              whiteSpace: 'pre-wrap',
              margin: '0 0 14px 0'
            }}
          >
            {summaryText}
          </pre>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(summaryText)
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                border: 'none',
                background: '#059669',
                color: '#fff',
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              {copied ? 'คัดลอกแล้ว' : 'คัดลอกสรุปส่งในแชท'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCopied(false)
                setCreatedOrder(null)
              }}
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                border: '1px solid #d1d5db',
                background: '#fff',
                color: '#111827',
                cursor: 'pointer'
              }}
            >
              สั่งเพิ่ม
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ background: '#f3f4f6', minHeight: '100vh', padding: '20px 14px', fontFamily: 'sans-serif' }}>
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.9)',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fff',
              padding: '12px',
              borderRadius: '12px',
              maxWidth: '92vw',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              alignItems: 'center'
            }}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.title}
              style={{ maxWidth: '86vw', maxHeight: '76vh', objectFit: 'contain', borderRadius: '8px' }}
            />
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontWeight: 'bold', color: '#111827', fontSize: '14px' }}>{lightboxImage.title}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                style={{ padding: '6px 14px', borderRadius: '6px', border: 'none', background: '#111827', color: '#fff', fontWeight: 'bold', cursor: 'pointer' }}
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        style={{ maxWidth: '740px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div style={{ ...boxStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', color: '#065f46' }}>ฟอร์มสั่งซื้อ ฟาร์มเป็นธรรม</h1>
            <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px' }}>
              กรอกข้อมูลแล้วกดยืนยันได้เลย ไม่ต้องแนบสลิปตอนสั่ง
            </div>
          </div>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 'bold',
              padding: '6px 10px',
              borderRadius: '999px',
              background: '#ecfdf5',
              color: '#047857',
              border: '1px solid #a7f3d0'
            }}
          >
            ช่องทาง: {channel.toUpperCase()} · ส่งก่อนจ่ายทีหลัง
          </span>
        </div>

        {errorMsg && (
          <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px 14px', fontSize: '14px' }}>
            {errorMsg}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {products.map((p) => {
            const qty = quantities[p.id] || 0
            return (
              <div
                key={p.id}
                style={{
                  ...boxStyle,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 320px' }}>
                  {p.image_url && (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      onClick={() => setLightboxImage({ url: p.image_url, title: p.name })}
                      title="คลิกดูรูปใหญ่"
                      style={{
                        width: '76px',
                        height: '76px',
                        objectFit: 'cover',
                        borderRadius: '10px',
                        border: '1px solid #d1d5db',
                        cursor: 'zoom-in',
                        flexShrink: 0
                      }}
                    />
                  )}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 'bold', fontSize: '16px', color: '#111827' }}>{p.name}</div>
                    {p.description && (
                      <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px', lineHeight: 1.45 }}>
                        {p.description}
                      </div>
                    )}
                    <div style={{ marginTop: '8px', fontWeight: 'bold', color: '#047857', fontSize: '15px' }}>
                      {Number(p.effective_price).toLocaleString()} บาท
                      {p.has_channel_override && (
                        <span style={{ marginLeft: '8px', fontSize: '12px', color: '#9ca3af', textDecoration: 'line-through', fontWeight: 'normal' }}>
                          {Number(p.base_price).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => changeQty(p.id, -1)}
                    style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f9fafb', fontSize: '18px', cursor: 'pointer' }}
                  >
                    -
                  </button>
                  <span style={{ minWidth: '28px', textAlign: 'center', fontWeight: 'bold', fontSize: '16px' }}>{qty}</span>
                  <button
                    type="button"
                    onClick={() => changeQty(p.id, 1)}
                    style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid #10b981', background: '#ecfdf5', color: '#047857', fontSize: '18px', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    +
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        <div style={{ ...boxStyle, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontWeight: 'bold', fontSize: '15px', color: '#111827' }}>ข้อมูลผู้รับและการจัดส่ง</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
            <input
              required
              placeholder="ชื่อผู้รับ"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              style={inputStyle}
            />
            <input
              required
              placeholder="เบอร์โทรศัพท์"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              style={inputStyle}
            />
          </div>
          <textarea
            required
            rows={3}
            placeholder="ที่อยู่จัดส่ง"
            value={shippingAddress}
            onChange={(e) => setShippingAddress(e.target.value)}
            style={inputStyle}
          />
          <input
            placeholder="หมายเหตุ (เช่น สีโบว์ / การ์ด / ช่วงเวลาที่สะดวกรับ)"
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
            style={inputStyle}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '14px', color: '#374151' }}>
            <span>ค่าจัดส่ง (ถ้าตกลงกับแอดมิน):</span>
            <input
              type="number"
              min="0"
              value={shippingFee}
              onChange={(e) => setShippingFee(e.target.value)}
              style={{ ...inputStyle, width: '120px' }}
            />
          </div>
        </div>

        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            borderRadius: '12px',
            padding: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px'
          }}
        >
          <div>
            <div style={{ fontSize: '13px', color: '#065f46' }}>ยอดรวมประมาณการ (ส่งของก่อน ชำระเงินทีหลัง)</div>
            <div style={{ fontSize: '22px', fontWeight: 'bold', color: '#064e3b' }}>
              {grandTotal.toLocaleString()} บาท
            </div>
          </div>
          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '12px 24px',
              borderRadius: '10px',
              border: 'none',
              background: '#059669',
              color: '#fff',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.6 : 1
            }}
          >
            {submitting ? 'กำลังส่ง...' : 'ยืนยันคำสั่งซื้อ'}
          </button>
        </div>
      </form>
    </div>
  )
}