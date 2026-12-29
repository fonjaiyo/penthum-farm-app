import { supabase } from '../supabase'

const MAX_DIMENSION = 1200
const MAX_SOURCE_BYTES = 12 * 1024 * 1024
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'))
    }
    img.src = url
  })
}

async function compressImage(file) {
  const img = await loadImageFromFile(file)
  const srcW = img.naturalWidth || img.width
  const srcH = img.naturalHeight || img.height
  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH))
  const dstW = Math.max(1, Math.round(srcW * scale))
  const dstH = Math.max(1, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = dstW
  canvas.height = dstH
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, dstW, dstH)

  const toBlob = (type, quality) =>
    new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality))

  let blob = await toBlob('image/webp', 0.82)
  let ext = 'webp'
  let contentType = 'image/webp'

  if (!blob) {
    blob = await toBlob('image/jpeg', 0.82)
    ext = 'jpg'
    contentType = 'image/jpeg'
  }
  if (!blob) throw new Error('บีบอัดรูปภาพไม่สำเร็จ')

  return { blob, ext, contentType }
}

export async function uploadCatalogProductImage(file, product) {
  if (!file) throw new Error('กรุณาเลือกไฟล์รูปภาพ')
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('ไฟล์ต้นฉบับใหญ่เกิน 12 MB กรุณาเลือกรูปที่เล็กลง')
  }
  if (file.type && !ALLOWED_TYPES.includes(file.type.toLowerCase())) {
    throw new Error('รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP')
  }

  const { blob, ext, contentType } = await compressImage(file)
  const safeSku = String(product?.sku || product?.id || 'item')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
  const filePath = `catalog/${safeSku}_${Date.now()}.${ext}`

  const { error: upErr } = await supabase.storage
    .from('product-images')
    .upload(filePath, blob, { contentType, upsert: false })

  if (upErr) throw upErr

  const { data } = supabase.storage.from('product-images').getPublicUrl(filePath)
  if (!data?.publicUrl) throw new Error('ดึงลิงก์รูปภาพไม่สำเร็จ')

  return data.publicUrl
}