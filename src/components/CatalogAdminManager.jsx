import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { uploadCatalogProductImage } from '../utils/productImageUpload'

export default function CatalogAdminManager({ onOrderConverted }) {
  const [tab, setTab] = useState('menu') // 'menu' | 'orders'
  const [products, setProducts] = useState([])
  const [channelPrices, setChannelPrices] = useState([])
  const [orders, setOrders] = useState([])
  const [orderItemsByOrderId, setOrderItemsByOrderId] = useState({})
  const [expandedOrderIds, setExpandedOrderIds] = useState({})
  const [convertedOrderNos, setConvertedOrderNos] = useState({})
  const [channelFilter, setChannelFilter] = useState('line')
  const [statusMsg, setStatusMsg] = useState('')
  const [isErrorMsg, setIsErrorMsg] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [uploadingId, setUploadingId] = useState(null)
  const [convertingOrderId, setConvertingOrderId] = useState(null)
  const [lightboxImage, setLightboxImage] = useState(null) // { url, title }
  const fileInputRefs = useRef({})

  const setNotice = (msg, isErr = false) => {
    setStatusMsg(msg)
    setIsErrorMsg(isErr)
  }

  useEffect(() => {
    if (!lightboxImage) return
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxImage(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxImage])

  const catalogProductById = useMemo(() => {
    const map = {}
    ;(products || []).forEach((p) => {
      if (p?.id) map[p.id] = p
    })
    return map
  }, [products])

  const getItemSku = (it) =>
    catalogProductById[it?.product_id]?.sku || it?.product_sku || '-'

  const getItemName = (it) =>
    it?.product_name_snapshot || it?.product_name || catalogProductById[it?.product_id]?.name || '-'

  const getItemLineTotal = (it) => {
    if (it?.line_total !== undefined && it?.line_total !== null) return Number(it.line_total) || 0
    if (it?.subtotal !== undefined && it?.subtotal !== null) return Number(it.subtotal) || 0
    return (Number(it?.unit_price) || 0) * (Number(it?.quantity) || 0)
  }

  const loadAll = async () => {
    const [{ data: p, error: pErr }, { data: cp, error: cpErr }, { data: o, error: oErr }] = await Promise.all([
      supabase.from('catalog_products').select('*').order('sort_order'),
      supabase.from('catalog_channel_prices').select('*'),
      supabase.from('customer_orders').select('*').order('created_at', { ascending: false }).limit(50)
    ])
    const firstErr = pErr || cpErr || oErr
    if (firstErr) {
      setNotice(`โหลดข้อมูลไม่สำเร็จ: ${firstErr.message}`, true)
    }
    const orderRows = o || []
    setProducts(p || [])
    setChannelPrices(cp || [])
    setOrders(orderRows)

    if (orderRows.length > 0) {
      const orderIds = orderRows.map((row) => row.id)
      const { data: itemsData, error: itemsErr } = await supabase
        .from('customer_order_items')
        .select('*')
        .in('order_id', orderIds)

      if (!itemsErr && Array.isArray(itemsData)) {
        const grouped = {}
        itemsData.forEach((it) => {
          if (!grouped[it.order_id]) grouped[it.order_id] = []
          grouped[it.order_id].push(it)
        })
        setOrderItemsByOrderId(grouped)
      }

      const orderNos = orderRows.map((row) => row.order_no).filter(Boolean)
      if (orderNos.length > 0) {
        const { data: existingOrders, error: existErr } = await supabase
          .from('orders')
          .select('id, source_order_no')
          .in('source_order_no', orderNos)

        if (!existErr && Array.isArray(existingOrders)) {
          const map = {}
          existingOrders.forEach((row) => {
            if (row.source_order_no) map[row.source_order_no] = row.id
          })
          setConvertedOrderNos(map)
        }
      }
    } else {
      setOrderItemsByOrderId({})
      setConvertedOrderNos({})
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleUploadProductImage = async (prod, file) => {
    if (!file) return
    setUploadingId(prod.id)
    setNotice('')
    try {
      const publicUrl = await uploadCatalogProductImage(file, prod)
      const { error } = await supabase
        .from('catalog_products')
        .update({ image_url: publicUrl, updated_at: new Date().toISOString() })
        .eq('id', prod.id)
      if (error) throw error

      setProducts((prev) =>
        prev.map((item) => (item.id === prod.id ? { ...item, image_url: publicUrl } : item))
      )
      setNotice(`อัปโหลดรูป ${prod.sku} · ${prod.name} เรียบร้อยแล้ว`, false)
    } catch (err) {
      setNotice(`อัปโหลดรูป ${prod.sku} ไม่สำเร็จ: ${err.message}`, true)
    } finally {
      setUploadingId(null)
      const inputEl = fileInputRefs.current[prod.id]
      if (inputEl) inputEl.value = ''
    }
  }

  const toggleExpandOrder = (orderId) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }))
  }

  const copyShippingAddress = async (order) => {
    const text = [
      `ผู้รับ: ${order.customer_name || '-'}`,
      `โทร: ${order.customer_phone || '-'}`,
      `ที่อยู่: ${order.shipping_address || '-'}`
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setNotice(`คัดลอกที่อยู่จัดส่งของ ${order.order_no} แล้ว`, false)
    } catch {
      setNotice('คัดลอกอัตโนมัติไม่สำเร็จ สามารถก๊อปจากกล่องรายละเอียดได้ครับ', true)
    }
  }

  const printPickSlip = (order) => {
    const items = orderItemsByOrderId[order.id] || []
    const rowsHtml =
      items.length > 0
        ? items
            .map(
              (it, idx) => `
              <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td>${getItemSku(it)}</td>
                <td><strong>${getItemName(it)}</strong></td>
                <td style="text-align:right;">${Number(it.quantity || 0).toLocaleString()}</td>
                <td style="text-align:right;">${getItemLineTotal(it).toLocaleString()}</td>
              </tr>`
            )
            .join('')
        : `<tr><td colspan="5" style="text-align:center;">ไม่พบรายการสินค้าย่อย</td></tr>`

    const win = window.open('', '_blank', 'width=760,height=640')
    if (!win) return setNotice('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up', true)

    win.document.write(`
      <html>
        <head>
          <title>ใบจัดของ ${order.order_no}</title>
          <style>
            body { font-family: sans-serif; padding: 24px; color: #111; }
            h2 { margin: 0 0 8px 0; }
            .box { border: 1px solid #ccc; padding: 12px; border-radius: 6px; margin-bottom: 16px; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #333; padding: 8px; font-size: 14px; }
            th { background: #f3f4f6; }
          </style>
        </head>
        <body>
          <h2>ใบจัดของ / ใบแปะหน้า · ฟาร์มเป็นธรรม</h2>
          <div class="box">
            <div><strong>เลขที่อ้างอิง:</strong> ${order.order_no} (${String(order.channel || '').toUpperCase()})</div>
            <div><strong>ผู้รับ:</strong> ${order.customer_name || '-'} &nbsp;|&nbsp; <strong>โทร:</strong> ${order.customer_phone || '-'}</div>
            <div><strong>ที่อยู่จัดส่ง:</strong> ${order.shipping_address || '-'}</div>
            <div><strong>ยอดรวม:</strong> ${Number(order.total_amount || 0).toLocaleString()} บาท</div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:55px;">ลำดับ</th>
                <th style="width:110px;">SKU</th>
                <th>รายการสินค้า</th>
                <th style="width:90px;">จำนวน</th>
                <th style="width:110px;">ยอดรวม</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>window.onload = function() { window.print(); }</script>
        </body>
      </html>
    `)
    win.document.close()
  }

  const convertToMainOrder = async (order) => {
    if (convertedOrderNos[order.order_no]) {
      setNotice(`บิล ${order.order_no} ถูกรับเข้าบิลหลัก (#${convertedOrderNos[order.order_no]}) แล้ว`, false)
      return
    }

    const items = orderItemsByOrderId[order.id] || []
    if (items.length === 0) {
      setNotice(`ไม่พบรายการสินค้าของ ${order.order_no} จึงรับเข้าบิลหลักไม่ได้`, true)
      return
    }

    const ok = window.confirm(
      `ยืนยันรับบิลออนไลน์ ${order.order_no} (${order.customer_name}) เข้าสู่ระบบบิลหลัก (orders) เพื่อเตรียมของและแพ็กสินค้าหรือไม่?`
    )
    if (!ok) return

    setConvertingOrderId(order.id)
    setNotice('')

    try {
      const { data: dupCheck } = await supabase
        .from('orders')
        .select('id')
        .eq('source_order_no', order.order_no)
        .maybeSingle()

      if (dupCheck?.id) {
        setConvertedOrderNos((prev) => ({ ...prev, [order.order_no]: dupCheck.id }))
        setNotice(`บิล ${order.order_no} มีอยู่ในระบบหลักแล้ว (#${dupCheck.id})`, false)
        return
      }

      const subtotal = items.reduce((sum, it) => sum + getItemLineTotal(it), 0)
      const totalAmount = Number(order.total_amount ?? subtotal) || 0
      const paymentLabel = order.payment_status === 'paid' ? 'เงินโอน' : 'รอชำระ (ส่งก่อนจ่ายทีหลัง)'

      const orderPayload = {
        customer_name: order.customer_name,
        subtotal_amount: subtotal,
        discount_amount: 0,
        discount_note: `นำเข้าจาก ${order.order_no} (${String(order.channel || '').toUpperCase()})`,
        total_amount: totalAmount,
        payment_method: paymentLabel,
        status: 'Pending',
        vi_done: false,
        vo_done: false,
        pi_done: false,
        pa_done: false,
        is_cancelled: false,
        source_order_no: order.order_no
      }

      let { data: createdOrder, error: orderErr } = await supabase
        .from('orders')
        .insert([orderPayload])
        .select('id')
        .single()

      if (orderErr && String(orderErr.message || '').includes('payment_method')) {
        const { payment_method, ...fallbackPayload } = orderPayload
        const retry = await supabase.from('orders').insert([fallbackPayload]).select('id').single()
        createdOrder = retry.data
        orderErr = retry.error
      }

      if (orderErr) throw orderErr

      const orderItemsPayload = items.map((it) => {
        const qty = Number(it.quantity) || 0
        const unitPrice = Number(it.unit_price) || 0
        return {
          order_id: createdOrder.id,
          product_sku: getItemSku(it) === '-' ? '' : getItemSku(it),
          product_name: getItemName(it),
          quantity: qty,
          packed_qty: 0,
          price_unit: unitPrice,
          subtotal: getItemLineTotal(it)
        }
      })

      let { error: itemsErr } = await supabase.from('order_items').insert(orderItemsPayload)
      if (itemsErr && String(itemsErr.message || '').includes('packed_qty')) {
        const fallbackItems = orderItemsPayload.map(({ packed_qty, ...rest }) => rest)
        const retryItems = await supabase.from('order_items').insert(fallbackItems)
        itemsErr = retryItems.error
      }
      if (itemsErr) throw itemsErr

      if (order.order_status === 'pending') {
        await supabase
          .from('customer_orders')
          .update({ order_status: 'confirmed', updated_at: new Date().toISOString() })
          .eq('id', order.id)
      }

      setConvertedOrderNos((prev) => ({ ...prev, [order.order_no]: createdOrder.id }))
      setNotice(`รับบิล ${order.order_no} เข้าบิลหลัก #${createdOrder.id} เรียบร้อยแล้ว`, false)
      if (typeof onOrderConverted === 'function') {
        await onOrderConverted()
      }
      await loadAll()
    } catch (err) {
      setNotice(`รับเข้าบิลหลักไม่สำเร็จ: ${err.message}`, true)
    } finally {
      setConvertingOrderId(null)
    }
  }

  const toggleAvailable = async (prod) => {
    const nextAvailable = !prod.is_available
    setBusyId(prod.id)
    setNotice('')

    setProducts((prev) =>
      prev.map((item) => (item.id === prod.id ? { ...item, is_available: nextAvailable } : item))
    )

    const { data, error } = await supabase
      .from('catalog_products')
      .update({ is_available: nextAvailable, updated_at: new Date().toISOString() })
      .eq('id', prod.id)
      .select('id, is_available')

    setBusyId(null)

    if (error) {
      setNotice(`อัปเดตสถานะ ${prod.sku} ไม่สำเร็จ: ${error.message}`, true)
      await loadAll()
      return
    }

    if (!data || data.length === 0) {
      setNotice(
        `อัปเดตสถานะ ${prod.sku} ไม่สำเร็จ (0 แถวถูกแก้ — อาจติด RLS Policy ของตาราง catalog_products ใน Supabase)`,
        true
      )
      await loadAll()
      return
    }

    setNotice(`${nextAvailable ? 'เปิดขาย' : 'ปิดขาย'} ${prod.sku} แล้ว`, false)
    await loadAll()
  }

  const deleteProduct = async (prod) => {
    const ok = window.confirm(
      `ยืนยันลบรายการ "${prod.sku} · ${prod.name}" ออกจากแคตตาล็อกออนไลน์ถาวรหรือไม่?`
    )
    if (!ok) return

    setBusyId(prod.id)
    setNotice('')

    const { error: priceErr } = await supabase
      .from('catalog_channel_prices')
      .delete()
      .eq('product_id', prod.id)

    if (priceErr) {
      setBusyId(null)
      setNotice(`ลบราคาช่องทางของ ${prod.sku} ไม่สำเร็จ: ${priceErr.message}`, true)
      return
    }

    const { data, error } = await supabase
      .from('catalog_products')
      .delete()
      .eq('id', prod.id)
      .select('id')

    setBusyId(null)

    if (error) {
      setNotice(`ลบ ${prod.sku} ไม่สำเร็จ: ${error.message}`, true)
      return
    }

    if (!data || data.length === 0) {
      setNotice(
        `ลบ ${prod.sku} ไม่สำเร็จ (0 แถวถูกลบ — อาจติด RLS Policy ของตาราง catalog_products)`,
        true
      )
      await loadAll()
      return
    }

    setProducts((prev) => prev.filter((item) => item.id !== prod.id))
    setNotice(`ลบรายการ ${prod.sku} · ${prod.name} ออกแล้ว`, false)
    await loadAll()
  }

  const saveChannelPrice = async (productId, channel, price, isAvailable = true) => {
    const { error } = await supabase.from('catalog_channel_prices').upsert(
      { product_id: productId, channel, price: Number(price), is_available: isAvailable },
      { onConflict: 'product_id,channel' }
    )
    if (error) return setNotice(error.message, true)
    setNotice(`บันทึกราคาช่องทาง ${channel.toUpperCase()} แล้ว`, false)
    await loadAll()
  }

  const updateOrderStatus = async (orderId, patch) => {
    const { error } = await supabase
      .from('customer_orders')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', orderId)
    if (error) return setNotice(error.message, true)
    setNotice('อัปเดตสถานะคำสั่งซื้อแล้ว', false)
    await loadAll()
  }

  return (
    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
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

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setTab('menu')}
          style={{
            padding: '8px 14px',
            borderRadius: '6px',
            border: '1px solid #047857',
            cursor: 'pointer',
            fontWeight: 'bold',
            background: tab === 'menu' ? '#047857' : '#fff',
            color: tab === 'menu' ? '#fff' : '#047857'
          }}
        >
          จัดการเมนู & ราคาช่องทาง
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          style={{
            padding: '8px 14px',
            borderRadius: '6px',
            border: '1px solid #047857',
            cursor: 'pointer',
            fontWeight: 'bold',
            background: tab === 'orders' ? '#047857' : '#fff',
            color: tab === 'orders' ? '#fff' : '#047857'
          }}
        >
          คำสั่งซื้อลูกค้า ({orders.length})
        </button>
      </div>

      {statusMsg && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '6px',
            background: isErrorMsg ? '#fef2f2' : '#ecfdf5',
            color: isErrorMsg ? '#991b1b' : '#065f46',
            border: `1px solid ${isErrorMsg ? '#fecaca' : '#a7f3d0'}`,
            fontWeight: 'bold'
          }}
        >
          {statusMsg}
        </div>
      )}

      {tab === 'menu' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '14px' }}>
            <span>ตั้งราคาช่องทาง:</span>
            {['line', 'fb', 'walkin', 'other'].map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  border: '1px solid #111827',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  background: channelFilter === ch ? '#111827' : '#fff',
                  color: channelFilter === ch ? '#fff' : '#111827'
                }}
              >
                {ch.toUpperCase()}
              </button>
            ))}
          </div>

          {products.map((p) => {
            const ov = channelPrices.find((r) => r.product_id === p.id && r.channel === channelFilter)
            const currentOverride = ov ? ov.price : p.base_price
            const inputId = `price-${p.id}-${channelFilter}`
            const isBusy = busyId === p.id || uploadingId === p.id
            return (
              <div
                key={p.id}
                style={{
                  padding: '12px',
                  border: '1px solid #d1d5db',
                  borderRadius: '8px',
                  background: '#fff',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      onClick={() => setLightboxImage({ url: p.image_url, title: `${p.sku} · ${p.name}` })}
                      title="คลิกดูรูปใหญ่"
                      style={{
                        width: '64px',
                        height: '64px',
                        objectFit: 'cover',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        cursor: 'zoom-in',
                        flexShrink: 0
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '64px',
                        height: '64px',
                        borderRadius: '8px',
                        border: '1px dashed #cbd5e1',
                        background: '#f8fafc',
                        color: '#94a3b8',
                        fontSize: '11px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                    >
                      ไม่มีรูป
                    </div>
                  )}
                  <div>
                    <div style={{ fontWeight: 'bold' }}>
                      {p.sku} · {p.name}
                    </div>
                    <div style={{ fontSize: '12px', color: '#6b7280' }}>
                      ราคาฐาน: {Number(p.base_price).toLocaleString()} บาท
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    ref={(el) => {
                      fileInputRefs.current[p.id] = el
                    }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    style={{ display: 'none' }}
                    onChange={(e) => handleUploadProductImage(p, e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRefs.current[p.id]?.click()}
                    style={{ padding: '6px 10px', borderRadius: '5px', border: '1px solid #047857', background: '#ecfdf5', color: '#065f46', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    {uploadingId === p.id ? 'กำลังอัป...' : p.image_url ? 'เปลี่ยนรูป' : 'อัปโหลดรูป'}
                  </button>
                  <input
                    type="number"
                    defaultValue={currentOverride}
                    key={`${p.id}-${channelFilter}-${currentOverride}`}
                    id={inputId}
                    style={{ width: '105px', padding: '6px 8px', borderRadius: '5px', border: '1px solid #9ca3af' }}
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const val = document.getElementById(inputId)?.value
                      saveChannelPrice(p.id, channelFilter, val, true)
                    }}
                    style={{ padding: '6px 12px', borderRadius: '5px', border: 'none', background: '#1f2937', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    เซฟราคา {channelFilter.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => toggleAvailable(p)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '5px',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      background: p.is_available ? '#dcfce7' : '#fee2e2',
                      color: p.is_available ? '#166534' : '#991b1b'
                    }}
                  >
                    {p.is_available ? 'เปิดขาย' : 'ของหมด/ปิด'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => deleteProduct(p)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '5px',
                      border: '1px solid #fca5a5',
                      background: '#fff',
                      color: '#b91c1c',
                      cursor: 'pointer',
                      fontWeight: 'bold'
                    }}
                  >
                    ลบ
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {orders.map((o) => {
            const items = orderItemsByOrderId[o.id] || []
            const isExpanded = Boolean(expandedOrderIds[o.id])
            const linkedMainOrderId = convertedOrderNos[o.order_no]
            const isConverting = convertingOrderId === o.id

            return (
              <div
                key={o.id}
                style={{
                  padding: '12px',
                  border: '1px solid #d1d5db',
                  borderRadius: '8px',
                  background: '#fff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  fontSize: '14px'
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '10px' }}>
                  <div>
                    <div style={{ fontWeight: 'bold' }}>
                      {o.order_no} · <span style={{ color: '#047857' }}>{String(o.channel || '').toUpperCase()}</span>
                      {linkedMainOrderId && (
                        <span style={{ marginLeft: '8px', fontSize: '12px', color: '#1d4ed8', background: '#dbeafe', padding: '2px 8px', borderRadius: '999px' }}>
                          รับเข้าบิลหลัก #{linkedMainOrderId} แล้ว
                        </span>
                      )}
                    </div>
                    <div>
                      {o.customer_name} ({o.customer_phone}) — <strong>{Number(o.total_amount).toLocaleString()} บาท</strong>
                    </div>
                    <div style={{ fontSize: '12px', color: '#6b7280' }}>{o.shipping_address}</div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                      value={o.order_status}
                      onChange={(e) => updateOrderStatus(o.id, { order_status: e.target.value })}
                      style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #9ca3af' }}
                    >
                      <option value="pending">รอยืนยัน</option>
                      <option value="confirmed">ยืนยันแล้ว</option>
                      <option value="shipped">ส่งของแล้ว</option>
                      <option value="completed">เสร็จสิ้น</option>
                      <option value="cancelled">ยกเลิก</option>
                    </select>
                    <select
                      value={o.payment_status}
                      onChange={(e) =>
                        updateOrderStatus(o.id, {
                          payment_status: e.target.value,
                          paid_at: e.target.value === 'paid' ? new Date().toISOString() : null
                        })
                      }
                      style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #9ca3af' }}
                    >
                      <option value="unpaid">ยังไม่จ่าย</option>
                      <option value="partial">จ่ายบางส่วน</option>
                      <option value="paid">จ่ายครบแล้ว</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => toggleExpandOrder(o.id)}
                    style={{ padding: '5px 10px', borderRadius: '5px', border: '1px solid #047857', background: '#ecfdf5', color: '#065f46', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                  >
                    {isExpanded ? 'ซ่อนรายการ' : `ดูรายการ (${items.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyShippingAddress(o)}
                    style={{ padding: '5px 10px', borderRadius: '5px', border: '1px solid #9ca3af', background: '#fff', color: '#111827', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                  >
                    คัดลอกที่อยู่
                  </button>
                  <button
                    type="button"
                    onClick={() => printPickSlip(o)}
                    style={{ padding: '5px 10px', borderRadius: '5px', border: '1px solid #1d4ed8', background: '#eff6ff', color: '#1d4ed8', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                  >
                    พิมพ์ใบจัดของ
                  </button>
                  <button
                    type="button"
                    disabled={isConverting || Boolean(linkedMainOrderId)}
                    onClick={() => convertToMainOrder(o)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '5px',
                      border: 'none',
                      background: linkedMainOrderId ? '#9ca3af' : '#b45309',
                      color: '#fff',
                      cursor: isConverting || linkedMainOrderId ? 'not-allowed' : 'pointer',
                      fontWeight: 'bold',
                      fontSize: '12px'
                    }}
                  >
                    {linkedMainOrderId ? 'รับเข้าบิลหลักแล้ว' : isConverting ? 'กำลังรับเข้า...' : 'รับเข้าบิลหลัก'}
                  </button>
                </div>

                {isExpanded && (
                  <div style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: '6px', padding: '10px' }}>
                    {items.length === 0 ? (
                      <div style={{ fontSize: '13px', color: '#6b7280' }}>ไม่พบรายการสินค้าใน customer_order_items</div>
                    ) : (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #d1d5db', textAlign: 'left' }}>
                            <th style={{ padding: '4px' }}>SKU</th>
                            <th style={{ padding: '4px' }}>สินค้า</th>
                            <th style={{ padding: '4px', textAlign: 'right' }}>จำนวน</th>
                            <th style={{ padding: '4px', textAlign: 'right' }}>ราคา/หน่วย</th>
                            <th style={{ padding: '4px', textAlign: 'right' }}>รวม</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((it) => (
                            <tr key={it.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                              <td style={{ padding: '4px' }}>{getItemSku(it)}</td>
                              <td style={{ padding: '4px' }}>{getItemName(it)}</td>
                              <td style={{ padding: '4px', textAlign: 'right' }}>{Number(it.quantity || 0).toLocaleString()}</td>
                              <td style={{ padding: '4px', textAlign: 'right' }}>{Number(it.unit_price || 0).toLocaleString()}</td>
                              <td style={{ padding: '4px', textAlign: 'right' }}>
                                {getItemLineTotal(it).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}