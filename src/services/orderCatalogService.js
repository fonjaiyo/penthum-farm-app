import { supabase } from '../supabase';

export const VALID_CHANNELS = ['line', 'fb', 'walkin', 'other'];

export function normalizeChannel(raw) {
  const ch = (raw || 'line').toLowerCase();
  return VALID_CHANNELS.includes(ch) ? ch : 'line';
}

// ดึงรายการสินค้าที่เปิดขาย + ปรับราคาตามช่องทาง (ถ้ามีใน catalog_channel_prices)
export async function fetchCatalogByChannel(channel = 'line') {
  const ch = normalizeChannel(channel);

  const { data: products, error: pErr } = await supabase
    .from('catalog_products')
    .select('*')
    .eq('is_available', true)
    .order('sort_order', { ascending: true });

  if (pErr) throw pErr;

  const { data: overrides, error: oErr } = await supabase
    .from('catalog_channel_prices')
    .select('*')
    .eq('channel', ch);

  if (oErr) throw oErr;

  const overrideMap = new Map((overrides || []).map((row) => [row.product_id, row]));

  return (products || [])
    .map((p) => {
      const ov = overrideMap.get(p.id);
      const available = ov ? ov.is_available !== false : true;
      const effectivePrice = ov ? Number(ov.price) : Number(p.base_price);
      return {
        ...p,
        channel: ch,
        effective_price: effectivePrice,
        is_channel_available: available,
        has_channel_override: Boolean(ov),
      };
    })
    .filter((p) => p.is_channel_available);
}

function createOrderId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// สร้างคำสั่งซื้อ (ส่งของก่อน จ่ายเงินทีหลัง -> payment_status: 'unpaid')
export async function createCustomerOrder({
  channel,
  customerName,
  customerPhone,
  shippingAddress,
  customerNote = '',
  shippingFee = 0,
  discountAmount = 0,
  items,
}) {
  const ch = normalizeChannel(channel);
  const subtotal = items.reduce((sum, it) => sum + Number(it.unit_price) * Number(it.quantity), 0);
  const totalAmount = Math.max(0, subtotal + Number(shippingFee) - Number(discountAmount));

  const orderId = createOrderId();
  const nowPrefix = new Date().toISOString().slice(2, 4) + new Date().toISOString().slice(5, 7);
  const fallbackOrderNo = `ORD-${nowPrefix}-${String(Date.now()).slice(-4)}`;

  const orderPayload = {
    id: orderId,
    order_no: '',
    channel: ch,
    customer_name: customerName.trim(),
    customer_phone: customerPhone.trim(),
    shipping_address: shippingAddress.trim(),
    customer_note: customerNote.trim() || null,
    subtotal,
    shipping_fee: Number(shippingFee) || 0,
    discount_amount: Number(discountAmount) || 0,
    total_amount: totalAmount,
    order_status: 'pending',
    payment_status: 'unpaid',
  };

  let createdOrder = null;

  const { data: orderRow, error: orderErr } = await supabase
    .from('customer_orders')
    .insert(orderPayload)
    .select('id, order_no, total_amount, channel')
    .maybeSingle();

  if (orderErr) {
    const { error: insertOnlyErr } = await supabase
      .from('customer_orders')
      .insert(orderPayload);
    if (insertOnlyErr) throw insertOnlyErr;

    createdOrder = {
      id: orderId,
      order_no: fallbackOrderNo,
      total_amount: totalAmount,
      channel: ch,
    };
  } else {
    createdOrder = orderRow || {
      id: orderId,
      order_no: fallbackOrderNo,
      total_amount: totalAmount,
      channel: ch,
    };
  }

  const itemRows = items.map((it) => ({
    order_id: createdOrder.id,
    product_id: it.product_id || null,
    product_name_snapshot: it.name,
    unit_price: Number(it.unit_price),
    quantity: Number(it.quantity),
  }));

  const { error: itemsErr } = await supabase
    .from('customer_order_items')
    .insert(itemRows);

  if (itemsErr) throw itemsErr;

  return createdOrder;
}
