import { useState } from 'react'

// ลิงก์ตรงเข้า LINE OA ของฟาร์มเป็นธรรม (@187bcmth)
const LINE_OA_URL = 'https://line.me/R/ti/p/@187bcmth'

const GIFT_SETS = [
  {
    id: 'NY01',
    name: 'ชุดของขวัญปีใหม่ A (น้ำเคล + เคลอบแห้ง)',
    desc: 'น้ำเคลสกัดเย็น 3 ขวด + เคลอบแห้ง 2 กระป๋อง พร้อมกล่องและโบว์',
    originalPrice: 890,
    price: 750,
    tag: 'ขายดี',
    image: 'https://via.placeholder.com/400x400/e8f5e9/1b5e20?text=Gift+Set+A'
  },
  {
    id: 'NY02',
    name: 'ชุดของขวัญปีใหม่ B (เมี่ยงคำเคลพรีเมียม)',
    desc: 'เมี่ยงคำเคล 2 กล่อง + น้ำเมี่ยงสูตรพิเศษ + มะพร้าวคั่ว',
    originalPrice: 690,
    price: 590,
    tag: 'ลดราคา!',
    image: 'https://via.placeholder.com/400x400/f1f8e9/33691e?text=Gift+Set+B'
  },
  {
    id: 'NY03',
    name: 'กระเช้าสุขภาพพรีเมียม (ชุดใหญ่)',
    desc: 'รวมสินค้าขายดีครบชุด พร้อมการ์ดอวยพรและเลือกสีโบว์ได้',
    originalPrice: 1590,
    price: 1290,
    tag: 'คุ้มสุด!',
    image: 'https://via.placeholder.com/400x400/fff8e1/e65100?text=Gift+Set+L'
  },
  {
    id: 'NY04',
    name: 'ชุดฝากผู้ใหญ่ (น้ำเคล + กรีกโยเกิร์ต)',
    desc: 'น้ำเคล 5 ขวด + กรีกโยเกิร์ต 4 ถ้วย (ส่งแบบควบคุมอุณหภูมิ)',
    originalPrice: 950,
    price: 790,
    tag: 'ลดราคา!',
    image: 'https://via.placeholder.com/400x400/e3f2fd/0d47a1?text=Gift+Set+Health'
  }
]

export default function GiftCatalog() {
  const [sortBy, setSortBy] = useState('default')

  const sortedSets = [...GIFT_SETS].sort((a, b) => {
    if (sortBy === 'price_asc') return a.price - b.price
    if (sortBy === 'price_desc') return b.price - a.price
    return 0
  })

  return (
    <div style={{
      maxWidth: '480px',
      margin: '0 auto',
      minHeight: '100vh',
      background: '#ffffff',
      fontFamily: 'sans-serif',
      color: '#222',
      paddingBottom: '90px',
      boxShadow: '0 0 20px rgba(0,0,0,0.08)'
    }}>
      {/* Header */}
      <header style={{
        textAlign: 'center',
        padding: '18px 16px 12px',
        borderBottom: '1px solid #eeeeee'
      }}>
        <h1 style={{ margin: 0, fontSize: '24px', color: '#1b5e20' }}>
          🌱 ฟาร์มเป็นธรรม
        </h1>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#666' }}>
          Organic Farm & Healthy Gift Sets
        </p>
      </header>

      {/* Breadcrumb & Sort */}
      <div style={{ padding: '12px 16px', textAlign: 'center', fontSize: '13px', color: '#666' }}>
        หน้าหลัก / ชุดของขวัญตามเทศกาล / <b style={{ color: '#222' }}>ชุดเทศกาลปีใหม่</b>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '14px' }}>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          style={{
            padding: '8px 14px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '14px',
            background: '#ffffff',
            color: '#111'
          }}
        >
          <option value="default">การเรียงลำดับ: แนะนำ</option>
          <option value="price_asc">ราคา: ต่ำไปสูง</option>
          <option value="price_desc">ราคา: สูงไปต่ำ</option>
        </select>
      </div>

      {/* Intro */}
      <div style={{ textAlign: 'center', padding: '0 20px 18px' }}>
        <h2 style={{ margin: '0 0 8px', fontSize: '20px', color: '#4e342e' }}>
          กระเช้าของขวัญปีใหม่
        </h2>
        <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.6, color: '#555' }}>
          ส่งมอบสุขภาพดีให้คนสำคัญ ด้วยชุดของขวัญจาก <b>ฟาร์มเป็นธรรม</b>
          คัดสรรวัตถุดิบคุณภาพ พร้อมเลือกสีโบว์และการ์ดอวยพรได้ตามต้องการ
        </p>
      </div>

      {/* Product Grid (2 คอลัมน์) */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: '12px',
        padding: '0 12px'
      }}>
        {sortedSets.map((item) => (
          <div
            key={item.id}
            style={{
              border: '1px solid #e5e7eb',
              borderRadius: '10px',
              overflow: 'hidden',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            <div style={{ position: 'relative' }}>
              <img
                src={item.image}
                alt={item.name}
                style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', display: 'block' }}
              />
              {item.tag && (
                <span style={{
                  position: 'absolute',
                  top: '8px',
                  left: '8px',
                  background: '#1b5e20',
                  color: '#ffffff',
                  fontSize: '11px',
                  fontWeight: 'bold',
                  padding: '4px 8px',
                  borderRadius: '999px'
                }}>
                  {item.tag}
                </span>
              )}
            </div>

            <div style={{ padding: '10px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginBottom: '2px' }}>
                  {item.id}
                </div>
                <div style={{ fontSize: '13px', fontWeight: 'bold', lineHeight: 1.35, marginBottom: '4px' }}>
                  {item.name}
                </div>
                <div style={{ fontSize: '11px', color: '#666', lineHeight: 1.4, marginBottom: '8px' }}>
                  {item.desc}
                </div>
              </div>

              <div>
                <div style={{ marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', color: '#9ca3af', textDecoration: 'line-through', marginRight: '6px' }}>
                    ฿{item.originalPrice.toLocaleString()}
                  </span>
                  <span style={{ fontSize: '15px', fontWeight: 'bold', color: '#1b5e20' }}>
                    ฿{item.price.toLocaleString()}
                  </span>
                </div>
                <a
                  href={LINE_OA_URL}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'block',
                    textAlign: 'center',
                    background: '#e8f5e9',
                    color: '#1b5e20',
                    textDecoration: 'none',
                    padding: '6px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    border: '1px solid #a5d6a7'
                  }}
                >
                  สั่งชุดนี้ผ่าน LINE
                </a>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Floating LINE Button */}
      <a
        href={LINE_OA_URL}
        target="_blank"
        rel="noreferrer"
        style={{
          position: 'fixed',
          bottom: '18px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'calc(100% - 32px)',
          maxWidth: '448px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          background: '#06C755',
          color: '#ffffff',
          textDecoration: 'none',
          padding: '13px 18px',
          borderRadius: '999px',
          fontWeight: 'bold',
          fontSize: '15px',
          boxShadow: '0 6px 18px rgba(6, 199, 85, 0.4)',
          zIndex: 100
        }}
      >
        <span>💬 ทัก LINE สั่งซื้อ / รับส่วนลดพิเศษ</span>
      </a>
    </div>
  )
}